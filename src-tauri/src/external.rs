//! External Docker: point the workbench at a Docker Engine on another machine over SSH.
//! Keys only. The app never asks for or stores a password.

use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::net::{TcpStream, ToSocketAddrs};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::Duration;

const SSH_TIMEOUT: Duration = Duration::from_secs(20);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RemoteHost {
    pub user: String,
    pub host: String,
    pub port: u16,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteConfig {
    pub host: Option<RemoteHost>,
    pub active: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestResult {
    pub passed: bool,
    pub detail: String,
    pub hint: String,
}

impl TestResult {
    fn pass(detail: impl Into<String>) -> Self {
        Self { passed: true, detail: detail.into(), hint: String::new() }
    }
    fn fail(detail: impl Into<String>, hint: impl Into<String>) -> Self {
        Self { passed: false, detail: detail.into(), hint: hint.into() }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostKey {
    pub key_line: String,
    pub fingerprint: String,
    /// "trusted", "new" or "changed"
    pub state: String,
}

impl RemoteHost {
    /// These values end up on an ssh command line, so anything that could be read
    /// as an option or shell syntax is rejected.
    pub fn validate(&self) -> Result<(), String> {
        let ok = |s: &str, extra: &[char]| {
            !s.is_empty()
                && !s.starts_with('-')
                && s.chars().all(|c| c.is_ascii_alphanumeric() || extra.contains(&c))
        };
        if self.user.len() > 64 || !ok(&self.user, &['_', '-', '.']) {
            return Err("User name may only contain letters, digits, '.', '_' and '-'.".into());
        }
        if self.host.len() > 253 || !ok(&self.host, &['-', '.']) {
            return Err("Host must be a host name or IPv4 address.".into());
        }
        if self.port == 0 {
            return Err("Port must be between 1 and 65535.".into());
        }
        Ok(())
    }

    fn target(&self) -> String {
        format!("{}@{}", self.user, self.host)
    }

    pub fn docker_host(&self) -> String {
        format!("ssh://{}@{}:{}", self.user, self.host, self.port)
    }

    /// The name OpenSSH files this host under in known_hosts.
    fn known_hosts_name(&self) -> String {
        if self.port == 22 {
            self.host.clone()
        } else {
            format!("[{}]:{}", self.host, self.port)
        }
    }
}

fn config_path() -> PathBuf {
    crate::resolve_workspace().join("remote-host.json")
}

pub fn load_config() -> RemoteConfig {
    let mut cfg: RemoteConfig = fs::read_to_string(config_path())
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default();
    // Never act on a hand-edited file that would not pass validation.
    if !cfg.host.as_ref().is_some_and(|h| h.validate().is_ok()) {
        cfg = RemoteConfig::default();
    }
    cfg
}

pub fn active_host() -> Option<RemoteHost> {
    let cfg = load_config();
    cfg.host.filter(|_| cfg.active)
}

fn ssh_dir() -> Result<PathBuf, String> {
    let var = if cfg!(target_os = "windows") { "USERPROFILE" } else { "HOME" };
    std::env::var_os(var)
        .map(|h| PathBuf::from(h).join(".ssh"))
        .ok_or_else(|| format!("{var} is not set."))
}

#[cfg(target_os = "windows")]
fn openssh_dir() -> PathBuf {
    crate::resolve_system_exe(r"System32\OpenSSH")
}

fn ssh_tool(name: &str) -> Command {
    #[cfg(target_os = "windows")]
    let mut cmd = Command::new(openssh_dir().join(format!("{name}.exe")));
    #[cfg(not(target_os = "windows"))]
    let mut cmd = Command::new(format!("/usr/bin/{name}"));
    crate::hide_console(&mut cmd);
    cmd
}

/// Point a docker command at a remote engine.
pub fn target_command(cmd: &mut Command, host: &RemoteHost) {
    cmd.env_remove("DOCKER_CONTEXT");
    cmd.env("DOCKER_HOST", host.docker_host());
    // Make docker use the same ssh.exe the setup tests use.
    #[cfg(target_os = "windows")]
    {
        let mut paths = vec![openssh_dir()];
        if let Some(existing) = std::env::var_os("PATH") {
            paths.extend(std::env::split_paths(&existing));
        }
        if let Ok(joined) = std::env::join_paths(paths) {
            cmd.env("PATH", joined);
        }
    }
}

fn run(mut cmd: Command) -> Result<(bool, String, String), String> {
    let out = crate::output_with_timeout(
        {
            cmd.stdin(Stdio::null());
            cmd
        },
        SSH_TIMEOUT,
    )
    .map_err(|e| {
        if e.kind() == std::io::ErrorKind::TimedOut {
            "The command did not finish within 20 seconds.".to_string()
        } else {
            format!("Could not run command: {e}")
        }
    })?;
    Ok((
        out.status.success(),
        String::from_utf8_lossy(&out.stdout).trim().to_string(),
        String::from_utf8_lossy(&out.stderr).trim().to_string(),
    ))
}

/// Run a fixed command on the remote machine, using keys only.
fn ssh_run(host: &RemoteHost, remote_cmd: &str) -> Result<(bool, String, String), String> {
    let mut cmd = ssh_tool("ssh");
    cmd.args(["-o", "BatchMode=yes", "-o", "ConnectTimeout=8", "-o", "StrictHostKeyChecking=yes"])
        .arg("-p")
        .arg(host.port.to_string())
        .arg(host.target())
        .arg(remote_cmd);
    run(cmd)
}

pub fn test_port(host: &RemoteHost) -> TestResult {
    let addrs = match (host.host.as_str(), host.port).to_socket_addrs() {
        Ok(a) => a.collect::<Vec<_>>(),
        Err(e) => {
            return TestResult::fail(
                format!("Could not look up '{}': {e}", host.host),
                "Check the spelling, or use the server's IP address.",
            )
        }
    };
    let mut last = String::from("No address found.");
    for addr in addrs {
        match TcpStream::connect_timeout(&addr, Duration::from_secs(6)) {
            Ok(_) => return TestResult::pass(format!("SSH port {} is reachable at {}.", host.port, addr.ip())),
            Err(e) => last = e.to_string(),
        }
    }
    TestResult::fail(
        format!("Could not connect to {}:{}: {last}", host.host, host.port),
        "Make sure the server is on, the SSH service is running, and no firewall blocks the port.",
    )
}

fn fingerprint(key_line: &str) -> Result<String, String> {
    let mut cmd = ssh_tool("ssh-keygen");
    cmd.args(["-l", "-f", "-"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    let mut child = cmd.spawn().map_err(|e| format!("Could not run ssh-keygen: {e}"))?;
    if let Some(mut stdin) = child.stdin.take() {
        writeln!(stdin, "{key_line}").map_err(|e| e.to_string())?;
    }
    let out = child.wait_with_output().map_err(|e| e.to_string())?;
    String::from_utf8_lossy(&out.stdout)
        .split_whitespace()
        .find(|w| w.starts_with("SHA256:"))
        .map(str::to_string)
        .ok_or_else(|| "Could not read the server's key fingerprint.".to_string())
}

/// Accept only a single "<name> ssh-ed25519 <base64>" line for this host.
fn parse_key_line<'a>(host: &RemoteHost, line: &'a str) -> Option<&'a str> {
    let parts: Vec<&str> = line.split(' ').collect();
    let base64 = |s: &str| {
        !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '/' | '='))
    };
    match parts.as_slice() {
        [name, "ssh-ed25519", key] if *name == host.known_hosts_name() && base64(key) => Some(key),
        _ => None,
    }
}

fn known_host_keys(host: &RemoteHost) -> Result<Vec<String>, String> {
    let file = ssh_dir()?.join("known_hosts");
    if !file.is_file() {
        return Ok(Vec::new());
    }
    let mut cmd = ssh_tool("ssh-keygen");
    cmd.arg("-F").arg(host.known_hosts_name()).arg("-f").arg(&file);
    let (_, stdout, _) = run(cmd)?;
    Ok(stdout
        .lines()
        .filter(|l| !l.starts_with('#'))
        .map(str::to_string)
        .collect())
}

/// Read the server's ed25519 key by letting ssh record it in a throwaway file.
/// (The ssh-keyscan shipped with Windows cannot negotiate with current servers.)
fn fetch_host_key(host: &RemoteHost) -> Result<String, String> {
    let scratch = crate::resolve_workspace().join(format!("hostkey-{}.tmp", std::process::id()));
    let _ = fs::remove_file(&scratch);
    let mut cmd = ssh_tool("ssh");
    cmd.arg("-o")
        .arg(format!("UserKnownHostsFile=\"{}\"", scratch.display()))
        .args([
            "-o", "StrictHostKeyChecking=accept-new",
            "-o", "HostKeyAlgorithms=ssh-ed25519",
            "-o", "HashKnownHosts=no",
            "-o", "PreferredAuthentications=none",
            "-o", "BatchMode=yes",
            "-o", "ConnectTimeout=8",
        ])
        .arg("-p")
        .arg(host.port.to_string())
        .arg(host.target())
        .arg("exit");
    // Sign-in is expected to fail; only the recorded key matters.
    let result = run(cmd);
    let recorded = fs::read_to_string(&scratch).unwrap_or_default();
    let _ = fs::remove_file(&scratch);
    let (_, _, stderr) = result?;
    recorded
        .lines()
        .map(str::trim)
        .find(|l| parse_key_line(host, l).is_some())
        .map(str::to_string)
        .ok_or_else(|| format!("The server did not return an ed25519 host key. {stderr}"))
}

pub fn scan_host_key(host: &RemoteHost) -> Result<HostKey, String> {
    let key_line = fetch_host_key(host)?;
    let key = parse_key_line(host, &key_line).unwrap_or_default().to_string();
    let known = known_host_keys(host)?;
    let ed25519: Vec<&String> = known.iter().filter(|l| l.contains(" ssh-ed25519 ")).collect();
    let state = if ed25519.iter().any(|l| l.split_whitespace().any(|w| w == key)) {
        "trusted"
    } else if ed25519.is_empty() {
        "new"
    } else {
        "changed"
    };
    Ok(HostKey { fingerprint: fingerprint(&key_line)?, key_line, state: state.into() })
}

/// Save the key the user just compared. Never replaces a different saved key.
pub fn trust_host_key(host: &RemoteHost, key_line: &str) -> Result<(), String> {
    if parse_key_line(host, key_line).is_none() {
        return Err("That is not a valid host key line for this server.".into());
    }
    if known_host_keys(host)?.iter().any(|l| l.contains(" ssh-ed25519 ")) {
        return Err("A key is already saved for this server.".into());
    }
    let dir = ssh_dir()?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = dir.join("known_hosts");
    let mut text = fs::read_to_string(&file).unwrap_or_default();
    if !text.is_empty() && !text.ends_with('\n') {
        text.push('\n');
    }
    text.push_str(key_line);
    text.push('\n');
    fs::write(&file, text).map_err(|e| format!("Could not update known_hosts: {e}"))
}

/// Return the public key to install on the server, creating a key pair only if none exists.
pub fn ensure_ssh_key() -> Result<String, String> {
    let dir = ssh_dir()?;
    let private = dir.join("id_ed25519");
    let public = dir.join("id_ed25519.pub");
    if !private.exists() {
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let mut cmd = ssh_tool("ssh-keygen");
        cmd.args(["-q", "-t", "ed25519", "-N", "", "-C", "docker-workbench", "-f"])
            .arg(&private);
        let (ok, _, stderr) = run(cmd)?;
        if !ok {
            return Err(format!("ssh-keygen failed: {stderr}"));
        }
    }
    let raw = fs::read_to_string(&public).map_err(|_| {
        format!("Found {} but not its .pub file. Recreate it with: ssh-keygen -y -f", private.display())
    })?;
    // Drop the comment: it can contain quotes that would break the install command.
    let mut words = raw.split_whitespace();
    match (words.next(), words.next()) {
        (Some(kind), Some(key)) => Ok(format!("{kind} {key} docker-workbench")),
        _ => Err("The public key file is not in the expected format.".into()),
    }
}

pub fn test_login(host: &RemoteHost) -> TestResult {
    match ssh_run(host, "echo workbench-ok") {
        Ok((true, out, _)) if out.contains("workbench-ok") => {
            TestResult::pass(format!("Signed in as {} with your SSH key.", host.user))
        }
        Ok((_, _, err)) => {
            let hint = if err.contains("Host key verification failed") {
                "Go back to the Trust page and save the server's key."
            } else if err.contains("Permission denied") {
                "Run the install command above and check the user name. If your existing key has a passphrase, add it with ssh-add first."
            } else {
                "Check the user name, host and port."
            };
            TestResult::fail(err, hint)
        }
        Err(e) => TestResult::fail(e, "Check that the server is still reachable."),
    }
}

pub fn test_remote_engine(host: &RemoteHost) -> TestResult {
    match ssh_run(host, "docker version --format '{{.Server.Version}}'") {
        Ok((true, out, _)) if !out.is_empty() => TestResult::pass(format!("Docker Engine {out} is running on the server.")),
        Ok((_, _, err)) => {
            let hint = if err.contains("permission denied") {
                "On the server run: sudo usermod -aG docker $USER  (then test again)."
            } else if err.contains("not found") {
                "Docker is not installed on the server, or is not on the PATH for SSH sessions."
            } else {
                "On the server run: sudo systemctl enable --now docker"
            };
            TestResult::fail(err, hint)
        }
        Err(e) => TestResult::fail(e, "Check that the server is still reachable."),
    }
}

/// The real path the app uses: the local docker CLI talking to the remote engine.
pub fn test_end_to_end(host: &RemoteHost) -> TestResult {
    let docker = |args: &[&str]| {
        let mut cmd = crate::new_local_docker_command();
        target_command(&mut cmd, host);
        cmd.args(args);
        run(cmd)
    };
    let version = match docker(&["version", "--format", "{{.Server.Version}}"]) {
        Ok((true, out, _)) => out,
        Ok((_, _, err)) => return TestResult::fail(err, "Repeat the earlier tests; one of them no longer passes."),
        Err(e) => return TestResult::fail(e, "Check that the server is still reachable."),
    };
    let listed = match docker(&["ps", "--format", "{{.Names}}"]) {
        Ok((true, out, _)) => out.lines().count(),
        Ok((_, _, err)) => return TestResult::fail(err, "The engine answered but could not list containers."),
        Err(e) => return TestResult::fail(e, "Check that the server is still reachable."),
    };
    match docker(&["compose", "version", "--short"]) {
        Ok((true, compose, _)) => TestResult::pass(format!(
            "This computer can control Docker {version} on {} ({listed} containers running, Compose {compose}).",
            host.host
        )),
        _ => TestResult::fail(
            "Docker Compose is not available on this computer.",
            "Update Docker Desktop, then test again.",
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn host(user: &str, name: &str, port: u16) -> RemoteHost {
        RemoteHost { user: user.into(), host: name.into(), port }
    }

    #[test]
    fn rejects_option_and_shell_injection() {
        assert!(host("deploy", "10.0.0.5", 22).validate().is_ok());
        for bad in [
            host("-oProxyCommand=calc", "h", 22),
            host("u", "-oProxyCommand=calc", 22),
            host("u", "h;rm -rf /", 22),
            host("u@x", "h", 22),
            host("u", "h", 0),
            host("", "h", 22),
        ] {
            assert!(bad.validate().is_err(), "{bad:?}");
        }
    }

    #[test]
    fn host_key_line_must_match_host_and_port() {
        let h = host("u", "srv", 2222);
        assert!(parse_key_line(&h, "[srv]:2222 ssh-ed25519 AAAAC3Nz+/=").is_some());
        assert!(parse_key_line(&h, "srv ssh-ed25519 AAAA").is_none());
        assert!(parse_key_line(&h, "[srv]:2222 ssh-ed25519 AAAA\nevil ssh-ed25519 BBBB").is_none());
    }

    /// Walks the whole setup against a real server. Writes to ~/.ssh.
    /// DWB_TEST_HOST=user@host:port cargo test -- --ignored --nocapture
    #[test]
    #[ignore]
    fn live_walkthrough() {
        let spec = std::env::var("DWB_TEST_HOST").expect("DWB_TEST_HOST");
        let (user, rest) = spec.split_once('@').unwrap();
        let (name, port) = rest.split_once(':').unwrap();
        let h = host(user, name, port.parse().unwrap());
        println!("port: {:?}", test_port(&h));
        let key = scan_host_key(&h).unwrap();
        println!("host key: {key:?}");
        if key.state == "new" {
            trust_host_key(&h, &key.key_line).unwrap();
            assert_eq!(scan_host_key(&h).unwrap().state, "trusted");
        }
        println!("public key: {}", ensure_ssh_key().unwrap());
        println!("login: {:?}", test_login(&h));
        println!("engine: {:?}", test_remote_engine(&h));
        println!("end to end: {:?}", test_end_to_end(&h));
    }
}

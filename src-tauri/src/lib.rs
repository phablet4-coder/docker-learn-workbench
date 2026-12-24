mod external;

use external::{HostKey, RemoteConfig, RemoteHost, TestResult};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize, Deserialize)]
struct LogEvent {
    stream: String,
    line: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DockerStatus {
    installed: bool,
    running: bool,
    client_version: String,
    server_version: String,
    os_type: String,
    swarm_state: String,
    containers_running: u64,
    containers_total: u64,
    images_count: u64,
    error: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ContainerInfo {
    id: String,
    names: String,
    image: String,
    state: String,
    status: String,
    ports: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImageInfo {
    id: String,
    repository: String,
    tag: String,
    size: String,
    created_since: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedStackInfo {
    id: String,
    name: String,
    file_name: String,
    full_path: String,
    service_count: usize,
    modified_epoch: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DriveInfo {
    drive_root: String,
    label: String,
    drive_type: String,
    free_gb: f64,
    total_gb: f64,
}

fn emit_log(app: &AppHandle, stream: &str, line: impl Into<String>) {
    let _ = app.emit(
        "workbench-log",
        LogEvent {
            stream: stream.to_string(),
            line: line.into(),
        },
    );
}

fn resolve_workspace() -> PathBuf {
    #[cfg(target_os = "windows")]
    let base = std::env::var("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir());
    #[cfg(target_os = "macos")]
    let base = std::env::var("HOME")
        .map(|h| PathBuf::from(h).join("Library").join("Application Support"))
        .unwrap_or_else(|_| std::env::temp_dir());
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    let base = std::env::var("XDG_DATA_HOME")
        .map(PathBuf::from)
        .or_else(|_| std::env::var("HOME").map(|h| PathBuf::from(h).join(".local").join("share")))
        .unwrap_or_else(|_| std::env::temp_dir());

    let ws = base.join("DockerLearnWorkbench");
    let _ = fs::create_dir_all(ws.join("stacks"));
    let _ = fs::create_dir_all(ws.join("library"));
    let _ = fs::create_dir_all(ws.join("exports"));
    ws
}

#[cfg(target_os = "windows")]
fn resolve_system_exe(rel: &str) -> PathBuf {
    let root = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".to_string());
    PathBuf::from(root).join(rel)
}

#[cfg(target_os = "windows")]
fn resolve_winget_exe() -> Result<PathBuf, String> {
    let local = std::env::var("LOCALAPPDATA")
        .map_err(|_| "LOCALAPPDATA is not set; cannot resolve winget.exe safely.".to_string())?;
    let p = PathBuf::from(local).join("Microsoft").join("WindowsApps").join("winget.exe");
    if p.is_file() {
        Ok(p)
    } else {
        Err("winget.exe was not found in WindowsApps.".into())
    }
}

#[cfg(target_os = "macos")]
fn resolve_brew_exe() -> Result<PathBuf, String> {
    for cand in ["/opt/homebrew/bin/brew", "/usr/local/bin/brew"] {
        let p = PathBuf::from(cand);
        if p.is_file() {
            return Ok(p);
        }
    }
    Err("Homebrew (brew) was not found. Use the Download Page button or install Homebrew from https://brew.sh.".into())
}

fn resolve_docker_exe() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        let standard = PathBuf::from(r"C:\Program Files\Docker\Docker\resources\bin\docker.exe");
        if standard.is_file() {
            return standard;
        }
        // Per-user Docker Desktop installs live under LOCALAPPDATA instead of Program Files.
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            let per_user = PathBuf::from(local).join(r"Programs\DockerDesktop\resources\bin\docker.exe");
            if per_user.is_file() {
                return per_user;
            }
        }
        let cwd = std::env::current_dir().ok();
        if let Some(paths) = std::env::var_os("PATH") {
            for dir in std::env::split_paths(&paths) {
                if let Some(ref c) = cwd {
                    if &dir == c {
                        continue;
                    }
                }
                let cand = dir.join("docker.exe");
                if cand.is_file() {
                    return cand;
                }
            }
        }
        standard
    }
    #[cfg(not(target_os = "windows"))]
    {
        for standard in [
            "/usr/local/bin/docker",
            "/opt/homebrew/bin/docker",
            "/Applications/Docker.app/Contents/Resources/bin/docker",
        ] {
            let p = PathBuf::from(standard);
            if p.is_file() {
                return p;
            }
        }
        let cwd = std::env::current_dir().ok();
        if let Some(paths) = std::env::var_os("PATH") {
            for dir in std::env::split_paths(&paths) {
                if let Some(ref c) = cwd {
                    if &dir == c {
                        continue;
                    }
                }
                let cand = dir.join("docker");
                if cand.is_file() {
                    return cand;
                }
            }
        }
        PathBuf::from("docker")
    }
}

/// A docker command for the host the user has selected (this computer or External Docker).
fn new_docker_command() -> Command {
    let mut cmd = new_local_docker_command();
    if let Some(host) = external::active_host() {
        external::target_command(&mut cmd, &host);
    }
    cmd
}

fn hide_console(_cmd: &mut Command) {
    #[cfg(target_os = "windows")]
    {
        // CREATE_NO_WINDOW: stop a console window flashing in release builds.
        use std::os::windows::process::CommandExt;
        _cmd.creation_flags(0x0800_0000);
    }
}

/// A docker command that always targets this computer.
fn new_local_docker_command() -> Command {
    let mut cmd = Command::new(resolve_docker_exe());
    #[cfg(target_os = "macos")]
    {
        // GUI .app bundles on macOS have a minimal PATH; include standard Docker & Homebrew bins
        // so `docker compose` plugins and `docker-credential-osxkeychain` resolve reliably.
        let extra = "/usr/local/bin:/opt/homebrew/bin:/Applications/Docker.app/Contents/Resources/bin";
        let merged = match std::env::var("PATH") {
            Ok(existing) if !existing.is_empty() => format!("{extra}:{existing}"),
            _ => format!("{extra}:/usr/bin:/bin:/usr/sbin:/sbin"),
        };
        cmd.env("PATH", merged);
    }
    hide_console(&mut cmd);
    cmd
}

const QUERY_TIMEOUT: Duration = Duration::from_secs(15);

/// Runs a short docker query, killing it if the engine does not answer in time.
/// The CLI can block for minutes while Docker Desktop is still booting.
fn output_with_timeout(mut cmd: Command, timeout: Duration) -> std::io::Result<Output> {
    cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = cmd.spawn()?;
    let mut stdout = child.stdout.take();
    let mut stderr = child.stderr.take();
    // Drain both pipes while waiting so large output cannot fill them and stall the child.
    let h_out = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(s) = stdout.as_mut() {
            let _ = s.read_to_end(&mut buf);
        }
        buf
    });
    let h_err = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(s) = stderr.as_mut() {
            let _ = s.read_to_end(&mut buf);
        }
        buf
    });
    let started = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break status;
        }
        if started.elapsed() >= timeout {
            let _ = child.kill();
            let _ = child.wait();
            return Err(std::io::Error::new(
                std::io::ErrorKind::TimedOut,
                "Docker Engine did not respond in time.",
            ));
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    Ok(Output {
        status,
        stdout: h_out.join().unwrap_or_default(),
        stderr: h_err.join().unwrap_or_default(),
    })
}

fn find_docker_desktop() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        let candidates = [
            ("LOCALAPPDATA", r"Programs\DockerDesktop\Docker Desktop.exe"),
            ("ProgramFiles", r"Docker\Docker\Docker Desktop.exe"),
        ];
        candidates
            .iter()
            .filter_map(|(var, rel)| std::env::var_os(var).map(|base| PathBuf::from(base).join(rel)))
            .find(|p| p.is_file())
    }
    #[cfg(target_os = "macos")]
    {
        let app = PathBuf::from("/Applications/Docker.app");
        app.is_dir().then_some(app)
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        None
    }
}

#[tauri::command]
fn start_docker_desktop() -> Result<(), String> {
    let target = find_docker_desktop().ok_or("Docker Desktop was not found on this computer.")?;
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = Command::new("/usr/bin/open");
        c.arg("-g").arg(&target);
        c
    };
    #[cfg(not(target_os = "macos"))]
    let mut cmd = Command::new(&target);

    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Failed to start Docker Desktop: {e}"))?;
    Ok(())
}

fn validate_local_dest_dir(dest: &str) -> Result<PathBuf, String> {
    let trimmed = dest.trim();
    if trimmed.is_empty() {
        return Ok(resolve_workspace().join("exports"));
    }
    if trimmed.starts_with(r"\\") || trimmed.starts_with("//") {
        return Err("UNC network paths are not permitted as export destinations.".into());
    }
    let lower = trimmed.to_lowercase();
    #[cfg(target_os = "windows")]
    for blocked in [
        r"\windows",
        r"\program files",
        r"\programdata",
        r"\start menu\programs\startup",
    ] {
        if lower.contains(blocked) {
            return Err(format!("Export destination cannot target protected system folder '{trimmed}'."));
        }
    }
    #[cfg(not(target_os = "windows"))]
    for blocked in [
        "/system",
        "/library",
        "/usr",
        "/bin",
        "/sbin",
        "/etc",
        "/applications",
    ] {
        if lower == blocked || lower.starts_with(&format!("{blocked}/")) {
            return Err(format!("Export destination cannot target protected system folder '{trimmed}'."));
        }
    }
    Ok(PathBuf::from(trimmed))
}

fn assert_safe_compose_policy(yaml: &str) -> Result<(), String> {
    let lower = yaml.to_lowercase();
    for forbidden in [
        "privileged: true",
        "privileged:true",
        "/var/run/docker.sock",
        "//./pipe/docker_engine",
        "pid: host",
        "pid: \"host\"",
    ] {
        if lower.contains(forbidden) {
            return Err(format!(
                "Compose policy blocked unsafe directive '{forbidden}'. Edit locally if you intentionally need host-privileged access."
            ));
        }
    }
    Ok(())
}

fn validate_project_name(name: &str) -> Result<(), String> {
    if name.is_empty() || name.len() > 48 {
        return Err("Project name must be between 1 and 48 characters.".into());
    }
    let mut chars = name.chars();
    let first = chars.next().unwrap();
    if !(first.is_ascii_lowercase() || first.is_ascii_digit()) {
        return Err("Project name must start with a lowercase letter or digit.".into());
    }
    if !name
        .chars()
        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '-' | '_'))
    {
        return Err("Project name may only contain lowercase letters, digits, '-', and '_'.".into());
    }
    Ok(())
}

fn validate_container_id(id: &str) -> Result<(), String> {
    if id.is_empty() || id.len() > 64 {
        return Err("Invalid container ID.".into());
    }
    if id.starts_with('-')
        || !id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'))
    {
        return Err("Container ID contains invalid characters.".into());
    }
    Ok(())
}

fn validate_image_ref(image: &str) -> Result<(), String> {
    let t = image.trim();
    if t.is_empty() || t.len() > 200 || t.starts_with('-') {
        return Err(format!("Invalid Docker image reference: '{image}'"));
    }
    if !t
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | '/' | ':' | '@'))
    {
        return Err(format!("Image reference contains unsafe characters: '{image}'"));
    }
    Ok(())
}

fn run_command_streaming(app: &AppHandle, mut cmd: Command, summary: &str) -> Result<i32, String> {
    emit_log(app, "cmd", format!("> {summary}"));
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());

    let mut child = cmd.spawn().map_err(|e| format!("Failed to start command: {e}"))?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    let app_out = app.clone();
    let h_out = std::thread::spawn(move || {
        if let Some(s) = stdout {
            for line in BufReader::new(s).lines().map_while(Result::ok) {
                emit_log(&app_out, "stdout", line);
            }
        }
    });

    let app_err = app.clone();
    let h_err = std::thread::spawn(move || {
        if let Some(s) = stderr {
            for line in BufReader::new(s).lines().map_while(Result::ok) {
                emit_log(&app_err, "stderr", line);
            }
        }
    });

    let status = child.wait().map_err(|e| format!("Failed waiting for command: {e}"))?;
    let _ = h_out.join();
    let _ = h_err.join();
    let code = status.code().unwrap_or(-1);
    emit_log(app, "info", format!("Process exited with code {code}."));
    Ok(code)
}

#[tauri::command]
fn get_platform() -> &'static str {
    std::env::consts::OS
}

#[tauri::command(async)]
fn check_docker_status() -> DockerStatus {
    let mut ver_cmd = new_docker_command();
    ver_cmd.args(["version", "--format", "{{json .}}"]);
    let ver_out = output_with_timeout(ver_cmd, QUERY_TIMEOUT);

    // A timeout means the CLI exists but the engine is busy (usually still starting).
    if matches!(&ver_out, Err(e) if e.kind() == std::io::ErrorKind::TimedOut) {
        return DockerStatus {
            installed: true,
            running: false,
            client_version: String::new(),
            server_version: String::new(),
            os_type: String::new(),
            swarm_state: "inactive".into(),
            containers_running: 0,
            containers_total: 0,
            images_count: 0,
            error: if external::active_host().is_some() {
                "The external Docker host did not respond. Open External Docker to test it.".into()
            } else {
                "Docker Engine did not respond. It may still be starting.".into()
            },
        };
    }

    let Ok(out) = ver_out else {
        return DockerStatus {
            installed: false,
            running: false,
            client_version: String::new(),
            server_version: String::new(),
            os_type: String::new(),
            swarm_state: "inactive".into(),
            containers_running: 0,
            containers_total: 0,
            images_count: 0,
            error: "Docker CLI was not found on PATH. Install Docker Desktop or Docker Engine.".into(),
        };
    };

    let ver_json: serde_json::Value =
        serde_json::from_slice(&out.stdout).unwrap_or(serde_json::Value::Null);
    let client_version = ver_json["Client"]["Version"]
        .as_str()
        .unwrap_or("")
        .to_string();
    let server_version = ver_json["Server"]["Version"]
        .as_str()
        .unwrap_or("")
        .to_string();

    if !out.status.success() || server_version.is_empty() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return DockerStatus {
            installed: true,
            running: false,
            client_version,
            server_version: String::new(),
            os_type: String::new(),
            swarm_state: "inactive".into(),
            containers_running: 0,
            containers_total: 0,
            images_count: 0,
            error: if stderr.is_empty() {
                "Docker Engine is not running. Start Docker Desktop and click Refresh.".into()
            } else {
                stderr
            },
        };
    }

    let mut info_cmd = new_docker_command();
    info_cmd.args(["info", "--format", "{{json .}}"]);
    let info_out = output_with_timeout(info_cmd, QUERY_TIMEOUT);
    let info_json: serde_json::Value = info_out
        .ok()
        .and_then(|o| serde_json::from_slice(&o.stdout).ok())
        .unwrap_or(serde_json::Value::Null);

    DockerStatus {
        installed: true,
        running: true,
        client_version,
        server_version,
        os_type: info_json["OSType"].as_str().unwrap_or("linux").to_string(),
        swarm_state: info_json["Swarm"]["LocalNodeState"]
            .as_str()
            .unwrap_or("inactive")
            .to_string(),
        containers_running: info_json["ContainersRunning"].as_u64().unwrap_or(0),
        containers_total: info_json["Containers"].as_u64().unwrap_or(0),
        images_count: info_json["Images"].as_u64().unwrap_or(0),
        error: String::new(),
    }
}

#[tauri::command(async)]
fn list_containers() -> Result<Vec<ContainerInfo>, String> {
    let mut cmd = new_docker_command();
    cmd.args(["ps", "-a", "--format", "{{json .}}"]);
    let out = output_with_timeout(cmd, QUERY_TIMEOUT).map_err(|e| format!("Failed to run docker ps: {e}"))?;
    if !out.status.success() {
        return Ok(Vec::new());
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let mut items = Vec::new();
    for line in text.lines() {
        let t = line.trim();
        if t.is_empty() {
            continue;
        }
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(t) {
            items.push(ContainerInfo {
                id: v["ID"].as_str().unwrap_or("").to_string(),
                names: v["Names"].as_str().unwrap_or("").to_string(),
                image: v["Image"].as_str().unwrap_or("").to_string(),
                state: v["State"].as_str().unwrap_or("").to_string(),
                status: v["Status"].as_str().unwrap_or("").to_string(),
                ports: v["Ports"].as_str().unwrap_or("").to_string(),
            });
        }
    }
    Ok(items)
}

#[tauri::command(async)]
fn list_images() -> Result<Vec<ImageInfo>, String> {
    let mut cmd = new_docker_command();
    cmd.args(["images", "--format", "{{json .}}"]);
    let out = output_with_timeout(cmd, QUERY_TIMEOUT).map_err(|e| format!("Failed to run docker images: {e}"))?;
    if !out.status.success() {
        return Ok(Vec::new());
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let mut items = Vec::new();
    for line in text.lines() {
        let t = line.trim();
        if t.is_empty() {
            continue;
        }
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(t) {
            items.push(ImageInfo {
                id: v["ID"].as_str().unwrap_or("").to_string(),
                repository: v["Repository"].as_str().unwrap_or("").to_string(),
                tag: v["Tag"].as_str().unwrap_or("").to_string(),
                size: v["Size"].as_str().unwrap_or("").to_string(),
                created_since: v["CreatedSince"].as_str().unwrap_or("").to_string(),
            });
        }
    }
    Ok(items)
}

#[tauri::command]
async fn container_action(app: AppHandle, id: String, action: String) -> Result<String, String> {
    validate_container_id(&id)?;
    let mut cmd = new_docker_command();
    let summary = match action.as_str() {
        "start" => {
            cmd.args(["start", &id]);
            format!("docker start {id}")
        }
        "stop" => {
            cmd.args(["stop", &id]);
            format!("docker stop {id}")
        }
        "restart" => {
            cmd.args(["restart", &id]);
            format!("docker restart {id}")
        }
        "rm" => {
            cmd.args(["rm", "-f", &id]);
            format!("docker rm -f {id}")
        }
        "logs" => {
            cmd.args(["logs", "--tail", "80", &id]);
            format!("docker logs --tail 80 {id}")
        }
        _ => return Err(format!("Unsupported container action: '{action}'")),
    };

    let code = tauri::async_runtime::spawn_blocking(move || run_command_streaming(&app, cmd, &summary))
        .await
        .map_err(|e| format!("Task join error: {e}"))??;
    if code != 0 {
        return Err(format!("docker {action} failed with exit code {code}."));
    }
    Ok(format!("Completed docker {action} on {id}."))
}

#[tauri::command]
async fn deploy_stack(
    app: AppHandle,
    project_name: String,
    compose_yaml: String,
    env_content: Option<String>,
    dockerfile_content: Option<String>,
) -> Result<String, String> {
    validate_project_name(&project_name)?;
    assert_safe_compose_policy(&compose_yaml)?;
    let stack_dir = resolve_workspace().join("stacks").join(&project_name);
    fs::create_dir_all(&stack_dir).map_err(|e| e.to_string())?;
    let compose_path = stack_dir.join("docker-compose.yml");
    fs::write(&compose_path, &compose_yaml).map_err(|e| e.to_string())?;

    if let Some(env_text) = env_content {
        if !env_text.trim().is_empty() {
            fs::write(stack_dir.join(".env"), env_text).map_err(|e| e.to_string())?;
        }
    }
    if let Some(df_text) = dockerfile_content {
        if !df_text.trim().is_empty() {
            fs::write(stack_dir.join("Dockerfile"), df_text).map_err(|e| e.to_string())?;
        }
    }

    let mut cmd = new_docker_command();
    cmd.args(["compose", "-p", &project_name, "-f"])
        .arg(&compose_path)
        .args(["up", "-d", "--remove-orphans"])
        .current_dir(&stack_dir);

    let summary = format!("docker compose -p {project_name} up -d");
    let code = tauri::async_runtime::spawn_blocking(move || run_command_streaming(&app, cmd, &summary))
        .await
        .map_err(|e| format!("Task join error: {e}"))??;
    if code != 0 {
        return Err(format!("docker compose up failed (exit code {code})."));
    }
    Ok(format!("Stack '{project_name}' is running."))
}

#[tauri::command]
async fn stop_stack(
    app: AppHandle,
    project_name: String,
    remove_volumes: bool,
) -> Result<String, String> {
    validate_project_name(&project_name)?;
    let stack_dir = resolve_workspace().join("stacks").join(&project_name);
    let compose_path = stack_dir.join("docker-compose.yml");
    if !compose_path.is_file() {
        return Err(format!("Stack '{project_name}' has not been deployed locally yet."));
    }

    let mut cmd = new_docker_command();
    cmd.args(["compose", "-p", &project_name, "-f"])
        .arg(&compose_path)
        .arg("down");
    if remove_volumes {
        cmd.arg("-v");
    }
    cmd.current_dir(&stack_dir);

    let summary = format!(
        "docker compose -p {project_name} down{}",
        if remove_volumes { " -v" } else { "" }
    );
    let code = tauri::async_runtime::spawn_blocking(move || run_command_streaming(&app, cmd, &summary))
        .await
        .map_err(|e| format!("Task join error: {e}"))??;
    if code != 0 {
        return Err(format!("docker compose down failed (exit code {code})."));
    }
    Ok(format!("Stopped stack '{project_name}'."))
}

#[tauri::command]
async fn export_offline_bundle(
    app: AppHandle,
    project_name: String,
    compose_yaml: String,
    images: Vec<String>,
    dest_dir: String,
) -> Result<String, String> {
    validate_project_name(&project_name)?;
    if images.is_empty() {
        return Err("At least one Docker image is required for an offline bundle.".into());
    }
    for img in &images {
        validate_image_ref(img)?;
    }

    let target_root = validate_local_dest_dir(&dest_dir)?;
    let bundle_dir = target_root.join(&project_name);
    let images_dir = bundle_dir.join("images");
    fs::create_dir_all(&images_dir).map_err(|e| format!("Could not create bundle folder: {e}"))?;

    fs::write(bundle_dir.join("docker-compose.yml"), &compose_yaml).map_err(|e| e.to_string())?;

    // Write offline Windows (Start-DockerLab.cmd / .ps1) and macOS/Linux (Start-DockerLab.command / .sh) loaders
    let start_cmd = "@echo off\r\nsetlocal\r\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File \"%~dp0Start-DockerLab.ps1\"\r\npause\r\n";
    let start_ps1 = format!(
        "#Requires -Version 5.1\r\n$ErrorActionPreference = 'Stop'\r\nSet-Location $PSScriptRoot\r\nWrite-Host '=== Docker Learn Workbench Offline Lab Loader ===' -ForegroundColor Cyan\r\nif (-not (Get-Command docker -ErrorAction SilentlyContinue)) {{\r\n    Write-Error 'Docker CLI was not found. Install and start Docker Desktop, then run Start-DockerLab.cmd again.'\r\n    exit 1\r\n}}\r\n$tarFile = Join-Path $PSScriptRoot 'images\\bundle.tar'\r\nif (Test-Path -LiteralPath $tarFile) {{\r\n    Write-Host 'Loading offline Docker images from images\\bundle.tar...' -ForegroundColor Yellow\r\n    & docker load -i $tarFile\r\n    if ($LASTEXITCODE -ne 0) {{ throw 'docker load failed.' }}\r\n}}\r\nWrite-Host 'Starting stack {project_name}...' -ForegroundColor Green\r\n& docker compose -p '{project_name}' up -d\r\nif ($LASTEXITCODE -ne 0) {{ throw 'docker compose up failed.' }}\r\nWrite-Host 'ALL DONE! Stack {project_name} is running.' -ForegroundColor Green\r\n& docker compose -p '{project_name}' ps\r\n"
    );
    let start_sh = format!(
        "#!/usr/bin/env bash\nset -euo pipefail\ncd \"$(dirname \"$0\")\"\nexport PATH=\"/usr/local/bin:/opt/homebrew/bin:/Applications/Docker.app/Contents/Resources/bin:$PATH\"\necho \"=== Docker Learn Workbench Offline Lab Loader ===\"\nif ! command -v docker >/dev/null 2>&1; then\n  echo \"Error: Docker CLI was not found. Install and start Docker Desktop, then run again.\" >&2\n  exit 1\nfi\nif [ -f \"images/bundle.tar\" ]; then\n  echo \"Loading offline Docker images from images/bundle.tar...\"\n  docker load -i \"images/bundle.tar\"\nfi\necho \"Starting stack {project_name}...\"\ndocker compose -p '{project_name}' up -d\necho \"ALL DONE! Stack {project_name} is running.\"\ndocker compose -p '{project_name}' ps\n"
    );
    fs::write(bundle_dir.join("Start-DockerLab.cmd"), start_cmd).map_err(|e| e.to_string())?;
    fs::write(bundle_dir.join("Start-DockerLab.ps1"), start_ps1).map_err(|e| e.to_string())?;
    let command_path = bundle_dir.join("Start-DockerLab.command");
    let sh_path = bundle_dir.join("start-docker-lab.sh");
    fs::write(&command_path, &start_sh).map_err(|e| e.to_string())?;
    fs::write(&sh_path, &start_sh).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&command_path, fs::Permissions::from_mode(0o755));
        let _ = fs::set_permissions(&sh_path, fs::Permissions::from_mode(0o755));
    }

    // Pull all images first so docker save succeeds even if not cached locally
    for img in &images {
        let mut pull_cmd = new_local_docker_command();
        pull_cmd.args(["pull", img]);
        let app_c = app.clone();
        let summary = format!("docker pull {img}");
        let code = tauri::async_runtime::spawn_blocking(move || run_command_streaming(&app_c, pull_cmd, &summary))
            .await
            .map_err(|e| format!("Task join error: {e}"))??;
        if code != 0 {
            return Err(format!("Failed to pull image '{img}' (exit code {code})."));
        }
    }

    // Save all images into images\bundle.tar
    let tar_path = images_dir.join("bundle.tar");
    let mut save_cmd = new_local_docker_command();
    save_cmd.arg("save").arg("-o").arg(&tar_path);
    for img in &images {
        save_cmd.arg(img);
    }
    let app_s = app.clone();
    let summary = format!("docker save -o {} ({} images)", tar_path.display(), images.len());
    let code = tauri::async_runtime::spawn_blocking(move || run_command_streaming(&app_s, save_cmd, &summary))
        .await
        .map_err(|e| format!("Task join error: {e}"))??;
    if code != 0 {
        return Err(format!("docker save failed (exit code {code})."));
    }

    Ok(bundle_dir.to_string_lossy().to_string())
}

#[tauri::command]
fn list_saved_stacks() -> Result<Vec<SavedStackInfo>, String> {
    let dir = resolve_workspace().join("library");
    let mut list = Vec::new();
    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let file_name = entry.file_name().to_string_lossy().to_string();
            if !file_name.to_lowercase().ends_with(".json") {
                continue;
            }
            let raw = fs::read_to_string(&path).unwrap_or_default();
            let raw = raw.trim_start_matches('\u{feff}');
            let parsed = serde_json::from_str::<serde_json::Value>(raw).ok();
            let name = parsed
                .as_ref()
                .and_then(|v| v["name"].as_str())
                .unwrap_or(&file_name)
                .to_string();
            let service_count = parsed
                .as_ref()
                .and_then(|v| v["services"].as_array())
                .map(|a| a.len())
                .unwrap_or(0);
            let modified_epoch = entry
                .metadata()
                .ok()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let id = file_name
                .trim_end_matches(".dockerlab.json")
                .trim_end_matches(".json")
                .to_string();
            list.push(SavedStackInfo {
                id,
                name,
                file_name,
                full_path: path.to_string_lossy().to_string(),
                service_count,
                modified_epoch,
            });
        }
    }
    list.sort_by(|a, b| b.modified_epoch.cmp(&a.modified_epoch));
    Ok(list)
}

#[tauri::command]
fn save_stack_manifest(name: String, json_content: String) -> Result<String, String> {
    validate_project_name(&name)?;
    let _: serde_json::Value =
        serde_json::from_str(&json_content).map_err(|e| format!("Invalid JSON: {e}"))?;
    let dest = resolve_workspace()
        .join("library")
        .join(format!("{name}.dockerlab.json"));
    fs::write(&dest, json_content).map_err(|e| e.to_string())?;
    Ok(dest.to_string_lossy().to_string())
}

#[tauri::command]
fn open_stack_manifest(path: String) -> Result<String, String> {
    let lib_dir = fs::canonicalize(resolve_workspace().join("library")).map_err(|e| e.to_string())?;
    let p = Path::new(&path);
    let canon = fs::canonicalize(p).map_err(|e| format!("Manifest not found: {e}"))?;
    if !canon.starts_with(&lib_dir) || !canon.is_file() {
        return Err("Access denied: manifests may only be opened from the workspace library folder.".into());
    }
    let is_json = canon
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("json"))
        .unwrap_or(false);
    if !is_json {
        return Err("Only .json stack manifests may be opened.".into());
    }
    let content = fs::read_to_string(&canon).map_err(|e| e.to_string())?;
    let cleaned = content.trim_start_matches('\u{feff}').to_string();
    let _: serde_json::Value =
        serde_json::from_str(&cleaned).map_err(|e| format!("Invalid manifest JSON: {e}"))?;
    Ok(cleaned)
}

#[tauri::command]
fn delete_stack_manifest(id: String) -> Result<(), String> {
    validate_project_name(&id)?;
    let dir = resolve_workspace().join("library");
    let target = dir.join(format!("{id}.dockerlab.json"));
    if target.is_file() {
        fs::remove_file(&target).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command(async)]
fn list_usb_drives() -> Result<Vec<DriveInfo>, String> {
    #[cfg(target_os = "windows")]
    {
        let ps = "Get-CimInstance Win32_LogicalDisk | Where-Object { $_.DriveType -in 2,3 -and $_.DeviceID -ne 'C:' } | ForEach-Object { [PSCustomObject]@{ driveRoot = ($_.DeviceID + '\\'); label = [string]$_.VolumeName; driveType = $(if ($_.DriveType -eq 2) { 'Removable USB' } else { 'External / Fixed' }); freeGb = [math]::Round($_.FreeSpace / 1GB, 2); totalGb = [math]::Round($_.Size / 1GB, 2) } } | ConvertTo-Json -Compress";
        let out = Command::new(resolve_system_exe(r"System32\WindowsPowerShell\v1.0\powershell.exe"))
            .args(["-NoProfile", "-Command", ps])
            .output()
            .map_err(|e| e.to_string())?;
        let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if text.is_empty() || text == "null" {
            return Ok(Vec::new());
        }
        if text.starts_with('[') {
            serde_json::from_str(&text).map_err(|e| e.to_string())
        } else {
            let one: DriveInfo = serde_json::from_str(&text).map_err(|e| e.to_string())?;
            Ok(vec![one])
        }
    }
    #[cfg(target_os = "macos")]
    {
        let mut drives = Vec::new();
        let Ok(entries) = fs::read_dir("/Volumes") else {
            return Ok(drives);
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(meta) = fs::symlink_metadata(&path) else {
                continue;
            };
            // Skip Macintosh HD (symlink to /) and hidden system volumes
            if meta.file_type().is_symlink() || !meta.is_dir() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with('.') || name.starts_with("com.apple.") {
                continue;
            }
            let Ok(out) = Command::new("/bin/df").arg("-k").arg(&path).output() else {
                continue;
            };
            if !out.status.success() {
                continue;
            }
            let text = String::from_utf8_lossy(&out.stdout);
            if let Some(data_line) = text.lines().nth(1) {
                let cols: Vec<&str> = data_line.split_whitespace().collect();
                if cols.len() >= 4 {
                    let total_kb: f64 = cols[1].parse().unwrap_or(0.0);
                    let avail_kb: f64 = cols[3].parse().unwrap_or(0.0);
                    let total_gb = ((total_kb / 1_048_576.0) * 100.0).round() / 100.0;
                    let free_gb = ((avail_kb / 1_048_576.0) * 100.0).round() / 100.0;
                    drives.push(DriveInfo {
                        drive_root: path.to_string_lossy().to_string(),
                        label: name,
                        drive_type: "External / USB Volume".into(),
                        free_gb,
                        total_gb,
                    });
                }
            }
        }
        Ok(drives)
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        Ok(Vec::new())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LabCheckItem {
    label: String,
    passed: bool,
    detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LabVerifyResult {
    lab_id: String,
    passed: bool,
    checks: Vec<LabCheckItem>,
}

fn docker_capture(args: &[&str]) -> Result<String, String> {
    let out = new_local_docker_command()
        .args(args)
        .output()
        .map_err(|e| format!("Failed to run docker: {e}"))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if err.is_empty() {
            format!("docker exited with code {:?}", out.status.code())
        } else {
            err
        });
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

#[tauri::command(async)]
fn verify_dca_lab(lab_id: String) -> Result<LabVerifyResult, String> {
    let checks: Vec<LabCheckItem> = match lab_id.as_str() {
        "lab-d1-swarm" => {
            let swarm = docker_capture(&["info", "--format", "{{.Swarm.LocalNodeState}}"])
                .unwrap_or_else(|_| "inactive".into());
            let svc_name = docker_capture(&["service", "ls", "--filter", "name=dca-web", "--format", "{{.Name}}"])
                .unwrap_or_default();
            let replicas_raw = docker_capture(&[
                "service",
                "inspect",
                "dca-web",
                "--format",
                "{{.Spec.Mode.Replicated.Replicas}}",
            ])
            .unwrap_or_default();
            let replicas: u64 = replicas_raw.parse().unwrap_or(0);
            vec![
                LabCheckItem {
                    label: "Swarm mode is active".into(),
                    passed: swarm == "active",
                    detail: format!("Swarm state: {swarm}"),
                },
                LabCheckItem {
                    label: "Swarm service 'dca-web' exists".into(),
                    passed: svc_name.lines().any(|l| l.trim() == "dca-web"),
                    detail: if svc_name.is_empty() { "Service not found".into() } else { format!("Found: {svc_name}") },
                },
                LabCheckItem {
                    label: "Service 'dca-web' is scaled to 3 or more replicas".into(),
                    passed: replicas >= 3,
                    detail: format!("Configured replicas: {replicas}"),
                },
            ]
        }
        "lab-d2-registry" => {
            let reg = docker_capture(&["ps", "--filter", "ancestor=registry:2", "--format", "{{.Names}}"])
                .unwrap_or_default();
            let imgs = docker_capture(&["images", "--format", "{{.Repository}}:{{.Tag}}"]).unwrap_or_default();
            let has_tag = imgs.lines().any(|l| l.trim() == "localhost:5000/dca-demo:v1");
            let layers = docker_capture(&[
                "inspect",
                "localhost:5000/dca-demo:v1",
                "--format",
                "{{len .RootFS.Layers}}",
            ])
            .unwrap_or_default();
            vec![
                LabCheckItem {
                    label: "Local registry container (registry:2) is running".into(),
                    passed: !reg.is_empty(),
                    detail: if reg.is_empty() { "No running registry:2 container".into() } else { format!("Running: {reg}") },
                },
                LabCheckItem {
                    label: "Image is tagged as localhost:5000/dca-demo:v1".into(),
                    passed: has_tag,
                    detail: if has_tag { "Tag found locally".into() } else { "Tag localhost:5000/dca-demo:v1 not found".into() },
                },
                LabCheckItem {
                    label: "Image layers inspected via docker inspect".into(),
                    passed: !layers.is_empty(),
                    detail: if layers.is_empty() { "Cannot inspect image".into() } else { format!("{layers} filesystem layers") },
                },
            ]
        }
        "lab-d3-engine" => {
            let driver = docker_capture(&["info", "--format", "{{.Driver}}"]).unwrap_or_default();
            let log_type = docker_capture(&["inspect", "dca-logtest", "--format", "{{.HostConfig.LogConfig.Type}}"])
                .unwrap_or_default();
            let mem_raw = docker_capture(&["inspect", "dca-logtest", "--format", "{{.HostConfig.Memory}}"])
                .unwrap_or_default();
            let mem: u64 = mem_raw.parse().unwrap_or(0);
            vec![
                LabCheckItem {
                    label: "Docker Engine storage driver is active".into(),
                    passed: !driver.is_empty(),
                    detail: format!("Storage driver: {driver}"),
                },
                LabCheckItem {
                    label: "Container 'dca-logtest' uses json-file logging driver".into(),
                    passed: log_type == "json-file",
                    detail: if log_type.is_empty() { "Container dca-logtest not found".into() } else { format!("Log driver: {log_type}") },
                },
                LabCheckItem {
                    label: "Container 'dca-logtest' enforces a cgroup memory limit".into(),
                    passed: mem > 0,
                    detail: if mem > 0 { format!("Memory limit: {} MB", mem / (1024 * 1024)) } else { "No memory limit set".into() },
                },
            ]
        }
        "lab-d4-network" => {
            let drv = docker_capture(&["network", "inspect", "dca-net", "--format", "{{.Driver}}"]).unwrap_or_default();
            let nets = docker_capture(&["inspect", "dca-net-web", "--format", "{{json .NetworkSettings.Networks}}"])
                .unwrap_or_default();
            let port = docker_capture(&["port", "dca-net-web", "80/tcp"]).unwrap_or_default();
            vec![
                LabCheckItem {
                    label: "User-defined bridge network 'dca-net' exists".into(),
                    passed: drv == "bridge",
                    detail: if drv.is_empty() { "Network dca-net not found".into() } else { format!("Driver: {drv}") },
                },
                LabCheckItem {
                    label: "Container 'dca-net-web' is attached to 'dca-net'".into(),
                    passed: nets.contains("\"dca-net\""),
                    detail: if nets.contains("\"dca-net\"") { "Attached to dca-net".into() } else { "Not attached to dca-net".into() },
                },
                LabCheckItem {
                    label: "Container 'dca-net-web' publishes port 80/tcp".into(),
                    passed: !port.is_empty(),
                    detail: if port.is_empty() { "Port 80/tcp is not published".into() } else { format!("Published: {port}") },
                },
            ]
        }
        "lab-d5-security" => {
            let running = docker_capture(&["inspect", "dca-hardened", "--format", "{{.State.Running}}"])
                .unwrap_or_default();
            let ro = docker_capture(&["inspect", "dca-hardened", "--format", "{{.HostConfig.ReadonlyRootfs}}"])
                .unwrap_or_default();
            let caps = docker_capture(&["inspect", "dca-hardened", "--format", "{{json .HostConfig.CapDrop}}"])
                .unwrap_or_default();
            vec![
                LabCheckItem {
                    label: "Container 'dca-hardened' is running".into(),
                    passed: running == "true",
                    detail: if running == "true" { "Running".into() } else { "Container dca-hardened not running".into() },
                },
                LabCheckItem {
                    label: "Read-only root filesystem is enabled".into(),
                    passed: ro == "true",
                    detail: format!("ReadonlyRootfs: {ro}"),
                },
                LabCheckItem {
                    label: "All Linux capabilities are dropped (cap_drop: ALL)".into(),
                    passed: caps.contains("ALL"),
                    detail: format!("CapDrop: {caps}"),
                },
            ]
        }
        "lab-d6-volumes" => {
            let vol = docker_capture(&["volume", "inspect", "dca-data", "--format", "{{.Name}}"]).unwrap_or_default();
            let mounts = docker_capture(&["inspect", "dca-vol-app", "--format", "{{json .Mounts}}"]).unwrap_or_default();
            let marker_ok = new_local_docker_command()
                .args(["exec", "dca-vol-app", "test", "-f", "/data/hello.txt"])
                .status()
                .map(|s| s.success())
                .unwrap_or(false);
            vec![
                LabCheckItem {
                    label: "Named volume 'dca-data' exists".into(),
                    passed: vol == "dca-data",
                    detail: if vol == "dca-data" { "Volume dca-data ready".into() } else { "Volume dca-data not found".into() },
                },
                LabCheckItem {
                    label: "Container 'dca-vol-app' mounts 'dca-data'".into(),
                    passed: mounts.contains("dca-data"),
                    detail: if mounts.contains("dca-data") { "Volume mounted".into() } else { "Volume not mounted".into() },
                },
                LabCheckItem {
                    label: "Persistence file /data/hello.txt exists inside container".into(),
                    passed: marker_ok,
                    detail: if marker_ok { "File verified in named volume".into() } else { "Marker file /data/hello.txt not found".into() },
                },
            ]
        }
        _ => return Err(format!("Unknown DCA lab ID: '{lab_id}'")),
    };

    let passed = !checks.is_empty() && checks.iter().all(|c| c.passed);
    Ok(LabVerifyResult { lab_id, passed, checks })
}

#[tauri::command]
async fn run_lab_step(app: AppHandle, action_id: String) -> Result<String, String> {
    // Strictly allowlisted, static Docker CLI commands for guided DCA lab execution and cleanup
    let commands: Vec<(&str, Vec<&str>)> = match action_id.as_str() {
        "d1-init-swarm" => vec![("docker swarm init", vec!["swarm", "init"])],
        "d1-create-service" => vec![(
            "docker service create --name dca-web --replicas 1 -p 8085:80 nginx:alpine",
            vec!["service", "create", "--name", "dca-web", "--replicas", "1", "-p", "8085:80", "nginx:alpine"],
        )],
        "d1-scale-service" => vec![("docker service scale dca-web=3", vec!["service", "scale", "dca-web=3"])],
        "d1-cleanup" => vec![("docker service rm dca-web", vec!["service", "rm", "dca-web"])],

        "d2-start-registry" => vec![(
            "docker run -d --name dca-registry -p 5000:5000 registry:2",
            vec!["run", "-d", "--name", "dca-registry", "-p", "5000:5000", "registry:2"],
        )],
        "d2-pull-tag" => vec![
            ("docker pull alpine:3.20", vec!["pull", "alpine:3.20"]),
            ("docker tag alpine:3.20 localhost:5000/dca-demo:v1", vec!["tag", "alpine:3.20", "localhost:5000/dca-demo:v1"]),
        ],
        "d2-push-history" => vec![
            ("docker push localhost:5000/dca-demo:v1", vec!["push", "localhost:5000/dca-demo:v1"]),
            ("docker history localhost:5000/dca-demo:v1", vec!["history", "localhost:5000/dca-demo:v1"]),
        ],
        "d2-cleanup" => vec![
            ("docker rm -f dca-registry", vec!["rm", "-f", "dca-registry"]),
            ("docker rmi localhost:5000/dca-demo:v1", vec!["rmi", "localhost:5000/dca-demo:v1"]),
        ],

        "d3-inspect-engine" => vec![("docker info", vec!["info"])],
        "d3-run-logtest" => vec![(
            "docker run -d --name dca-logtest --log-driver json-file --log-opt max-size=10m --memory 128m nginx:alpine",
            vec!["run", "-d", "--name", "dca-logtest", "--log-driver", "json-file", "--log-opt", "max-size=10m", "--memory", "128m", "nginx:alpine"],
        )],
        "d3-cleanup" => vec![("docker rm -f dca-logtest", vec!["rm", "-f", "dca-logtest"])],

        "d4-create-net" => vec![(
            "docker network create --driver bridge --subnet 172.22.0.0/24 dca-net",
            vec!["network", "create", "--driver", "bridge", "--subnet", "172.22.0.0/24", "dca-net"],
        )],
        "d4-run-web" => vec![(
            "docker run -d --name dca-net-web --network dca-net -p 8086:80 nginx:alpine",
            vec!["run", "-d", "--name", "dca-net-web", "--network", "dca-net", "-p", "8086:80", "nginx:alpine"],
        )],
        "d4-cleanup" => vec![
            ("docker rm -f dca-net-web", vec!["rm", "-f", "dca-net-web"]),
            ("docker network rm dca-net", vec!["network", "rm", "dca-net"]),
        ],

        "d5-run-hardened" => vec![(
            "docker run -d --name dca-hardened --read-only --cap-drop ALL --security-opt no-new-privileges:true --tmpfs /tmp --tmpfs /var/cache/nginx --tmpfs /var/run -p 8087:8080 nginxinc/nginx-unprivileged:alpine",
            vec![
                "run", "-d", "--name", "dca-hardened",
                "--read-only", "--cap-drop", "ALL",
                "--security-opt", "no-new-privileges:true",
                "--tmpfs", "/tmp", "--tmpfs", "/var/cache/nginx", "--tmpfs", "/var/run",
                "-p", "8087:8080", "nginxinc/nginx-unprivileged:alpine",
            ],
        )],
        "d5-cleanup" => vec![("docker rm -f dca-hardened", vec!["rm", "-f", "dca-hardened"])],

        "d6-create-vol" => vec![("docker volume create dca-data", vec!["volume", "create", "dca-data"])],
        "d6-run-mount" => vec![(
            "docker run -d --name dca-vol-app -v dca-data:/data alpine:3.20 sleep 3600",
            vec!["run", "-d", "--name", "dca-vol-app", "-v", "dca-data:/data", "alpine:3.20", "sleep", "3600"],
        )],
        "d6-write-marker" => vec![(
            "docker exec dca-vol-app sh -c 'echo DCA-PERSIST > /data/hello.txt'",
            vec!["exec", "dca-vol-app", "sh", "-c", "echo DCA-PERSIST > /data/hello.txt"],
        )],
        "d6-cleanup" => vec![
            ("docker rm -f dca-vol-app", vec!["rm", "-f", "dca-vol-app"]),
            ("docker volume rm dca-data", vec!["volume", "rm", "dca-data"]),
        ],

        _ => return Err(format!("Unsupported lab step action: '{action_id}'")),
    };

    for (summary, args) in commands {
        let mut cmd = new_local_docker_command();
        cmd.args(&args);
        let app_c = app.clone();
        let sum = summary.to_string();
        let code = tauri::async_runtime::spawn_blocking(move || run_command_streaming(&app_c, cmd, &sum))
            .await
            .map_err(|e| format!("Task join error: {e}"))??;
        // For cleanup actions or swarm init (already in swarm), tolerate non-zero gracefully
        if code != 0 && !action_id.ends_with("-cleanup") && action_id != "d1-init-swarm" {
            return Err(format!("Command '{summary}' exited with code {code}."));
        }
    }
    Ok(format!("Completed lab step '{action_id}'."))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct McpStatus {
    available: bool,
    version: String,
    enabled_servers: Vec<String>,
    note: String,
}

#[tauri::command(async)]
fn check_mcp_status() -> McpStatus {
    let ver = new_local_docker_command().args(["mcp", "version"]).output();
    let Ok(vout) = ver else {
        return McpStatus {
            available: false,
            version: String::new(),
            enabled_servers: Vec::new(),
            note: "Docker CLI was not found on PATH.".into(),
        };
    };
    if !vout.status.success() {
        return McpStatus {
            available: false,
            version: String::new(),
            enabled_servers: Vec::new(),
            note: "Docker MCP Toolkit plugin is not enabled. Enable it in Docker Desktop -> Settings -> Beta features -> Docker MCP Toolkit.".into(),
        };
    }
    let version = String::from_utf8_lossy(&vout.stdout).trim().to_string();
    let mut enabled_servers = Vec::new();
    if let Ok(ls_out) = new_local_docker_command().args(["mcp", "server", "ls"]).output() {
        if ls_out.status.success() {
            let text = String::from_utf8_lossy(&ls_out.stdout);
            for line in text.lines() {
                let t = line.trim();
                if t.is_empty() || t.to_lowercase().starts_with("name") || t.starts_with('-') {
                    continue;
                }
                if let Some(first) = t.split_whitespace().next() {
                    enabled_servers.push(first.to_string());
                }
            }
        }
    }
    McpStatus {
        available: true,
        version,
        enabled_servers,
        note: "Docker MCP Toolkit plugin is ready.".into(),
    }
}

#[tauri::command]
async fn toggle_mcp_server(
    app: AppHandle,
    server_name: String,
    enable: bool,
) -> Result<String, String> {
    validate_project_name(&server_name)?;
    let verb = if enable { "enable" } else { "disable" };
    let mut cmd = new_local_docker_command();
    cmd.args(["mcp", "server", verb, &server_name]);
    let summary = format!("docker mcp server {verb} {server_name}");
    let code = tauri::async_runtime::spawn_blocking(move || run_command_streaming(&app, cmd, &summary))
        .await
        .map_err(|e| format!("Task join error: {e}"))??;
    if code != 0 {
        return Err(format!("docker mcp server {verb} {server_name} failed (exit code {code})."));
    }
    Ok(format!(
        "{} MCP server '{server_name}'.",
        if enable { "Enabled" } else { "Disabled" }
    ))
}

#[tauri::command]
async fn install_docker_desktop(app: AppHandle) -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        let winget_bin = resolve_winget_exe()?;
        let mut cmd = Command::new(&winget_bin);
        cmd.args([
            "install",
            "--id",
            "Docker.DockerDesktop",
            "--source",
            "winget",
            "-e",
            "--accept-package-agreements",
            "--accept-source-agreements",
        ]);
        let summary = "winget install Docker.DockerDesktop";
        let code = tauri::async_runtime::spawn_blocking(move || run_command_streaming(&app, cmd, summary))
            .await
            .map_err(|e| format!("Task join error: {e}"))?
            .map_err(|e| format!("Could not launch winget.exe: {e}"))?;
        if code != 0 {
            return Err(format!(
                "winget exited with code {code}. You can also download Docker Desktop directly from docker.com."
            ));
        }
        return Ok("Docker Desktop installation completed. Start Docker Desktop and click Refresh.".into());
    }
    #[cfg(target_os = "macos")]
    {
        let brew_bin = resolve_brew_exe()?;
        let mut cmd = Command::new(&brew_bin);
        cmd.args(["install", "--cask", "docker"]);
        let summary = "brew install --cask docker";
        let code = tauri::async_runtime::spawn_blocking(move || run_command_streaming(&app, cmd, summary))
            .await
            .map_err(|e| format!("Task join error: {e}"))?
            .map_err(|e| format!("Could not launch brew: {e}"))?;
        if code != 0 {
            return Err(format!(
                "Homebrew exited with code {code}. You can also download Docker Desktop directly from docker.com."
            ));
        }
        return Ok("Docker Desktop installation completed. Open Docker.app from Applications and click Refresh.".into());
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        let _ = app;
        Err("One-click Docker Desktop install is supported on Windows (winget) and macOS (Homebrew).".into())
    }
}

#[tauri::command]
fn open_docker_download_page() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    let mut cmd = Command::new(resolve_system_exe("explorer.exe"));
    #[cfg(target_os = "macos")]
    let mut cmd = Command::new("/usr/bin/open");
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    let mut cmd = Command::new("/usr/bin/xdg-open");

    cmd.arg("https://www.docker.com/products/docker-desktop/")
        .spawn()
        .map_err(|e| format!("Failed to open browser: {e}"))?;
    Ok(())
}

#[tauri::command]
fn export_portable_project(
    project_name: String,
    compose_yaml: String,
    k8s_yaml: String,
    dockerfile_content: Option<String>,
    deploy_readme: String,
    dest_dir: String,
) -> Result<String, String> {
    validate_project_name(&project_name)?;
    let target_root = validate_local_dest_dir(&dest_dir)?;
    let out_dir = target_root.join(format!("{project_name}-portable"));
    fs::create_dir_all(&out_dir).map_err(|e| format!("Could not create export folder: {e}"))?;

    fs::write(out_dir.join("docker-compose.yml"), compose_yaml).map_err(|e| e.to_string())?;
    fs::write(out_dir.join("k8s-manifest.yaml"), k8s_yaml).map_err(|e| e.to_string())?;
    fs::write(out_dir.join("DEPLOY-README.md"), deploy_readme).map_err(|e| e.to_string())?;
    if let Some(df) = dockerfile_content {
        if !df.trim().is_empty() {
            fs::write(out_dir.join("Dockerfile"), df).map_err(|e| e.to_string())?;
        }
    }
    Ok(out_dir.to_string_lossy().to_string())
}

#[tauri::command]
fn open_in_explorer(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if !p.exists() {
        return Err(format!("Path does not exist: {path}"));
    }
    let canon = fs::canonicalize(p).map_err(|e| e.to_string())?;
    if !canon.is_dir() {
        return Err("Only folders may be opened.".into());
    }
    #[cfg(target_os = "windows")]
    {
        let raw = canon.to_string_lossy();
        if raw.starts_with(r"\\?\UNC\") {
            return Err("UNC network paths are not permitted.".into());
        }
        let clean = raw.strip_prefix(r"\\?\").unwrap_or(&raw).to_string();
        Command::new(resolve_system_exe("explorer.exe"))
            .arg(clean)
            .spawn()
            .map_err(|e| format!("Failed to open Explorer: {e}"))?;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("/usr/bin/open")
            .arg(&canon)
            .spawn()
            .map_err(|e| format!("Failed to open Finder: {e}"))?;
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        Command::new("/usr/bin/xdg-open")
            .arg(&canon)
            .spawn()
            .map_err(|e| format!("Failed to open file manager: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn get_remote_config() -> RemoteConfig {
    external::load_config()
}

#[tauri::command]
fn set_remote_config(host: RemoteHost, active: bool) -> Result<(), String> {
    host.validate()?;
    let json = serde_json::to_string_pretty(&RemoteConfig { host: Some(host), active })
        .map_err(|e| e.to_string())?;
    fs::write(resolve_workspace().join("remote-host.json"), json).map_err(|e| e.to_string())
}

/// Run one step of the External Docker setup test off the UI thread.
#[tauri::command(async)]
fn test_remote(host: RemoteHost, step: String) -> Result<TestResult, String> {
    host.validate()?;
    match step.as_str() {
        "port" => Ok(external::test_port(&host)),
        "login" => Ok(external::test_login(&host)),
        "engine" => Ok(external::test_remote_engine(&host)),
        "full" => Ok(external::test_end_to_end(&host)),
        _ => Err(format!("Unknown test step: '{step}'")),
    }
}

#[tauri::command(async)]
fn scan_host_key(host: RemoteHost) -> Result<HostKey, String> {
    host.validate()?;
    external::scan_host_key(&host)
}

#[tauri::command(async)]
fn trust_host_key(host: RemoteHost, key_line: String) -> Result<(), String> {
    host.validate()?;
    external::trust_host_key(&host, &key_line)
}

#[tauri::command(async)]
fn ensure_ssh_key() -> Result<String, String> {
    external::ensure_ssh_key()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            get_platform,
            check_docker_status,
            list_containers,
            list_images,
            container_action,
            deploy_stack,
            stop_stack,
            export_offline_bundle,
            export_portable_project,
            install_docker_desktop,
            open_docker_download_page,
            list_saved_stacks,
            save_stack_manifest,
            open_stack_manifest,
            delete_stack_manifest,
            list_usb_drives,
            verify_dca_lab,
            run_lab_step,
            check_mcp_status,
            toggle_mcp_server,
            open_in_explorer,
            start_docker_desktop,
            get_remote_config,
            set_remote_config,
            test_remote,
            scan_host_key,
            trust_host_key,
            ensure_ssh_key
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

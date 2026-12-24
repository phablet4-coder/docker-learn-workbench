import React, { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { CheckCircle2, ChevronLeft, ChevronRight, Copy, Info, Play } from "lucide-react";
import type { HostKey, RemoteConfig, RemoteHost, TestResult } from "./types";

interface Props {
  config: RemoteConfig;
  busy: string | null;
  onApply: (next: RemoteConfig) => Promise<void>;
}

const PAGES = ["Your server", "Prepare it", "Trust it", "SSH key", "Docker", "Connect"];

function CommandBlock({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "flex-start", margin: "6px 0 12px" }}>
      <pre
        style={{
          flex: 1,
          margin: 0,
          padding: 10,
          borderRadius: 6,
          background: "#0f172a",
          color: "#e2e8f0",
          fontSize: 12,
          whiteSpace: "pre-wrap",
          wordBreak: "break-all",
        }}
      >
        {text}
      </pre>
      <button
        className="btn btn-sm"
        onClick={async () => {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        }}
      >
        <Copy size={12} /> {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

function Result({ result }: { result: TestResult | undefined }) {
  if (!result) return null;
  return (
    <div className={`callout ${result.passed ? "success" : "warn"}`} style={{ marginTop: 12 }}>
      {result.passed ? <CheckCircle2 size={16} /> : <Info size={16} />}
      <div style={{ flex: 1, wordBreak: "break-word" }}>
        <strong>{result.passed ? "Passed. " : "Not yet. "}</strong>
        {result.detail}
        {result.hint && <div style={{ marginTop: 4 }}>{result.hint}</div>}
      </div>
    </div>
  );
}

export default function ExternalDocker({ config, busy, onApply }: Props) {
  const [page, setPage] = useState(0);
  const [user, setUser] = useState(config.host?.user ?? "");
  const [address, setAddress] = useState(config.host?.host ?? "");
  const [port, setPort] = useState(String(config.host?.port ?? 22));
  const [results, setResults] = useState<Record<number, TestResult>>({});
  const [testing, setTesting] = useState(false);
  const [hostKey, setHostKey] = useState<HostKey | null>(null);
  const [publicKey, setPublicKey] = useState("");

  const host: RemoteHost = { user: user.trim(), host: address.trim(), port: Number(port) };
  const complete = Boolean(host.user && host.host && Number.isInteger(host.port) && host.port > 0 && host.port < 65536);
  const passed = Boolean(results[page]?.passed);
  const portFlag = host.port === 22 ? "" : `-p ${host.port} `;
  const isActive = config.active && config.host !== null;

  // Changing the server invalidates every earlier test.
  const edit = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    set(e.target.value);
    setResults({});
    setHostKey(null);
  };

  const record = (at: number, result: TestResult) => setResults((r) => ({ ...r, [at]: result }));

  const attempt = async (work: () => Promise<void>) => {
    const at = page;
    setTesting(true);
    try {
      await work();
    } catch (e) {
      record(at, { passed: false, detail: String(e), hint: "" });
    } finally {
      setTesting(false);
    }
  };

  const test = (step: "port" | "login" | "engine" | "full") =>
    attempt(async () => record(page, await invoke<TestResult>("test_remote", { host, step })));

  const showKey = (key: HostKey) => {
    setHostKey(key);
    if (key.state === "trusted") {
      record(2, { passed: true, detail: "This server's key is saved and matches.", hint: "" });
    } else if (key.state === "changed") {
      record(2, {
        passed: false,
        detail: "The server's key does not match the one saved earlier.",
        hint: "If you did not reinstall the server, stop: something may be intercepting the connection. If you did, remove the old key from your known_hosts file and check again.",
      });
    }
  };

  const testButton = (label: string, onClick: () => void) => (
    <button className="btn btn-primary" onClick={onClick} disabled={testing || !complete || Boolean(busy)}>
      <Play size={13} /> {testing ? "Testing…" : label}
    </button>
  );

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>External Docker</h1>
          <p>Run your stacks on another machine. Six short pages, with a test on each one.</p>
        </div>
      </div>

      {config.host && (
        <div className={`callout ${isActive ? "success" : "info"}`} style={{ alignItems: "center" }}>
          <Info size={16} />
          <div style={{ flex: 1 }}>
            Saved server: <strong>{`${config.host.user}@${config.host.host}:${config.host.port}`}</strong>.{" "}
            {isActive ? "The workbench is using it now." : "The workbench is using this computer."}
          </div>
          <button
            className="btn btn-sm"
            disabled={Boolean(busy)}
            onClick={() => onApply({ ...config, active: !isActive })}
          >
            {isActive ? "Switch to this computer" : "Switch to server"}
          </button>
        </div>
      )}

      <div className="tabs">
        {PAGES.map((name, i) => (
          <button
            key={name}
            className={`tab-btn ${page === i ? "active" : ""}`}
            // A later page opens only once every page before it has passed.
            disabled={testing || PAGES.slice(0, i).some((_, j) => j !== 1 && !results[j]?.passed)}
            onClick={() => setPage(i)}
          >
            {i + 1}. {name} {results[i]?.passed ? "✓" : ""}
          </button>
        ))}
      </div>

      <div className="card">
        {page === 0 && (
          <>
            <div className="card-title">1. Tell the workbench about your server</div>
            <p>
              You need a Linux machine (physical, virtual or cloud) that you can sign in to with SSH. Deploying there
              changes that machine, not this one.
            </p>
            <div className="form-grid-3">
              <div className="field">
                <label htmlFor="ext-host">Host name or IP address</label>
                <input id="ext-host" value={address} onChange={edit(setAddress)} placeholder="192.168.1.50" />
              </div>
              <div className="field">
                <label htmlFor="ext-user">User name on that server</label>
                <input id="ext-user" value={user} onChange={edit(setUser)} placeholder="deploy" />
              </div>
              <div className="field">
                <label htmlFor="ext-port">SSH port</label>
                <input id="ext-port" value={port} onChange={edit(setPort)} inputMode="numeric" />
              </div>
            </div>
            <p>This test checks that the server answers on the SSH port.</p>
            {testButton("Test connection", () => test("port"))}
            {!results[0]?.passed && (
              <p style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
                No SSH service on the server yet? On its own keyboard run{" "}
                <code>sudo apt install openssh-server</code>, then test again.
              </p>
            )}
          </>
        )}

        {page === 1 && (
          <>
            <div className="card-title">2. Install Docker on the server</div>
            <p>Sign in to the server from a terminal on this computer:</p>
            <CommandBlock text={`ssh ${portFlag}${host.user}@${host.host}`} />
            <p>
              Then, on the server (Ubuntu or Debian), install Docker. Skip this if <code>docker version</code> already
              works there.
            </p>
            <CommandBlock text={"sudo apt update && sudo apt install -y docker.io\nsudo systemctl enable --now docker"} />
            <p>Let your user run Docker without sudo, then type <code>exit</code>:</p>
            <CommandBlock text={"sudo usermod -aG docker $USER"} />
            <div className="callout warn">
              <Info size={16} />
              <div>
                Members of the <code>docker</code> group have full (root) control of the server. Only add an account you
                trust with that.
              </div>
            </div>
            <p>Nothing to test yet. Page 5 checks this once you can sign in with a key.</p>
          </>
        )}

        {page === 2 && (
          <>
            <div className="card-title">3. Make sure it is really your server</div>
            <p>
              Each server has its own key. Read the fingerprint here, and compare it with what the server itself reports
              (from its console or your cloud provider's page):
            </p>
            <CommandBlock text={"ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub"} />
            {testButton("Read server fingerprint", () =>
              attempt(async () => showKey(await invoke<HostKey>("scan_host_key", { host })))
            )}
            {hostKey && (
              <>
                <p style={{ marginBottom: 0 }}>Fingerprint seen from this computer:</p>
                <CommandBlock text={hostKey.fingerprint} />
              </>
            )}
            {hostKey?.state === "new" && (
              <button
                className="btn"
                disabled={testing}
                onClick={() =>
                  attempt(async () => {
                    await invoke("trust_host_key", { host, keyLine: hostKey.keyLine });
                    showKey({ ...hostKey, state: "trusted" });
                  })
                }
              >
                <CheckCircle2 size={13} /> They match, trust this server
              </button>
            )}
          </>
        )}

        {page === 3 && (
          <>
            <div className="card-title">4. Sign in with a key instead of a password</div>
            <p>
              The workbench uses <code>id_ed25519</code> in your <code>.ssh</code> folder. If you have none it creates one
              without a passphrase, so anyone who can read your files could use it. An existing key is never replaced.
            </p>
            <button
              className="btn"
              disabled={testing}
              onClick={() => attempt(async () => setPublicKey(await invoke<string>("ensure_ssh_key")))}
            >
              Get my public key
            </button>
            {publicKey && (
              <>
                <p>
                  Run this in a terminal on <strong>this computer</strong>. It asks for the server password once; the
                  workbench never sees it.
                </p>
                <CommandBlock
                  text={`ssh ${portFlag}${host.user}@${host.host} "mkdir -p ~/.ssh && chmod 700 ~/.ssh && echo '${publicKey}' >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys"`}
                />
              </>
            )}
            {testButton("Test key sign-in", () => test("login"))}
          </>
        )}

        {page === 4 && (
          <>
            <div className="card-title">5. Check Docker on the server</div>
            <p>Signs in and asks Docker for its version, as your user and without sudo.</p>
            {testButton("Test server Docker", () => test("engine"))}
          </>
        )}

        {page === 5 && (
          <>
            <div className="card-title">6. Final test, then switch over</div>
            <p>Runs Docker on this computer against the server, the same way Deploy will.</p>
            {testButton("Run final test", () => test("full"))}
            {passed && (
              <>
                <p>
                  After switching, the wizard, dashboard and stack actions work on <strong>{host.host}</strong>. Keep in
                  mind:
                </p>
                <ul style={{ lineHeight: 1.7 }}>
                  <li>Published ports open on the server, so browse to <code>http://{host.host}:port</code>.</li>
                  <li>Folder mounts refer to folders on the server.</li>
                  <li>DCA labs, MCP and offline export stay on this computer.</li>
                </ul>
                <button className="btn btn-primary" disabled={Boolean(busy)} onClick={() => onApply({ host, active: true })}>
                  <CheckCircle2 size={13} /> Use this server
                </button>
              </>
            )}
          </>
        )}

        <Result result={results[page]} />

        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 16 }}>
          <button className="btn btn-sm" disabled={page === 0 || testing} onClick={() => setPage(page - 1)}>
            <ChevronLeft size={13} /> Back
          </button>
          {page < PAGES.length - 1 && (
            <button
              className="btn btn-sm"
              disabled={testing || (page !== 1 && !passed)}
              onClick={() => setPage(page + 1)}
            >
              Next <ChevronRight size={13} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

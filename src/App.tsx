import React, { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  Activity,
  Award,
  Box,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileText,
  FolderOpen,
  HelpCircle,
  Info,
  Library,
  Lock,
  Palette,
  Play,
  Plug,
  RefreshCw,
  Server,
  Square,
  Terminal,
  Trash2,
  Wand2,
} from "lucide-react";
import { CANNED_STACKS } from "./composeGenerator";
import ContainerWizard from "./ContainerWizard";
import DcaLabs from "./DcaLabs";
import ExternalDocker from "./ExternalDocker";
import HelpGuide from "./HelpGuide";
import McpToolkit from "./McpToolkit";
import {
  ACCENT_PRESETS,
  ColorMode,
  ContainerInfo,
  DEFAULT_THEME,
  DockerStatus,
  DriveInfo,
  FontScale,
  ImageInfo,
  LogEntry,
  RemoteConfig,
  SavedStackInfo,
  StackBlueprint,
  ThemeSettings,
  UiDensity,
} from "./types";

type NavSection = "wizard" | "engine" | "library" | "mcp" | "dca" | "external" | "help";

const THEME_KEY = "dockerwb.theme.v1";
const AUTOSTART_KEY = "dockerwb.autostartDocker.v1";
const START_POLL_MS = 4000;
const START_TIMEOUT_MS = 5 * 60 * 1000;

export default function App() {
  const [nav, setNav] = useState<NavSection>("wizard");
  const [blueprint, setBlueprint] = useState<StackBlueprint>(() => {
    const first: StackBlueprint = JSON.parse(JSON.stringify(CANNED_STACKS[0]));
    first.projectName = "nginx-web";
    return first;
  });
  const [dockerStatus, setDockerStatus] = useState<DockerStatus | null>(null);
  const [containers, setContainers] = useState<ContainerInfo[]>([]);
  const [images, setImages] = useState<ImageInfo[]>([]);
  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const [savedStacks, setSavedStacks] = useState<SavedStackInfo[]>([]);
  const [lastCheck, setLastCheck] = useState<Date | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ kind: "info" | "success" | "warn"; text: string } | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [terminalOpen, setTerminalOpen] = useState<boolean>(false);
  const [themeOpen, setThemeOpen] = useState<boolean>(false);
  const [platform, setPlatform] = useState<string>(() =>
    typeof navigator !== "undefined" && navigator.userAgent.toLowerCase().includes("mac") ? "macos" : "windows"
  );
  const isMac = platform === "macos";
  const [theme, setTheme] = useState<ThemeSettings>(() => {
    try {
      const raw = localStorage.getItem(THEME_KEY);
      if (raw) return { ...DEFAULT_THEME, ...JSON.parse(raw) };
    } catch {}
    return DEFAULT_THEME;
  });

  const [autoStartDocker, setAutoStartDocker] = useState<boolean>(
    () => localStorage.getItem(AUTOSTART_KEY) !== "false"
  );
  const [startingDocker, setStartingDocker] = useState<boolean>(false);
  const autoStartTried = useRef(false);
  const [remote, setRemote] = useState<RemoteConfig | null>(null);
  const remoteActive = Boolean(remote?.active && remote.host);
  const remoteLabel = remoteActive ? `${remote!.host!.user}@${remote!.host!.host}` : "";

  const logEndRef = useRef<HTMLDivElement | null>(null);

  const appendLog = useCallback((stream: string, line: string) => {
    const ts = new Date().toLocaleTimeString();
    setLogs((prev) => [...prev.slice(-400), { ts, stream, line }]);
  }, []);

  const notify = useCallback((kind: "info" | "success" | "warn", text: string) => {
    setBanner({ kind, text });
  }, []);

  useEffect(() => {
    invoke<string>("get_platform")
      .then((p) => setPlatform(p))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme", theme.mode);
    root.setAttribute("data-density", theme.density);
    root.setAttribute("data-font", theme.fontScale);
    root.style.setProperty("--accent", theme.accent);
    try {
      localStorage.setItem(THEME_KEY, JSON.stringify(theme));
    } catch {}
  }, [theme]);

  useEffect(() => {
    const unlisten = listen<{ stream: string; line: string }>("workbench-log", (e) => {
      appendLog(e.payload.stream, e.payload.line);
    });
    return () => {
      unlisten.then((fn) => fn());
    };
  }, [appendLog]);

  useEffect(() => {
    if (terminalOpen) logEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs, terminalOpen]);

  const refreshAll = useCallback(async () => {
    try {
      const [status, cList, iList, dList, sList] = await Promise.all([
        invoke<DockerStatus>("check_docker_status"),
        invoke<ContainerInfo[]>("list_containers").catch(() => []),
        invoke<ImageInfo[]>("list_images").catch(() => []),
        invoke<DriveInfo[]>("list_usb_drives").catch(() => []),
        invoke<SavedStackInfo[]>("list_saved_stacks").catch(() => []),
      ]);
      setDockerStatus(status);
      setContainers(cList);
      setImages(iList);
      setDrives(dList);
      setSavedStacks(sList);
      setLastCheck(new Date());
    } catch (e) {
      notify("warn", `Failed to inspect Docker Engine: ${String(e)}`);
    }
  }, [notify]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    invoke<RemoteConfig>("get_remote_config")
      .then(setRemote)
      .catch(() => setRemote({ host: null, active: false }));
  }, []);

  const applyRemote = useCallback(
    async (next: RemoteConfig) => {
      if (!next.host) return;
      try {
        await invoke("set_remote_config", { host: next.host, active: next.active });
        setRemote(next);
        setStartingDocker(false);
        // Drop the old host's lists so nobody acts on them by mistake.
        setDockerStatus(null);
        setContainers([]);
        setImages([]);
        await refreshAll();
      } catch (e) {
        notify("warn", String(e));
      }
    },
    [refreshAll, notify]
  );

  const startDocker = useCallback(async () => {
    try {
      await invoke("start_docker_desktop");
      setStartingDocker(true);
      appendLog("info", "Starting Docker Desktop. The engine can take a few minutes to be ready.");
    } catch (e) {
      notify("warn", String(e));
    }
  }, [appendLog, notify]);

  // Start Docker Desktop once per launch if the first status check finds the engine down.
  useEffect(() => {
    if (!dockerStatus || !remote || autoStartTried.current) return;
    autoStartTried.current = true;
    if (!remoteActive && autoStartDocker && dockerStatus.installed && !dockerStatus.running) startDocker();
  }, [dockerStatus, remote, remoteActive, autoStartDocker, startDocker]);

  useEffect(() => {
    if (!startingDocker) return;
    let cancelled = false;
    let timer = 0;
    const deadline = Date.now() + START_TIMEOUT_MS;
    const poll = async () => {
      const status = await invoke<DockerStatus>("check_docker_status").catch(() => null);
      if (cancelled) return;
      if (status?.running) {
        setStartingDocker(false);
        appendLog("info", "Docker Engine is ready.");
        refreshAll();
      } else if (Date.now() >= deadline) {
        setStartingDocker(false);
        notify("warn", "Docker Engine did not become ready within 5 minutes. Check Docker Desktop, then click Refresh.");
      } else {
        timer = window.setTimeout(poll, START_POLL_MS);
      }
    };
    timer = window.setTimeout(poll, START_POLL_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [startingDocker, appendLog, notify, refreshAll]);

  const handleDeploy = async (bp: StackBlueprint, yaml: string, dockerfile?: string) => {
    setBusy(`Deploying ${bp.projectName}...`);
    setTerminalOpen(true);
    try {
      const msg = await invoke<string>("deploy_stack", {
        projectName: bp.projectName,
        composeYaml: yaml,
        envContent: null,
        dockerfileContent: dockerfile ?? null,
      });
      notify("success", msg);
      await refreshAll();
    } catch (e) {
      notify("warn", String(e));
    } finally {
      setBusy(null);
    }
  };

  const handleStop = async (projectName: string, removeVolumes: boolean) => {
    setBusy(`Stopping ${projectName}...`);
    setTerminalOpen(true);
    try {
      const msg = await invoke<string>("stop_stack", { projectName, removeVolumes });
      notify("success", msg);
      await refreshAll();
    } catch (e) {
      notify("warn", String(e));
    } finally {
      setBusy(null);
    }
  };

  const handleSaveStack = async (bp: StackBlueprint) => {
    try {
      const safeName = (bp.projectName || "my-stack").toLowerCase().replace(/[^a-z0-9_-]/g, "-");
      await invoke<string>("save_stack_manifest", {
        name: safeName,
        jsonContent: JSON.stringify(bp, null, 2),
      });
      await refreshAll();
      notify("success", `Saved '${safeName}.dockerlab.json' to My Stacks.`);
    } catch (e) {
      notify("warn", `Could not save stack: ${String(e)}`);
    }
  };

  const handleExportBundle = async (bp: StackBlueprint, yaml: string, destDir: string) => {
    setBusy(`Exporting offline bundle for ${bp.projectName}...`);
    setTerminalOpen(true);
    try {
      const uniqueImages = Array.from(new Set(bp.services.map((s) => s.image.trim()).filter(Boolean)));
      const outPath = await invoke<string>("export_offline_bundle", {
        projectName: bp.projectName,
        composeYaml: yaml,
        images: uniqueImages,
        destDir,
      });
      notify("success", `Offline USB bundle ready at ${outPath}.`);
      await invoke("open_in_explorer", { path: outPath }).catch(() => {});
    } catch (e) {
      notify("warn", String(e));
    } finally {
      setBusy(null);
    }
  };

  const handleExportPortable = async (
    bp: StackBlueprint,
    yaml: string,
    k8sYaml: string,
    dockerfile: string | undefined,
    readme: string,
    destDir: string
  ) => {
    try {
      const outPath = await invoke<string>("export_portable_project", {
        projectName: bp.projectName,
        composeYaml: yaml,
        k8sYaml,
        dockerfileContent: dockerfile ?? null,
        deployReadme: readme,
        destDir,
      });
      notify(
        "success",
        `Exported portable project (docker-compose.yml, k8s-manifest.yaml, DEPLOY-README.md) to ${outPath}.`
      );
      await invoke("open_in_explorer", { path: outPath }).catch(() => {});
    } catch (e) {
      notify("warn", `Could not export portable project: ${String(e)}`);
    }
  };

  const handleInstallDockerDesktop = async () => {
    setBusy(isMac ? "Installing Docker Desktop via Homebrew..." : "Installing Docker Desktop via winget...");
    setTerminalOpen(true);
    try {
      const msg = await invoke<string>("install_docker_desktop");
      notify("success", msg);
      await refreshAll();
    } catch (e) {
      notify("warn", String(e));
    } finally {
      setBusy(null);
    }
  };

  const handleContainerAction = async (id: string, action: string) => {
    setBusy(`Running docker ${action}...`);
    setTerminalOpen(true);
    try {
      const msg = await invoke<string>("container_action", { id, action });
      notify("info", msg);
      await refreshAll();
    } catch (e) {
      notify("warn", String(e));
    } finally {
      setBusy(null);
    }
  };

  const loadStackInWizard = (stack: StackBlueprint) => {
    const cloned: StackBlueprint = JSON.parse(JSON.stringify(stack));
    cloned.projectName = (cloned.projectName || cloned.id.replace(/^canned-/, "")).replace(/[^a-z0-9_-]/g, "-");
    setBlueprint(cloned);
    setNav("wizard");
    notify("info", `Loaded '${cloned.name}' in Container Wizard.`);
  };

  return (
    <div
      className="workbench"
      data-theme={theme.mode}
      data-density={theme.density}
      data-font-scale={theme.fontScale}
      style={{ ["--accent" as string]: theme.accent }}
    >
      {/* Top Bar */}
      <header className="topbar">
        <div className="topbar-brand">
          <div className="brand-mark">
            <Box size={18} />
          </div>
          <div>
            <div className="brand-title">Docker Learn Workbench</div>
            <div className="brand-sub">Container Wizard &bull; Offline USB Labs &bull; DCA v1.5 Studio</div>
          </div>
        </div>

        <div className="topbar-actions">
          {remoteActive && (
            <span className="badge badge-blue" title="Deploy and dashboard actions run on this server">
              <Server size={11} /> {remoteLabel}
            </span>
          )}
          <span className={`badge ${dockerStatus?.running ? "badge-green" : "badge-warn"}`}>
            {dockerStatus?.running
              ? `Docker ${dockerStatus.serverVersion}`
              : startingDocker
              ? "Docker Starting…"
              : dockerStatus?.installed
              ? "Docker Stopped"
              : "Docker Not Found"}
          </span>

          <button className="btn btn-sm" onClick={refreshAll} disabled={Boolean(busy)}>
            <RefreshCw size={13} /> Refresh
          </button>

          <div style={{ position: "relative" }}>
            <button className="btn btn-sm" onClick={() => setThemeOpen(!themeOpen)}>
              <Palette size={13} /> Theme
            </button>
            {themeOpen && (
              <div className="theme-popover">
                <h4>Color Mode</h4>
                <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
                  {(["light", "dark", "high-contrast"] as ColorMode[]).map((m) => (
                    <button
                      key={m}
                      className={`btn btn-sm ${theme.mode === m ? "btn-primary" : ""}`}
                      onClick={() => setTheme({ ...theme, mode: m })}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <h4>Accent Color</h4>
                <div className="swatch-row" style={{ marginBottom: 10 }}>
                  {ACCENT_PRESETS.map((a) => (
                    <button
                      key={a.color}
                      className={`swatch ${theme.accent === a.color ? "active" : ""}`}
                      style={{ background: a.color }}
                      title={a.name}
                      onClick={() => setTheme({ ...theme, accent: a.color })}
                    />
                  ))}
                </div>
                <h4>Density &amp; Font</h4>
                <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
                  {(["comfortable", "compact"] as UiDensity[]).map((d) => (
                    <button
                      key={d}
                      className={`btn btn-sm ${theme.density === d ? "btn-primary" : ""}`}
                      onClick={() => setTheme({ ...theme, density: d })}
                    >
                      {d}
                    </button>
                  ))}
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  {(["small", "default", "large"] as FontScale[]).map((f) => (
                    <button
                      key={f}
                      className={`btn btn-sm ${theme.fontScale === f ? "btn-primary" : ""}`}
                      onClick={() => setTheme({ ...theme, fontScale: f })}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main 3-Column Body */}
      <div className="body-grid">
        <aside className="rail">
          <div className="rail-section-label">Workbench</div>
          <button className={`rail-btn ${nav === "wizard" ? "active" : ""}`} onClick={() => setNav("wizard")}>
            <Wand2 size={15} /> Container Wizard
          </button>
          <button
            className={`rail-btn ${nav === "engine" ? "active" : ""}`}
            onClick={() => {
              refreshAll();
              setNav("engine");
            }}
          >
            <Activity size={15} /> Live Docker Engine
          </button>
          <button
            className={`rail-btn ${nav === "library" ? "active" : ""}`}
            onClick={() => {
              refreshAll();
              setNav("library");
            }}
          >
            <Library size={15} /> Stack Library
          </button>
          <button className={`rail-btn ${nav === "mcp" ? "active" : ""}`} onClick={() => setNav("mcp")}>
            <Plug size={15} /> MCP Gateway
          </button>
          <button className={`rail-btn ${nav === "dca" ? "active" : ""}`} onClick={() => setNav("dca")}>
            <Award size={15} /> DCA Hands-On Labs
          </button>

          <button className={`rail-btn ${nav === "external" ? "active" : ""}`} onClick={() => setNav("external")}>
            <Server size={15} /> External Docker
          </button>

          <div className="rail-footer">
            <div className="rail-section-label">Support</div>
            <button className={`rail-btn ${nav === "help" ? "active" : ""}`} onClick={() => setNav("help")}>
              <HelpCircle size={15} /> Help &amp; Getting Started
            </button>
            <div className="rail-version">
              <div>Version {__APP_VERSION__}</div>
              <div>Docker Learn Workbench</div>
              <div className="rail-status">
                <span className={`status-dot ${dockerStatus?.running ? "ok" : "warn"}`} />
                {dockerStatus?.running ? "Docker Engine ready" : startingDocker ? "Docker Engine starting" : "Docker Engine offline"}
              </div>
              <div>
                Last check:{" "}
                {lastCheck
                  ? lastCheck.toLocaleString("en-US", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })
                  : "—"}
              </div>
            </div>
          </div>
        </aside>

        <main className="workspace">
          {dockerStatus && !dockerStatus.installed && (
            <div className="callout warn" style={{ alignItems: "center" }}>
              <Info size={16} style={{ flexShrink: 0 }} />
              <div style={{ flex: 1 }}>
                <strong>Design-Only Mode (Docker Desktop Not Installed):</strong> Local deployment is disabled. You can
                still build stacks, generate Compose and Kubernetes/OpenShift YAML, and click{" "}
                <strong>Export Portable Project</strong> to deploy to Azure, AWS, Red Hat (Podman/OpenShift), or any
                Linux host.
              </div>
              <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                <button
                  className="btn btn-primary btn-sm"
                  disabled={Boolean(busy)}
                  onClick={handleInstallDockerDesktop}
                >
                  <Download size={12} /> {isMac ? "Install Docker Desktop (Homebrew)" : "Install Docker Desktop (winget)"}
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => invoke("open_docker_download_page").catch((e) => notify("warn", String(e)))}
                >
                  Download Page
                </button>
              </div>
            </div>
          )}

          {remoteActive && nav !== "external" && (
            <div className="callout info">
              <Server size={16} style={{ flexShrink: 0, marginTop: 1 }} />
              <div style={{ flex: 1 }}>
                <strong>External Docker: {remoteLabel}.</strong>{" "}
                {nav === "dca" || nav === "mcp"
                  ? "This page still runs on this computer."
                  : "Deploy, stop and dashboard actions run on that server."}
              </div>
              <button className="btn btn-sm" disabled={Boolean(busy)} onClick={() => applyRemote({ ...remote!, active: false })}>
                Switch to this computer
              </button>
            </div>
          )}

          {banner && (
            <div className={`callout ${banner.kind}`}>
              <Info size={16} style={{ flexShrink: 0, marginTop: 1 }} />
              <div style={{ flex: 1 }}>{banner.text}</div>
            </div>
          )}

          {nav === "wizard" && (
            <ContainerWizard
              blueprint={blueprint}
              onChange={setBlueprint}
              drives={drives}
              dockerRunning={Boolean(dockerStatus?.running)}
              busy={busy}
              onDeploy={handleDeploy}
              onStop={handleStop}
              onSaveStack={handleSaveStack}
              onExportBundle={handleExportBundle}
              onExportPortable={handleExportPortable}
              onBrowseExportDir={async () => {
                const picked = await openDialog({ directory: true, title: "Select Offline Bundle Export Folder" });
                return typeof picked === "string" ? picked : null;
              }}
              notify={notify}
            />
          )}

          {nav === "engine" && (
            <div>
              <div className="page-header">
                <div>
                  <h1>Live Docker Engine</h1>
                  <p>Inspect running containers, view logs, start or stop containers, and review cached images.</p>
                </div>
                <button className="btn btn-sm" onClick={refreshAll} disabled={Boolean(busy)}>
                  <RefreshCw size={13} /> Refresh
                </button>
              </div>

              {!dockerStatus?.running && (
                <div className="callout warn">
                  <Info size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                  <div>
                    <strong>Docker Engine is offline:</strong> {dockerStatus?.error || (remoteActive ? "Open External Docker to test the connection." : "Start Docker Desktop first.")}
                  </div>
                </div>
              )}

              <div className="card">
                <div className="card-title">Containers ({containers.length})</div>
                {containers.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
                    No containers found. Use <strong>Container Wizard</strong> to deploy your first stack.
                  </div>
                ) : (
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Image</th>
                        <th>Status</th>
                        <th>Ports</th>
                        <th style={{ textAlign: "right" }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {containers.map((c) => (
                        <tr key={c.id}>
                          <td>
                            <strong>{c.names}</strong>
                          </td>
                          <td>
                            <code>{c.image}</code>
                          </td>
                          <td>
                            <span className={`badge ${c.state === "running" ? "badge-green" : "badge-gray"}`}>
                              {c.status}
                            </span>
                          </td>
                          <td style={{ fontSize: 11.5 }}>{c.ports || "—"}</td>
                          <td style={{ textAlign: "right" }}>
                            <div style={{ display: "inline-flex", gap: 4 }}>
                              {c.state !== "running" ? (
                                <button
                                  className="btn btn-primary btn-sm"
                                  disabled={Boolean(busy)}
                                  onClick={() => handleContainerAction(c.id, "start")}
                                >
                                  <Play size={12} />
                                </button>
                              ) : (
                                <button
                                  className="btn btn-sm"
                                  disabled={Boolean(busy)}
                                  onClick={() => handleContainerAction(c.id, "stop")}
                                >
                                  <Square size={12} />
                                </button>
                              )}
                              <button
                                className="btn btn-sm"
                                title="View recent logs"
                                disabled={Boolean(busy)}
                                onClick={() => handleContainerAction(c.id, "logs")}
                              >
                                <FileText size={12} />
                              </button>
                              <button
                                className="btn btn-danger btn-sm"
                                title="Remove container"
                                disabled={Boolean(busy)}
                                onClick={() => handleContainerAction(c.id, "rm")}
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="card">
                <div className="card-title">{remoteActive ? "Server Images" : "Local Images"} ({images.length})</div>
                {images.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>No local Docker images cached.</div>
                ) : (
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Repository</th>
                        <th>Tag</th>
                        <th>Size</th>
                        <th>Created</th>
                      </tr>
                    </thead>
                    <tbody>
                      {images.map((img, i) => (
                        <tr key={`${img.id}-${i}`}>
                          <td>
                            <code>{img.repository}</code>
                          </td>
                          <td>
                            <span className="badge badge-blue">{img.tag}</span>
                          </td>
                          <td>{img.size}</td>
                          <td>{img.createdSince}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {nav === "library" && (
            <div>
              <div className="page-header">
                <div>
                  <h1>Stack Library</h1>
                  <p>
                    Copy Built-In Canned Stacks into the wizard or manage your personal saved stacks in{" "}
                    <strong>My Stacks</strong>.
                  </p>
                </div>
              </div>

              <div className="card">
                <div className="card-title">
                  <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <Lock size={14} /> Built-In Canned Stacks (Read-Only)
                  </span>
                </div>
                {CANNED_STACKS.map((s) => (
                  <div
                    key={s.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 12,
                      padding: "10px 0",
                      borderBottom: "1px solid var(--border)",
                    }}
                  >
                    <div>
                      <strong>{s.name}</strong>{" "}
                      {s.dcaDomain && <span className="badge badge-blue">{s.dcaDomain}</span>}
                      <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>{s.description}</div>
                    </div>
                    <button className="btn btn-primary btn-sm" onClick={() => loadStackInWizard(s)}>
                      <Copy size={12} /> Open in Wizard
                    </button>
                  </div>
                ))}
              </div>

              <div className="card">
                <div className="card-title">
                  <span>My Stacks ({savedStacks.length}) — Editable &amp; Deletable</span>
                  <button className="btn btn-sm" onClick={refreshAll}>
                    <RefreshCw size={13} /> Refresh
                  </button>
                </div>
                {savedStacks.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
                    No personal stacks saved yet. Click <strong>Save to My Stacks</strong> in the Container Wizard.
                  </div>
                ) : (
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Stack Name</th>
                        <th>File</th>
                        <th>Services</th>
                        <th style={{ textAlign: "right" }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {savedStacks.map((st) => (
                        <tr key={st.fullPath}>
                          <td>
                            <strong>{st.name}</strong>
                          </td>
                          <td>
                            <code>{st.fileName}</code>
                          </td>
                          <td>{st.serviceCount}</td>
                          <td style={{ textAlign: "right" }}>
                            <div style={{ display: "inline-flex", gap: 6 }}>
                              <button
                                className="btn btn-primary btn-sm"
                                onClick={async () => {
                                  const raw = await invoke<string>("open_stack_manifest", { path: st.fullPath });
                                  loadStackInWizard(JSON.parse(raw));
                                }}
                              >
                                <FolderOpen size={12} /> Open
                              </button>
                              <button
                                className="btn btn-danger btn-sm"
                                onClick={async () => {
                                  await invoke("delete_stack_manifest", { id: st.id });
                                  await refreshAll();
                                  notify("info", `Deleted ${st.fileName}.`);
                                }}
                              >
                                <Trash2 size={12} /> Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {nav === "dca" && (
            <DcaLabs
              dockerRunning={Boolean(dockerStatus?.running)}
              busy={busy}
              setBusy={setBusy}
              openTerminal={() => setTerminalOpen(true)}
              refreshDocker={refreshAll}
              onLoadStack={loadStackInWizard}
              notify={notify}
            />
          )}
          {nav === "mcp" && (
            <McpToolkit
              busy={busy}
              setBusy={setBusy}
              openTerminal={() => setTerminalOpen(true)}
              onLoadStack={loadStackInWizard}
              notify={notify}
            />
          )}
          {nav === "external" && remote && (
            <ExternalDocker config={remote} busy={busy} onApply={applyRemote} />
          )}
          {nav === "help" && <HelpGuide />}
        </main>

        {/* Right Live Inspector */}
        <aside className="inspector">
          <h3>Active Stack</h3>
          <div className="kv-row">
            <span className="kv-label">Project</span>
            <span className="kv-val">{blueprint.projectName}</span>
          </div>
          <div className="kv-row">
            <span className="kv-label">Services</span>
            <span className="kv-val">{blueprint.services.length}</span>
          </div>
          <div className="kv-row">
            <span className="kv-label">Network</span>
            <span className="kv-val">{blueprint.networkMode}</span>
          </div>
          <div className="kv-row">
            <span className="kv-label">Storage</span>
            <span className="kv-val">{blueprint.storageMode}</span>
          </div>
          <div className="kv-row">
            <span className="kv-label">Hardening</span>
            <span className="kv-val">
              {[
                blueprint.hardenDropCaps && "cap_drop",
                blueprint.hardenNoNewPrivs && "no-new-privs",
                blueprint.hardenReadOnly && "read-only",
              ]
                .filter(Boolean)
                .join(", ") || "Standard"}
            </span>
          </div>

          <h3 style={{ marginTop: 18 }}>Docker Engine</h3>
          <div className="kv-row">
            <span className="kv-label">Status</span>
            <span className="kv-val">{dockerStatus?.running ? "Running" : startingDocker ? "Starting…" : "Offline"}</span>
          </div>
          <div className="kv-row">
            <span className="kv-label">Server</span>
            <span className="kv-val">{dockerStatus?.serverVersion || "—"}</span>
          </div>
          <div className="kv-row">
            <span className="kv-label">Swarm Mode</span>
            <span className="kv-val">{dockerStatus?.swarmState || "inactive"}</span>
          </div>
          <div className="kv-row">
            <span className="kv-label">Containers</span>
            <span className="kv-val">
              {dockerStatus ? `${dockerStatus.containersRunning} running / ${dockerStatus.containersTotal} total` : "—"}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-label">Cached Images</span>
            <span className="kv-val">{dockerStatus ? dockerStatus.imagesCount : "—"}</span>
          </div>
          {!remoteActive && dockerStatus?.installed && !dockerStatus.running && (
            <button className="btn btn-primary btn-sm" onClick={startDocker} disabled={startingDocker}>
              <Play size={12} /> {startingDocker ? "Starting Docker…" : "Start Docker Desktop"}
            </button>
          )}
          <label style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 10, fontSize: 12 }}>
            <input
              type="checkbox"
              checked={autoStartDocker}
              onChange={(e) => {
                setAutoStartDocker(e.target.checked);
                localStorage.setItem(AUTOSTART_KEY, String(e.target.checked));
              }}
            />
            Start Docker when this app opens
          </label>
        </aside>
      </div>

      {/* Bottom Live Terminal Drawer */}
      <div className="terminal-drawer">
        <div className="terminal-header" onClick={() => setTerminalOpen(!terminalOpen)}>
          <span style={{ display: "flex", alignItems: "center", gap: 7 }}>
            <Terminal size={13} /> Workbench Output {busy ? `— ${busy}` : `(${logs.length} lines)`}
          </span>
          <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <button
              className="btn btn-sm"
              style={{ background: "#334155", color: "#e2e8f0", borderColor: "#475569", padding: "2px 8px" }}
              onClick={(e) => {
                e.stopPropagation();
                setLogs([]);
              }}
            >
              Clear
            </button>
            {terminalOpen ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
          </span>
        </div>
        {terminalOpen && (
          <div className="terminal-body">
            {logs.length === 0 ? (
              <div style={{ color: "#64748b" }}>Ready. Docker CLI output streams here.</div>
            ) : (
              logs.map((l, i) => (
                <div key={i} className={`log-${l.stream}`}>
                  <span style={{ color: "#64748b", marginRight: 8 }}>[{l.ts}]</span>
                  {l.line}
                </div>
              ))
            )}
            <div ref={logEndRef} />
          </div>
        )}
      </div>
    </div>
  );
}

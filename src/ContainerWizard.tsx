import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  Cloud,
  Copy,
  FileCode2,
  FolderOpen,
  Play,
  Plus,
  Save,
  Shield,
  Square,
  Terminal,
  Trash2,
  Usb,
  Wand2,
} from "lucide-react";
import {
  CANNED_STACKS,
  generateComposeYaml,
  generateDeployReadme,
  generateDockerRunCommands,
  generateKubernetesYaml,
  generateSampleDockerfile,
} from "./composeGenerator";
import { DriveInfo, NetworkMode, RestartPolicy, StackBlueprint, StorageMode, WizardService } from "./types";

interface Props {
  blueprint: StackBlueprint;
  onChange: (next: StackBlueprint) => void;
  drives: DriveInfo[];
  dockerRunning: boolean;
  busy: string | null;
  onDeploy: (bp: StackBlueprint, yaml: string, dockerfile?: string) => Promise<void>;
  onStop: (projectName: string, removeVolumes: boolean) => Promise<void>;
  onSaveStack: (bp: StackBlueprint) => Promise<void>;
  onExportBundle: (bp: StackBlueprint, yaml: string, destDir: string) => Promise<void>;
  onExportPortable: (
    bp: StackBlueprint,
    yaml: string,
    k8sYaml: string,
    dockerfile: string | undefined,
    readme: string,
    destDir: string
  ) => Promise<void>;
  onBrowseExportDir: () => Promise<string | null>;
  notify: (kind: "info" | "success" | "warn", text: string) => void;
}

type PreviewTab = "compose" | "k8s" | "cli" | "dockerfile";

export default function ContainerWizard({
  blueprint,
  onChange,
  drives,
  dockerRunning,
  busy,
  onDeploy,
  onStop,
  onSaveStack,
  onExportBundle,
  onExportPortable,
  onBrowseExportDir,
  notify,
}: Props) {
  const [previewTab, setPreviewTab] = useState<PreviewTab>("compose");
  const [exportDest, setExportDest] = useState<string>("");

  const composeYaml = useMemo(() => generateComposeYaml(blueprint), [blueprint]);
  const k8sYaml = useMemo(() => generateKubernetesYaml(blueprint), [blueprint]);
  const deployReadme = useMemo(() => generateDeployReadme(blueprint), [blueprint]);
  const dockerRunCli = useMemo(() => generateDockerRunCommands(blueprint), [blueprint]);
  const dockerfileText = useMemo(() => generateSampleDockerfile(blueprint), [blueprint]);

  const selectPreset = (preset: StackBlueprint) => {
    const cloned: StackBlueprint = JSON.parse(JSON.stringify(preset));
    cloned.projectName = preset.id.replace(/^canned-/, "").replace(/[^a-z0-9_-]/g, "-");
    onChange(cloned);
    notify("info", `Loaded template: ${preset.name}.`);
  };

  const addCustomService = () => {
    const idx = blueprint.services.length + 1;
    const svc: WizardService = {
      id: `svc-${Date.now().toString(36)}`,
      name: `app${idx}`,
      image: "nginx:alpine",
      tier: "frontend",
      ports: [`${8080 + idx}:80`],
      env: [],
    };
    onChange({ ...blueprint, services: [...blueprint.services, svc] });
  };

  const updateService = (idx: number, patch: Partial<WizardService>) => {
    const next = blueprint.services.map((s, i) => (i === idx ? { ...s, ...patch } : s));
    onChange({ ...blueprint, services: next });
  };

  const removeService = (idx: number) => {
    if (blueprint.services.length <= 1) return;
    onChange({ ...blueprint, services: blueprint.services.filter((_, i) => i !== idx) });
  };

  const copyPreview = async () => {
    const text =
      previewTab === "compose"
        ? composeYaml
        : previewTab === "k8s"
        ? k8sYaml
        : previewTab === "cli"
        ? dockerRunCli
        : dockerfileText;
    await navigator.clipboard.writeText(text);
    notify("success", "Copied output to clipboard.");
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Container Wizard</h1>
          <p>
            Answer three simple steps to generate production-ready Docker Compose files, CLI commands, and offline USB
            lab bundles.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn btn-sm" disabled={Boolean(busy)} onClick={() => onSaveStack(blueprint)}>
            <Save size={13} /> Save to My Stacks
          </button>
          <button
            className="btn btn-primary btn-sm"
            disabled={Boolean(busy) || !dockerRunning}
            title={dockerRunning ? "Run docker compose up -d locally" : "Start Docker Desktop first"}
            onClick={() =>
              onDeploy(blueprint, composeYaml, blueprint.includeDockerfile ? dockerfileText : undefined)
            }
          >
            <Play size={13} /> Deploy Locally
          </button>
        </div>
      </div>

      {/* STEP 1: WHAT DO YOU NEED TO RUN? */}
      <div className="card">
        <div className="card-title">
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Wand2 size={14} /> Step 1 — What Do You Need to Run?
          </span>
          <button className="btn btn-sm" onClick={addCustomService}>
            <Plus size={13} /> Add Custom Container
          </button>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))",
            gap: 8,
            marginBottom: 14,
          }}
        >
          {CANNED_STACKS.map((preset) => {
            const active = blueprint.id === preset.id;
            return (
              <button
                key={preset.id}
                onClick={() => selectPreset(preset)}
                style={{
                  textAlign: "left",
                  padding: "10px 12px",
                  borderRadius: 6,
                  border: active ? "2px solid var(--accent)" : "1px solid var(--border-strong)",
                  background: active ? "var(--accent-soft)" : "var(--bg-subtle)",
                  color: "var(--text-primary)",
                  cursor: "pointer",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                  <strong style={{ fontSize: 12.5 }}>{preset.name}</strong>
                  {active && <CheckCircle2 size={14} color="var(--accent)" />}
                </div>
                <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 4 }}>{preset.category}</div>
                {preset.dcaDomain && (
                  <div style={{ marginTop: 5 }}>
                    <span className="badge badge-blue">{preset.dcaDomain}</span>
                  </div>
                )}
              </button>
            );
          })}
        </div>

        <div className="form-grid" style={{ marginBottom: 12 }}>
          <div className="field">
            <label>Stack Display Name</label>
            <input
              type="text"
              value={blueprint.name}
              onChange={(e) => onChange({ ...blueprint, name: e.target.value })}
            />
          </div>
          <div className="field">
            <label>Docker Project Name (lowercase, digits, hyphens)</label>
            <input
              type="text"
              value={blueprint.projectName}
              onChange={(e) =>
                onChange({
                  ...blueprint,
                  projectName: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ""),
                })
              }
            />
          </div>
        </div>

        <table className="data-table">
          <thead>
            <tr>
              <th>Service Name</th>
              <th>Docker Image</th>
              <th>Tier</th>
              <th>Published Ports (host:container)</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {blueprint.services.map((svc, idx) => (
              <tr key={svc.id}>
                <td>
                  <input
                    type="text"
                    value={svc.name}
                    onChange={(e) =>
                      updateService(idx, { name: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "") })
                    }
                  />
                </td>
                <td>
                  <input
                    type="text"
                    value={svc.image}
                    onChange={(e) => updateService(idx, { image: e.target.value })}
                  />
                </td>
                <td>
                  <select
                    value={svc.tier}
                    onChange={(e) => updateService(idx, { tier: e.target.value as "frontend" | "backend" })}
                  >
                    <option value="frontend">Frontend (External)</option>
                    <option value="backend">Backend (Internal)</option>
                  </select>
                </td>
                <td>
                  <input
                    type="text"
                    placeholder="8080:80, 8443:443"
                    value={svc.ports.join(", ")}
                    onChange={(e) =>
                      updateService(idx, {
                        ports: e.target.value
                          .split(",")
                          .map((p) => p.trim())
                          .filter(Boolean),
                      })
                    }
                  />
                </td>
                <td>
                  {blueprint.services.length > 1 && (
                    <button className="btn btn-danger btn-sm" onClick={() => removeService(idx)}>
                      <Trash2 size={12} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* STEP 2: NETWORK, STORAGE & SECURITY */}
      <div className="card">
        <div className="card-title">
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Shield size={14} /> Step 2 — Network, Storage &amp; Security (DCA Best Practices)
          </span>
        </div>

        <div className="form-grid-3" style={{ marginBottom: 12 }}>
          <div className="field">
            <label>Network Isolation</label>
            <select
              value={blueprint.networkMode}
              onChange={(e) => onChange({ ...blueprint, networkMode: e.target.value as NetworkMode })}
            >
              <option value="isolated-bridge">Isolated User Bridge (Recommended)</option>
              <option value="multi-tier">Multi-Tier (Frontend + Internal Backend)</option>
              <option value="host">Host Network (No Port Isolation)</option>
            </select>
          </div>
          <div className="field">
            <label>Data Persistence</label>
            <select
              value={blueprint.storageMode}
              onChange={(e) => onChange({ ...blueprint, storageMode: e.target.value as StorageMode })}
            >
              <option value="named-volume">Named Docker Volumes (Recommended)</option>
              <option value="bind-mount">Local Bind Mounts (./data/...)</option>
              <option value="ephemeral">Ephemeral (No Persistent Storage)</option>
            </select>
          </div>
          <div className="field">
            <label>Restart Policy</label>
            <select
              value={blueprint.restartPolicy}
              onChange={(e) => onChange({ ...blueprint, restartPolicy: e.target.value as RestartPolicy })}
            >
              <option value="unless-stopped">unless-stopped</option>
              <option value="always">always</option>
              <option value="on-failure">on-failure</option>
              <option value="no">no</option>
            </select>
          </div>
        </div>

        <div className="form-grid-3" style={{ marginBottom: 12 }}>
          <div className="field">
            <label>Bridge Subnet (Isolated Bridge)</label>
            <input
              type="text"
              value={blueprint.subnet}
              disabled={blueprint.networkMode !== "isolated-bridge"}
              onChange={(e) => onChange({ ...blueprint, subnet: e.target.value })}
            />
          </div>
          <div className="field">
            <label>Memory Limit per Container (MB)</label>
            <input
              type="number"
              min={64}
              max={16384}
              value={blueprint.memoryLimitMB}
              onChange={(e) => onChange({ ...blueprint, memoryLimitMB: Number(e.target.value) })}
            />
          </div>
          <div className="field">
            <label>CPU Limit per Container (cores)</label>
            <input
              type="text"
              value={blueprint.cpuLimit}
              onChange={(e) => onChange({ ...blueprint, cpuLimit: e.target.value })}
            />
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={blueprint.hardenDropCaps}
              onChange={(e) => onChange({ ...blueprint, hardenDropCaps: e.target.checked })}
            />
            Drop all Linux capabilities (<code>cap_drop: ALL</code>)
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={blueprint.hardenNoNewPrivs}
              onChange={(e) => onChange({ ...blueprint, hardenNoNewPrivs: e.target.checked })}
            />
            Block privilege escalation (<code>no-new-privileges:true</code>)
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={blueprint.hardenReadOnly}
              onChange={(e) => onChange({ ...blueprint, hardenReadOnly: e.target.checked })}
            />
            Read-only root filesystem (<code>read_only: true</code>)
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={blueprint.includeDockerfile}
              onChange={(e) => onChange({ ...blueprint, includeDockerfile: e.target.checked })}
            />
            Include multi-stage <code>Dockerfile</code> template
          </label>
        </div>
      </div>

      {/* STEP 3: PREVIEW, DEPLOY & OFFLINE USB EXPORT */}
      <div className="card">
        <div className="card-title">
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <FileCode2 size={14} /> Step 3 — Review Output, Deploy, or Export Offline USB Bundle
          </span>
          <div style={{ display: "flex", gap: 6 }}>
            <button className="btn btn-sm" onClick={copyPreview}>
              <Copy size={13} /> Copy
            </button>
            <button
              className="btn btn-sm"
              disabled={Boolean(busy) || !dockerRunning}
              onClick={() => onStop(blueprint.projectName, false)}
            >
              <Square size={13} /> Stop Stack
            </button>
            <button
              className="btn btn-primary btn-sm"
              disabled={Boolean(busy) || !dockerRunning}
              onClick={() =>
                onDeploy(blueprint, composeYaml, blueprint.includeDockerfile ? dockerfileText : undefined)
              }
            >
              <Play size={13} /> Deploy Locally
            </button>
          </div>
        </div>

        <div className="tabs" style={{ marginBottom: 10 }}>
          <button
            className={`tab-btn ${previewTab === "compose" ? "active" : ""}`}
            onClick={() => setPreviewTab("compose")}
          >
            <FileCode2 size={13} style={{ marginRight: 5 }} /> docker-compose.yml
          </button>
          <button
            className={`tab-btn ${previewTab === "k8s" ? "active" : ""}`}
            onClick={() => setPreviewTab("k8s")}
          >
            <Cloud size={13} style={{ marginRight: 5 }} /> k8s-manifest.yaml (Azure / AWS / OpenShift)
          </button>
          <button
            className={`tab-btn ${previewTab === "cli" ? "active" : ""}`}
            onClick={() => setPreviewTab("cli")}
          >
            <Terminal size={13} style={{ marginRight: 5 }} /> Equivalent docker run CLI
          </button>
          <button
            className={`tab-btn ${previewTab === "dockerfile" ? "active" : ""}`}
            onClick={() => setPreviewTab("dockerfile")}
          >
            <FileCode2 size={13} style={{ marginRight: 5 }} /> Multi-Stage Dockerfile
          </button>
        </div>

        <pre
          style={{
            margin: 0,
            padding: 12,
            borderRadius: 6,
            background: "#0f172a",
            color: "#e2e8f0",
            fontFamily: "Consolas, monospace",
            fontSize: 12,
            maxHeight: 280,
            overflow: "auto",
          }}
        >
          {previewTab === "compose"
            ? composeYaml
            : previewTab === "k8s"
            ? k8sYaml
            : previewTab === "cli"
            ? dockerRunCli
            : dockerfileText}
        </pre>

        <div style={{ borderTop: "1px solid var(--border)", marginTop: 14, paddingTop: 12 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
            Export Stack for Cloud (Azure / AWS / Red Hat) or Offline USB Delivery
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <select
              value={exportDest}
              onChange={(e) => setExportDest(e.target.value)}
              style={{
                flex: 1,
                minWidth: 240,
                padding: "6px 8px",
                borderRadius: 5,
                border: "1px solid var(--border-strong)",
                background: "var(--input-bg)",
                color: "var(--text-primary)",
              }}
            >
              <option value="">Default Exports Folder (%LOCALAPPDATA%\DockerLearnWorkbench\exports\)</option>
              {drives.map((d) => (
                <option key={d.driveRoot} value={d.driveRoot}>
                  {d.driveRoot} — {d.label || d.driveType} ({d.freeGb} GB free)
                </option>
              ))}
              {exportDest && !drives.some((d) => d.driveRoot === exportDest) && (
                <option value={exportDest}>{exportDest}</option>
              )}
            </select>
            <button
              className="btn btn-sm"
              onClick={async () => {
                const picked = await onBrowseExportDir();
                if (picked) setExportDest(picked);
              }}
            >
              <FolderOpen size={13} /> Browse...
            </button>
            <button
              className="btn btn-primary btn-sm"
              disabled={Boolean(busy)}
              title="Exports docker-compose.yml, k8s-manifest.yaml, Dockerfile, and DEPLOY-README.md — no Docker Desktop required"
              onClick={() =>
                onExportPortable(
                  blueprint,
                  composeYaml,
                  k8sYaml,
                  blueprint.includeDockerfile ? dockerfileText : undefined,
                  deployReadme,
                  exportDest
                )
              }
            >
              <Cloud size={13} /> Export Portable Project (No Docker Needed)
            </button>
            <button
              className="btn btn-sm"
              disabled={Boolean(busy) || !dockerRunning}
              title={
                dockerRunning
                  ? "Pulls and saves offline image tarballs + Start-DockerLab.command (macOS) & Start-DockerLab.cmd (Windows)"
                  : "Requires Docker Engine running locally to pull and save images"
              }
              onClick={() => onExportBundle(blueprint, composeYaml, exportDest)}
            >
              <Usb size={13} /> Export Offline USB Bundle (with Images)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

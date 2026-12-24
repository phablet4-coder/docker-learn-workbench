import React, { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ArrowRight, CheckCircle2, Copy, Info, Plug, RefreshCw, Shield } from "lucide-react";
import { CANNED_STACKS } from "./composeGenerator";
import { StackBlueprint } from "./types";

interface McpStatus {
  available: boolean;
  version: string;
  enabledServers: string[];
  note: string;
}

interface CatalogServer {
  name: string;
  image: string;
  summary: string;
  dcaTieIn: string;
}

const CURATED_MCP_SERVERS: CatalogServer[] = [
  {
    name: "fetch",
    image: "mcp/fetch:latest",
    summary: "Fetch web pages and convert HTML to clean Markdown for AI clients.",
    dcaTieIn: "Domain 4: Outbound bridge isolation",
  },
  {
    name: "time",
    image: "mcp/time:latest",
    summary: "Provide accurate UTC and timezone conversions inside a read-only container.",
    dcaTieIn: "Domain 5: Zero-privilege container",
  },
  {
    name: "github-official",
    image: "mcp/github-mcp-server:latest",
    summary: "Read repositories, issues, and pull requests using Docker MCP secret storage.",
    dcaTieIn: "Domain 5: Secrets outside plain text",
  },
  {
    name: "postgres",
    image: "mcp/postgres:latest",
    summary: "Run read-only schema and SQL queries against PostgreSQL databases.",
    dcaTieIn: "Domain 6: Database network & volumes",
  },
  {
    name: "playwright",
    image: "mcp/playwright:latest",
    summary: "Automate headless browser checks inside an isolated container sandbox.",
    dcaTieIn: "Domain 3: Cgroup CPU/RAM caps",
  },
  {
    name: "memory",
    image: "mcp/memory:latest",
    summary: "Maintain a local knowledge graph stored in a persistent Docker volume.",
    dcaTieIn: "Domain 6: Named volume persistence",
  },
];

const CLIENT_CONFIG_JSON = `{
  "mcpServers": {
    "docker-mcp-gateway": {
      "command": "docker",
      "args": ["mcp", "gateway", "run"]
    }
  }
}`;

interface Props {
  busy: string | null;
  setBusy: (v: string | null) => void;
  openTerminal: () => void;
  onLoadStack: (stack: StackBlueprint) => void;
  notify: (kind: "info" | "success" | "warn", text: string) => void;
}

export default function McpToolkit({ busy, setBusy, openTerminal, onLoadStack, notify }: Props) {
  const [status, setStatus] = useState<McpStatus | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await invoke<McpStatus>("check_mcp_status");
      setStatus(res);
    } catch (e) {
      notify("warn", `Could not inspect Docker MCP Toolkit: ${String(e)}`);
    }
  }, [notify]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const toggleServer = async (serverName: string, enable: boolean) => {
    setBusy(`${enable ? "Enabling" : "Disabling"} MCP server '${serverName}'...`);
    openTerminal();
    try {
      const msg = await invoke<string>("toggle_mcp_server", { serverName, enable });
      notify("success", msg);
      await refresh();
    } catch (e) {
      notify("warn", String(e));
    } finally {
      setBusy(null);
    }
  };

  const copyConfig = async () => {
    await navigator.clipboard.writeText(CLIENT_CONFIG_JSON);
    notify("success", "Copied Docker MCP Gateway client configuration to clipboard.");
  };

  const mcpStack = CANNED_STACKS.find((s) => s.id === "canned-mcp-gateway");

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Docker MCP Gateway &amp; Catalog</h1>
          <p>
            Run verified, signed MCP servers from Docker Hub inside isolated containers and connect AI clients through
            one local gateway.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          {mcpStack && (
            <button className="btn btn-sm" onClick={() => onLoadStack(mcpStack)}>
              Open MCP Stack in Wizard <ArrowRight size={12} />
            </button>
          )}
          <button className="btn btn-sm" onClick={refresh} disabled={Boolean(busy)}>
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
      </div>

      {/* Status Callout */}
      <div className={`callout ${status?.available ? "success" : "warn"}`}>
        <Info size={16} style={{ flexShrink: 0, marginTop: 1 }} />
        <div>
          <strong>
            {status?.available
              ? `Docker MCP Toolkit Ready (${status.version || "CLI detected"})`
              : "Docker MCP Toolkit Not Detected"}
          </strong>{" "}
          — {status?.note || "Checking docker mcp plugin..."}
        </div>
      </div>

      {/* Curated Docker MCP Catalog */}
      <div className="card">
        <div className="card-title">
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Plug size={14} /> Official Docker MCP Catalog (mcp/ Signed Images)
          </span>
          <span className="badge badge-blue">
            {status?.enabledServers.length ?? 0} Enabled
          </span>
        </div>

        <table className="data-table">
          <thead>
            <tr>
              <th>Server</th>
              <th>Container Image</th>
              <th>Description &amp; DCA Tie-In</th>
              <th style={{ textAlign: "right" }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {CURATED_MCP_SERVERS.map((srv) => {
              const enabled = status?.enabledServers.some(
                (e) => e.toLowerCase() === srv.name.toLowerCase()
              );
              return (
                <tr key={srv.name}>
                  <td>
                    <strong>{srv.name}</strong>
                    {enabled && (
                      <div style={{ marginTop: 3 }}>
                        <span className="badge badge-green">
                          <CheckCircle2 size={10} style={{ marginRight: 3 }} /> Enabled
                        </span>
                      </div>
                    )}
                  </td>
                  <td>
                    <code>{srv.image}</code>
                  </td>
                  <td style={{ fontSize: 12.5 }}>
                    <div>{srv.summary}</div>
                    <div style={{ color: "var(--text-muted)", fontSize: 11.5, marginTop: 2 }}>{srv.dcaTieIn}</div>
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <button
                      className={`btn btn-sm ${enabled ? "" : "btn-primary"}`}
                      disabled={Boolean(busy) || !status?.available}
                      onClick={() => toggleServer(srv.name, !enabled)}
                    >
                      {enabled ? "Disable" : "Enable"}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Unified AI Client Configuration */}
      <div className="card">
        <div className="card-title">
          <span>Connect AI Clients (Antigravity, VS Code, Cursor, Claude)</span>
          <button className="btn btn-primary btn-sm" onClick={copyConfig}>
            <Copy size={12} /> Copy JSON Config
          </button>
        </div>
        <p style={{ marginTop: 0, fontSize: 12.5, color: "var(--text-secondary)" }}>
          Paste this block into your AI client MCP configuration file. The gateway starts enabled containers on demand
          and stops them when finished.
        </p>
        <pre
          style={{
            margin: 0,
            padding: 12,
            borderRadius: 6,
            background: "#0f172a",
            color: "#e2e8f0",
            fontFamily: "Consolas, monospace",
            fontSize: 12,
          }}
        >
          {CLIENT_CONFIG_JSON}
        </pre>
      </div>

      {/* DCA Security Tie-In */}
      <div className="card">
        <div className="card-title">
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Shield size={14} /> How Docker MCP Applies DCA Exam Concepts
          </span>
        </div>
        <ul style={{ paddingLeft: 20, margin: 0, lineHeight: 1.75, fontSize: 13 }}>
          <li>
            <strong>Domain 2 (Image Management &amp; Registry):</strong> Official <code>mcp/</code> images include
            Software Bills of Materials (SBOMs) and digital signatures for supply-chain verification.
          </li>
          <li>
            <strong>Domain 4 (Networking):</strong> Containers run on isolated bridge networks instead of exposing
            host ports directly.
          </li>
          <li>
            <strong>Domain 5 (Security):</strong> Docker MCP Toolkit stores API tokens outside plain-text{" "}
            <code>.env</code> files and enforces least-privilege CPU, memory, and capability limits.
          </li>
        </ul>
      </div>
    </div>
  );
}

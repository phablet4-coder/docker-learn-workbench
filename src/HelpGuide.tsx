import React, { useState } from "react";
import { AlertTriangle, BookOpen, Info, Usb, Wand2 } from "lucide-react";

type HelpTab = "quickstart" | "wizard" | "usb" | "troubleshooting";

export default function HelpGuide() {
  const [tab, setTab] = useState<HelpTab>("quickstart");

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Help &amp; Getting Started</h1>
          <p>
            Follow these procedures to build container stacks, deploy locally, export offline USB bundles, and prepare
            for the Docker Certified Associate (DCA) exam.
          </p>
        </div>
      </div>

      <div className="callout info">
        <Info size={16} style={{ flexShrink: 0, marginTop: 1 }} />
        <div>
          This project is not affiliated with Docker, Inc. or Mirantis, Inc. The labs and study
          notes do not come from the exam.
        </div>
      </div>

      <div className="tabs">
        <button className={`tab-btn ${tab === "quickstart" ? "active" : ""}`} onClick={() => setTab("quickstart")}>
          <BookOpen size={13} style={{ marginRight: 5 }} /> Getting Started
        </button>
        <button className={`tab-btn ${tab === "wizard" ? "active" : ""}`} onClick={() => setTab("wizard")}>
          <Wand2 size={13} style={{ marginRight: 5 }} /> Using the Container Wizard
        </button>
        <button className={`tab-btn ${tab === "usb" ? "active" : ""}`} onClick={() => setTab("usb")}>
          <Usb size={13} style={{ marginRight: 5 }} /> Offline USB Delivery
        </button>
        <button
          className={`tab-btn ${tab === "troubleshooting" ? "active" : ""}`}
          onClick={() => setTab("troubleshooting")}
        >
          <AlertTriangle size={13} style={{ marginRight: 5 }} /> Troubleshooting
        </button>
      </div>

      {tab === "quickstart" && (
        <>
          <div className="callout info">
            <Info size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <div>
              <strong>NOTE — Docker Engine Required:</strong> Install and start Docker Desktop (or Docker Engine) before
              you deploy stacks locally or export offline image bundles.
            </div>
          </div>

          <div className="card">
            <div className="card-title">Quick Start Procedure</div>
            <ol style={{ paddingLeft: 20, margin: 0, lineHeight: 1.8 }}>
              <li>Start Docker Desktop on your Mac or Windows computer.</li>
              <li>Verify that the bottom-left status dot shows <strong>Docker Engine ready</strong>.</li>
              <li>Click <strong>Container Wizard</strong> in the left navigation rail.</li>
              <li>Select a preset workload card or click <strong>Add Custom Container</strong>.</li>
              <li>Choose your network, storage, and security options in Step 2.</li>
              <li>Review the generated <code>docker-compose.yml</code> and <code>docker run</code> commands in Step 3.</li>
              <li>Click <strong>Deploy Locally</strong> to start the stack, or click <strong>Export Offline Bundle</strong> to copy it to a USB drive.</li>
            </ol>
          </div>
        </>
      )}

      {tab === "wizard" && (
        <div className="card">
          <div className="card-title">Understanding Wizard Options</div>
          <ul style={{ paddingLeft: 20, margin: 0, lineHeight: 1.8 }}>
            <li>
              <strong>Isolated User Bridge:</strong> Creates a private bridge network with automatic container DNS
              resolution. Containers can reach each other by service name.
            </li>
            <li>
              <strong>Multi-Tier Network:</strong> Places frontend containers on <code>frontend_net</code> and database
              containers on an internal <code>backend_net</code> with no direct internet route.
            </li>
            <li>
              <strong>Named Docker Volumes:</strong> Stores database and application data safely outside the container
              writable layer so data survives container restarts and upgrades.
            </li>
            <li>
              <strong>Security Hardening:</strong> Drops Linux kernel capabilities (<code>cap_drop: ALL</code>), blocks
              privilege escalation (<code>no-new-privileges:true</code>), and sets CPU and memory limits.
            </li>
          </ul>
        </div>
      )}

      {tab === "usb" && (
        <div className="card">
          <div className="card-title">Deploy an Offline USB Bundle on a Target Computer</div>
          <ol style={{ paddingLeft: 20, margin: 0, lineHeight: 1.8 }}>
            <li>In <strong>Container Wizard</strong>, select your USB drive under Step 3 and click <strong>Export Offline Bundle</strong>.</li>
            <li>Wait until <code>docker pull</code> and <code>docker save</code> complete in the Workbench Output terminal.</li>
            <li>Connect the USB drive to the target Mac or Windows computer (Docker Desktop must be running).</li>
            <li>Open the exported stack folder on the USB drive.</li>
            <li>
              On macOS, double-click <code>Start-DockerLab.command</code> (or run <code>./start-docker-lab.sh</code>).
              On Windows, double-click <code>Start-DockerLab.cmd</code>. The script loads{" "}
              <code>images/bundle.tar</code> offline and runs <code>docker compose up -d</code>.
            </li>
          </ol>
        </div>
      )}

      {tab === "troubleshooting" && (
        <div className="card">
          <div className="card-title">Common Issues and Fixes</div>
          <table className="data-table">
            <thead>
              <tr>
                <th style={{ width: "36%" }}>Symptom</th>
                <th>Corrective Action</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>Docker Engine shows Offline</strong></td>
                <td>The app starts Docker Desktop when it opens (turn this off in the right panel). If it is still offline, click <strong>Start Docker Desktop</strong> and wait for the engine to initialize.</td>
              </tr>
              <tr>
                <td><strong>Port already allocated error</strong></td>
                <td>Change the host port in Step 1 (for example, change <code>8080:80</code> to <code>8090:80</code>) and click <strong>Deploy Locally</strong>.</td>
              </tr>
              <tr>
                <td><strong>Read-only container exits on startup</strong></td>
                <td>Some legacy images write to custom paths at startup. Uncheck <strong>Read-only root filesystem</strong> and redeploy.</td>
              </tr>
              <tr>
                <td><strong>Saved stacks location</strong></td>
                <td>Personal stacks are stored in <code>%LOCALAPPDATA%\DockerLearnWorkbench\library\</code>.</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

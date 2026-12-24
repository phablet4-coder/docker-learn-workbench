import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  ArrowRight,
  Award,
  CheckCircle2,
  Copy,
  Play,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import { CANNED_STACKS } from "./composeGenerator";
import { DCA_LABS, DcaLab, LabVerifyResult } from "./dcaLabCatalog";
import { StackBlueprint } from "./types";

const PROGRESS_KEY = "dockerwb.dcaLabProgress.v1";

interface Props {
  dockerRunning: boolean;
  busy: string | null;
  setBusy: (v: string | null) => void;
  openTerminal: () => void;
  refreshDocker: () => Promise<void>;
  onLoadStack: (stack: StackBlueprint) => void;
  notify: (kind: "info" | "success" | "warn", text: string) => void;
}

export default function DcaLabs({
  dockerRunning,
  busy,
  setBusy,
  openTerminal,
  refreshDocker,
  onLoadStack,
  notify,
}: Props) {
  const [selectedId, setSelectedId] = useState<string>(DCA_LABS[0].id);
  const [completed, setCompleted] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem(PROGRESS_KEY);
      if (raw) return JSON.parse(raw);
    } catch {}
    return {};
  });
  const [results, setResults] = useState<Record<string, LabVerifyResult>>({});

  useEffect(() => {
    try {
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(completed));
    } catch {}
  }, [completed]);

  const activeLab: DcaLab = DCA_LABS.find((l) => l.id === selectedId) ?? DCA_LABS[0];
  const activeResult = results[activeLab.id];
  const completedCount = DCA_LABS.filter((l) => completed[l.id]).length;
  const linkedStack = CANNED_STACKS.find((s) => s.id === activeLab.stackId);

  const handleRunStep = async (actionId: string, label: string) => {
    setBusy(`Running: ${label}...`);
    openTerminal();
    try {
      const msg = await invoke<string>("run_lab_step", { actionId });
      notify("info", msg);
      await refreshDocker();
    } catch (e) {
      notify("warn", String(e));
    } finally {
      setBusy(null);
    }
  };

  const handleVerify = async (labId: string) => {
    setBusy("Verifying lab checks against Docker Engine...");
    try {
      const res = await invoke<LabVerifyResult>("verify_dca_lab", { labId });
      setResults((prev) => ({ ...prev, [labId]: res }));
      if (res.passed) {
        setCompleted((prev) => ({ ...prev, [labId]: true }));
        notify("success", `All checks passed for ${activeLab.domainLabel}. Lab marked complete.`);
      } else {
        notify("warn", "Some lab checks did not pass yet. Review the results below.");
      }
      await refreshDocker();
    } catch (e) {
      notify("warn", String(e));
    } finally {
      setBusy(null);
    }
  };

  const handleCopy = async (cmd: string) => {
    await navigator.clipboard.writeText(cmd);
    notify("success", "Copied command to clipboard.");
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>DCA v1.5 Hands-On Learning Labs</h1>
          <p>
            Practice all six Docker Certified Associate (DCA) exam domains against your live Docker Engine with
            automatic pass/fail verification.
          </p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className={`badge ${completedCount === DCA_LABS.length ? "badge-green" : "badge-blue"}`}>
            <Award size={12} style={{ marginRight: 4 }} />
            {completedCount} / {DCA_LABS.length} Labs Completed
          </span>
        </div>
      </div>

      {/* Domain Selector Grid */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
          gap: 8,
          marginBottom: 14,
        }}
      >
        {DCA_LABS.map((lab) => {
          const isSelected = lab.id === activeLab.id;
          const isDone = Boolean(completed[lab.id]);
          return (
            <button
              key={lab.id}
              onClick={() => setSelectedId(lab.id)}
              style={{
                textAlign: "left",
                padding: "10px 12px",
                borderRadius: 6,
                border: isSelected ? "2px solid var(--accent)" : "1px solid var(--border-strong)",
                background: isSelected ? "var(--accent-soft)" : "var(--bg-subtle)",
                color: "var(--text-primary)",
                cursor: "pointer",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                <strong style={{ fontSize: 12 }}>{lab.domainLabel}</strong>
                {isDone && <CheckCircle2 size={14} color="#15803d" />}
              </div>
              <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 4 }}>{lab.weight}</div>
            </button>
          );
        })}
      </div>

      {/* Active Lab Card */}
      <div className="card">
        <div className="card-title">
          <span style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {activeLab.title}
            <span className="badge badge-blue">{activeLab.weight}</span>
            {completed[activeLab.id] && <span className="badge badge-green">Completed</span>}
          </span>
          <div style={{ display: "flex", gap: 6 }}>
            {linkedStack && (
              <button className="btn btn-sm" onClick={() => onLoadStack(linkedStack)}>
                Open Related Stack <ArrowRight size={12} />
              </button>
            )}
            <button
              className="btn btn-sm"
              disabled={Boolean(busy) || !dockerRunning}
              onClick={() => handleRunStep(activeLab.cleanupActionId, `Clean up ${activeLab.domainLabel}`)}
            >
              <Trash2 size={12} /> Clean Up Lab
            </button>
            <button
              className="btn btn-primary btn-sm"
              disabled={Boolean(busy) || !dockerRunning}
              onClick={() => handleVerify(activeLab.id)}
            >
              <ShieldCheck size={13} /> Verify Lab
            </button>
          </div>
        </div>

        <p style={{ marginTop: 0, fontSize: 13, color: "var(--text-secondary)" }}>{activeLab.summary}</p>

        {/* Steps */}
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 12 }}>
          {activeLab.steps.map((step, idx) => (
            <div
              key={step.actionId}
              style={{
                border: "1px solid var(--border)",
                borderRadius: 6,
                padding: "10px 12px",
                background: "var(--bg-subtle)",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <strong style={{ fontSize: 13 }}>
                  Step {idx + 1}: {step.title}
                </strong>
                <div style={{ display: "flex", gap: 6 }}>
                  <button className="btn btn-sm" onClick={() => handleCopy(step.command)}>
                    <Copy size={12} /> Copy
                  </button>
                  <button
                    className="btn btn-primary btn-sm"
                    disabled={Boolean(busy) || !dockerRunning}
                    onClick={() => handleRunStep(step.actionId, step.title)}
                  >
                    <Play size={12} /> Run Step
                  </button>
                </div>
              </div>
              <div style={{ fontSize: 12.5, color: "var(--text-secondary)", margin: "6px 0" }}>
                {step.instruction}
              </div>
              <pre
                style={{
                  margin: 0,
                  padding: "7px 10px",
                  borderRadius: 5,
                  background: "#0f172a",
                  color: "#e2e8f0",
                  fontFamily: "Consolas, monospace",
                  fontSize: 11.5,
                  overflowX: "auto",
                }}
              >
                {step.command}
              </pre>
            </div>
          ))}
        </div>
      </div>

      {/* Live Verification Results */}
      {activeResult && (
        <div className="card">
          <div className="card-title">
            <span>Verification Results</span>
            <span className={`badge ${activeResult.passed ? "badge-green" : "badge-warn"}`}>
              {activeResult.passed ? "PASSED" : "IN PROGRESS"}
            </span>
          </div>
          {activeResult.checks.map((chk, idx) => (
            <div
              key={idx}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                padding: "7px 0",
                borderBottom: idx < activeResult.checks.length - 1 ? "1px solid var(--border)" : "none",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                {chk.passed ? (
                  <CheckCircle2 size={15} color="#15803d" style={{ flexShrink: 0 }} />
                ) : (
                  <XCircle size={15} color="#b91c1c" style={{ flexShrink: 0 }} />
                )}
                <span style={{ fontSize: 13 }}>{chk.label}</span>
              </div>
              <code style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{chk.detail}</code>
            </div>
          ))}
        </div>
      )}

      {/* DCA Exam Tips */}
      <div className="card">
        <div className="card-title">DCA Exam Key Points — {activeLab.domainLabel}</div>
        <ul style={{ paddingLeft: 20, margin: 0, lineHeight: 1.75, fontSize: 13 }}>
          {activeLab.examTips.map((tip, i) => (
            <li key={i}>{tip}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

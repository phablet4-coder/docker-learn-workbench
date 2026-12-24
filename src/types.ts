export interface RemoteHost {
  user: string;
  host: string;
  port: number;
}

export interface RemoteConfig {
  host: RemoteHost | null;
  active: boolean;
}

export interface TestResult {
  passed: boolean;
  detail: string;
  hint: string;
}

export interface HostKey {
  keyLine: string;
  fingerprint: string;
  state: "trusted" | "new" | "changed";
}

export interface DockerStatus {
  installed: boolean;
  running: boolean;
  clientVersion: string;
  serverVersion: string;
  osType: string;
  swarmState: string;
  containersRunning: number;
  containersTotal: number;
  imagesCount: number;
  error: string;
}

export interface ContainerInfo {
  id: string;
  names: string;
  image: string;
  state: string;
  status: string;
  ports: string;
}

export interface ImageInfo {
  id: string;
  repository: string;
  tag: string;
  size: string;
  createdSince: string;
}

export interface SavedStackInfo {
  id: string;
  name: string;
  fileName: string;
  fullPath: string;
  serviceCount: number;
  modifiedEpoch: number;
}

export interface DriveInfo {
  driveRoot: string;
  label: string;
  driveType: string;
  freeGb: number;
  totalGb: number;
}

export interface LogEntry {
  ts: string;
  stream: string;
  line: string;
}

export type NetworkMode = "isolated-bridge" | "multi-tier" | "host";
export type StorageMode = "named-volume" | "bind-mount" | "ephemeral";
export type RestartPolicy = "unless-stopped" | "always" | "on-failure" | "no";

export interface WizardService {
  id: string;
  name: string;
  image: string;
  tier: "frontend" | "backend";
  ports: string[];
  env: { key: string; value: string }[];
  volumeMount?: string;
  volumeName?: string;
  command?: string;
}

export interface StackBlueprint {
  id: string;
  name: string;
  projectName: string;
  category: string;
  description: string;
  dcaDomain?: string;
  networkMode: NetworkMode;
  subnet: string;
  storageMode: StorageMode;
  restartPolicy: RestartPolicy;
  hardenReadOnly: boolean;
  hardenDropCaps: boolean;
  hardenNoNewPrivs: boolean;
  memoryLimitMB: number;
  cpuLimit: string;
  includeDockerfile: boolean;
  services: WizardService[];
}

export type ColorMode = "light" | "dark" | "high-contrast";
export type UiDensity = "comfortable" | "compact";
export type FontScale = "small" | "default" | "large";

export interface ThemeSettings {
  mode: ColorMode;
  accent: string;
  density: UiDensity;
  fontScale: FontScale;
}

export const DEFAULT_THEME: ThemeSettings = {
  mode: "light",
  accent: "#0078d4",
  density: "comfortable",
  fontScale: "default",
};

export const ACCENT_PRESETS: { name: string; color: string }[] = [
  { name: "Docker Blue", color: "#0078d4" },
  { name: "Learn Teal", color: "#0f766e" },
  { name: "Emerald", color: "#15803d" },
  { name: "Indigo", color: "#4f46e5" },
  { name: "Violet", color: "#7c3aed" },
  { name: "Amber", color: "#b45309" },
];

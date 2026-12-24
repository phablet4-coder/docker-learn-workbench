import { StackBlueprint } from "./types";

export const CANNED_STACKS: StackBlueprint[] = [
  {
    id: "canned-nginx-web",
    name: "Nginx Web Server & Reverse Proxy",
    projectName: "nginx-web",
    category: "Web & Proxy",
    description: "Lightweight Alpine Nginx server on port 8080 with isolated bridge networking and optional read-only hardening.",
    dcaDomain: "Domain 4: Networking (15%)",
    networkMode: "isolated-bridge",
    subnet: "172.20.10.0/24",
    storageMode: "named-volume",
    restartPolicy: "unless-stopped",
    hardenReadOnly: false,
    hardenDropCaps: true,
    hardenNoNewPrivs: true,
    memoryLimitMB: 256,
    cpuLimit: "0.5",
    includeDockerfile: true,
    services: [
      {
        id: "svc-web",
        name: "web",
        image: "nginx:alpine",
        tier: "frontend",
        ports: ["127.0.0.1:8080:80"],
        env: [],
        volumeName: "web_html",
        volumeMount: "/usr/share/nginx/html",
      },
    ],
  },
  {
    id: "canned-postgres-pgadmin",
    name: "PostgreSQL 16 + pgAdmin Web UI",
    projectName: "postgres-pgadmin",
    category: "Database",
    description: "Persistent PostgreSQL 16 database paired with pgAdmin 4 web administration on port 5050.",
    dcaDomain: "Domain 6: Storage and Volumes (10%)",
    networkMode: "multi-tier",
    subnet: "172.20.20.0/24",
    storageMode: "named-volume",
    restartPolicy: "unless-stopped",
    hardenReadOnly: false,
    hardenDropCaps: false,
    hardenNoNewPrivs: true,
    memoryLimitMB: 1024,
    cpuLimit: "1.0",
    includeDockerfile: false,
    services: [
      {
        id: "svc-pg",
        name: "postgres",
        image: "postgres:16-alpine",
        tier: "backend",
        ports: ["127.0.0.1:5432:5432"],
        env: [
          { key: "POSTGRES_USER", value: "labadmin" },
          { key: "POSTGRES_PASSWORD", value: "ChangePg!2026" },
          { key: "POSTGRES_DB", value: "appdb" },
        ],
        volumeName: "pg_data",
        volumeMount: "/var/lib/postgresql/data",
      },
      {
        id: "svc-pgadmin",
        name: "pgadmin",
        image: "dpage/pgadmin4:latest",
        tier: "frontend",
        ports: ["127.0.0.1:5050:80"],
        env: [
          { key: "PGADMIN_DEFAULT_EMAIL", value: "admin@lab.local" },
          { key: "PGADMIN_DEFAULT_PASSWORD", value: "ChangeAdmin!2026" },
        ],
        volumeName: "pgadmin_data",
        volumeMount: "/var/lib/pgadmin",
      },
    ],
  },
  {
    id: "canned-fullstack",
    name: "Full-Stack Lab (Nginx + Redis + PostgreSQL)",
    projectName: "fullstack-lab",
    category: "Full-Stack",
    description: "Two-tier network lab: frontend Nginx proxy talks to Redis cache and PostgreSQL on an internal backend network.",
    dcaDomain: "Domain 1: Orchestration (25%)",
    networkMode: "multi-tier",
    subnet: "172.20.30.0/24",
    storageMode: "named-volume",
    restartPolicy: "unless-stopped",
    hardenReadOnly: false,
    hardenDropCaps: true,
    hardenNoNewPrivs: true,
    memoryLimitMB: 512,
    cpuLimit: "1.0",
    includeDockerfile: true,
    services: [
      {
        id: "svc-fe",
        name: "frontend",
        image: "nginx:alpine",
        tier: "frontend",
        ports: ["127.0.0.1:8080:80"],
        env: [],
        volumeName: "fe_static",
        volumeMount: "/usr/share/nginx/html",
      },
      {
        id: "svc-redis",
        name: "cache",
        image: "redis:7-alpine",
        tier: "backend",
        ports: [],
        env: [],
        volumeName: "redis_data",
        volumeMount: "/data",
      },
      {
        id: "svc-db",
        name: "database",
        image: "postgres:16-alpine",
        tier: "backend",
        ports: [],
        env: [
          { key: "POSTGRES_USER", value: "appuser" },
          { key: "POSTGRES_PASSWORD", value: "ChangeApp!2026" },
          { key: "POSTGRES_DB", value: "stackdb" },
        ],
        volumeName: "stack_pgdata",
        volumeMount: "/var/lib/postgresql/data",
      },
    ],
  },
  {
    id: "canned-private-registry",
    name: "Local Private Docker Registry + Web UI",
    projectName: "private-registry",
    category: "Registry & CI",
    description: "Private OCI Registry v2 on port 5000 with a browser UI on port 8081. Ideal for practicing DCA tag, push, and pull labs.",
    dcaDomain: "Domain 2: Image Creation, Management & Registry (20%)",
    networkMode: "isolated-bridge",
    subnet: "172.20.40.0/24",
    storageMode: "named-volume",
    restartPolicy: "unless-stopped",
    hardenReadOnly: false,
    hardenDropCaps: true,
    hardenNoNewPrivs: true,
    memoryLimitMB: 512,
    cpuLimit: "1.0",
    includeDockerfile: false,
    services: [
      {
        id: "svc-reg",
        name: "registry",
        image: "registry:2",
        tier: "backend",
        ports: ["127.0.0.1:5000:5000"],
        env: [{ key: "REGISTRY_STORAGE_DELETE_ENABLED", value: "true" }],
        volumeName: "registry_data",
        volumeMount: "/var/lib/registry",
      },
      {
        id: "svc-regui",
        name: "registry-ui",
        image: "joxit/docker-registry-ui:main",
        tier: "frontend",
        ports: ["127.0.0.1:8081:80"],
        env: [
          { key: "SINGLE_REGISTRY", value: "true" },
          { key: "REGISTRY_TITLE", value: "Local Lab Registry" },
          { key: "NGINX_PROXY_PASS_URL", value: "http://registry:5000" },
          { key: "DELETE_IMAGES", value: "true" },
        ],
      },
    ],
  },
  {
    id: "canned-monitoring",
    name: "Observability Stack (Prometheus + Grafana)",
    projectName: "observability-lab",
    category: "Monitoring",
    description: "Metrics collection with Prometheus on port 9090 and Grafana dashboards on port 3000.",
    dcaDomain: "Domain 3: Installation & Configuration (15%)",
    networkMode: "isolated-bridge",
    subnet: "172.20.50.0/24",
    storageMode: "named-volume",
    restartPolicy: "unless-stopped",
    hardenReadOnly: false,
    hardenDropCaps: true,
    hardenNoNewPrivs: true,
    memoryLimitMB: 1024,
    cpuLimit: "1.0",
    includeDockerfile: false,
    services: [
      {
        id: "svc-prom",
        name: "prometheus",
        image: "prom/prometheus:latest",
        tier: "backend",
        ports: ["127.0.0.1:9090:9090"],
        env: [],
        volumeName: "prom_data",
        volumeMount: "/prometheus",
      },
      {
        id: "svc-graf",
        name: "grafana",
        image: "grafana/grafana-oss:latest",
        tier: "frontend",
        ports: ["127.0.0.1:3000:3000"],
        env: [
          { key: "GF_SECURITY_ADMIN_USER", value: "admin" },
          { key: "GF_SECURITY_ADMIN_PASSWORD", value: "ChangeGrafana!2026" },
        ],
        volumeName: "grafana_data",
        volumeMount: "/var/lib/grafana",
      },
    ],
  },
  {
    id: "canned-hardened-security",
    name: "Hardened Least-Privilege Web Container",
    projectName: "hardened-web",
    category: "Security",
    description: "Unprivileged Nginx container with read-only root filesystem, all Linux capabilities dropped, and strict memory/CPU caps.",
    dcaDomain: "Domain 5: Security (15%)",
    networkMode: "isolated-bridge",
    subnet: "172.20.60.0/24",
    storageMode: "ephemeral",
    restartPolicy: "unless-stopped",
    hardenReadOnly: true,
    hardenDropCaps: true,
    hardenNoNewPrivs: true,
    memoryLimitMB: 128,
    cpuLimit: "0.25",
    includeDockerfile: true,
    services: [
      {
        id: "svc-sec",
        name: "hardened-web",
        image: "nginxinc/nginx-unprivileged:alpine",
        tier: "frontend",
        ports: ["127.0.0.1:8088:8080"],
        env: [],
      },
    ],
  },
  {
    id: "canned-mcp-gateway",
    name: "Docker MCP Server Lab (Isolated AI Tools)",
    projectName: "mcp-server-lab",
    category: "AI & MCP",
    description: "Containerized official Docker MCP images (mcp/fetch and mcp/time) hardened with cap_drop ALL, no-new-privileges, and strict resource caps.",
    dcaDomain: "Domain 5: Security (15%)",
    networkMode: "isolated-bridge",
    subnet: "172.20.70.0/24",
    storageMode: "ephemeral",
    restartPolicy: "unless-stopped",
    hardenReadOnly: true,
    hardenDropCaps: true,
    hardenNoNewPrivs: true,
    memoryLimitMB: 256,
    cpuLimit: "0.5",
    includeDockerfile: false,
    services: [
      {
        id: "svc-mcp-fetch",
        name: "mcp-fetch",
        image: "mcp/fetch:latest",
        tier: "frontend",
        ports: [],
        env: [],
      },
      {
        id: "svc-mcp-time",
        name: "mcp-time",
        image: "mcp/time:latest",
        tier: "backend",
        ports: [],
        env: [],
      },
    ],
  },
  {
    id: "canned-devops-gitea",
    name: "DevOps Git & Registry Stack (Gitea + Postgres + Registry)",
    projectName: "devops-gitea",
    category: "DevOps & Git",
    description: "Self-hosted Git server (Gitea on :3000 & SSH :2222) backed by PostgreSQL 16 on an internal network plus a local Docker Registry on :5000.",
    dcaDomain: "Domain 2: Image Creation, Management & Registry (20%)",
    networkMode: "multi-tier",
    subnet: "172.20.80.0/24",
    storageMode: "named-volume",
    restartPolicy: "unless-stopped",
    hardenReadOnly: false,
    hardenDropCaps: false,
    hardenNoNewPrivs: true,
    memoryLimitMB: 1024,
    cpuLimit: "1.0",
    includeDockerfile: true,
    services: [
      {
        id: "svc-gitea",
        name: "gitea",
        image: "gitea/gitea:latest",
        tier: "frontend",
        ports: ["127.0.0.1:3000:3000", "127.0.0.1:2222:22"],
        env: [
          { key: "USER_UID", value: "1000" },
          { key: "USER_GID", value: "1000" },
          { key: "GITEA__database__DB_TYPE", value: "postgres" },
          { key: "GITEA__database__HOST", value: "gitea-db:5432" },
          { key: "GITEA__database__NAME", value: "gitea" },
          { key: "GITEA__database__USER", value: "gitea" },
          { key: "GITEA__database__PASSWD", value: "ChangeGitea!2026" },
        ],
        volumeName: "gitea_data",
        volumeMount: "/data",
      },
      {
        id: "svc-gitea-db",
        name: "gitea-db",
        image: "postgres:16-alpine",
        tier: "backend",
        ports: [],
        env: [
          { key: "POSTGRES_USER", value: "gitea" },
          { key: "POSTGRES_PASSWORD", value: "ChangeGitea!2026" },
          { key: "POSTGRES_DB", value: "gitea" },
        ],
        volumeName: "gitea_pgdata",
        volumeMount: "/var/lib/postgresql/data",
      },
      {
        id: "svc-devops-reg",
        name: "registry",
        image: "registry:2",
        tier: "frontend",
        ports: ["127.0.0.1:5000:5000"],
        env: [{ key: "REGISTRY_STORAGE_DELETE_ENABLED", value: "true" }],
        volumeName: "devops_registry_data",
        volumeMount: "/var/lib/registry",
      },
    ],
  },
];

function sanitizeSingleLine(v: string): string {
  return v.replace(/[\r\n\x00-\x1f\x7f]/g, "").trim();
}

function sanitizeImage(v: string): string {
  const s = sanitizeSingleLine(v).replace(/[^A-Za-z0-9._:/@-]/g, "");
  return s || "nginx:alpine";
}

function sanitizeServiceName(v: string): string {
  const s = sanitizeSingleLine(v).toLowerCase().replace(/[^a-z0-9_-]/g, "");
  return s || "app";
}

function sanitizePort(v: string): string {
  return sanitizeSingleLine(v).replace(/[^0-9.:/a-z]/gi, "");
}

function sanitizeSubnet(v: string): string {
  const s = sanitizeSingleLine(v).replace(/[^0-9./]/g, "");
  return /^\d{1,3}(\.\d{1,3}){3}\/\d{1,2}$/.test(s) ? s : "172.20.10.0/24";
}

function sanitizeCpu(v: string): string {
  const s = sanitizeSingleLine(v).replace(/[^0-9.]/g, "");
  return /^\d+(\.\d+)?$/.test(s) ? s : "0.5";
}

function sanitizeVolumeMount(v: string): string {
  const s = sanitizeSingleLine(v).replace(/[^A-Za-z0-9_./-]/g, "");
  return s.startsWith("/") ? s : `/${s}`;
}

function sanitizeEnvKey(v: string): string {
  return sanitizeSingleLine(v).replace(/[^A-Za-z0-9_]/g, "");
}

function yamlStr(v: string): string {
  return JSON.stringify(sanitizeSingleLine(v));
}

export function generateComposeYaml(bp: StackBlueprint): string {
  const safeName = sanitizeSingleLine(bp.name);
  const lines: string[] = [
    `# Generated by Docker Learn Workbench`,
    `# Stack: ${safeName}`,
    `services:`,
  ];

  const namedVolumes = new Set<string>();

  for (const svc of bp.services) {
    const svcName = sanitizeServiceName(svc.name);
    const svcImage = sanitizeImage(svc.image);
    lines.push(`  ${svcName}:`);
    lines.push(`    image: ${yamlStr(svcImage)}`);
    lines.push(`    restart: ${bp.restartPolicy}`);

    if (bp.networkMode === "host") {
      lines.push(`    network_mode: host`);
    } else if (bp.networkMode === "multi-tier") {
      lines.push(`    networks:`);
      if (svc.tier === "frontend") {
        lines.push(`      - frontend_net`);
        lines.push(`      - backend_net`);
      } else {
        lines.push(`      - backend_net`);
      }
    } else {
      lines.push(`    networks:`);
      lines.push(`      - lab_net`);
    }

    if (bp.networkMode !== "host" && svc.ports.length > 0) {
      lines.push(`    ports:`);
      for (const p of svc.ports) {
        const sp = sanitizePort(p);
        if (sp) lines.push(`      - ${yamlStr(sp)}`);
      }
    }

    if (svc.env.length > 0) {
      lines.push(`    environment:`);
      for (const e of svc.env) {
        const k = sanitizeEnvKey(e.key);
        if (k) {
          lines.push(`      ${k}: ${yamlStr(e.value)}`);
        }
      }
    }

    if (bp.storageMode !== "ephemeral" && svc.volumeMount) {
      const mount = sanitizeVolumeMount(svc.volumeMount);
      lines.push(`    volumes:`);
      if (bp.storageMode === "named-volume") {
        const vName = sanitizeServiceName(svc.volumeName || `${svcName}_data`);
        namedVolumes.add(vName);
        lines.push(`      - ${yamlStr(`${vName}:${mount}`)}`);
      } else {
        lines.push(`      - ${yamlStr(`./data/${svcName}:${mount}`)}`);
      }
    }

    if (bp.hardenReadOnly) {
      lines.push(`    read_only: true`);
      lines.push(`    tmpfs:`);
      lines.push(`      - /tmp`);
      lines.push(`      - /var/cache/nginx`);
      lines.push(`      - /var/run`);
    }
    if (bp.hardenDropCaps) {
      lines.push(`    cap_drop:`);
      lines.push(`      - ALL`);
    }
    if (bp.hardenNoNewPrivs) {
      lines.push(`    security_opt:`);
      lines.push(`      - no-new-privileges:true`);
    }

    if (bp.memoryLimitMB > 0 || bp.cpuLimit) {
      lines.push(`    deploy:`);
      lines.push(`      resources:`);
      lines.push(`        limits:`);
      if (bp.cpuLimit) lines.push(`          cpus: ${yamlStr(sanitizeCpu(bp.cpuLimit))}`);
      if (bp.memoryLimitMB > 0) lines.push(`          memory: ${Math.max(64, Math.floor(bp.memoryLimitMB))}M`);
    }
  }

  if (bp.networkMode !== "host") {
    lines.push(``);
    lines.push(`networks:`);
    if (bp.networkMode === "multi-tier") {
      lines.push(`  frontend_net:`);
      lines.push(`    driver: bridge`);
      lines.push(`  backend_net:`);
      lines.push(`    driver: bridge`);
      lines.push(`    internal: true`);
    } else {
      lines.push(`  lab_net:`);
      lines.push(`    driver: bridge`);
      if (bp.subnet.trim()) {
        lines.push(`    ipam:`);
        lines.push(`      config:`);
        lines.push(`        - subnet: ${sanitizeSubnet(bp.subnet)}`);
      }
    }
  }

  if (namedVolumes.size > 0) {
    lines.push(``);
    lines.push(`volumes:`);
    for (const v of namedVolumes) {
      lines.push(`  ${v}:`);
    }
  }

  return lines.join("\n") + "\n";
}

export function generateDockerRunCommands(bp: StackBlueprint): string {
  const proj = sanitizeServiceName(bp.projectName);
  const out: string[] = [];
  if (bp.networkMode === "isolated-bridge") {
    out.push(`# 1. Create isolated bridge network`);
    out.push(`docker network create --driver bridge --subnet ${sanitizeSubnet(bp.subnet)} ${proj}_net`);
    out.push(``);
  } else if (bp.networkMode === "multi-tier") {
    out.push(`# 1. Create frontend and internal backend bridge networks`);
    out.push(`docker network create --driver bridge ${proj}_frontend`);
    out.push(`docker network create --driver bridge --internal ${proj}_backend`);
    out.push(``);
  }

  out.push(`# 2. Start container(s)`);
  for (const svc of bp.services) {
    const svcName = sanitizeServiceName(svc.name);
    const parts = [`docker run -d --name ${proj}-${svcName}`, `--restart ${bp.restartPolicy}`];
    if (bp.networkMode === "host") {
      parts.push(`--network host`);
    } else if (bp.networkMode === "multi-tier") {
      parts.push(`--network ${svc.tier === "frontend" ? `${proj}_frontend` : `${proj}_backend`}`);
    } else {
      parts.push(`--network ${proj}_net`);
    }
    if (bp.networkMode !== "host") {
      for (const p of svc.ports) {
        const sp = sanitizePort(p);
        if (sp) parts.push(`-p ${sp}`);
      }
    }
    for (const e of svc.env) {
      const k = sanitizeEnvKey(e.key);
      if (k) parts.push(`-e ${k}=${JSON.stringify(sanitizeSingleLine(e.value))}`);
    }
    if (bp.storageMode === "named-volume" && svc.volumeMount) {
      parts.push(`-v ${sanitizeServiceName(svc.volumeName || `${svcName}_data`)}:${sanitizeVolumeMount(svc.volumeMount)}`);
    } else if (bp.storageMode === "bind-mount" && svc.volumeMount) {
      parts.push(`-v "./data/${svcName}:${sanitizeVolumeMount(svc.volumeMount)}"`);
    }
    if (bp.hardenReadOnly) parts.push(`--read-only`);
    if (bp.hardenDropCaps) parts.push(`--cap-drop ALL`);
    if (bp.hardenNoNewPrivs) parts.push(`--security-opt no-new-privileges:true`);
    if (bp.memoryLimitMB > 0) parts.push(`--memory ${Math.max(64, Math.floor(bp.memoryLimitMB))}m`);
    if (bp.cpuLimit) parts.push(`--cpus ${sanitizeCpu(bp.cpuLimit)}`);
    parts.push(sanitizeImage(svc.image));
    out.push(parts.join(" "));
  }
  return out.join("\n");
}

export function generateSampleDockerfile(bp: StackBlueprint): string {
  const safeLabel = sanitizeSingleLine(bp.name).replace(/[^A-Za-z0-9 _.-]/g, "");
  return `# Multi-Stage Dockerfile Template (DCA Domain 2 Best Practice)
# Stage 1: Build stage (discarded from final image to keep size small)
FROM alpine:3.20 AS builder
WORKDIR /build
RUN printf '<h1>%s — Ready</h1>\\n' "${safeLabel || "Docker Stack"}" > index.html

# Stage 2: Minimal runtime stage (non-root user)
FROM nginxinc/nginx-unprivileged:alpine
COPY --from=builder /build/index.html /usr/share/nginx/html/index.html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/ || exit 1
`;
}

export function generateKubernetesYaml(bp: StackBlueprint): string {
  const docs: string[] = [];
  const proj = sanitizeServiceName(bp.projectName);

  for (const svc of bp.services) {
    const svcName = sanitizeServiceName(svc.name);
    const appName = `${proj}-${svcName}`.toLowerCase().replace(/[^a-z0-9-]/g, "-");
    const firstParts = (svc.ports[0] ? sanitizePort(svc.ports[0]) : "").split(":");
    const svcPort = firstParts.length >= 3 ? Number(firstParts[1]) || 80 : Number(firstParts[0]) || 80;
    const containerPort = firstParts.length >= 3 ? Number(firstParts[2]) || svcPort : Number(firstParts[1]) || svcPort;

    const dep: string[] = [
      `apiVersion: apps/v1`,
      `kind: Deployment`,
      `metadata:`,
      `  name: ${appName}`,
      `  labels:`,
      `    app: ${appName}`,
      `    stack: ${proj}`,
      `spec:`,
      `  replicas: 1`,
      `  selector:`,
      `    matchLabels:`,
      `      app: ${appName}`,
      `  template:`,
      `    metadata:`,
      `      labels:`,
      `        app: ${appName}`,
      `    spec:`,
      `      containers:`,
      `        - name: ${svcName}`,
      `          image: ${yamlStr(sanitizeImage(svc.image))}`,
    ];

    if (svc.ports.length > 0) {
      dep.push(`          ports:`);
      for (const p of svc.ports) {
        const parts = sanitizePort(p).split(":");
        const cPort = parts[parts.length - 1];
        if (cPort) dep.push(`            - containerPort: ${Number(cPort) || 80}`);
      }
    }

    if (svc.env.length > 0) {
      dep.push(`          env:`);
      for (const e of svc.env) {
        const k = sanitizeEnvKey(e.key);
        if (k) {
          dep.push(`            - name: ${k}`);
          dep.push(`              value: ${yamlStr(e.value)}`);
        }
      }
    }

    if (bp.memoryLimitMB > 0 || bp.cpuLimit) {
      dep.push(`          resources:`);
      dep.push(`            limits:`);
      if (bp.memoryLimitMB > 0) dep.push(`              memory: "${Math.max(64, Math.floor(bp.memoryLimitMB))}Mi"`);
      if (bp.cpuLimit) dep.push(`              cpu: ${yamlStr(sanitizeCpu(bp.cpuLimit))}`);
    }

    if (bp.hardenReadOnly || bp.hardenDropCaps || bp.hardenNoNewPrivs) {
      dep.push(`          securityContext:`);
      if (bp.hardenReadOnly) dep.push(`            readOnlyRootFilesystem: true`);
      if (bp.hardenNoNewPrivs) dep.push(`            allowPrivilegeEscalation: false`);
      if (bp.hardenDropCaps) {
        dep.push(`            capabilities:`);
        dep.push(`              drop:`);
        dep.push(`                - ALL`);
      }
    }

    docs.push(dep.join("\n"));

    if (svc.ports.length > 0) {
      const k8sSvc = [
        `apiVersion: v1`,
        `kind: Service`,
        `metadata:`,
        `  name: ${appName}`,
        `spec:`,
        `  type: ${svc.tier === "frontend" ? "ClusterIP" : "ClusterIP"}`,
        `  selector:`,
        `    app: ${appName}`,
        `  ports:`,
        `    - port: ${svcPort}`,
        `      targetPort: ${containerPort}`,
      ];
      docs.push(k8sSvc.join("\n"));
    }
  }

  return `# Generated by Docker Learn Workbench (Kubernetes / OpenShift / Podman Play Kube)\n` + docs.join("\n---\n") + "\n";
}

export function generateDeployReadme(bp: StackBlueprint): string {
  return `# Deploy Guide — ${bp.name}

This portable project folder contains standard container files that do not require Docker Desktop on the build computer. Edit \`docker-compose.yml\` or \`k8s-manifest.yaml\` before deployment to replace placeholder passwords and ports.

## 1. Deploy on Any Linux Server (Docker Engine)

\`\`\`bash
docker compose -p ${bp.projectName} up -d
\`\`\`

## 2. Deploy on Red Hat Enterprise Linux or AlmaLinux (Podman)

\`\`\`bash
podman compose -p ${bp.projectName} up -d
# Or deploy using the Kubernetes manifest directly:
podman play kube k8s-manifest.yaml
\`\`\`

## 3. Deploy on Red Hat OpenShift

\`\`\`bash
oc apply -f k8s-manifest.yaml
oc get pods,svc
\`\`\`

## 4. Deploy on Microsoft Azure (AKS or Container Apps)

\`\`\`bash
# Azure Kubernetes Service (AKS):
kubectl apply -f k8s-manifest.yaml

# Or Azure Container Apps (from Compose):
az containerapp compose create --resource-group <rg> --environment <env> --compose-file-path docker-compose.yml
\`\`\`

## 5. Deploy on Amazon Web Services (EKS or EC2)

\`\`\`bash
# Amazon EKS:
kubectl apply -f k8s-manifest.yaml

# Or Amazon EC2 (with Docker Engine installed):
docker compose -p ${bp.projectName} up -d
\`\`\`
`;
}

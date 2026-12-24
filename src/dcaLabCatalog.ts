export interface LabStep {
  title: string;
  instruction: string;
  command: string;
  actionId: string;
}

export interface DcaLab {
  id: string;
  domainLabel: string;
  weight: string;
  title: string;
  summary: string;
  examTips: string[];
  stackId: string;
  cleanupActionId: string;
  steps: LabStep[];
}

export interface LabCheckItem {
  label: string;
  passed: boolean;
  detail: string;
}

export interface LabVerifyResult {
  labId: string;
  passed: boolean;
  checks: LabCheckItem[];
}

export const DCA_LABS: DcaLab[] = [
  {
    id: "lab-d1-swarm",
    domainLabel: "Domain 1: Orchestration",
    weight: "25% of Exam",
    title: "Initialize Docker Swarm and Scale a Service",
    summary:
      "Initialize Swarm mode on your local engine, deploy a replicated Nginx service, and scale the service to three replicas.",
    examTips: [
      "A single container runs via docker run; a Swarm service runs via docker service create and self-heals failed tasks.",
      "Swarm manager nodes use Raft consensus and require a quorum of (N/2)+1 managers (for example, 3 managers tolerate 1 failure).",
      "Swarm manager state is stored on Linux hosts in /var/lib/docker/swarm.",
    ],
    stackId: "canned-fullstack",
    cleanupActionId: "d1-cleanup",
    steps: [
      {
        title: "Initialize Swarm mode",
        instruction: "Enable Swarm mode so this Docker Engine acts as a Swarm manager node.",
        command: "docker swarm init",
        actionId: "d1-init-swarm",
      },
      {
        title: "Create the dca-web service",
        instruction: "Create a replicated service named dca-web that publishes port 8085 to container port 80.",
        command: "docker service create --name dca-web --replicas 1 -p 8085:80 nginx:alpine",
        actionId: "d1-create-service",
      },
      {
        title: "Scale the service to 3 replicas",
        instruction: "Increase the replica count of dca-web to 3 running tasks.",
        command: "docker service scale dca-web=3",
        actionId: "d1-scale-service",
      },
    ],
  },
  {
    id: "lab-d2-registry",
    domainLabel: "Domain 2: Image Creation & Registry",
    weight: "20% of Exam",
    title: "Run a Local Registry, Tag, Push, and Inspect Layers",
    summary:
      "Start a local Docker Registry v2 container, tag an Alpine image for that registry, push the image, and inspect its layers.",
    examTips: [
      "Use docker push to upload a tagged image to a registry. Always log in with docker login on authenticated registries.",
      "Use multi-stage Dockerfiles to keep final runtime images small and remove build tools.",
      "Use docker history to view image layers and docker inspect --format to query specific fields.",
    ],
    stackId: "canned-private-registry",
    cleanupActionId: "d2-cleanup",
    steps: [
      {
        title: "Start a local Docker Registry v2",
        instruction: "Launch a private registry container on port 5000.",
        command: "docker run -d --name dca-registry -p 5000:5000 registry:2",
        actionId: "d2-start-registry",
      },
      {
        title: "Pull and tag an image for the local registry",
        instruction: "Pull alpine:3.20 and tag it as localhost:5000/dca-demo:v1.",
        command: "docker pull alpine:3.20 && docker tag alpine:3.20 localhost:5000/dca-demo:v1",
        actionId: "d2-pull-tag",
      },
      {
        title: "Push to registry and display image layers",
        instruction: "Push the tagged image to localhost:5000 and display its layer history.",
        command: "docker push localhost:5000/dca-demo:v1 && docker history localhost:5000/dca-demo:v1",
        actionId: "d2-push-history",
      },
    ],
  },
  {
    id: "lab-d3-engine",
    domainLabel: "Domain 3: Installation & Configuration",
    weight: "15% of Exam",
    title: "Configure Logging Drivers and Cgroup Memory Limits",
    summary:
      "Inspect your Docker Engine storage and logging drivers, then run a container with explicit json-file log rotation and a 128 MB memory limit.",
    examTips: [
      "Linux namespaces isolate processes, networks, and mounts; cgroups enforce CPU and memory limits.",
      "Configure default daemon settings (logging driver, storage driver, DNS) in /etc/docker/daemon.json.",
      "You can override the default logging driver per container with --log-driver and --log-opt.",
    ],
    stackId: "canned-monitoring",
    cleanupActionId: "d3-cleanup",
    steps: [
      {
        title: "Inspect Docker Engine configuration",
        instruction: "Run docker info to view the active storage driver, logging driver, and cgroup version.",
        command: "docker info",
        actionId: "d3-inspect-engine",
      },
      {
        title: "Launch container with log rotation and memory cap",
        instruction: "Start dca-logtest with the json-file driver (10m max size) and a 128 MB cgroup memory limit.",
        command: "docker run -d --name dca-logtest --log-driver json-file --log-opt max-size=10m --memory 128m nginx:alpine",
        actionId: "d3-run-logtest",
      },
    ],
  },
  {
    id: "lab-d4-network",
    domainLabel: "Domain 4: Networking",
    weight: "15% of Exam",
    title: "Create a User-Defined Bridge Network and Publish Ports",
    summary:
      "Create an isolated bridge network with a custom 172.22.0.0/24 subnet, attach an Nginx container, and publish port 8086.",
    examTips: [
      "User-defined bridge networks provide automatic DNS resolution by container name; the default bridge network does not.",
      "Compare ingress mode (Swarm routing mesh across all nodes) versus host mode (binds directly to the node running the task).",
      "In Kubernetes, ClusterIP exposes a service inside the cluster; NodePort exposes it on every node.",
    ],
    stackId: "canned-nginx-web",
    cleanupActionId: "d4-cleanup",
    steps: [
      {
        title: "Create user-defined bridge network dca-net",
        instruction: "Create a bridge network named dca-net with subnet 172.22.0.0/24.",
        command: "docker network create --driver bridge --subnet 172.22.0.0/24 dca-net",
        actionId: "d4-create-net",
      },
      {
        title: "Attach container and publish port 8086",
        instruction: "Start dca-net-web on dca-net and map host port 8086 to container port 80.",
        command: "docker run -d --name dca-net-web --network dca-net -p 8086:80 nginx:alpine",
        actionId: "d4-run-web",
      },
    ],
  },
  {
    id: "lab-d5-security",
    domainLabel: "Domain 5: Security",
    weight: "15% of Exam",
    title: "Deploy a Least-Privilege Hardened Container",
    summary:
      "Run an unprivileged Nginx container with a read-only root filesystem, all Linux capabilities dropped, and privilege escalation blocked.",
    examTips: [
      "Enable Docker Content Trust with DOCKER_CONTENT_TRUST=1 to enforce cryptographic image signing.",
      "Swarm nodes automatically use mutual TLS (mTLS) to authenticate and encrypt control plane traffic.",
      "Combine --read-only, --cap-drop ALL, --security-opt no-new-privileges:true, and a non-root image user.",
    ],
    stackId: "canned-hardened-security",
    cleanupActionId: "d5-cleanup",
    steps: [
      {
        title: "Run hardened non-root container",
        instruction: "Launch dca-hardened with read-only rootfs, cap_drop ALL, no-new-privileges, and tmpfs scratch directories.",
        command:
          "docker run -d --name dca-hardened --read-only --cap-drop ALL --security-opt no-new-privileges:true --tmpfs /tmp --tmpfs /var/cache/nginx --tmpfs /var/run -p 8087:8080 nginxinc/nginx-unprivileged:alpine",
        actionId: "d5-run-hardened",
      },
    ],
  },
  {
    id: "lab-d6-volumes",
    domainLabel: "Domain 6: Storage and Volumes",
    weight: "10% of Exam",
    title: "Persist Container Data with Named Volumes",
    summary:
      "Create a named Docker volume, mount it into a running Alpine container, and write a persistent marker file.",
    examTips: [
      "Named volumes are managed by Docker and persist data even after you remove the container.",
      "Use overlay2 as the standard Linux storage driver; images use read-only copy-on-write layers with one writable container layer on top.",
      "Use docker system prune and docker volume prune to reclaim unused disk space.",
    ],
    stackId: "canned-postgres-pgadmin",
    cleanupActionId: "d6-cleanup",
    steps: [
      {
        title: "Create named volume dca-data",
        instruction: "Create a Docker-managed named volume called dca-data.",
        command: "docker volume create dca-data",
        actionId: "d6-create-vol",
      },
      {
        title: "Mount volume into container dca-vol-app",
        instruction: "Start an Alpine container with dca-data mounted at /data.",
        command: "docker run -d --name dca-vol-app -v dca-data:/data alpine:3.20 sleep 3600",
        actionId: "d6-run-mount",
      },
      {
        title: "Write persistent test file inside volume",
        instruction: "Write a marker file to /data/hello.txt inside the mounted volume.",
        command: "docker exec dca-vol-app sh -c 'echo DCA-PERSIST > /data/hello.txt'",
        actionId: "d6-write-marker",
      },
    ],
  },
];

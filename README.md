# Docker Learn Workbench

Docker Learn Workbench is a desktop application for Windows and macOS. It uses Tauri, Rust, React and TypeScript.

This project is not affiliated with Docker, Inc. or Mirantis, Inc. These companies did not give their approval to it and do not sponsor it. Read [NOTICE.md](./NOTICE.md).

## Functions

- **Container Wizard:** Makes a Compose file, a Kubernetes manifest, `docker run` commands and a sample Dockerfile.
- **Deploy and dashboard:** Starts and stops stacks. Shows containers and images.
- **Stack Library:** Contains built-in stacks and the stacks that you keep.
- **Offline USB export:** Puts the container images and the start scripts to a folder.
- **External Docker:** Uses a Docker Engine on a different computer through SSH.
- **MCP Gateway:** Turns servers on and off with the `docker mcp` plugin.
- **DCA labs:** Contains one practice lab for each domain of the Docker Certified Associate (DCA) exam.

The labs and the study notes do not come from the exam. A lab does not show that your exam result will be satisfactory.

## Screenshots

The Container Wizard shows a sample stack and its Compose file.

![Container Wizard with three services and the Compose file](docs/screenshots/01-container-wizard.png)

The Live Docker Engine page shows three sample containers. The list of images is not in this picture.

![List of three sample containers that operate](docs/screenshots/02-live-engine.png)

A practice lab gives each step and its command.

![DCA lab about Docker Swarm with three steps](docs/screenshots/03-dca-labs.png)

The Stack Library contains the built-in stacks.

![Stack Library with eight built-in stacks](docs/screenshots/04-stack-library.png)

## Requirements

- Windows 10 or Windows 11 (64-bit), or macOS 11 or a subsequent version.
- Docker Desktop or Docker Engine. Without Docker, you can only make and export files.
- Docker Desktop has its own license terms. Read them before you use it.

To build the application, these items are also necessary:

- Node.js 20 or a subsequent version, and npm.
- A current stable version of Rust.
- The [Tauri system prerequisites](https://tauri.app/start/prerequisites/) for your operating system.

The checks of this public copy ran on Windows only.

## Build from source

Do these commands in a new folder:

```bash
git clone https://github.com/phablet4-coder/docker-learn-workbench.git
cd docker-learn-workbench
npm ci
npm run tauri dev
```

To make an installer:

```bash
npm run tauri build
```

The installer is in `src-tauri/target/release/bundle`. This build does not sign the installer.

## Changes to your computer

Read this list before you use the application.

- When the application starts, it starts Docker Desktop if the engine does not operate. A checkbox turns off this function.
- The **Install Docker Desktop** button uses winget or Homebrew. With winget, it accepts the package agreements and the source agreements for you.
- The labs make containers, a network, a volume and a service. They open ports 5000, 8085, 8086 and 8087. Other computers on your network can connect to these ports.
- The first lab about orchestration starts Swarm mode. The cleanup button does not stop Swarm mode. To stop it, run `docker swarm leave --force`.
- The **Remove** button uses `docker rm -f`.
- The **Save** function and the **Deploy** function write files to the data folder. On Windows, the folder is `%LOCALAPPDATA%\DockerLearnWorkbench`. On macOS, it is `~/Library/Application Support/DockerLearnWorkbench`.
- External Docker adds the server key to your `known_hosts` file. If you have no `id_ed25519` key, it makes one without a passphrase.

The built-in stacks contain sample passwords in plain text. Change them before real use.

## Data that goes out of your computer

The application code contains no telemetry, no analytics and no update check. These operations use the network:

| Operation | Destination |
| --- | --- |
| Deploy, export and labs | The image registries, for example Docker Hub. The registry receives the image names. |
| External Docker | The server that you specify. It receives your commands and your Compose configuration, which includes passwords. |
| Install Docker Desktop | The winget or Homebrew sources. |
| **Download Page** button | Your browser opens `docker.com`. |
| MCP Gateway | The `docker mcp` plugin. It can connect to Docker services. |

Docker Desktop and the other tools have their own privacy rules. The containers that you start can also use the network.

## License

[MIT License](./LICENSE). Copyright (c) 2026 Thomas Ross.

# MCPHub

> VOS fork: account integration, execution boundaries and release instructions are documented in [ictrek.app/README.md](ictrek.app/README.md).

VOS user guides: [English](docs/vos-user-guide.en.md) · [中文](docs/vos-user-guide.zh-CN.md), including the bundled offline MCP server and runnable client example. The dashboard and favicon use the same icon asset as the VOS App Store.

> An open-source, self-hosted MCP gateway and control plane for connecting, controlling, and operating MCP servers.

[![CI](https://github.com/samanhappy/mcphub/actions/workflows/ci.yml/badge.svg)](https://github.com/samanhappy/mcphub/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/@samanhappy/mcphub)](https://www.npmjs.com/package/@samanhappy/mcphub)
[![Docker pulls](https://img.shields.io/docker/pulls/samanhappy/mcphub)](https://hub.docker.com/r/samanhappy/mcphub)
[![License](https://img.shields.io/github/license/samanhappy/mcphub)](LICENSE)
[![Discord](https://img.shields.io/badge/discord-join-5865F2?logo=discord&logoColor=white)](https://discord.gg/2BJehJZVH5)
[![GitHub stars](https://img.shields.io/github/stars/samanhappy/mcphub?style=social)](https://github.com/samanhappy/mcphub/stargazers)

English | [Français](README.fr.md) | [中文版](README.zh.md)

MCPHub provides a unified control point between AI clients and MCP servers. Connect local and remote MCP servers once, organize and route their capabilities through stable endpoints, control access with authentication, scoped credentials, and per-user visibility, and operate everything with centralized logs, activity tracking, and health monitoring.

It works with MCP clients such as Claude Code, Cursor, Cherry Studio, OpenWebUI, and other MCP-compatible applications.

![Dashboard Preview](assets/dashboard.png)

## 🌐 Website, Demo & Docs

- **Website**: [mcphub.app](https://www.mcphub.app/)
- **Documentation**: [docs.mcphub.app](https://docs.mcphub.app/)
- **Demo Environment**: [demo.mcphub.app](https://demo.mcphub.app/)

## 🚀 Features

### Connect once, expose everywhere

- **Smart Routing** ⭐ - AI-powered tool discovery using vector semantic search ([Learn more](https://docs.mcphub.app/features/smart-routing))
- **Unified MCP Gateway** - Expose all connected servers through stable MCP endpoints, including routes for groups and individual servers
- **Server Aliases and Routing** - Define aliases and route clients to all servers, specific groups, individual servers, or smart routing
- **SSE / Streamable HTTP / stdio Support** - Connect local and remote MCP servers over the supported transports
- **Hot-Swappable Config** - Add, remove, or update servers without downtime

### Control access and credentials

- **Per-user Credentials** ⭐ - Bind personal keys to one shared server, with encrypted storage and isolated stdio runtimes ([Learn more](docs/features/per-user-credentials.mdx))
- **Authentication and Access Control** - Use OAuth 2.0, bearer keys, and server or group visibility controls to manage access
- **OAuth 2.0 Support** ⭐ - Both client and server modes for secure authentication ([Learn more](https://docs.mcphub.app/features/oauth))
- **Social Login** - Seamless GitHub and Google login support with Better Auth integration (requires Database Mode)
- **Server and Group Management** - Organize servers into groups, manage visibility, and control Tool, Prompt, and Resource exposure

### Operate with confidence

- **Logs and Observability** - Inspect tool-call activity, request status, latency, and server logs
- **Health Checks** - Monitor connection health and server status from one place
- **Web Dashboard** - Manage server configuration and runtime operations from a browser
- **MCP Apps Proxy** - Transparently forward interactive MCP Apps on single-server routes ([Learn more](https://docs.mcphub.app/features/mcp-apps))
- **Tool Result Compression** - Transparently reduce large text tool outputs before they reach clients
- **Database Mode** - Store configuration in PostgreSQL for production environments ([Learn more](https://docs.mcphub.app/configuration/database-configuration))
- **Multiple Replicas** - Share PostgreSQL configuration with explicit session affinity and reconnect boundaries ([Deployment guide](https://docs.mcphub.app/configuration/replicas))
- **Docker-Ready** - Deploy instantly with containerized setup

## 🔧 Quick Start

### Prerequisites

- **Docker** (recommended) — the fastest way to run MCPHub; all commands below use it
- **Node.js** `>=22.0.0` and **pnpm** `10.12.4` — only needed to run from source or develop locally (see [Local Development](#local-development))

### Start with Docker

```bash
docker run -p 3000:3000 -v ./data:/app/data samanhappy/mcphub
```

Open `http://localhost:3000` and log in with username `admin`. On first launch, if no `ADMIN_PASSWORD` environment variable is set, a random password is generated and printed to the server logs.

Settings, users, and credential bindings persist in `./data` by default.

Want your own servers? Before the first launch, create `data/mcp_settings.json` (see [Configuration](#configuration)). After launch, add servers in the dashboard or edit the existing file and restart MCPHub.

### Configuration

Create `data/mcp_settings.json` before the first launch:

```json
{
  "mcpServers": {
    "time": {
      "command": "npx",
      "args": ["-y", "time-mcp"]
    },
    "fetch": {
      "command": "uvx",
      "args": ["mcp-server-fetch"]
    }
  }
}
```

📖 See [Configuration Guide](https://docs.mcphub.app/configuration/mcp-settings) for full options including OAuth, environment variables, and more.

### Docker Deployment

See [Start with Docker](#start-with-docker) for the copy-paste command. Keep `./data` mounted so settings, users, and credential bindings survive container recreation.

Two image variants are published under `samanhappy/mcphub`:

- **`latest`** — the default image. Includes Node.js/pnpm, Python, uv/uvx, Git, and build tools. Covers most MCP servers.
- **`latest-full`** — the extended image. Adds Rust toolchain (Cargo/rustc), Docker Engine, and Playwright browsers (Chrome + Firefox, amd64 only). Use this for Rust-based servers or container-in-container workflows. Larger download.

See [Docker Setup](https://docs.mcphub.app/configuration/docker-setup) for build options and Docker-in-Docker configuration.

### One-Click Deploy

<a href="https://repocloud.io/details/MCPHub/"><img src="https://d16t0pc4846x52.cloudfront.net/deploylobe.svg" alt="Deploy on RepoCloud" height="42"></a>
<a href="https://railway.com/deploy/mcphub"><img src="https://railway.com/button.svg" alt="Deploy on Railway" height="42"></a>

### Upgrading deployments with personal credentials

Database mode requires a persistent `MCPHUB_CREDENTIAL_ENCRYPTION_KEY` or an existing key file; it no longer generates a local key automatically. Before replacing a working container, back up its original key and preserve the same value in deployment secrets. A database backup alone cannot recover encrypted credentials if the key is lost. See the [Credential Key Upgrade and Recovery Guide](docs/configuration/credential-key-upgrade.mdx) for working deployments and recovery after a failed upgrade.

### Access Dashboard

Open `http://localhost:3000` (see [Start with Docker](#start-with-docker) for login details). You can also pre-set the password:

```bash
# Docker: set admin password via environment variable
docker run -p 3000:3000 -v ./data:/app/data -e ADMIN_PASSWORD=your-secure-password samanhappy/mcphub
```

> **Tip:** Change the admin password after first login for security.

> **Headless mode:** Set `DISABLE_WEB=true` to skip serving the bundled dashboard UI and run MCPHub with only the backend/API and MCP endpoints. This is useful when you want to manage servers directly from `mcp_settings.json`.

### Connect AI Clients

Connect AI clients (Claude Desktop, Cursor, etc.) via:

```
http://localhost:3000/mcp           # All servers
http://localhost:3000/mcp/{group}   # Specific group
http://localhost:3000/mcp/{server}  # Specific server
http://localhost:3000/mcp/$smart    # Smart routing
http://localhost:3000/mcp/$smart/{group}  # Smart routing within group
```

Set `SMART_ROUTING_PATH=my_smart` to use `/mcp/my_smart` (and `/mcp/my_smart/{group}`) without `$`. Restart to apply; `/mcp/$smart` remains supported. Include `BASE_PATH` before `/mcp` when configured. The custom segment must not match an existing server name, group name or group ID.

> **Security note**: MCP endpoints require authentication by default to prevent accidental exposure. To allow unauthenticated MCP access, disable **Enable Bearer Authentication** in the Keys section. **Skip Authentication** only affects dashboard login. Use only in trusted environments.

📖 See [API Reference](https://docs.mcphub.app/api-reference) for detailed endpoint documentation.

## 📚 Documentation

| Topic                                                                          | Description                       |
| ------------------------------------------------------------------------------ | --------------------------------- |
| [Quick Start](https://docs.mcphub.app/quickstart)                             | Get started in 5 minutes          |
| [Configuration](https://docs.mcphub.app/configuration/mcp-settings)           | MCP server configuration options  |
| [Database Mode](https://docs.mcphub.app/configuration/database-configuration) | PostgreSQL setup for production   |
| [OAuth](https://docs.mcphub.app/features/oauth)                               | OAuth 2.0 client and server setup |
| [Smart Routing](https://docs.mcphub.app/features/smart-routing)               | AI-powered tool discovery         |
| [MCP Apps](https://docs.mcphub.app/features/mcp-apps)                         | Interactive Apps transparent proxy |
| [CLI Guide](https://docs.mcphub.app/features/cli)                             | Manage and call the hub from a terminal |
| [Docker Setup](https://docs.mcphub.app/configuration/docker-setup)            | Docker deployment guide           |

## 🧑‍💻 Local Development

```bash
git clone https://github.com/samanhappy/mcphub.git
cd mcphub
pnpm install
pnpm dev
```

Local development uses `admin` / `admin123` and stores its writable settings copy at `data/mcp_settings.dev.json`, so the repository `mcp_settings.json` stays credential-free.

> For Windows users, start backend and frontend separately: `pnpm backend:dev`, `pnpm frontend:dev`

📖 See [Development Guide](https://docs.mcphub.app/development) for detailed setup instructions.

## 🔍 Tech Stack

- **Backend**: Node.js, Express, TypeScript (ESM)
- **Frontend**: React, Vite, Tailwind CSS
- **Storage**: file-based `mcp_settings.json` by default; PostgreSQL via TypeORM with pgvector for Smart Routing
- **Auth**: JWT + bcrypt for local accounts; bearer keys; built-in OAuth 2.0 server (`@node-oauth/oauth2-server`); optional Better Auth for GitHub/Google login
- **Protocol**: Model Context Protocol SDK

## 🏢 Production Support

Running MCPHub in production?

Work directly with the maintainer on production architecture, OAuth/OIDC,
identity and access control, credential management, audit, Kubernetes, and HA readiness.

[Discuss a production pilot →](https://www.mcphub.app/pricing)

## 👥 Contributing

Contributions welcome! See our [Discord community](https://discord.gg/2BJehJZVH5) for discussions and support.

## ❤️ Sponsor

[![Sponsor samanhappy](https://img.shields.io/badge/Sponsor-samanhappy-ea4aaa?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/samanhappy)

[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/samanhappy)

Chinese users can also support via WeChat Pay — see [中文版](README.zh.md).

## Acknowledgements

- [AtomGit](https://atomgit.com/samanhappy/mcphub): Hosts MCPHub in China, making the project easier to access for users in mainland China.

## 🌟 Star History

[![Star History Chart](https://star-history.dera.page/svg?repos=samanhappy/mcphub&type=Date)](https://star-history.dera.page/#samanhappy/mcphub&Date)

## 📄 License

Licensed under the [Apache 2.0 License](LICENSE).

## 🔗 Node-to-Node Operations (`/node-ops`)

An optional, token-gated HTTP interface group for cross-node MCP visibility and soft control. It never touches processes or containers: `enable` / `disable` only change whether this hub connects to a server, and definition export/import copies configuration between hubs. Peer credentials are separate from user accounts and VOS tokens.

Configure peers at startup through `MCP_NODE_TOKENS` (see `mcp-node-ops-plan.md` for the full contract):

```bash
export MCP_NODE_TOKENS='[
  {"name":"node-a","token":"<32+ char random string>","actions":["read","logs","definition","control","import","import-stdio"],"scope":"admin"},
  {"name":"node-b","token":"<32+ char random string>","actions":["read"],"scope":"node"}
]'
```

Reachability is a deployment concern: the VOS package publishes the application port on the host (`${VOS_MCPHUB_HOST_PORT:-31889}`), because the VOS gateway itself publishes none — a peer on another node calls `http://<node host>:31889<BASE_PATH>/node-ops/...`. See `ictrek.app/README.md` ("Cross-node access").

The group is mounted at `<BASE_PATH>/node-ops` outside `<BASE_PATH>/api` and requires `Authorization: Bearer <nodeToken>`. Requests without a valid token answer 401 with a `code` (`node-token-missing` / `node-token-invalid`). `actions` are `read`, `logs`, `definition`, `control`, `import`, `import-stdio`; `scope: node` cannot see or export other owners' private servers.

| Method | Path | Action |
| --- | --- | --- |
| GET | `/node-ops/health` | valid token |
| GET | `/node-ops/servers` | `read` |
| GET | `/node-ops/servers/:name/logs?tail=200` | `logs` |
| GET | `/node-ops/servers/:name/definition` | `definition` |
| POST | `/node-ops/servers/:name/enable` | `control` |
| POST | `/node-ops/servers/:name/disable` | `control` |
| POST | `/node-ops/servers` | `import` (`import-stdio` for stdio) |

Run the contract suite (it imports the real middleware and controller; only backing services are mocked), then verify a running hub. `BASE_URL` must include the deployment `BASE_PATH`. The script prints PASS/FAIL per check and leaves `verify-*` fixtures behind because `/node-ops` has no DELETE endpoint — it lists the `mcpServers` keys to remove at the end.

```bash
pnpm test -- tests/node-ops

BASE_URL=http://127.0.0.1:3000/app/com.ictrek.mcphub \
NODE_OPS_ADMIN_TOKEN='<all actions, scope=admin>' \
NODE_OPS_NODE_TOKEN='<no import-stdio, scope=node>' \
NODE_OPS_READ_TOKEN='<read only, scope=node>' \
sh scripts/verify-node-ops.sh
```

### mTLS control plane (upgrade note: breaking by default)

> **Release note (breaking):** as of the control-plane encryption release,
> `MCP_NODE_OPS_REQUIRE_TLS` defaults to `true`. Plain-HTTP `/node-ops`
> requests answer `403 tls-required` immediately after the upgrade. That is
> the designed fail-closed behaviour, not an outage: deploy certificates (or
> explicitly set `MCP_NODE_OPS_REQUIRE_TLS=false` to keep the old token-only
> HTTP mode) before rolling out.

The control plane is a second listener on `MCP_NODE_OPS_PORT` (default
`31890`) serving **only** `/node-ops` over mutual TLS. The client certificate
proves *which node* is calling (cert CN must be a registered peer name); the
bearer token still decides *what it may do*. Set
`MCP_NODE_MTLS_ONLY=true` to authenticate by certificate alone.

1. **Generate** — on any machine with openssl, one command per node
   (run once to create the CA, then reuse it with `--ca-key`):

   ```bash
   scripts/gen-node-certs.sh --node node-a --address 10.0.0.21 --hostname node-a.local --out ./node-certs
   # second node reuses the CA:
   scripts/gen-node-certs.sh --node node-b --address 10.0.0.22 --out ./node-certs --ca-key ./node-certs/ca.key
   ```

2. **Distribute / mount** — per node, put `ca.pem`, `server.crt`, `server.key`
   into the persistent volume at `/app/data/certs/` and point the process at
   them (the VOS package maps the port for you):

   ```yaml
   environment:
     MCP_NODE_OPS_TLS_CERT: /app/data/certs/server.crt
     MCP_NODE_OPS_TLS_KEY: /app/data/certs/server.key
     MCP_NODE_OPS_TLS_CA: /app/data/certs/ca.pem
     MCP_NODE_OPS_PORT: '31890'      # control-plane port
     MCPHUB_NODE_NAME: node-a        # must match the peer entry below
   ```

   `ca.key` stays with whoever administers the PKI; it never belongs on an
   MCPHub node. Peers dial `https://<node>:31890<BASE_PATH>/node-ops/...` with
   `curl --cert client.crt --key client.key --cacert ca.pem`.

3. **Rotate** — re-run the generator (or reissue with a new `--days`), replace
   the three files on the node, restart MCPHub. There is no hot reload by
   design; tokens rotate independently via `MCP_NODE_TOKENS` + restart.

4. **Revoke** — remove the peer from `MCP_NODE_TOKENS` (certificate trust alone
   is never sufficient: the cert CN must match a registered peer, so a deleted
   entry is locked out on the next request even with a valid certificate). To
   retire a compromised CA, replace `ca.pem` on every node and restart.

### Cross-node data plane (HTTPS by default)

Peers attach a remote MCP service through `<BASE_PATH>/mcp/<name>` on the
**data-plane TLS port** `MCP_NODE_DATA_TLS_PORT` (default `31891`, published in
the VOS compose file). It reuses the same `server.crt/key` as the control plane
but does not require a client certificate — the MCP SDK cannot present one.
`Authorization` is the peer-specific Bearer key, so it is encrypted in transit.
HTTPS is the default: set `MCP_NODE_DATA_SCHEME=http` explicitly (and point
`MCP_NODE_DATA_PORT` at the plain port, usually `31889`) only if TLS is
unavailable.

Two deployment requirements, both easy to miss:

- **A must trust B's CA**: add `NODE_EXTRA_CA_CERTS=/app/data/certs/ca.pem` to
  the calling hub. Without it the upstream handshake fails with a certificate
  verification error and the attach UI only shows a generic failure. This is a
  process-start setting, so it is set once per deployment, not per credential.
- **B's server cert SAN must match the address A dials**: generate it with
  `--address <IP>` and/or `--hostname <DNS>` matching the `address`/`hostname`
  registered in A's node list. An IP URL needs `IP:<addr>` in the SAN; a DNS
  URL needs `DNS:<name>`. Otherwise Node rejects the certificate even though
  the CA is trusted.

The peer Bearer key itself is entered in the node editor on A and stored only
in `/app/data/node-secrets.json` (0600, atomic replace), keyed by node id with
the node name as a read fallback. Saving takes effect immediately — attached
upstreams are reconnected in-process, with no restart and no settings writes.
There is no environment-variable fallback. Scope is granted on B when the key
is created: `accessType: servers` with `allowedServers` listing only the
services to share.

### VAI build notifications

GitHub Actions reports new VAI product builds to the VAI Feishu group using repository secrets `FEISHU_APP_ID`, `FEISHU_APP_SECRET` and `VAI_FEISHU_CHAT_ID`. Failures include job and step details when available, plus a link to the run. VOS store publication is reported separately by vos-publisher.

For image builds, sync `.github/vai_notify.py` with the source and install Python 3. The build host uses `~/.feishu.json` and resolves the unique VAI group unless `VAI_FEISHU_CHAT_ID` is set. Notification failures preserve the build exit code. Covered scripts: `build_image.sh`.

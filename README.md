# QBI — another Kubernetes inspector

QBI is a lightweight, keyboard-first desktop app for inspecting and lightly
managing Kubernetes clusters. Add one or more kubeconfig files, switch between
clusters without restarting, and get a clean, readable view of your namespaces:
pods, workloads, networking, config maps, secrets, events, node metrics and a
streaming log viewer that stays usable under pressure.

The name is a small pun: **q** stands for kubernetes (a q in place of the k),
**b** is the b in kubernetes and **I** is for Inspector.

It was built keyboard-first for screen-reader users, which turned out to make
it a fast, low-noise tool for everyone. Why it exists:
[read the story](docs/motivation.md).

> **Status** — actively developed (`0.2.1-beta`, built on Wails v3). It is not
> a dashboard: there are no charts and no auto-generated walls of YAML.
> Everything is a list or a table you can actually read.

## Features

- **Multi-cluster** — Load `~/.kube/config` / `KUBECONFIG` alongside any number
  of separate `.yml`/`.yaml` kubeconfig files (loaded independently, so files
  that share a context name like `default` stay distinct). Switch instantly
  between connected clusters via the header switcher (`Ctrl+K`) or one-click
  quick-switch pills, assign friendly aliases and environment badges
  (`Production`, `Staging`, `Development`, `Local`), and pin favourite clusters.
  Each cluster remembers its last-used namespace and keeps its active port
  forwards running when you look at another cluster.
- **Pods** — Filterable table with readiness, phase, restarts, age, owner and
  node. Inspect pod details and live CPU/memory usage (when `metrics-server` is
  available), stream logs, view YAML, launch an interactive `kubectl exec`
  shell in your OS terminal, or delete a pod with a clear confirmation of
  whether a controller will recreate it.
- **Workloads** — Deployments, StatefulSets, DaemonSets, Jobs and CronJobs.
  Scale, rolling-restart, roll back to any past revision (`kubectl rollout
  undo` equivalent with images, change-cause notes and ages), delete, or create
  Deployments and CronJobs with YAML previews. A durable *recent rollouts*
  digest rebuilds Deployment history from retained ReplicaSets.
- **Networking** — Services with DNS names, ClusterIP/external IPs, ports,
  selectors and backing endpoints (flagging empty endpoints), plus create and
  delete. Ingresses with TLS secret checks, per-backend health checks, an
  **Inspect** debugging panel with events, and validated create/edit/delete
  flows.
- **Config maps & Secrets** — Read ConfigMaps with one-click copy. Edit Secrets
  masked by default (plain-text or raw-base64 mode, form or raw YAML, binary
  values preserved untouched).
- **Cluster view & Events** — Cluster nodes with health, roles, versions and
  live CPU/memory rollups (`kubectl top nodes` equivalent, degrading gracefully
  without `metrics-server`), plus namespace events with a warnings-only filter.
- **Log viewer** — Live streaming with plain-text or regex search, match
  navigation (`Enter`/`Shift+Enter`), *only matches* filter, previous-container
  logs (`kubectl logs -p`), tail/timestamp/wrap/auto-scroll toggles, keyboard
  line navigation (`↑`/`↓`, `PageUp`/`PageDown`, `Ctrl+C`/`Ctrl+A`) and save to
  `.log`.
- **Live refresh & safe writes** — Optional Kubernetes watch auto-refresh
  (toggled in Settings). Every cluster write asks for explicit confirmation
  naming the active cluster and its environment badge.
- **Experimental tools** *(opt-in in Settings)* — Loopback-only TCP
  **Port forwarding** (`127.0.0.1`, collected across all connected clusters in
  the **Forwards** view), **JSON log field-order templates**, and pod DNS file
  inspection (`/etc/hosts`, `/etc/resolv.conf`).

## Quick start

Requires **Go 1.26+**, **Node.js 18+** and **Wails v3 CLI** (`v3.0.0`):

```bash
go install github.com/wailsapp/wails/v3/cmd/wails3@v3.0.0

mkdir -p frontend/dist && touch frontend/dist/index.html
wails3 generate bindings -d frontend/bindings

cd frontend && npm ci && npm run build && cd ..

go build -tags production -trimpath -ldflags="-w -s" -o build/bin/qbi .
```

See [Development, Building & Architecture](docs/development.md) for Linux
system libraries, Windows GUI build flags, tests and codebase layout.

## Documentation

- [Why QBI exists](docs/motivation.md) — background and accessibility goals
- [Development, Building & Architecture](docs/development.md) — prerequisites,
  building from source, testing and layer architecture
- [Logging, Settings & Security](docs/logging-and-security.md) — cluster safety
  guarantees, persisted settings and redacted diagnostic logs
- [AGENTS.md](AGENTS.md) — instructions and guardrails for LLM coding agents

## License

[MIT](LICENSE) © SeanTolstoyevski

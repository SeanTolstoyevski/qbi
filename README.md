# QBI

A lightweight, accessible desktop inspector for Kubernetes.

QBI gives you a fast, low-noise view of your clusters without charts,
dashboard clutter, or walls of auto-generated YAML — built keyboard-first for
screen-reader users, and comfortable for everyone.
[Read why it exists](docs/motivation.md).

> **Status:** `0.2.1-beta` — actively developed, built with Go, Vue 3 and Wails v3.

## What it does

- **Multi-cluster** — Load `~/.kube/config` or `KUBECONFIG` alongside any
  number of separate kubeconfig YAML files without merging context names.
  Switch between connected clusters on the fly, label them with aliases and
  environment badges, and pin favourites for one-click access.
- **Pods & live logs** — Inspect pod status, container states, metrics, YAML
  and interactive shell sessions. Stream container logs (including previous
  crashed instances) with plain-text or regex search, filtering and export.
- **Workloads** — View, scale, rolling-restart, roll back to any past revision,
  create or delete Deployments, StatefulSets, DaemonSets, Jobs and CronJobs,
  backed by durable rollout history.
- **Networking** — Inspect Services (DNS names, selectors and live backing
  endpoints) and Ingresses (TLS secrets, per-backend health checks and events),
  with validated create and edit flows.
- **Config maps & secrets** — Browse ConfigMaps and edit Secrets in plain-text,
  raw-base64 or YAML mode. Secret values stay masked until revealed and binary
  data is preserved untouched.
- **Nodes, metrics & events** — Cluster-wide and per-node CPU/memory usage
  when `metrics-server` is present, plus filterable namespace events.
- **Live watch & safe writes** — Optional real-time cluster watch. Every write
  action requires explicit confirmation naming the target cluster and
  environment.
- **Experimental tools** *(opt-in in Settings)* — Loopback-only TCP port
  forwarding across connected clusters, JSON log field-order templates, and
  in-pod DNS file inspection.

## Quick start

Requires **Go 1.26+**, **Node.js 18+** and **Wails v3 CLI** (`v3.1.0`):

```bash
go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0

mkdir -p frontend/dist && touch frontend/dist/index.html
wails3 generate bindings -d frontend/bindings

cd frontend && npm ci && npm run build && cd ..

go build -tags production -trimpath -ldflags="-w -s" -o build/bin/qbi .
```

See [Development, Building & Architecture](docs/development.md) for Linux
dependencies, Windows build flags, running tests and project layout.

## Documentation

- [Motivation](docs/motivation.md) — why QBI exists and its accessibility goals
- [Development, Building & Architecture](docs/development.md) — building from
  source, testing and codebase overview
- [Logging, Settings & Security](docs/logging-and-security.md) — safety
  guarantees, persisted preferences and redacted diagnostic logs
- [AGENTS.md](AGENTS.md) — guidelines for LLM coding agents

## License

[MIT](LICENSE) © SeanTolstoyevski

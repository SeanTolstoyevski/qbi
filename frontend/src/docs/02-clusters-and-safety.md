# Clusters & safety

## Multi-cluster isolation

- **Independent kubeconfigs** — Added kubeconfig YAML files are loaded separately rather than merged, so clusters sharing a context name (such as `default`) never overwrite each other.
- **Per-cluster memory** — Switching clusters remembers the last namespace you inspected for each cluster, tears down active watches and log streams, and keeps active port forwards running per cluster.
- **Timeouts & caps** — Cluster connect probes and exec auth plugins time out after 15 seconds; other API requests time out after 30 seconds, and resource lists are capped at 1000 items.

## Write confirmations & secrets

- **Every write asks first** — Creating, editing, scaling, restarting, rolling back or deleting resources opens a confirmation dialog that defaults to **No** and names the active cluster and its environment badge. Deleting a namespace additionally requires typing a confirmation phrase.
- **Secret handling** — Secret values are fetched only when opened, stay masked until revealed, and binary entries are preserved untouched across edits.

## Settings & diagnostic logs

- **No telemetry** — QBI talks only to the Kubernetes API servers in your kubeconfigs. Credentials are never copied; only file paths, cluster labels/pins and UI preferences are saved in your OS config directory (`qbi/settings.json`).
- **Redacted local logs** — Diagnostic logs (`qbi/logs/qbi.log`) redact IP addresses and sensitive keys (`token`, `secret`, `password`, `kubeconfig`, `server`, `host`) before writing.

# Logging, Settings & Security

## Security & cluster safety

- **No telemetry** — QBI talks only to your Kubernetes API servers using the credentials in your existing kubeconfig files. Credentials are never copied or stored; QBI only remembers file paths and local UI preferences.
- **Independent kubeconfig files** — Added YAML files are loaded separately rather than merged, so clusters that happen to share a context name (such as `default`) never overwrite or shadow each other.
- **Secret values stay local** — Values are fetched only when you open a secret, kept in memory, and masked until you reveal them. Binary values cannot be edited as text and survive updates untouched.
- **Every write is confirmed with the active cluster name** — All cluster mutations (creating, editing, scaling, restarting, rolling back or deleting resources) go through a native confirmation dialog that defaults to **No**, names the active cluster (and its environment badge, e.g. `Prod EU [PRODUCTION]`), and states what will happen (for example whether a controller will recreate a deleted pod or that deleting a StatefulSet retains its PVCs). Deleting a namespace additionally requires typing a confirmation phrase.
- **Loopback-only port forwarding** — Local listeners bind strictly to `127.0.0.1` (TCP only), never to external network interfaces.
- **Auth plugins can't hang the UI** — Exec auth plugins (`aws-eks`, `gke-gcloud-auth-plugin`, OIDC, …) and reachability probes are bounded by a 15-second timeout on connect; every other API call is bounded by 30 seconds.
- **Large clusters stay responsive** — List calls are capped at 1000 objects.

## Persisted settings

Preferences are stored in `<UserConfigDir>/qbi/settings.json` (e.g. `%AppData%\qbi\settings.json` on Windows, `~/.config/qbi/settings.json` on Linux):

- Added kubeconfig file paths
- Per-cluster aliases, environment badges (`production`, `staging`, `development`, `local`) and pinned quick-switch flags
- Auto-refresh toggle, welcome acknowledgment, experimental features toggle and JSON log templates

Last-used namespace per cluster is remembered locally in webview storage so switching clusters returns you to the namespace you were inspecting.

## Diagnostic logging

QBI keeps local diagnostic logs so failures (bad YAML, kube edge cases, misconfigurations, crashes) can be investigated after the fact. They are **never telemetry**, and the logging pipeline redacts sensitive values before writing.

- **Location:** `<UserConfigDir>/qbi/logs/qbi.log` (e.g. `%AppData%\qbi\logs\qbi.log` on Windows), rotating at 5 MB with one backup. Timestamps are UTC.
- **Profiles:** development builds log at `debug` level (and also print to stdout); production builds (`-tags production`) log `info` and above to the log file.
- **Config override:** place a `logging.json` next to `settings.json` in `<UserConfigDir>/qbi`, or point `QBI_LOG_CONFIG` at a config file; `QBI_LOG_LEVEL` overrides just the level. An unreadable or invalid config falls back to the built-in profile.

  ```json
  {
    "level": "debug",
    "outputs": [
      { "type": "stdout", "format": "text" },
      { "type": "file", "format": "json", "path": "logs/qbi.log" }
    ]
  }
  ```

- **Redaction is always on:** IP addresses anywhere in a record are replaced by a stable short hash, and values under sensitive keys (`cluster`, `context`, `server`, `host`, `kubeconfig`, `password`, `token`, `secret`, …) are masked. `client-go`'s own logging (`klog`) goes through the same pipeline.
- **Crash & frontend coverage:** Go panics are logged with a stack trace, and uncaught JavaScript errors are forwarded to the same redacted log.
- **Review before sharing:** redaction is best-effort, so always review a log before attaching it to an issue.

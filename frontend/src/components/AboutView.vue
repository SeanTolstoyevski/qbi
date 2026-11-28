<script setup>
import { ref, onMounted } from "vue";
import { api } from "../api.js";
import { Browser } from "@wailsio/runtime";

const GITHUB_URL = "https://github.com/SeanTolstoyevski/qbi";

const info = ref(null);
const error = ref("");

onMounted(async () => {
  try {
    info.value = await api.buildInfo();
  } catch (e) {
    error.value = String(e);
  }
});

function formatBuildTime(raw) {
  if (!raw || raw === "unknown") return "";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  const stamp = new Intl.DateTimeFormat(undefined, {
    timeZone: "UTC",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(d);
  return `${stamp} UTC`;
}

function openGitHub(e) {
  try {
    Browser.OpenURL(GITHUB_URL)?.catch?.(() => {});
    // Only swallow navigation when the runtime actually handled the link.
    e.preventDefault();
  } catch {
    /* no Wails shell: let the anchor navigate normally */
  }
}
</script>

<template>
  <p class="lead" style="max-width: 32rem">
    QBI is a lightweight Kubernetes inspector: 100% open source &amp; 100%
    accessible.
  </p>

  <div v-if="error" class="alert alert-danger" role="alert">{{ error }}</div>

  <dl class="row" style="max-width: 32rem">
    <dt class="col-sm-3">Version</dt>
    <dd class="col-sm-9">{{ info?.version || "…" }}</dd>

    <dt class="col-sm-3">Commit</dt>
    <dd class="col-sm-9">{{ info?.commit || "…" }}</dd>

    <dt class="col-sm-3">Build</dt>
    <dd class="col-sm-9">{{ formatBuildTime(info?.buildTime) || "…" }}</dd>
  </dl>

  <p class="mb-0">
    <a :href="GITHUB_URL" @click="openGitHub">
      SeanTolstoyevski/qbi on GitHub
    </a>
  </p>

  <h2 class="h6 mt-4 mb-2">Keyboard shortcuts</h2>
  <ul class="small mb-0" style="max-width: 32rem">
    <li>
      <kbd>Ctrl</kbd>+<kbd>1</kbd> to <kbd>5</kbd> — switch between Cluster,
      Namespace, Settings, About and Forwards.
    </li>
    <li><kbd>Ctrl</kbd>+<kbd>K</kbd> — focus the cluster switcher.</li>
    <li><kbd>Ctrl</kbd>+<kbd>E</kbd> — focus the namespace list.</li>
    <li>
      In the log viewer: <kbd>Ctrl</kbd>+<kbd>F</kbd> searches (<kbd>Enter</kbd>
      / <kbd>Shift</kbd>+<kbd>Enter</kbd> to jump between matches),
      <kbd>↑</kbd>/<kbd>↓</kbd> and <kbd>PageUp</kbd>/<kbd>PageDown</kbd>
      navigate lines, <kbd>Ctrl</kbd>+<kbd>C</kbd> copies the focused line (or
      all when no line is focused), <kbd>Ctrl</kbd>+<kbd>A</kbd> copies all,
      <kbd>Esc</kbd> closes the panel.
    </li>
    <li>
      In lists (namespaces, secrets, config maps): <kbd>↑</kbd>/<kbd>↓</kbd>
      move, <kbd>Enter</kbd> selects, <kbd>Ctrl</kbd>+<kbd>C</kbd> copies a
      namespace name, type to jump to a matching name.
    </li>
  </ul>
</template>

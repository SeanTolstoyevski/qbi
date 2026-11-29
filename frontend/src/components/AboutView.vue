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
</template>

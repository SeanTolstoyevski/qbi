<script setup>
import { ref, computed, nextTick } from "vue";
import { useStore } from "../store.js";
import {
  useClusters,
  ENV_OPTIONS,
  envMeta,
  clusterDisplayName,
} from "../useClusters.js";
import { useReturnFocus } from "../useReturnFocus.js";

/*
 * Accessible modal for managing multiple kubeconfig files and clusters:
 *   - Clusters tab: connect/switch, reconnect, disconnect, pin to quick-switch
 *     bar, and set a friendly alias + environment badge (Production, Staging,
 *     Development, Local).
 *   - Kubeconfig files tab: add one or more YAML files, refresh, or remove
 *     explicitly added files from QBI (never deleting files from disk).
 */

const props = defineProps({
  opener: { type: Object, default: null },
});

const emit = defineEmits(["close"]);

const { state } = useStore();
const {
  loadingCatalog,
  refreshCatalog,
  switchCluster,
  reconnectCluster,
  disconnectCluster,
  addKubeconfigFiles,
  removeKubeconfigSource,
  updateClusterPrefs,
} = useClusters();

const headingEl = ref(null);
let aliasInputEl = null;
function setAliasInput(el) {
  aliasInputEl = el;
}
const activeTab = ref("clusters"); // "clusters" | "files"
const filter = ref("");
const editingId = ref("");
const draftAlias = ref("");
const draftEnv = ref("");
const savingPrefs = ref(false);

useReturnFocus({
  focusTarget: headingEl,
  opener: props.opener,
  onClose: () => emit("close"),
});

const filteredClusters = computed(() => {
  const q = filter.value.trim().toLowerCase();
  if (!q) return state.clusters;
  return state.clusters.filter(
    (c) =>
      clusterDisplayName(c).toLowerCase().includes(q) ||
      (c.name || "").toLowerCase().includes(q) ||
      (c.sourceLabel || "").toLowerCase().includes(q) ||
      (c.server || "").toLowerCase().includes(q) ||
      (c.environment || "").toLowerCase().includes(q),
  );
});

const sourceKindLabel = {
  explicit: "Added file",
  env: "KUBECONFIG",
  default: "Default",
};

function startEdit(c) {
  editingId.value = c.id;
  draftAlias.value = c.alias || "";
  draftEnv.value = c.environment || "";
  nextTick(() => aliasInputEl?.focus());
}

function cancelEdit() {
  editingId.value = "";
}

async function saveEdit(c) {
  savingPrefs.value = true;
  try {
    const res = await updateClusterPrefs(c.id, {
      alias: draftAlias.value.trim(),
      environment: draftEnv.value,
      pinned: !!c.pinned,
    });
    if (res) editingId.value = "";
  } finally {
    savingPrefs.value = false;
  }
}

async function togglePin(c) {
  await updateClusterPrefs(c.id, {
    alias: c.alias || "",
    environment: c.environment || "",
    pinned: !c.pinned,
  });
}

async function onConnectOrSwitch(c) {
  const ok = await switchCluster(c.id);
  if (ok) emit("close");
}

function onKeydown(e) {
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    if (editingId.value) {
      cancelEdit();
    } else {
      emit("close");
    }
  }
}
</script>

<template>
  <div class="cluster-modal-backdrop" @click.self="emit('close')">
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cluster-manager-title"
      class="cluster-modal-dialog shadow-lg"
      @keydown="onKeydown"
    >
      <div class="d-flex align-items-center justify-content-between gap-2 mb-3">
        <h2
          id="cluster-manager-title"
          ref="headingEl"
          class="h5 mb-0"
          tabindex="-1"
        >
          Manage clusters
        </h2>
        <button
          type="button"
          class="btn-close"
          aria-label="Close cluster manager"
          @click="emit('close')"
        ></button>
      </div>

      <div
        class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3"
      >
        <ul class="nav nav-tabs mb-0" role="tablist">
          <li class="nav-item" role="presentation">
            <button
              id="cm-tab-clusters"
              type="button"
              role="tab"
              class="nav-link py-1 px-3"
              :class="{ active: activeTab === 'clusters' }"
              :aria-selected="activeTab === 'clusters'"
              aria-controls="cm-panel-clusters"
              @click="activeTab = 'clusters'"
            >
              Clusters
              <span class="badge text-bg-secondary ms-1">{{
                state.clusters.length
              }}</span>
            </button>
          </li>
          <li class="nav-item" role="presentation">
            <button
              id="cm-tab-files"
              type="button"
              role="tab"
              class="nav-link py-1 px-3"
              :class="{ active: activeTab === 'files' }"
              :aria-selected="activeTab === 'files'"
              aria-controls="cm-panel-files"
              @click="activeTab = 'files'"
            >
              Kubeconfig files
              <span class="badge text-bg-secondary ms-1">{{
                state.sources.length
              }}</span>
            </button>
          </li>
        </ul>

        <div class="d-flex gap-2">
          <button
            type="button"
            class="btn btn-sm btn-outline-primary"
            @click="addKubeconfigFiles"
          >
            <i class="bi bi-file-earmark-plus me-1" aria-hidden="true"></i>
            Add kubeconfig…
          </button>
          <button
            type="button"
            class="btn btn-sm btn-outline-secondary"
            :disabled="loadingCatalog"
            @click="refreshCatalog({ announceCount: true })"
          >
            <i class="bi bi-arrow-clockwise me-1" aria-hidden="true"></i>
            Refresh
          </button>
        </div>
      </div>

      <div
        v-if="state.clusterError"
        class="alert alert-danger py-2 small"
        role="alert"
      >
        {{ state.clusterError }}
      </div>

      <div
        v-show="activeTab === 'clusters'"
        id="cm-panel-clusters"
        role="tabpanel"
        aria-labelledby="cm-tab-clusters"
        class="cluster-modal-body"
      >
        <div v-if="state.clusters.length > 4" class="mb-2">
          <label for="cm-cluster-filter" class="visually-hidden"
            >Filter clusters</label
          >
          <input
            id="cm-cluster-filter"
            v-model="filter"
            type="search"
            class="form-control form-control-sm"
            placeholder="Filter by name, environment, file or server…"
            autocomplete="off"
          />
        </div>

        <p v-if="state.clusters.length === 0" class="text-muted small mb-0">
          No clusters found yet. Use <strong>Add kubeconfig…</strong> to add one
          or more YAML kubeconfig files.
        </p>
        <p
          v-else-if="filteredClusters.length === 0"
          class="text-muted small mb-0"
        >
          No clusters match “{{ filter }}”.
        </p>

        <ul v-else class="list-group list-group-flush">
          <li
            v-for="c in filteredClusters"
            :key="c.id"
            class="list-group-item px-0 py-2"
          >
            <div
              class="d-flex flex-wrap align-items-start justify-content-between gap-2"
            >
              <div class="min-w-0">
                <div class="d-flex flex-wrap align-items-center gap-2">
                  <strong class="text-break">{{
                    clusterDisplayName(c)
                  }}</strong>
                  <span
                    v-if="envMeta(c.environment)"
                    class="badge"
                    :class="envMeta(c.environment).badgeClass"
                    >{{ envMeta(c.environment).label }}</span
                  >
                  <span v-if="c.active" class="badge text-bg-primary"
                    >Active<template v-if="c.serverVersion">
                      · {{ c.serverVersion }}</template
                    ></span
                  >
                  <span v-else-if="c.connected" class="badge text-bg-success"
                    >Connected<template v-if="c.serverVersion">
                      · {{ c.serverVersion }}</template
                    ></span
                  >
                  <span v-else class="badge text-bg-secondary"
                    >Disconnected</span
                  >
                  <span
                    v-if="c.pinned"
                    class="badge text-bg-light border text-body"
                  >
                    Pinned
                  </span>
                </div>

                <div
                  class="small text-body-secondary mt-1 d-flex flex-wrap gap-2"
                >
                  <span v-if="c.alias && c.alias !== c.name">
                    Context: <code>{{ c.name }}</code>
                  </span>
                  <span>
                    Source: <code>{{ c.sourceLabel }}</code>
                  </span>
                  <span
                    v-if="c.server"
                    class="text-truncate"
                    style="max-width: 22rem"
                    :title="c.server"
                  >
                    {{ c.server }}
                  </span>
                </div>
              </div>

              <div class="d-flex flex-wrap align-items-center gap-1">
                <button
                  v-if="!c.active"
                  type="button"
                  class="btn btn-sm btn-primary"
                  :disabled="!!state.switchingClusterId"
                  @click="onConnectOrSwitch(c)"
                >
                  <span
                    v-if="state.switchingClusterId === c.id"
                    class="spinner-border spinner-border-sm me-1"
                    aria-hidden="true"
                  ></span>
                  {{ c.connected ? "Switch" : "Connect"
                  }}<span class="visually-hidden"
                    >&nbsp;{{ clusterDisplayName(c) }}</span
                  >
                </button>
                <button
                  v-else
                  type="button"
                  class="btn btn-sm btn-outline-primary"
                  :disabled="!!state.switchingClusterId"
                  @click="reconnectCluster(c.id)"
                >
                  <span
                    v-if="state.switchingClusterId === c.id"
                    class="spinner-border spinner-border-sm me-1"
                    aria-hidden="true"
                  ></span>
                  Reconnect<span class="visually-hidden"
                    >&nbsp;{{ clusterDisplayName(c) }}</span
                  >
                </button>

                <button
                  v-if="c.connected"
                  type="button"
                  class="btn btn-sm btn-outline-secondary"
                  :disabled="!!state.switchingClusterId"
                  @click="disconnectCluster(c.id)"
                >
                  Disconnect<span class="visually-hidden"
                    >&nbsp;{{ clusterDisplayName(c) }}</span
                  >
                </button>

                <button
                  type="button"
                  class="btn btn-sm btn-outline-secondary"
                  :aria-pressed="c.pinned"
                  @click="togglePin(c)"
                >
                  {{ c.pinned ? "Unpin" : "Pin"
                  }}<span class="visually-hidden"
                    >&nbsp;{{ clusterDisplayName(c) }}</span
                  >
                </button>

                <button
                  type="button"
                  class="btn btn-sm btn-outline-secondary"
                  :aria-expanded="editingId === c.id"
                  @click="editingId === c.id ? cancelEdit() : startEdit(c)"
                >
                  Edit<span class="visually-hidden"
                    >&nbsp;{{ clusterDisplayName(c) }}</span
                  >
                </button>
              </div>
            </div>

            <form
              v-if="editingId === c.id"
              class="border rounded p-2 mt-2 bg-body-tertiary"
              @submit.prevent="saveEdit(c)"
            >
              <div class="row g-2 align-items-end">
                <div class="col-sm-5">
                  <label :for="`alias-${c.id}`" class="form-label small mb-1"
                    >Display alias (optional)</label
                  >
                  <input
                    :id="`alias-${c.id}`"
                    :ref="setAliasInput"
                    v-model="draftAlias"
                    type="text"
                    class="form-control form-control-sm"
                    :placeholder="c.name"
                    autocomplete="off"
                  />
                </div>
                <div class="col-sm-4">
                  <label :for="`env-${c.id}`" class="form-label small mb-1"
                    >Environment badge</label
                  >
                  <select
                    :id="`env-${c.id}`"
                    v-model="draftEnv"
                    class="form-select form-select-sm"
                  >
                    <option
                      v-for="opt in ENV_OPTIONS"
                      :key="opt.value"
                      :value="opt.value"
                    >
                      {{ opt.label }}
                    </option>
                  </select>
                </div>
                <div class="col-sm-3 d-flex gap-1">
                  <button
                    type="submit"
                    class="btn btn-sm btn-primary"
                    :disabled="savingPrefs"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm btn-outline-secondary"
                    @click="cancelEdit"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </form>
          </li>
        </ul>
      </div>

      <div
        v-show="activeTab === 'files'"
        id="cm-panel-files"
        role="tabpanel"
        aria-labelledby="cm-tab-files"
        class="cluster-modal-body"
      >
        <p class="small text-body-secondary mb-2">
          Each kubeconfig file is loaded independently, so files that share a
          context name like <code>default</code> stay separate. Removing a file
          only unlists it from QBI; the file on disk is untouched.
        </p>

        <p v-if="state.sources.length === 0" class="text-muted small mb-0">
          No kubeconfig sources configured.
        </p>

        <ul v-else class="list-group list-group-flush">
          <li
            v-for="src in state.sources"
            :key="src.id"
            class="list-group-item px-0 py-2 d-flex flex-wrap align-items-center justify-content-between gap-2"
          >
            <div class="min-w-0">
              <div class="d-flex flex-wrap align-items-center gap-2">
                <span class="badge text-bg-secondary">{{
                  sourceKindLabel[src.source] || src.source
                }}</span>
                <code class="text-break">{{ src.path }}</code>
              </div>
              <div class="small mt-1">
                <span v-if="!src.exists" class="text-warning">
                  File not found
                </span>
                <span v-else-if="src.error" class="text-danger">
                  Read error: {{ src.error }}
                </span>
                <span v-else class="text-body-secondary">
                  {{ src.contextCount }}
                  {{ src.contextCount === 1 ? "context" : "contexts" }}
                </span>
              </div>
            </div>

            <button
              v-if="src.source === 'explicit'"
              type="button"
              class="btn btn-sm btn-outline-danger"
              @click="removeKubeconfigSource(src.id)"
            >
              Remove<span class="visually-hidden">&nbsp;{{ src.path }}</span>
            </button>
          </li>
        </ul>
      </div>

      <div class="d-flex justify-content-end mt-3 pt-2 border-top">
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          @click="emit('close')"
        >
          Close
        </button>
      </div>
    </div>
  </div>
</template>

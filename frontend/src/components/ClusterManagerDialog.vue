<script setup>
import { ref, computed, nextTick, watch } from "vue";
import { useStore } from "../store.js";
import {
  useClusters,
  ENV_OPTIONS,
  envMeta,
  clusterDisplayName,
  matchesClusterQuery,
} from "../useClusters.js";
import { useReturnFocus } from "../useReturnFocus.js";
import { useActionMenu } from "../useActionMenu.js";
import { copyToClipboard } from "../clipboard.js";

/*
 * Accessible modal for managing multiple kubeconfig files and clusters:
 *   - Clusters tab: clean rows with one primary Connect/Switch action, a direct
 *     pin toggle and a per-row action menu (reconnect, disconnect, pin/unpin,
 *     edit alias + environment, copy context name).
 *   - Kubeconfig files tab: add one or more YAML files, refresh, or remove
 *     explicitly added files from QBI (never deleting files from disk).
 *
 * Actions live in a menu instead of a wall of framed buttons, matching the
 * namespace and workload list menus used elsewhere in the app.
 */

const props = defineProps({
  opener: { type: Object, default: null },
});

const emit = defineEmits(["close"]);

const { state } = useStore();
const {
  loadingCatalog,
  pinnedClusters,
  refreshCatalog,
  switchCluster,
  reconnectCluster,
  disconnectCluster,
  addKubeconfigFiles,
  removeKubeconfigSource,
  updateClusterPrefs,
  setClusterPinned,
} = useClusters();

const dialogEl = ref(null);
const headingEl = ref(null);
const tabRefs = {};
const aliasInputEl = ref(null);
const rowMenuTriggers = {};
const menuEl = ref(null);

function setTabRef(name, el) {
  if (el) tabRefs[name] = el;
  else delete tabRefs[name];
}

function setRowMenuTrigger(id, el) {
  if (el) rowMenuTriggers[id] = el;
  else delete rowMenuTriggers[id];
}

function setAliasInput(el) {
  aliasInputEl.value = el;
}

const { menuOpen, openMenu, closeMenu, onMenuKeydown } = useActionMenu(null, {
  triggerRefs: rowMenuTriggers,
  getMenu: () => menuEl.value,
});

const tabs = ["clusters", "files"];
const activeTab = ref("clusters"); // "clusters" | "files"
const filter = ref("");
const editingId = ref("");
const draftAlias = ref("");
const draftEnv = ref("");
const savingPrefs = ref(false);
const pinningId = ref("");

useReturnFocus({
  focusTarget: headingEl,
  opener: props.opener,
  onClose: () => emit("close"),
});

const filteredClusters = computed(() =>
  state.clusters.filter((c) => matchesClusterQuery(c, filter.value)),
);

const menuCluster = computed(
  () => state.clusters.find((c) => c.id === menuOpen.value) || null,
);

const menuClusterName = computed(
  () => clusterDisplayName(menuCluster.value) || "cluster",
);

const pinnedIndexById = computed(() => {
  const m = new Map();
  pinnedClusters.value.forEach((c, idx) => m.set(c.id, idx));
  return m;
});

function pinnedSlot(clusterId) {
  const idx = pinnedIndexById.value.get(clusterId);
  return idx !== undefined && idx < 9 ? idx : null;
}

function isCurrent(cluster) {
  return !!state.connected && cluster.id === state.activeClusterId;
}

const sourceKindLabel = {
  explicit: "Added file",
  env: "KUBECONFIG",
  default: "Default",
};

function closeRowMenu(options) {
  if (menuOpen.value) closeMenu(menuOpen.value, options);
}

function selectTab(name) {
  if (name === activeTab.value) return;
  closeRowMenu({ skipFocus: true });
  cancelEdit({ restoreFocus: false });
  activeTab.value = name;
}

function onTabKeydown(e) {
  const i = tabs.indexOf(activeTab.value);
  let next = null;
  switch (e.key) {
    case "ArrowRight":
      next = tabs[(i + 1) % tabs.length];
      break;
    case "ArrowLeft":
      next = tabs[(i - 1 + tabs.length) % tabs.length];
      break;
    case "Home":
      next = tabs[0];
      break;
    case "End":
      next = tabs[tabs.length - 1];
      break;
    default:
      return;
  }
  e.preventDefault();
  selectTab(next);
  nextTick(() => tabRefs[next]?.focus());
}

function startEdit(c) {
  closeRowMenu({ skipFocus: true });
  editingId.value = c.id;
  draftAlias.value = c.alias || "";
  draftEnv.value = c.environment || "";
  nextTick(() => aliasInputEl.value?.focus());
}

function cancelEdit({ restoreFocus = true } = {}) {
  const id = editingId.value;
  editingId.value = "";
  if (id && restoreFocus) {
    nextTick(() => rowMenuTriggers[id]?.focus());
  }
}

async function saveEdit(c) {
  savingPrefs.value = true;
  try {
    const res = await updateClusterPrefs(c.id, {
      alias: draftAlias.value.trim(),
      environment: draftEnv.value,
      pinned: !!c.pinned,
    });
    if (res) {
      editingId.value = "";
      nextTick(() => rowMenuTriggers[c.id]?.focus());
    }
  } finally {
    savingPrefs.value = false;
  }
}

async function togglePin(c) {
  if (!c || pinningId.value) return;
  pinningId.value = c.id;
  try {
    await setClusterPinned(c, !c.pinned);
  } finally {
    pinningId.value = "";
  }
}

async function onConnectOrSwitch(c) {
  closeRowMenu({ skipFocus: true });
  const ok = await switchCluster(c.id);
  if (ok) emit("close");
}

async function connectFromMenu(c) {
  closeMenu(c.id, { skipFocus: true });
  const ok = await switchCluster(c.id);
  if (ok) emit("close");
  else nextTick(() => rowMenuTriggers[c.id]?.focus());
}

async function reconnectFromMenu(c) {
  closeMenu(c.id);
  await reconnectCluster(c.id);
}

async function disconnectFromMenu(c) {
  closeMenu(c.id);
  await disconnectCluster(c.id);
}

function editFromMenu(c) {
  startEdit(c);
}

async function pinFromMenu(c) {
  closeMenu(c.id);
  await togglePin(c);
}

function copyContextFromMenu(c) {
  const name = c.name;
  closeMenu(c.id);
  copyToClipboard(name, `Context ${name}`);
}

function toggleRowMenu(c) {
  if (menuOpen.value === c.id) closeMenu(c.id);
  else openMenu(c.id);
}

// The menu is teleported outside the dialog, so stop global shortcuts from
// leaking out of it while its items have focus.
function onRowMenuKeydown(e, key) {
  if (e.key === "Tab") {
    e.preventDefault();
    e.stopPropagation();
    closeMenu(key);
    return;
  }
  if (!["Escape", "ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
    e.stopPropagation();
  }
  onMenuKeydown(e, key);
}

watch(filter, () => {
  if (menuOpen.value) closeMenu(menuOpen.value, { skipFocus: true });
});

async function onRemoveSource(src) {
  const ok = await removeKubeconfigSource(src.id);
  if (ok) {
    nextTick(() => {
      if (!dialogEl.value?.contains(document.activeElement)) {
        headingEl.value?.focus();
      }
    });
  }
}

function trapTab(e) {
  const dialog = dialogEl.value;
  if (!dialog) return;
  const focusables = [
    ...dialog.querySelectorAll(
      'button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])',
    ),
  ].filter(
    (el) =>
      !el.disabled &&
      el.tabIndex >= 0 &&
      !el.closest('[style*="display: none"]'),
  );
  if (focusables.length === 0) return;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const active = document.activeElement;
  const listed = dialog.contains(active) && focusables.includes(active);
  if (!listed) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  } else if (e.shiftKey && active === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

function onKeydown(e) {
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    if (menuOpen.value) {
      closeMenu(menuOpen.value);
    } else if (editingId.value) {
      cancelEdit();
    } else {
      emit("close");
    }
    return;
  }
  if (e.key === "Tab") {
    if (e.ctrlKey || e.metaKey || e.altKey) {
      e.preventDefault();
    } else {
      trapTab(e);
    }
    e.stopPropagation();
    return;
  }
  e.stopPropagation();
}
</script>

<template>
  <div class="cluster-modal-backdrop" @click.self="emit('close')">
    <div
      ref="dialogEl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cluster-manager-title"
      class="cluster-modal-dialog shadow-lg"
      @keydown="onKeydown"
    >
      <header
        class="d-flex align-items-start justify-content-between gap-3 mb-3"
      >
        <div>
          <h2
            id="cluster-manager-title"
            ref="headingEl"
            class="h5 mb-1"
            tabindex="-1"
          >
            Manage clusters
          </h2>
          <p class="small text-body-secondary mb-0">
            Connect to a cluster, pin the ones you use most, or give a long
            context name a short alias.
          </p>
        </div>
        <button
          type="button"
          class="btn-close flex-shrink-0"
          aria-label="Close cluster manager"
          @click="emit('close')"
        ></button>
      </header>

      <div
        class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3"
      >
        <ul
          class="nav nav-tabs mb-0"
          role="tablist"
          aria-label="Cluster management sections"
          @keydown="onTabKeydown"
        >
          <li class="nav-item" role="presentation">
            <button
              id="cm-tab-clusters"
              :ref="(el) => setTabRef('clusters', el)"
              type="button"
              role="tab"
              class="nav-link py-1 px-3"
              :class="{ active: activeTab === 'clusters' }"
              :tabindex="activeTab === 'clusters' ? 0 : -1"
              :aria-selected="activeTab === 'clusters'"
              aria-controls="cm-panel-clusters"
              @click="selectTab('clusters')"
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
              :ref="(el) => setTabRef('files', el)"
              type="button"
              role="tab"
              class="nav-link py-1 px-3"
              :class="{ active: activeTab === 'files' }"
              :tabindex="activeTab === 'files' ? 0 : -1"
              :aria-selected="activeTab === 'files'"
              aria-controls="cm-panel-files"
              @click="selectTab('files')"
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

        <div
          v-if="state.clusters.length === 0"
          class="cluster-empty text-center text-body-secondary py-4"
        >
          <i class="bi bi-diagram-3 fs-3 d-block mb-2" aria-hidden="true"></i>
          <p class="small mb-2">No clusters found yet.</p>
          <button
            type="button"
            class="btn btn-sm btn-primary"
            @click="addKubeconfigFiles"
          >
            <i class="bi bi-file-earmark-plus me-1" aria-hidden="true"></i>
            Add kubeconfig…
          </button>
        </div>

        <p
          v-else-if="filteredClusters.length === 0"
          class="text-muted small mb-0"
        >
          No clusters match “{{ filter }}”.
        </p>

        <ul v-else class="list-group cluster-manager-list">
          <li
            v-for="c in filteredClusters"
            :key="c.id"
            class="list-group-item cluster-manager-row"
            :class="{ 'is-current': isCurrent(c) }"
          >
            <div class="d-flex align-items-center gap-2">
              <span
                v-if="isCurrent(c) && state.switchingClusterId === c.id"
                class="spinner-border spinner-border-sm flex-shrink-0"
                aria-hidden="true"
              ></span>
              <span
                v-else
                class="cluster-dot flex-shrink-0"
                :class="{ 'cluster-dot--connected': c.connected }"
                aria-hidden="true"
              ></span>

              <div class="min-w-0 flex-grow-1">
                <div class="d-flex align-items-center gap-2 min-w-0">
                  <span
                    class="cluster-manager-name text-truncate fw-semibold"
                    :title="clusterDisplayName(c)"
                    >{{ clusterDisplayName(c) }}</span
                  >
                  <kbd
                    v-if="pinnedSlot(c.id) !== null"
                    class="cluster-kbd flex-shrink-0"
                    >Ctrl+Alt+{{ pinnedSlot(c.id) + 1 }}</kbd
                  >
                  <span
                    v-if="envMeta(c.environment)"
                    class="badge flex-shrink-0"
                    :class="envMeta(c.environment).badgeClass"
                    >{{ envMeta(c.environment).label }}</span
                  >
                  <span
                    v-if="isCurrent(c)"
                    class="badge text-bg-primary flex-shrink-0"
                    >Active<template v-if="c.serverVersion">
                      · {{ c.serverVersion }}</template
                    ></span
                  >
                  <span
                    v-else-if="c.connected"
                    class="badge text-bg-success flex-shrink-0"
                    >Connected<template v-if="c.serverVersion">
                      · {{ c.serverVersion }}</template
                    ></span
                  >
                </div>

                <div
                  class="cluster-manager-meta small text-body-secondary d-flex flex-wrap gap-3 mt-1"
                >
                  <span
                    v-if="c.alias && c.alias !== c.name"
                    class="text-truncate"
                    :title="`Context: ${c.name}`"
                  >
                    Context: <code>{{ c.name }}</code>
                  </span>
                  <span
                    class="text-truncate"
                    :title="`Source: ${c.sourceLabel}`"
                  >
                    Source: <code>{{ c.sourceLabel }}</code>
                  </span>
                  <span v-if="c.server" class="text-truncate" :title="c.server">
                    {{ c.server }}
                  </span>
                </div>
              </div>

              <div
                class="cluster-manager-actions d-flex align-items-center gap-1 flex-shrink-0"
              >
                <button
                  v-if="!isCurrent(c)"
                  type="button"
                  class="cluster-row-action"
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
                  type="button"
                  class="cluster-pin-toggle"
                  :class="{ 'is-pinned': c.pinned }"
                  :aria-pressed="c.pinned"
                  :aria-label="`Pin ${clusterDisplayName(c)} to the header`"
                  :title="c.pinned ? 'Unpin from header' : 'Pin to header'"
                  :disabled="!!pinningId || !!state.switchingClusterId"
                  @click="togglePin(c)"
                >
                  <span
                    v-if="pinningId === c.id"
                    class="spinner-border spinner-border-sm"
                    aria-hidden="true"
                  ></span>
                  <i
                    v-else
                    class="bi"
                    :class="c.pinned ? 'bi-pin-angle-fill' : 'bi-pin-angle'"
                    aria-hidden="true"
                  ></i>
                </button>

                <button
                  :ref="(el) => setRowMenuTrigger(c.id, el)"
                  type="button"
                  class="cluster-pin-toggle cluster-row-menu-btn"
                  :aria-expanded="menuOpen === c.id"
                  :aria-label="`Actions for ${clusterDisplayName(c)}`"
                  aria-haspopup="menu"
                  @click="toggleRowMenu(c)"
                >
                  <i class="bi bi-three-dots-vertical" aria-hidden="true"></i>
                </button>
              </div>
            </div>

            <form
              v-if="editingId === c.id"
              class="cluster-edit-panel mt-2 pt-2 border-top"
              @submit.prevent="saveEdit(c)"
            >
              <p class="small text-body-secondary mb-2 text-break">
                Context <code>{{ c.name }}</code>
              </p>
              <div class="row g-2 align-items-end">
                <div class="col-sm-5">
                  <label :for="`alias-${c.id}`" class="form-label small mb-1"
                    >Display alias</label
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
                  <div class="form-text">
                    Leave empty to use the context name.
                  </div>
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
                <div class="col-sm-3 d-flex justify-content-end gap-2">
                  <button
                    type="button"
                    class="btn btn-sm btn-link text-decoration-none"
                    @click="cancelEdit()"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    class="btn btn-sm btn-primary"
                    :disabled="savingPrefs"
                  >
                    Save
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

        <div
          v-if="state.sources.length === 0"
          class="cluster-empty text-center text-body-secondary py-4"
        >
          <i
            class="bi bi-folder2-open fs-3 d-block mb-2"
            aria-hidden="true"
          ></i>
          <p class="small mb-0">No kubeconfig sources configured.</p>
        </div>

        <ul v-else class="list-group cluster-manager-list">
          <li
            v-for="src in state.sources"
            :key="src.id"
            class="list-group-item cluster-manager-row d-flex flex-wrap align-items-center justify-content-between gap-2"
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
              class="btn btn-sm btn-link link-danger text-decoration-none flex-shrink-0"
              @click="onRemoveSource(src)"
            >
              <i class="bi bi-trash3 me-1" aria-hidden="true"></i>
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

    <Teleport to="body">
      <div
        v-if="menuOpen && menuCluster"
        ref="menuEl"
        role="menu"
        :aria-label="`Actions for ${menuClusterName}`"
        class="dropdown-menu show cluster-row-menu"
        @keydown="onRowMenuKeydown($event, menuOpen)"
      >
        <button
          v-if="isCurrent(menuCluster)"
          type="button"
          role="menuitem"
          class="dropdown-item"
          :disabled="!!state.switchingClusterId"
          @click="reconnectFromMenu(menuCluster)"
        >
          <i class="bi bi-arrow-clockwise me-2" aria-hidden="true"></i>
          Reconnect
        </button>
        <button
          v-else
          type="button"
          role="menuitem"
          class="dropdown-item"
          :disabled="!!state.switchingClusterId"
          @click="connectFromMenu(menuCluster)"
        >
          <i
            class="bi me-2"
            :class="menuCluster.connected ? 'bi-arrow-left-right' : 'bi-plug'"
            aria-hidden="true"
          ></i>
          {{ menuCluster.connected ? "Switch to this cluster" : "Connect" }}
        </button>

        <button
          v-if="menuCluster.connected"
          type="button"
          role="menuitem"
          class="dropdown-item"
          :disabled="!!state.switchingClusterId"
          @click="disconnectFromMenu(menuCluster)"
        >
          <i class="bi bi-x-circle me-2" aria-hidden="true"></i>
          Disconnect
        </button>

        <div role="separator" class="dropdown-divider"></div>

        <button
          type="button"
          role="menuitem"
          class="dropdown-item"
          :disabled="!!pinningId || !!state.switchingClusterId"
          @click="pinFromMenu(menuCluster)"
        >
          <i
            class="bi me-2"
            :class="menuCluster.pinned ? 'bi-pin-angle-fill' : 'bi-pin-angle'"
            aria-hidden="true"
          ></i>
          {{ menuCluster.pinned ? "Unpin from header" : "Pin to header" }}
        </button>

        <button
          type="button"
          role="menuitem"
          class="dropdown-item"
          @click="editFromMenu(menuCluster)"
        >
          <i class="bi bi-pencil me-2" aria-hidden="true"></i>
          Edit alias &amp; environment…
        </button>

        <div role="separator" class="dropdown-divider"></div>

        <button
          type="button"
          role="menuitem"
          class="dropdown-item"
          @click="copyContextFromMenu(menuCluster)"
        >
          <i class="bi bi-clipboard me-2" aria-hidden="true"></i>
          Copy context name
        </button>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import { ref, computed, watch, nextTick, onBeforeUnmount } from "vue";
import { api } from "../api.js";
// Import Modal from its own module, not the package root: the root bundle
// evaluates every Bootstrap component and registers ALL data-api listeners
// (including Dropdown's document-level keydown handler for .dropdown-menu,
// which throws on this app's custom action menus).
import Modal from "bootstrap/js/src/modal.js";
import { useStore } from "../store.js";
import { copyToClipboard } from "../clipboard.js";
import { useActionMenu } from "../useActionMenu.js";
import ListBox from "./ListBox.vue";

const { state, announce, setNamespace } = useStore();

const namespaces = ref([]);
const loading = ref(false);
const error = ref("");
const filter = ref("");
const deleting = ref(false);
const pendingDelete = ref(null);
const typedPhrase = ref("");
const confirmModalEl = ref(null);
const typedInputRef = ref(null);
let confirmModal = null;
let confirmedDelete = null; // set when the phrase matches; acted on once hidden
let loadSeq = 0;

const activeClusterLabel = computed(
  () => state.activeCluster?.displayName || state.context?.name || "",
);

async function load() {
  if (!state.connected) return;
  const seq = ++loadSeq;
  const epoch = state.connectionEpoch;
  loading.value = true;
  error.value = "";
  try {
    const list = await api.listNamespaces();
    if (seq !== loadSeq || epoch !== state.connectionEpoch) return;
    namespaces.value = list || [];
    announce(`${namespaces.value.length} namespaces loaded.`);
  } catch (e) {
    if (seq !== loadSeq || epoch !== state.connectionEpoch) return;
    error.value = String(e);
    announce(`Failed to load namespaces: ${error.value}`, "assertive");
  } finally {
    if (seq === loadSeq && epoch === state.connectionEpoch) {
      loading.value = false;
    }
  }
}

const options = computed(() => {
  const q = filter.value.trim().toLowerCase();
  return namespaces.value
    .filter((ns) => !q || ns.name.toLowerCase().includes(q))
    .map((ns) => ({
      value: ns.name,
      label: ns.name,
      description: `${ns.status} · ${ns.age}`,
      descriptionClass: ns.status === "Terminating" ? "text-warning" : "",
    }));
});

function select(name) {
  setNamespace(name);
  announce(`Namespace ${name} selected.`);
}

const listBoxRef = ref(null);
const menuRef = ref(null);
const menuX = ref(0);
const menuY = ref(0);
let firstMenuItem = null;

function setFirstMenuItem(el) {
  firstMenuItem = el;
}

const { menuOpen, closeMenu, onMenuKeydown } = useActionMenu(null, {
  getTrigger: () => listBoxRef.value?.activeOptionEl(),
  getMenu: () => menuRef.value,
});

function openMenu({ value, x, y }) {
  menuX.value = x;
  menuY.value = y;
  menuOpen.value = value;
  nextTick(() => firstMenuItem?.focus());
}

function requestDeleteFromMenu() {
  const name = menuOpen.value;
  closeMenu(name, { skipFocus: true });
  pendingDelete.value = name;
  typedPhrase.value = "";
  nextTick(() => {
    const el = confirmModalEl.value;
    if (!el) return;
    el.addEventListener("shown.bs.modal", onModalShown);
    el.addEventListener("hidden.bs.modal", onModalHidden);
    confirmModal = new Modal(el);
    confirmModal.show();
  });
}

function onModalShown() {
  typedInputRef.value?.focus();
}

function hideConfirmModal() {
  confirmModal?.hide();
}

// The strict path: an exact match hides the modal (onModalHidden then performs
// the delete); anything else aborts the whole flow — no API call at all.
function submitConfirmation() {
  const name = pendingDelete.value;
  if (!name) return;
  const expected = `${name}, yes`;
  if (typedPhrase.value.trim() !== expected) {
    confirmedDelete = null;
    hideConfirmModal();
    announce(
      "Deletion cancelled. The confirmation phrase did not match.",
      "assertive",
    );
    return;
  }
  confirmedDelete = name;
  hideConfirmModal();
}

function onModalHidden() {
  confirmModalEl.value?.removeEventListener("shown.bs.modal", onModalShown);
  confirmModalEl.value?.removeEventListener("hidden.bs.modal", onModalHidden);
  confirmModal?.dispose();
  confirmModal = null;
  pendingDelete.value = null;
  typedPhrase.value = "";
  const name = confirmedDelete;
  confirmedDelete = null;
  listBoxRef.value?.focusActive();
  if (name) performDelete(name);
}

async function performDelete(name) {
  deleting.value = true;
  error.value = "";
  try {
    const requested = await api.deleteNamespace(name);
    if (!requested) return;
    announce(
      `Deletion requested for namespace ${name}. It is now terminating.`,
    );
    await load();
  } catch (e) {
    error.value = String(e);
    announce(`Failed to delete namespace ${name}: ${error.value}`, "assertive");
  } finally {
    deleting.value = false;
  }
}

function copyFromMenu() {
  const name = menuOpen.value;
  closeMenu(name); // convention: focus returns to the list option
  copyToClipboard(name, `Namespace ${name}`);
}

function copyFromList(value) {
  copyToClipboard(value, `Namespace ${value}`);
}

watch(
  () => [
    state.connected,
    state.activeClusterId,
    state.context?.name,
    state.connectionEpoch,
  ],
  ([connected, clusterId, ctxName, epoch], prev) => {
    const clusterChanged =
      prev !== undefined && (clusterId !== prev[1] || epoch !== prev[3]);
    if (!connected || clusterChanged) {
      if (menuOpen.value) closeMenu(menuOpen.value, { skipFocus: true });
      if (confirmModal) {
        confirmedDelete = null;
        hideConfirmModal();
      }
      if (clusterChanged) filter.value = "";
    }
    if (!connected) {
      loadSeq += 1;
      loading.value = false;
      return;
    }
    if (clusterId || ctxName) load();
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  confirmModal?.dispose();
  document.querySelectorAll(".modal-backdrop").forEach((el) => el.remove());
  document.body.classList.remove("modal-open");
});

const listReady = computed(
  () =>
    state.connected &&
    !loading.value &&
    !error.value &&
    namespaces.value.length > 0 &&
    options.value.length > 0,
);

function focusList() {
  listBoxRef.value?.focusActive();
}

defineExpose({ load, listReady, focusList });
</script>

<template>
  <section aria-labelledby="ns-heading" class="h-100 d-flex flex-column">
    <div class="d-flex align-items-center justify-content-between mb-2">
      <h2 id="ns-heading" class="h5 mb-0">Namespaces</h2>
      <button
        type="button"
        class="btn btn-sm btn-outline-secondary"
        :disabled="loading || !state.connected"
        @click="load"
      >
        <span class="visually-hidden">Refresh namespaces</span>
        <i class="bi bi-arrow-clockwise" aria-hidden="true"></i>
      </button>
    </div>

    <p v-if="!state.connected" class="text-muted small">
      Connect to a cluster to list namespaces.
    </p>
    <p v-else-if="loading" class="text-muted small" role="status">Loading…</p>
    <p v-else-if="error" class="text-danger small" role="alert">{{ error }}</p>
    <p v-else-if="namespaces.length === 0" class="text-muted small">
      No namespaces visible.
    </p>

    <template v-else>
      <label for="ns-filter" class="visually-hidden">Filter namespaces</label>
      <input
        id="ns-filter"
        v-model="filter"
        type="search"
        class="form-control form-control-sm mb-2"
        placeholder="Filter namespaces…"
        autocomplete="off"
      />

      <p v-if="options.length === 0" class="text-muted small">
        No namespaces match “{{ filter }}”.
      </p>

      <ListBox
        v-else
        ref="listBoxRef"
        class="scroll-pane"
        aria-label="Namespaces"
        :options="options"
        :has-context-menu="true"
        :context-open-value="menuOpen"
        :copy-on-ctrl-c="true"
        :model-value="state.namespace"
        @select="select"
        @context-action="openMenu"
        @copy="copyFromList"
      />
    </template>
  </section>

  <Teleport to="body">
    <div
      v-if="menuOpen"
      ref="menuRef"
      role="menu"
      :aria-label="`Namespace ${menuOpen} actions`"
      class="qba-ns-menu"
      :data-menu="menuOpen"
      :style="{ top: menuY + 'px', left: menuX + 'px' }"
      @keydown="onMenuKeydown($event, menuOpen)"
    >
      <button
        :ref="setFirstMenuItem"
        role="menuitem"
        type="button"
        class="qba-ns-menu-item"
        @click="copyFromMenu"
      >
        Copy name<span class="visually-hidden">&nbsp;{{ menuOpen }}</span>
      </button>
      <button
        role="menuitem"
        type="button"
        class="qba-ns-menu-item text-danger"
        :disabled="deleting"
        @click="requestDeleteFromMenu"
      >
        <span
          v-if="deleting"
          class="spinner-border spinner-border-sm me-1"
          aria-hidden="true"
        ></span>
        Delete namespace<span class="visually-hidden"
          >&nbsp;{{ menuOpen }}</span
        >
      </button>
    </div>
  </Teleport>

  <Teleport to="body">
    <div
      v-if="pendingDelete"
      ref="confirmModalEl"
      class="modal fade"
      tabindex="-1"
      aria-labelledby="ns-delete-title"
      aria-hidden="true"
      @keydown.esc="hideConfirmModal"
    >
      <div class="modal-dialog" role="document">
        <div class="modal-content">
          <div class="modal-header">
            <h2 id="ns-delete-title" class="modal-title fs-5">
              Delete namespace
            </h2>
            <button
              type="button"
              class="btn-close"
              aria-label="Cancel deletion"
              @click="hideConfirmModal"
            ></button>
          </div>
          <div class="modal-body">
            <p>
              This permanently deletes namespace
              <strong>{{ pendingDelete }}</strong
              ><template v-if="activeClusterLabel">
                on cluster <strong>{{ activeClusterLabel }}</strong></template
              >
              and everything inside it. This cannot be undone.
            </p>
            <p class="mb-1">
              Type <code>{{ pendingDelete }}, yes</code> to confirm:
            </p>
            <label for="ns-delete-confirm" class="visually-hidden">
              Type {{ pendingDelete }}, yes to confirm deletion
            </label>
            <input
              id="ns-delete-confirm"
              ref="typedInputRef"
              v-model="typedPhrase"
              type="text"
              class="form-control"
              autocomplete="off"
              spellcheck="false"
              autocorrect="off"
              autocapitalize="off"
              @paste.prevent
              @drop.prevent
              @keydown.enter.prevent="submitConfirmation"
            />
          </div>
          <div class="modal-footer">
            <button
              type="button"
              class="btn btn-secondary"
              @click="hideConfirmModal"
            >
              Cancel
            </button>
            <button
              type="button"
              class="btn btn-danger"
              @click="submitConfirmation"
            >
              Delete namespace
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.qba-ns-menu {
  position: fixed;
  z-index: 1050;
  min-width: 11rem;
  padding: 0.25rem 0;
  background: var(--bs-body-bg);
  border: 1px solid var(--bs-border-color);
  border-radius: var(--bs-border-radius);
  box-shadow: 0 0.25rem 0.5rem rgba(0, 0, 0, 0.15);
}

.qba-ns-menu-item {
  display: block;
  width: 100%;
  padding: 0.375rem 1rem;
  background: none;
  border: none;
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
}

.qba-ns-menu-item:not(:disabled):hover,
.qba-ns-menu-item:focus {
  background: var(--bs-secondary-bg-subtle, #e2e3e5);
  outline: 2px solid var(--bs-secondary);
  outline-offset: -2px;
}

.qba-ns-menu-item.text-danger:not(:disabled):hover,
.qba-ns-menu-item.text-danger:focus {
  background: var(--bs-danger-bg-subtle, #f8d7da);
  outline-color: var(--bs-danger);
}

.qba-ns-menu-item:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
</style>

<script setup>
import {
  ref,
  computed,
  watch,
  nextTick,
  useId,
  onMounted,
  onUnmounted,
} from "vue";
import { useStore } from "../store.js";
import {
  useClusters,
  envMeta,
  clusterDisplayName,
  matchesClusterQuery,
} from "../useClusters.js";
import ClusterManagerDialog from "./ClusterManagerDialog.vue";

const { state, setClusterError } = useStore();
const {
  loadingCatalog,
  orderedClusters,
  pinnedClusters,
  refreshCatalog,
  switchCluster,
  reconnectCluster,
  disconnectCluster,
  switchPinnedCluster,
  addKubeconfigFiles,
  setClusterPinned,
} = useClusters();

const uid = useId();
const listboxId = `cluster-switcher-list-${uid}`;
const popoverId = `cluster-switcher-popover-${uid}`;

const rootEl = ref(null);
const triggerBtn = ref(null);
const popoverEl = ref(null);
const searchInputEl = ref(null);
const emptyAddBtn = ref(null);

const switcherOpen = ref(false);
const query = ref("");
const activeIndex = ref(0);
const managerOpen = ref(false);
const managerOpener = ref(null);
const popoverAlignEnd = ref(false);
const pinningId = ref("");

const optionEls = new Map();
function setOptionEl(id, el) {
  if (el) optionEls.set(id, el);
  else optionEls.delete(id);
}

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

const activeEnv = computed(() =>
  state.connected ? envMeta(state.activeCluster?.environment) : null,
);

const activeLabel = computed(() =>
  clusterDisplayName(state.activeCluster || state.context),
);

const switchingLabel = computed(() => {
  if (!state.switchingClusterId) return "";
  const match = state.clusters.find((c) => c.id === state.switchingClusterId);
  return clusterDisplayName(match) || state.switchingClusterId;
});

const activeIsPinned = computed(
  () => state.connected && pinnedIndexById.value.has(state.activeClusterId),
);

const switchingUnpinned = computed(
  () =>
    !!state.switchingClusterId &&
    !pinnedIndexById.value.has(state.switchingClusterId),
);

const compactTrigger = computed(
  () =>
    pinnedClusters.value.length > 0 &&
    !switchingUnpinned.value &&
    (!state.connected || activeIsPinned.value),
);

const triggerTitle = computed(() => {
  if (compactTrigger.value) return "All clusters: switch or manage (Ctrl+K)";
  if (state.connected) return `${activeLabel.value} — switch cluster (Ctrl+K)`;
  return "Select a cluster (Ctrl+K)";
});

const filteredClusters = computed(() =>
  orderedClusters.value.filter((c) => matchesClusterQuery(c, query.value)),
);

// The row the keyboard cursor is on. Pinning from the search bar acts on this
// cluster, so the pin action is reachable without tabbing through every row.
const highlightedCluster = computed(() => {
  if (!switcherOpen.value) return null;
  const list = filteredClusters.value;
  if (activeIndex.value < 0 || activeIndex.value >= list.length) return null;
  return list[activeIndex.value] || null;
});

const activeOptionId = computed(() => {
  if (!switcherOpen.value || filteredClusters.value.length === 0) {
    return undefined;
  }
  const idx = Math.min(
    Math.max(activeIndex.value, 0),
    filteredClusters.value.length - 1,
  );
  return optionId(idx);
});

function optionId(i) {
  return `${listboxId}-opt-${i}`;
}

function scrollActiveIntoView() {
  const c = filteredClusters.value[activeIndex.value];
  if (!c) return;
  optionEls.get(c.id)?.scrollIntoView?.({ block: "nearest" });
}

// Keep the popover under the trigger instead of at the far left of the whole
// pinned-cluster bar. Near the right edge it flips so its right edge aligns
// with the trigger, which still keeps it visually attached to the button.
function updatePopoverAlignment() {
  const trigger = triggerBtn.value;
  if (!trigger || !switcherOpen.value) return;
  const rect = trigger.getBoundingClientRect();
  const fallbackWidth = Math.min(384, Math.max(0, window.innerWidth - 32));
  const width = popoverEl.value?.offsetWidth || fallbackWidth;
  popoverAlignEnd.value = rect.left + width > window.innerWidth - 12;
}

function onWindowResize() {
  if (switcherOpen.value) updatePopoverAlignment();
}

watch(filteredClusters, (list) => {
  if (list.length === 0) {
    activeIndex.value = -1;
    return;
  }
  if (activeIndex.value < 0 || activeIndex.value >= list.length) {
    activeIndex.value = 0;
  }
});

function initialActiveIndex() {
  if (filteredClusters.value.length === 0) return -1;
  const idx = filteredClusters.value.findIndex(
    (c) => c.id === state.activeClusterId,
  );
  return idx >= 0 ? idx : 0;
}

function openSwitcher() {
  if (managerOpen.value) return;
  query.value = "";
  switcherOpen.value = true;
  activeIndex.value = initialActiveIndex();
  nextTick(() => {
    updatePopoverAlignment();
    const focusTarget =
      state.clusters.length > 0 ? searchInputEl.value : emptyAddBtn.value;
    focusTarget?.focus();
    scrollActiveIntoView();
  });
}

function closeSwitcher({ restoreFocus = true } = {}) {
  if (!switcherOpen.value) return;
  switcherOpen.value = false;
  popoverAlignEnd.value = false;
  query.value = "";
  if (restoreFocus) {
    nextTick(() => triggerBtn.value?.focus());
  }
}

function toggleSwitcher() {
  if (switcherOpen.value) closeSwitcher({ restoreFocus: true });
  else openSwitcher();
}

function focusSwitcher() {
  if (managerOpen.value) return;
  toggleSwitcher();
}

function openManager(openerEl) {
  if (switcherOpen.value) {
    closeSwitcher({ restoreFocus: false });
  }
  managerOpener.value = openerEl || triggerBtn.value;
  managerOpen.value = true;
}

function openManagerFromPopover() {
  setClusterError("");
  openManager(triggerBtn.value);
}

async function onPinnedClick(c) {
  if (!c || state.switchingClusterId) return;
  if (state.connected && state.activeClusterId === c.id) {
    toggleSwitcher();
    return;
  }
  if (switcherOpen.value) {
    closeSwitcher({ restoreFocus: false });
  }
  const ok = await switchCluster(c.id);
  if (!ok) {
    openSwitcher();
  }
}

async function switchPinned(index) {
  if (managerOpen.value) return;
  const res = await switchPinnedCluster(index);
  if (res.empty) {
    openSwitcher();
    return;
  }
  if (res.switched && switcherOpen.value) {
    closeSwitcher({ restoreFocus: false });
    return;
  }
  if (res.failed && !switcherOpen.value) {
    openSwitcher();
  }
}

async function pickCluster(c) {
  if (!c || state.switchingClusterId) return;
  // A click is allowed to move the keyboard cursor; only pointer *movement*
  // must leave it alone. Keeping the cursor on the clicked row also makes a
  // failed switch leave the list in a truthful state.
  const clickedIdx = filteredClusters.value.findIndex((row) => row.id === c.id);
  if (clickedIdx >= 0) activeIndex.value = clickedIdx;
  if (c.id === state.activeClusterId && state.connected) {
    closeSwitcher({ restoreFocus: true });
    return;
  }
  const ok = await switchCluster(c.id);
  if (ok) {
    closeSwitcher({ restoreFocus: true });
  }
}

async function togglePinned(c) {
  if (!c || pinningId.value || state.switchingClusterId) return;
  pinningId.value = c.id;
  try {
    const updated = await setClusterPinned(c, !c.pinned);
    if (!updated) return;
    // Pinning re-sorts the list; keep the keyboard cursor on the same cluster
    // instead of letting it silently point at whichever row took the old index.
    await nextTick();
    const idx = filteredClusters.value.findIndex((row) => row.id === c.id);
    if (idx >= 0 && switcherOpen.value) {
      activeIndex.value = idx;
      updatePopoverAlignment();
    }
  } finally {
    pinningId.value = "";
  }
}

async function onReconnect() {
  if (!state.activeClusterId || state.switchingClusterId) return;
  const ok = await reconnectCluster(state.activeClusterId);
  if (ok) {
    closeSwitcher({ restoreFocus: true });
  }
}

async function onDisconnect() {
  if (!state.activeClusterId || state.switchingClusterId) return;
  const ok = await disconnectCluster(state.activeClusterId);
  if (ok) {
    closeSwitcher({ restoreFocus: true });
  }
}

async function onAddKubeconfig() {
  if (state.switchingClusterId) return;
  await addKubeconfigFiles();
  if (switcherOpen.value) {
    nextTick(() => {
      updatePopoverAlignment();
      if (state.clusters.length > 0) {
        activeIndex.value = initialActiveIndex();
        searchInputEl.value?.focus();
      }
    });
  }
}

function moveHighlight(next) {
  const len = filteredClusters.value.length;
  if (len === 0) return;
  activeIndex.value = ((next % len) + len) % len;
  nextTick(scrollActiveIntoView);
}

function onSearchKeydown(e) {
  const len = filteredClusters.value.length;
  switch (e.key) {
    case "ArrowDown":
      e.preventDefault();
      if (len > 0) moveHighlight(activeIndex.value + 1);
      break;
    case "ArrowUp":
      e.preventDefault();
      if (len > 0) {
        moveHighlight(activeIndex.value <= 0 ? len - 1 : activeIndex.value - 1);
      }
      break;
    case "Home":
      if (len > 0) {
        e.preventDefault();
        activeIndex.value = 0;
        nextTick(scrollActiveIntoView);
      }
      break;
    case "End":
      if (len > 0) {
        e.preventDefault();
        activeIndex.value = len - 1;
        nextTick(scrollActiveIntoView);
      }
      break;
    case "Enter":
      if (len > 0 && activeIndex.value >= 0) {
        e.preventDefault();
        e.stopPropagation();
        pickCluster(filteredClusters.value[activeIndex.value]);
      }
      break;
  }
}

function trapTab(e) {
  const container = popoverEl.value;
  if (!container) return;
  const focusables = [
    ...container.querySelectorAll(
      'button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])',
    ),
  ].filter((el) => !el.disabled && el.tabIndex >= 0);
  if (focusables.length === 0) return;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const active = document.activeElement;
  const inside = container.contains(active) && focusables.includes(active);
  if (!inside) {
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

function onPopoverKeydown(e) {
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    closeSwitcher({ restoreFocus: true });
    return;
  }
  if (e.key === "Tab") {
    trapTab(e);
    return;
  }
  // Keep single-key or local shortcuts inside the popover from bubbling out.
  if (!(e.ctrlKey || e.metaKey)) {
    e.stopPropagation();
  }
}

function onDocPointerDown(e) {
  if (!switcherOpen.value) return;
  if (rootEl.value && !rootEl.value.contains(e.target)) {
    closeSwitcher({ restoreFocus: false });
  }
}

onMounted(() => {
  refreshCatalog();
  document.addEventListener("pointerdown", onDocPointerDown, true);
  window.addEventListener("resize", onWindowResize);
});

onUnmounted(() => {
  document.removeEventListener("pointerdown", onDocPointerDown, true);
  window.removeEventListener("resize", onWindowResize);
});

defineExpose({ focusSwitcher, openManager, switchPinned, refreshCatalog });
</script>

<template>
  <div
    ref="rootEl"
    class="cluster-bar d-inline-flex align-items-center"
    :class="{ 'cluster-bar--segmented': pinnedClusters.length > 0 }"
  >
    <div
      v-if="pinnedClusters.length > 0"
      class="cluster-pin-strip d-flex align-items-center"
      role="group"
      aria-label="Pinned clusters"
    >
      <button
        v-for="(c, idx) in pinnedClusters"
        :key="c.id"
        type="button"
        class="btn btn-sm cluster-pin-btn d-flex align-items-center gap-1"
        :class="{ 'is-active': isCurrent(c) }"
        :aria-current="isCurrent(c) ? 'true' : undefined"
        :aria-keyshortcuts="idx < 9 ? `Control+Alt+${idx + 1}` : undefined"
        :title="
          idx < 9
            ? `${clusterDisplayName(c)} (Ctrl+Alt+${idx + 1})`
            : clusterDisplayName(c)
        "
        :disabled="
          !!state.switchingClusterId && state.switchingClusterId !== c.id
        "
        @click="onPinnedClick(c)"
      >
        <span
          v-if="state.switchingClusterId === c.id"
          class="spinner-border spinner-border-sm flex-shrink-0"
          aria-hidden="true"
        ></span>
        <span
          v-else
          class="cluster-dot flex-shrink-0"
          :class="{ 'cluster-dot--connected': c.connected }"
          aria-hidden="true"
        ></span>
        <span class="cluster-pin-name text-truncate">{{
          clusterDisplayName(c)
        }}</span>
        <template v-if="envMeta(c.environment)">
          <span class="visually-hidden">&nbsp;</span>
          <span
            class="badge flex-shrink-0"
            :class="envMeta(c.environment).badgeClass"
            >{{ envMeta(c.environment).short }}</span
          >
        </template>
        <template v-if="isCurrent(c) && c.serverVersion">
          <span class="visually-hidden">&nbsp;</span>
          <span
            class="cluster-pin-version text-body-secondary small flex-shrink-0"
            >{{ c.serverVersion }}</span
          >
        </template>
      </button>
    </div>

    <div
      class="cluster-switcher-anchor position-relative d-flex align-items-center"
    >
      <button
        id="cluster-switcher"
        ref="triggerBtn"
        type="button"
        class="btn btn-sm cluster-switcher-btn d-flex align-items-center gap-2"
        :class="{ 'cluster-switcher-btn--compact': compactTrigger }"
        :title="triggerTitle"
        aria-haspopup="dialog"
        :aria-expanded="switcherOpen"
        :aria-controls="switcherOpen ? popoverId : undefined"
        aria-keyshortcuts="Control+K"
        @click="toggleSwitcher"
      >
        <template v-if="compactTrigger">
          <i class="bi bi-grid-3x3-gap" aria-hidden="true"></i>
          <span class="cluster-switcher-label">All clusters</span>
          <span class="visually-hidden">, switch or manage</span>
        </template>

        <template v-else-if="state.switchingClusterId">
          <span
            class="spinner-border spinner-border-sm flex-shrink-0"
            aria-hidden="true"
          ></span>
          <span class="cluster-active-name text-truncate"
            >Connecting to {{ switchingLabel }}…</span
          >
        </template>

        <template v-else-if="state.connected">
          <span
            class="cluster-dot cluster-dot--connected flex-shrink-0"
            aria-hidden="true"
          ></span>
          <span class="cluster-active-name text-truncate fw-semibold">{{
            activeLabel
          }}</span>
          <span
            v-if="activeEnv"
            class="badge flex-shrink-0"
            :class="activeEnv.badgeClass"
            >{{ activeEnv.short }}</span
          >
          <span
            v-if="state.activeCluster?.serverVersion"
            class="text-body-secondary small flex-shrink-0"
            >{{ state.activeCluster.serverVersion }}</span
          >
          <span class="visually-hidden">, switch cluster</span>
        </template>

        <template v-else>
          <span class="cluster-dot flex-shrink-0" aria-hidden="true"></span>
          <span>{{
            state.clusters.length > 0 ? "Select cluster…" : "Connect cluster…"
          }}</span>
        </template>

        <i
          class="bi small text-body-secondary flex-shrink-0"
          :class="switcherOpen ? 'bi-chevron-up' : 'bi-chevron-down'"
          aria-hidden="true"
        ></i>
      </button>

      <div
        v-if="switcherOpen"
        :id="popoverId"
        ref="popoverEl"
        role="dialog"
        aria-label="Switch cluster"
        class="cluster-popover shadow-lg"
        :class="{ 'cluster-popover--end': popoverAlignEnd }"
        @keydown="onPopoverKeydown"
      >
        <div
          v-if="state.clusters.length > 0"
          class="cluster-popover-search-wrap d-flex align-items-center gap-2"
        >
          <div
            class="cluster-popover-search-field position-relative flex-grow-1 min-w-0"
          >
            <i
              class="bi bi-search cluster-popover-search-icon"
              aria-hidden="true"
            ></i>
            <input
              id="cluster-switcher-search"
              ref="searchInputEl"
              v-model="query"
              type="search"
              role="combobox"
              class="form-control form-control-sm cluster-popover-search"
              placeholder="Search clusters…"
              aria-label="Search clusters"
              aria-autocomplete="list"
              :aria-expanded="true"
              :aria-controls="listboxId"
              :aria-activedescendant="activeOptionId"
              autocomplete="off"
              spellcheck="false"
              @keydown="onSearchKeydown"
            />
          </div>

          <button
            v-if="highlightedCluster"
            type="button"
            class="cluster-pin-toggle cluster-search-pin"
            :class="{ 'is-pinned': highlightedCluster.pinned }"
            :aria-pressed="highlightedCluster.pinned"
            :aria-label="`Pin ${clusterDisplayName(highlightedCluster)} to the header`"
            :title="
              highlightedCluster.pinned
                ? `Unpin ${clusterDisplayName(highlightedCluster)} from the header`
                : `Pin ${clusterDisplayName(highlightedCluster)} to the header`
            "
            :disabled="!!pinningId || !!state.switchingClusterId"
            @click="togglePinned(highlightedCluster)"
          >
            <span
              v-if="pinningId === highlightedCluster.id"
              class="spinner-border spinner-border-sm"
              aria-hidden="true"
            ></span>
            <i
              v-else
              class="bi"
              :class="
                highlightedCluster.pinned ? 'bi-pin-angle-fill' : 'bi-pin-angle'
              "
              aria-hidden="true"
            ></i>
          </button>
        </div>

        <div
          v-if="state.clusterError"
          class="alert alert-danger py-1 px-2 small mx-2 mt-2 mb-0"
          role="alert"
        >
          {{ state.clusterError }}
        </div>

        <p
          v-if="state.clusters.length === 0"
          class="text-body-secondary small px-3 py-3 mb-0"
        >
          No clusters found. Add a kubeconfig file to connect.
        </p>

        <p
          v-else-if="filteredClusters.length === 0"
          class="text-body-secondary small px-3 py-3 mb-0"
        >
          No clusters match “{{ query }}”.
        </p>

        <ul
          v-else
          :id="listboxId"
          role="listbox"
          aria-label="Available clusters"
          class="cluster-popover-list"
        >
          <li
            v-for="(c, i) in filteredClusters"
            :id="optionId(i)"
            :key="c.id"
            :ref="(el) => setOptionEl(c.id, el)"
            role="option"
            :aria-selected="isCurrent(c)"
            class="cluster-popover-option"
            :class="{ 'is-active': i === activeIndex }"
            @mousedown.prevent
            @click="pickCluster(c)"
          >
            <div class="d-flex align-items-center gap-2 min-w-0">
              <span
                v-if="state.switchingClusterId === c.id"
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
                <div class="d-flex align-items-center gap-1 min-w-0">
                  <span class="cluster-option-name text-truncate fw-medium">{{
                    clusterDisplayName(c)
                  }}</span>
                  <i
                    v-if="isCurrent(c)"
                    class="bi bi-check2 flex-shrink-0 text-success"
                    aria-hidden="true"
                  ></i>
                </div>
                <div
                  v-if="c.sourceLabel || c.serverVersion"
                  class="small text-body-secondary text-truncate"
                >
                  {{
                    [c.sourceLabel, c.serverVersion].filter(Boolean).join(" · ")
                  }}
                </div>
              </div>

              <div class="d-flex align-items-center gap-1 flex-shrink-0">
                <kbd v-if="pinnedSlot(c.id) !== null" class="cluster-kbd"
                  >Ctrl+Alt+{{ pinnedSlot(c.id) + 1 }}</kbd
                >
                <span
                  v-if="envMeta(c.environment)"
                  class="badge"
                  :class="envMeta(c.environment).badgeClass"
                  >{{ envMeta(c.environment).short }}</span
                >
                <span v-if="isCurrent(c)" class="badge text-bg-primary"
                  >Active</span
                >
                <span v-else-if="c.connected" class="badge text-bg-success"
                  >Connected</span
                >
                <span
                  class="cluster-pin-toggle cluster-row-pin"
                  :class="{
                    'is-pinned': c.pinned,
                    'is-busy': pinningId === c.id || !!state.switchingClusterId,
                  }"
                  :title="
                    c.pinned
                      ? `Unpin ${clusterDisplayName(c)} from the header`
                      : `Pin ${clusterDisplayName(c)} to the header`
                  "
                  aria-hidden="true"
                  @mousedown.stop.prevent
                  @click.stop="togglePinned(c)"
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
                </span>
              </div>
            </div>
          </li>
        </ul>

        <div
          class="cluster-popover-footer d-flex align-items-center justify-content-between gap-2"
        >
          <div class="d-flex align-items-center gap-1">
            <template v-if="state.connected">
              <button
                type="button"
                class="btn btn-sm btn-outline-secondary"
                :disabled="loadingCatalog || !!state.switchingClusterId"
                :aria-label="`Reconnect ${activeLabel}`"
                :title="`Reconnect ${activeLabel}`"
                @click="onReconnect"
              >
                <i class="bi bi-arrow-clockwise me-1" aria-hidden="true"></i>
                Reconnect
              </button>
              <button
                type="button"
                class="btn btn-sm btn-outline-secondary"
                :disabled="loadingCatalog || !!state.switchingClusterId"
                :aria-label="`Disconnect ${activeLabel}`"
                :title="`Disconnect ${activeLabel}`"
                @click="onDisconnect"
              >
                Disconnect
              </button>
            </template>
            <button
              v-else
              ref="emptyAddBtn"
              type="button"
              class="btn btn-sm btn-outline-primary"
              :disabled="!!state.switchingClusterId"
              @click="onAddKubeconfig"
            >
              <i class="bi bi-file-earmark-plus me-1" aria-hidden="true"></i>
              Add kubeconfig…
            </button>
          </div>

          <button
            type="button"
            class="btn btn-sm btn-link text-decoration-none px-1"
            @click="openManagerFromPopover"
          >
            <i class="bi bi-sliders2 me-1" aria-hidden="true"></i>
            Manage clusters…
          </button>
        </div>
      </div>
    </div>
  </div>

  <ClusterManagerDialog
    v-if="managerOpen"
    :opener="managerOpener"
    @close="managerOpen = false"
  />
</template>

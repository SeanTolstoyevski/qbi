<script setup>
import { ref, computed, useId } from "vue";
import { useStore } from "../store.js";
import {
  useClusters,
  envMeta,
  clusterDisplayName,
  matchesClusterQuery,
} from "../useClusters.js";

const emit = defineEmits(["manage"]);

const headingId = `welcome-clusters-heading-${useId()}`;
const filterId = `welcome-clusters-filter-${useId()}`;
const { state } = useStore();
const {
  orderedClusters,
  pinnedClusters,
  switchCluster,
  addKubeconfigFiles,
  setClusterPinned,
} = useClusters();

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

const filter = ref("");
const manageBtn = ref(null);
const emptyManageBtn = ref(null);
const rowBtns = new Map();
const pinningId = ref("");

function setRowBtn(id, el) {
  if (el) rowBtns.set(id, el);
  else rowBtns.delete(id);
}

const filteredClusters = computed(() =>
  orderedClusters.value.filter((c) => matchesClusterQuery(c, filter.value)),
);

const hasSourceIssues = computed(() =>
  state.sources.some((s) => s.error || (!s.exists && s.source === "explicit")),
);

async function togglePinned(c) {
  if (!c || pinningId.value) return;
  pinningId.value = c.id;
  try {
    await setClusterPinned(c, !c.pinned);
  } finally {
    pinningId.value = "";
  }
}

function onListKeydown(e) {
  const list = filteredClusters.value;
  if (list.length === 0) return;
  const activeIdx = list.findIndex(
    (c) => rowBtns.get(c.id) === document.activeElement,
  );
  let targetIdx = -1;
  switch (e.key) {
    case "ArrowDown":
      targetIdx = activeIdx < 0 ? 0 : (activeIdx + 1) % list.length;
      break;
    case "ArrowUp":
      targetIdx =
        activeIdx < 0
          ? list.length - 1
          : (activeIdx - 1 + list.length) % list.length;
      break;
    case "Home":
      targetIdx = 0;
      break;
    case "End":
      targetIdx = list.length - 1;
      break;
    default:
      return;
  }
  e.preventDefault();
  rowBtns.get(list[targetIdx]?.id)?.focus();
}
</script>

<template>
  <section
    class="cluster-welcome card mx-auto"
    style="max-width: 44rem"
    :aria-labelledby="headingId"
  >
    <div class="card-body">
      <div
        class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2"
      >
        <h3 :id="headingId" class="h5 mb-0">
          {{
            state.clusters.length ? "Select a cluster" : "Connect to a cluster"
          }}
        </h3>
        <div v-if="state.clusters.length" class="d-flex gap-2">
          <button
            type="button"
            class="btn btn-sm btn-outline-primary"
            :disabled="!!state.switchingClusterId"
            @click="addKubeconfigFiles"
          >
            <i class="bi bi-file-earmark-plus me-1" aria-hidden="true"></i>
            Add kubeconfig…
          </button>
          <button
            ref="manageBtn"
            type="button"
            class="btn btn-sm btn-outline-secondary"
            @click="emit('manage', manageBtn)"
          >
            Manage clusters
          </button>
        </div>
      </div>

      <div
        v-if="state.clusterError"
        class="alert alert-danger py-2 small mb-3"
        role="alert"
      >
        {{ state.clusterError }}
      </div>

      <div v-if="!state.clusters.length">
        <p class="text-body-secondary small mb-3">
          No readable kubeconfig was found. Add one or more kubeconfig
          <code>.yml</code> / <code>.yaml</code> files to get started.
        </p>
        <div class="d-flex flex-wrap gap-2">
          <button
            type="button"
            class="btn btn-sm btn-primary"
            :disabled="!!state.switchingClusterId"
            @click="addKubeconfigFiles"
          >
            <i class="bi bi-file-earmark-plus me-1" aria-hidden="true"></i>
            Add kubeconfig…
          </button>
          <button
            v-if="hasSourceIssues"
            ref="emptyManageBtn"
            type="button"
            class="btn btn-sm btn-outline-secondary"
            @click="emit('manage', emptyManageBtn)"
          >
            Manage kubeconfig files
          </button>
        </div>
      </div>

      <template v-else>
        <p class="text-body-secondary small mb-3">
          Choose a cluster to inspect, or open the switcher anytime with
          <kbd>Ctrl+K</kbd>. Use the pin button to keep a cluster in the header
          — <kbd>Ctrl+Alt</kbd> plus its number switches straight to it.
        </p>

        <div v-if="state.clusters.length > 4" class="mb-2">
          <label :for="filterId" class="visually-hidden">Filter clusters</label>
          <input
            :id="filterId"
            v-model="filter"
            type="search"
            class="form-control form-control-sm"
            placeholder="Filter by name, environment, file or server…"
            autocomplete="off"
          />
        </div>

        <p v-if="filteredClusters.length === 0" class="text-muted small mb-0">
          No clusters match “{{ filter }}”.
        </p>

        <ul
          v-else
          class="list-group cluster-welcome-list"
          @keydown="onListKeydown"
        >
          <li
            v-for="c in filteredClusters"
            :key="c.id"
            class="list-group-item cluster-welcome-row d-flex align-items-stretch p-0"
          >
            <button
              :ref="(el) => setRowBtn(c.id, el)"
              type="button"
              class="cluster-welcome-item cluster-welcome-main flex-grow-1 d-flex align-items-center justify-content-between gap-2"
              :disabled="!!state.switchingClusterId"
              @click="switchCluster(c.id)"
            >
              <div class="min-w-0 flex-grow-1 text-start">
                <div class="d-flex align-items-center gap-2 min-w-0">
                  <span
                    class="cluster-dot flex-shrink-0"
                    :class="{ 'cluster-dot--connected': c.connected }"
                    aria-hidden="true"
                  ></span>
                  <strong class="cluster-welcome-name">{{
                    clusterDisplayName(c)
                  }}</strong>
                  <template v-if="pinnedSlot(c.id) !== null">
                    <kbd class="cluster-kbd flex-shrink-0"
                      >Ctrl+Alt+{{ pinnedSlot(c.id) + 1 }}</kbd
                    >
                  </template>
                  <span
                    v-if="envMeta(c.environment)"
                    class="badge flex-shrink-0"
                    :class="envMeta(c.environment).badgeClass"
                    >{{ envMeta(c.environment).label }}</span
                  >
                  <span
                    v-if="isCurrent(c)"
                    class="badge text-bg-primary flex-shrink-0"
                    >Active</span
                  >
                  <span
                    v-else-if="c.connected"
                    class="badge text-bg-success flex-shrink-0"
                    >Connected</span
                  >
                </div>
                <div class="small text-body-secondary mt-1 text-truncate">
                  <code>{{ c.sourceLabel }}</code>
                  <template v-if="c.server"> · {{ c.server }}</template>
                </div>
              </div>

              <span
                class="cluster-welcome-cta d-inline-flex align-items-center gap-1 small fw-medium flex-shrink-0"
              >
                <template v-if="state.switchingClusterId === c.id">
                  <span
                    class="spinner-border spinner-border-sm"
                    aria-hidden="true"
                  ></span>
                  <span>Connecting…</span>
                </template>
                <template v-else>
                  <span>{{ c.connected ? "Switch" : "Connect" }}</span>
                  <span class="visually-hidden"
                    >&nbsp;{{ clusterDisplayName(c) }}</span
                  >
                  <i class="bi bi-arrow-right" aria-hidden="true"></i>
                </template>
              </span>
            </button>

            <button
              type="button"
              class="cluster-pin-toggle cluster-welcome-pin align-self-center flex-shrink-0 me-2"
              :class="{ 'is-pinned': c.pinned }"
              :aria-pressed="c.pinned"
              :aria-label="`Pin ${clusterDisplayName(c)} to the header`"
              :title="c.pinned ? 'Unpin from header' : 'Pin to header'"
              :disabled="!!pinningId || !!state.switchingClusterId"
              @click="togglePinned(c)"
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
          </li>
        </ul>
      </template>
    </div>
  </section>
</template>

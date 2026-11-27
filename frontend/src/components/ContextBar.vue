<script setup>
import { ref, computed, watch, onMounted } from "vue";
import { useStore } from "../store.js";
import { useClusters, envMeta, clusterDisplayName } from "../useClusters.js";
import Combobox from "./Combobox.vue";
import ClusterManagerDialog from "./ClusterManagerDialog.vue";

const { state } = useStore();
const {
  loadingCatalog,
  quickSwitchClusters,
  formatClusterOptionLabel,
  refreshCatalog,
  switchCluster,
  reconnectCluster,
  disconnectCluster,
  addKubeconfigFiles,
} = useClusters();

const selectedId = ref("");
const managerOpen = ref(false);
const manageBtn = ref(null);

watch(
  () => state.activeClusterId,
  (id) => {
    selectedId.value = id || "";
  },
  { immediate: true },
);

const clusterOptions = computed(() =>
  state.clusters.length === 0
    ? [{ value: "", label: "No clusters found" }]
    : state.clusters.map((c) => ({
        value: c.id,
        label: formatClusterOptionLabel(c),
      })),
);

const isBusy = computed(
  () => loadingCatalog.value || !!state.switchingClusterId,
);

async function onSelectCluster(id) {
  if (!id) return;
  const ok = await switchCluster(id);
  if (!ok) {
    // Keep the combobox aligned with the actually connected cluster on failure.
    selectedId.value = state.activeClusterId || "";
  }
}

function focusSwitcher() {
  document.getElementById("cluster-select")?.focus();
}

function openManager(openerEl) {
  if (openerEl) manageBtn.value = openerEl;
  managerOpen.value = true;
}

onMounted(() => {
  refreshCatalog();
});

defineExpose({ focusSwitcher, openManager, refreshCatalog });
</script>

<template>
  <div class="d-flex flex-column gap-2">
    <div class="d-flex align-items-center gap-2 flex-wrap">
      <div class="d-flex align-items-center gap-2 flex-wrap">
        <label
          for="cluster-select"
          class="form-label small text-body-secondary mb-0"
        >
          Cluster
        </label>
        <Combobox
          id="cluster-select"
          v-model="selectedId"
          :options="clusterOptions"
          readonly
          :disabled="isBusy || state.clusters.length === 0"
          placeholder="Select a cluster…"
          aria-keyshortcuts="Control+K"
          style="min-width: 17rem"
          @select="onSelectCluster"
        />
      </div>

      <template v-if="state.connected">
        <button
          type="button"
          class="btn btn-sm btn-outline-primary"
          :disabled="isBusy"
          @click="reconnectCluster(state.activeClusterId)"
        >
          <span
            v-if="state.switchingClusterId === state.activeClusterId"
            class="spinner-border spinner-border-sm me-1"
            aria-hidden="true"
          ></span>
          <i v-else class="bi bi-arrow-clockwise me-1" aria-hidden="true"></i>
          Reconnect
        </button>

        <button
          type="button"
          class="btn btn-sm btn-outline-secondary"
          :disabled="isBusy"
          @click="disconnectCluster(state.activeClusterId)"
        >
          Disconnect
        </button>
      </template>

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
        @click="managerOpen = true"
      >
        <i class="bi bi-diagram-3 me-1" aria-hidden="true"></i>
        Manage clusters
        <span
          v-if="state.clusters.length"
          class="badge text-bg-secondary ms-1"
          >{{ state.clusters.length }}</span
        >
      </button>

      <span
        v-if="state.switchingClusterId && !state.connected"
        class="small text-body-secondary d-inline-flex align-items-center gap-1"
        role="status"
      >
        <span
          class="spinner-border spinner-border-sm"
          aria-hidden="true"
        ></span>
        Connecting…
      </span>
    </div>

    <div
      v-if="quickSwitchClusters.length >= 2"
      class="cluster-quick-bar d-flex align-items-center gap-1 flex-wrap"
      role="group"
      aria-label="Quick-switch clusters"
    >
      <button
        v-for="c in quickSwitchClusters"
        :key="c.id"
        type="button"
        class="btn btn-sm cluster-pill"
        :class="
          c.id === state.activeClusterId
            ? 'btn-primary'
            : 'btn-outline-secondary'
        "
        :aria-pressed="c.id === state.activeClusterId"
        :disabled="!!state.switchingClusterId"
        @click="switchCluster(c.id)"
      >
        <span
          v-if="state.switchingClusterId === c.id"
          class="spinner-border spinner-border-sm me-1"
          aria-hidden="true"
        ></span>
        <i
          v-else
          class="bi me-1 cluster-status-dot"
          :class="c.connected ? 'bi-circle-fill' : 'bi-circle'"
          aria-hidden="true"
        ></i>
        <span>{{ clusterDisplayName(c) }}</span>
        <span v-if="envMeta(c.environment)" class="visually-hidden"
          >&nbsp;</span
        >
        <span
          v-if="envMeta(c.environment)"
          class="badge ms-1"
          :class="envMeta(c.environment).badgeClass"
          >{{ envMeta(c.environment).short }}</span
        >
        <span class="visually-hidden">
          {{ c.connected ? ", connected" : ", pinned" }}
        </span>
      </button>
    </div>

    <p v-if="state.clusterError" class="mb-0 small text-danger" role="alert">
      {{ state.clusterError }}
    </p>
  </div>

  <ClusterManagerDialog
    v-if="managerOpen"
    :opener="manageBtn"
    @close="managerOpen = false"
  />
</template>

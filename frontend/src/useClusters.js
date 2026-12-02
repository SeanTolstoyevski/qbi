import { ref, computed } from "vue";
import { api } from "./api.js";
import { useStore } from "./store.js";

/*
 * Shared multi-cluster actions and presentation helpers.
 *
 * Keeps ContextBar, ClusterManagerDialog, ClusterWelcomePanel and App in sync
 * over one set of reactive state (stored in store.js) and one announcement
 * owner so cluster switches, errors and source updates are announced once.
 */

export const ENV_OPTIONS = [
  { value: "", label: "None", short: "", badgeClass: "" },
  {
    value: "production",
    label: "Production",
    short: "PROD",
    badgeClass: "text-bg-danger",
  },
  {
    value: "staging",
    label: "Staging",
    short: "STG",
    badgeClass: "text-bg-warning",
  },
  {
    value: "development",
    label: "Development",
    short: "DEV",
    badgeClass: "text-bg-info",
  },
  {
    value: "local",
    label: "Local",
    short: "LOCAL",
    badgeClass: "text-bg-success",
  },
];

export function envMeta(env) {
  if (!env) return null;
  return ENV_OPTIONS.find((o) => o.value === env) || null;
}

export function clusterDisplayName(cluster) {
  if (!cluster) return "";
  return cluster.displayName || cluster.alias || cluster.name || "";
}

/**
 * Matches a cluster against a user query across display name, context name,
 * alias, source filename, server URL, and environment label/short tag.
 */
export function matchesClusterQuery(cluster, rawQuery) {
  const q = (rawQuery || "").trim().toLowerCase();
  if (!q) return true;
  if (!cluster) return false;
  const env = envMeta(cluster.environment);
  const fields = [
    clusterDisplayName(cluster),
    cluster.name,
    cluster.alias,
    cluster.sourceLabel,
    cluster.server,
    cluster.environment,
    env?.label,
    env?.short,
  ];
  return fields.some((f) => (f || "").toLowerCase().includes(q));
}

function clusterSortRank(cluster) {
  if (cluster?.pinned) return 0;
  if (cluster?.connected || cluster?.active) return 1;
  return 2;
}

/**
 * Returns a shallow copy sorted stably: pinned first, connected second,
 * remaining clusters third. Relative order within each tier is preserved so
 * switching between pinned or connected clusters never swaps their positions.
 */
export function sortClustersForDisplay(clusters) {
  if (!Array.isArray(clusters)) return [];
  return [...clusters].sort((a, b) => clusterSortRank(a) - clusterSortRank(b));
}

const loadingCatalog = ref(false);

export function useClusters() {
  const {
    state,
    announce,
    setActiveCluster,
    clearConnection,
    setClusters,
    setSources,
    setSwitchingCluster,
    setClusterError,
  } = useStore();

  const orderedClusters = computed(() =>
    sortClustersForDisplay(state.clusters),
  );

  const pinnedClusters = computed(() => state.clusters.filter((c) => c.pinned));

  const hasMultipleSources = computed(
    () => state.sources.filter((s) => s.exists).length > 1,
  );

  // Names that appear in more than one kubeconfig file (e.g. "default") need
  // their source filename shown in labels so the user can tell them apart.
  const duplicateNames = computed(() => {
    const counts = new Map();
    for (const c of state.clusters) {
      const n = clusterDisplayName(c);
      counts.set(n, (counts.get(n) || 0) + 1);
    }
    const dups = new Set();
    for (const [n, count] of counts) {
      if (count > 1) dups.add(n);
    }
    return dups;
  });

  function formatClusterOptionLabel(c) {
    const parts = [clusterDisplayName(c)];
    const env = envMeta(c.environment);
    if (env) parts.push(`[${env.short}]`);
    if (
      (hasMultipleSources.value ||
        duplicateNames.value.has(clusterDisplayName(c))) &&
      c.sourceLabel
    ) {
      parts.push(`· ${c.sourceLabel}`);
    }
    if (c.active) parts.push("(active)");
    else if (c.connected) parts.push("(connected)");
    return parts.join(" ");
  }

  async function refreshCatalog({ announceCount = false } = {}) {
    loadingCatalog.value = true;
    try {
      const [sources, clusters] = await Promise.all([
        api.listKubeconfigSources(),
        api.listClusters(),
      ]);
      setSources(sources || []);
      setClusters(clusters || []);
      if (announceCount) {
        const n = (clusters || []).length;
        announce(n === 1 ? "1 cluster available." : `${n} clusters available.`);
      }
      return clusters || [];
    } catch (e) {
      const msg = String(e);
      setClusterError(msg);
      if (announceCount) {
        announce(`Failed to load clusters: ${msg}`, "assertive");
      }
      return [];
    } finally {
      loadingCatalog.value = false;
    }
  }

  async function switchCluster(clusterId) {
    if (!clusterId || state.switchingClusterId) return false;
    if (clusterId === state.activeClusterId && state.connected) return true;

    const target = state.clusters.find((c) => c.id === clusterId);
    const targetName = clusterDisplayName(target) || clusterId;
    const prevName = state.connected
      ? clusterDisplayName(state.activeCluster)
      : "";

    setSwitchingCluster(clusterId);
    setClusterError("");
    try {
      const info = await api.connectCluster(clusterId);
      setActiveCluster(info);
      await refreshCatalog();
      const env = envMeta(info.environment);
      const envPart = env ? ` (${env.label})` : "";
      announce(`Connected to ${clusterDisplayName(info)}${envPart}.`);
      return true;
    } catch (e) {
      const msg = String(e);
      setClusterError(msg);
      const kept = prevName ? ` Still connected to ${prevName}.` : "";
      announce(
        `Failed to connect to ${targetName}: ${msg}${kept}`,
        "assertive",
      );
      return false;
    } finally {
      setSwitchingCluster("");
    }
  }

  async function reconnectCluster(clusterId = state.activeClusterId) {
    if (!clusterId || state.switchingClusterId) return false;

    const target = state.clusters.find((c) => c.id === clusterId);
    const targetName = clusterDisplayName(target) || clusterId;

    setSwitchingCluster(clusterId);
    setClusterError("");
    try {
      const info = await api.reconnectCluster(clusterId);
      setActiveCluster(info);
      await refreshCatalog();
      announce(`Reconnected to ${clusterDisplayName(info)}.`);
      return true;
    } catch (e) {
      const msg = String(e);
      if (clusterId === state.activeClusterId) {
        clearConnection();
      }
      setClusterError(msg);
      await refreshCatalog();
      announce(`Failed to reconnect to ${targetName}: ${msg}`, "assertive");
      return false;
    } finally {
      setSwitchingCluster("");
    }
  }

  async function disconnectCluster(clusterId = state.activeClusterId) {
    if (!clusterId || state.switchingClusterId) return false;

    const target = state.clusters.find((c) => c.id === clusterId);
    const targetName = clusterDisplayName(target) || clusterId;
    setClusterError("");
    try {
      await api.disconnectCluster(clusterId);
      if (clusterId === state.activeClusterId) {
        clearConnection();
      }
      await refreshCatalog();
      announce(`Disconnected from ${targetName}.`);
      return true;
    } catch (e) {
      const msg = String(e);
      setClusterError(msg);
      announce(`Failed to disconnect: ${msg}`, "assertive");
      return false;
    }
  }

  async function addKubeconfigFiles() {
    setClusterError("");
    const prevCount = state.sources.length;
    try {
      const sources = await api.addKubeconfigFiles();
      setSources(sources || []);
      const clusters = await api.listClusters();
      setClusters(clusters || []);
      const added = Math.max(0, (sources || []).length - prevCount);
      if (added > 0) {
        const total = (clusters || []).length;
        announce(
          `${added} kubeconfig ${added === 1 ? "file" : "files"} added. ${total} ${total === 1 ? "cluster" : "clusters"} available.`,
        );
      }
      return sources || [];
    } catch (e) {
      const msg = String(e);
      setClusterError(msg);
      announce(`Failed to add kubeconfig: ${msg}`, "assertive");
      return null;
    }
  }

  async function removeKubeconfigSource(sourceId) {
    setClusterError("");
    const activeRemoved = state.activeCluster?.sourceId === sourceId;
    try {
      await api.removeKubeconfigSource(sourceId);
      if (activeRemoved) {
        clearConnection();
      }
      await refreshCatalog();
      announce("Kubeconfig file removed from QBI.");
      return true;
    } catch (e) {
      const msg = String(e);
      setClusterError(msg);
      announce(`Failed to remove kubeconfig: ${msg}`, "assertive");
      return false;
    }
  }

  async function updateClusterPrefs(clusterId, prefs, { message = "" } = {}) {
    setClusterError("");
    try {
      const updated = await api.updateClusterPrefs(clusterId, prefs);
      await refreshCatalog();
      announce(message || `Cluster ${clusterDisplayName(updated)} updated.`);
      return updated;
    } catch (e) {
      const msg = String(e);
      setClusterError(msg);
      announce(`Failed to update cluster settings: ${msg}`, "assertive");
      return null;
    }
  }

  /**
   * Pins or unpins a cluster without touching its alias or environment tag.
   * Returns the updated cluster, or null when the request failed.
   */
  async function setClusterPinned(cluster, pinned) {
    if (!cluster?.id) return null;
    const name = clusterDisplayName(cluster);
    return updateClusterPrefs(
      cluster.id,
      {
        alias: cluster.alias || "",
        environment: cluster.environment || "",
        pinned: !!pinned,
      },
      { message: `${pinned ? "Pinned" : "Unpinned"} ${name}.` },
    );
  }

  /**
   * Switches directly to the pinned cluster at `index` (0-based, matching
   * Ctrl+Alt+1..9). Announces politely if none are pinned or the slot is empty.
   */
  async function switchPinnedCluster(index) {
    if (state.switchingClusterId) {
      return { handled: true, switched: false };
    }
    const list = pinnedClusters.value;
    if (list.length === 0) {
      announce(
        "No pinned clusters. Pin a cluster in Manage clusters to switch with Ctrl+Alt+1 to 9.",
      );
      return { handled: false, empty: true, switched: false };
    }
    if (index < 0 || index >= list.length) {
      announce(
        list.length === 1
          ? "Only 1 pinned cluster."
          : `Only ${list.length} pinned clusters.`,
      );
      return { handled: true, outOfRange: true, switched: false };
    }
    const target = list[index];
    if (target.id === state.activeClusterId && state.connected) {
      announce(`Already connected to ${clusterDisplayName(target)}.`);
      return {
        handled: true,
        switched: false,
        alreadyActive: true,
        target,
      };
    }
    const ok = await switchCluster(target.id);
    return { handled: true, switched: ok, failed: !ok, target };
  }

  return {
    loadingCatalog,
    orderedClusters,
    pinnedClusters,
    hasMultipleSources,
    formatClusterOptionLabel,
    refreshCatalog,
    switchCluster,
    reconnectCluster,
    disconnectCluster,
    switchPinnedCluster,
    addKubeconfigFiles,
    removeKubeconfigSource,
    updateClusterPrefs,
    setClusterPinned,
  };
}

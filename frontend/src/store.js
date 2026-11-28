import { reactive, readonly } from "vue";

/*
 * A small central store shared via a module singleton. For an app of this size
 * this is simpler and easier to reason about than a full state-management
 * library, while still keeping components decoupled from each other.
 */

// Namespace of the last-used selection is remembered per cluster in
// localStorage so switching clusters or re-connecting drops the user back
// where they were. Keyed by canonical cluster ID when present (falling back
// to context name for legacy single-file entries).
const NS_KEY = "qba.lastNamespace";

function loadNsMap() {
  try {
    return JSON.parse(localStorage.getItem(NS_KEY) || "{}");
  } catch {
    return {};
  }
}

function namespaceKey(cluster) {
  if (!cluster) return "";
  if (typeof cluster === "string") return cluster;
  return cluster.id || cluster.name || "";
}

function rememberNamespace(cluster, namespace) {
  const key = namespaceKey(cluster);
  if (!key) return;
  const map = loadNsMap();
  map[key] = namespace;
  try {
    localStorage.setItem(NS_KEY, JSON.stringify(map));
  } catch {
    /* storage may be unavailable; remembering is best-effort */
  }
}

function recallNamespace(cluster) {
  if (!cluster) return null;
  const map = loadNsMap();
  if (typeof cluster === "string") return map[cluster] || null;
  if (cluster.id && map[cluster.id]) return map[cluster.id];
  if (cluster.name && map[cluster.name]) return map[cluster.name];
  return null;
}

const state = reactive({
  connected: false,
  context: null, // ClusterInfo or ContextInfo (kept for compatibility)
  activeCluster: null, // ClusterInfo
  activeClusterId: "", // canonical cluster ID (or context name fallback)
  clusters: [], // ClusterInfo[] across all configured kubeconfig sources
  sources: [], // KubeconfigSource[]
  switchingClusterId: "", // cluster ID while a connect/switch is in flight
  clusterError: "", // last cluster switch/connect error
  namespace: null, // string
  // Monotonic counter bumped on every successful connect/switch. Cluster-data
  // components watch it so a switch or reconnect to the same context still
  // triggers a full reload, even when namespace values happen to match.
  connectionEpoch: 0,
  // The most recent status message, mirrored into an aria-live region so
  // screen readers announce loading/errors without stealing focus.
  status: "",
  statusKind: "polite", // "polite" | "assertive"
  // Short-lived VISUAL confirmation (copy etc.) — the aria-live region is
  // invisible, so actions whose only feedback would be an announce leave
  // sighted users guessing. Rendered aria-hidden: never double-announced.
  flashMsg: "",
  flashSeq: 0, // bumped per message; the UI watches it to restart the timer
  autoRefresh: false,

  experimental: false,
});

// announce mirrors a message to the shared aria-live region.
// Use assertive only for errors that must interrupt.
function announce(message, kind = "polite") {
  state.status = "";
  requestAnimationFrame(() => {
    state.statusKind = kind;
    state.status = message;
  });
}

// flash shows a short-lived visual message (rendered aria-hidden in App.vue).
// Keep it for actions whose result is otherwise invisible to sighted users.
function flash(message) {
  state.flashMsg = message;
  state.flashSeq += 1;
}

function clearFlash() {
  state.flashMsg = "";
}

function setConnection(context) {
  state.connected = true;
  state.context = context;
  state.activeCluster = context;
  state.activeClusterId = namespaceKey(context);
  state.clusterError = "";
  // Every successful connect/switch (including reconnects to the same context)
  // bumps the epoch so cluster-data components reload instead of keeping stale
  // data.
  state.connectionEpoch += 1;
  state.namespace = recallNamespace(context) || context?.namespace || null;
}

function setActiveCluster(cluster) {
  setConnection(cluster);
}

function clearConnection() {
  state.connected = false;
  state.context = null;
  state.activeCluster = null;
  state.activeClusterId = "";
  state.namespace = null;
}

function setClusters(list) {
  state.clusters = Array.isArray(list) ? list : [];
  if (state.activeClusterId) {
    const match = state.clusters.find((c) => c.id === state.activeClusterId);
    if (match) {
      state.activeCluster = match;
      state.context = match;
    }
  }
}

function setSources(list) {
  state.sources = Array.isArray(list) ? list : [];
}

function setSwitchingCluster(clusterId) {
  state.switchingClusterId = clusterId || "";
}

function setClusterError(message) {
  state.clusterError = message || "";
}

function setNamespace(name) {
  state.namespace = name;
  rememberNamespace(state.activeCluster || state.context, name);
}

function setAutoRefresh(enabled) {
  state.autoRefresh = enabled;
}

function setExperimental(enabled) {
  state.experimental = enabled;
}

export function useStore() {
  return {
    state: readonly(state),
    announce,
    flash,
    clearFlash,
    setConnection,
    setActiveCluster,
    clearConnection,
    setClusters,
    setSources,
    setSwitchingCluster,
    setClusterError,
    setNamespace,
    setAutoRefresh,
    setExperimental,
  };
}

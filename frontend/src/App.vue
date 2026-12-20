<script setup>
import { ref, computed, nextTick, watch, onMounted, onUnmounted } from "vue";
import { useStore } from "./store.js";
import { api } from "./api.js";
import { usePortForwards } from "./usePortForwards.js";
import { envMeta } from "./useClusters.js";
import ContextBar from "./components/ContextBar.vue";
import ClusterWelcomePanel from "./components/ClusterWelcomePanel.vue";
import ForwardsView from "./components/ForwardsView.vue";
import WelcomeWizard from "./components/WelcomeWizard.vue";
import NamespaceList from "./components/NamespaceList.vue";
import PodsView from "./components/PodsView.vue";
import SecretList from "./components/SecretList.vue";
import ConfigMapList from "./components/ConfigMapList.vue";
import NetworkingView from "./components/NetworkingView.vue";
import EventsView from "./components/EventsView.vue";
import WorkloadsView from "./components/WorkloadsView.vue";
import NodesView from "./components/NodesView.vue";
import SettingsView from "./components/SettingsView.vue";
import AboutView from "./components/AboutView.vue";
import HelpView from "./components/HelpView.vue";

const { state, announce, clearFlash, setExperimental } = useStore();

// Subscribes the app to the port-forward event stream exactly once; the
// header badge and the Forwards section read the shared state.
const { count: forwardCount } = usePortForwards();

let flashTimer = null;
watch(
  () => state.flashSeq,
  () => {
    clearTimeout(flashTimer);
    flashTimer = setTimeout(clearFlash, 1800);
  },
);

const showWelcome = ref(false);
const welcomeError = ref("");

const sectionHeadingRefs = {};
const tabRefs = {};

function setSectionHeading(name, el) {
  if (el) sectionHeadingRefs[name] = el;
  else delete sectionHeadingRefs[name];
}

function setTabRef(name, el) {
  if (el) tabRefs[name] = el;
  else delete tabRefs[name];
}

function focusSectionHeading() {
  nextTick(() => sectionHeadingRefs[section.value]?.focus());
}

async function onWelcomeAcknowledged() {
  welcomeError.value = "";
  try {
    await api.acknowledgeWelcome();
    showWelcome.value = false;
    announce("Welcome complete.");
    focusSectionHeading();
  } catch (e) {
    welcomeError.value = String(e);
  }
}

function onWelcomeDismissed() {
  showWelcome.value = false;
  focusSectionHeading();
}

onMounted(async () => {
  try {
    const s = await api.getSettings();
    showWelcome.value = !s.welcomeSeen;
    setExperimental(!!s.experimental);
  } catch {
    showWelcome.value = true;
  }
});

watch(
  () => [state.namespace, state.connectionEpoch],
  () => {
    api.setWatchNamespace(state.namespace || "");
  },
);

const namespaceListRef = ref(null); // NamespaceList, for the Ctrl+E shortcut
const contextBarRef = ref(null); // ContextBar, for Ctrl+K and opening manager

const activeClusterEnv = computed(() =>
  state.connected ? envMeta(state.activeCluster?.environment) : null,
);
const headerEnvClass = computed(() =>
  activeClusterEnv.value
    ? `qba-env-header--${state.activeCluster.environment}`
    : "",
);

function openClusterManager(openerEl) {
  contextBarRef.value?.openManager(openerEl);
}

const topTabs = [
  "cluster",
  "namespace",
  "settings",
  "about",
  "forwards",
  "help",
];

const SECTION_KEY = "qba.section";
const savedSection = localStorage.getItem(SECTION_KEY);
const section = ref(
  topTabs.includes(savedSection) ? savedSection : "namespace",
);

function selectSection(name) {
  section.value = name;
  try {
    localStorage.setItem(SECTION_KEY, name);
  } catch {}
  nextTick(() => sectionHeadingRefs[name]?.focus());
}

const tabs = [
  "pods",
  "workloads",
  "networking",
  "configmaps",
  "secrets",
  "events",
];

// Screen shortcuts: Ctrl+1..6 jump straight to a top-level section (Cluster,
// Namespace, Settings, About, Forwards, Help), and F1 opens Help, matching the
// aria-keyshortcuts each nav button advertises.
const SECTION_SHORTCUTS = { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5 };

const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

function isWritableTextInput(el) {
  if (!(el instanceof Element)) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === "TEXTAREA") return !el.readOnly && !el.disabled;
  if (el.tagName === "INPUT") {
    const type = (el.getAttribute("type") || "text").toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type) && !el.readOnly && !el.disabled;
  }
  return false;
}

function getPinnedShortcutIndex(e) {
  if (!(e.ctrlKey || e.metaKey) || !e.altKey || e.shiftKey) return -1;
  if (isWritableTextInput(e.target)) {
    // On Windows international/Turkish keyboards, AltGr sets ctrlKey+altKey
    // and emits printable punctuation like [, ], {, }, #, $. Never hijack
    // AltGr character entry inside writable text fields.
    if (e.getModifierState?.("AltGraph") || !/^[1-9]$/.test(e.key)) {
      return -1;
    }
  }
  if (/^[1-9]$/.test(e.key)) {
    return Number(e.key) - 1;
  }
  const codeMatch = /^Digit([1-9])$/.exec(e.code || "");
  return codeMatch ? Number(codeMatch[1]) - 1 : -1;
}

function onGlobalKeydown(e) {
  if (showWelcome.value) return; // the wizard owns the keyboard while open
  const pinIdx = getPinnedShortcutIndex(e);
  if (pinIdx >= 0) {
    e.preventDefault();
    contextBarRef.value?.switchPinned?.(pinIdx);
    return;
  }
  if (e.key === "F1" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
    e.preventDefault();
    selectSection("help");
    return;
  }
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  if (e.key === "e" || e.key === "E") {
    const list = namespaceListRef.value;
    if (list?.listReady) {
      e.preventDefault();
      if (section.value !== "namespace") {
        section.value = "namespace";
        try {
          localStorage.setItem(SECTION_KEY, "namespace");
        } catch {}
        nextTick(() => list.focusList());
      } else {
        list.focusList();
      }
    }
    return;
  }
  if (e.key === "k" || e.key === "K") {
    if (contextBarRef.value?.focusSwitcher) {
      e.preventDefault();
      contextBarRef.value.focusSwitcher();
    }
    return;
  }
  const idx = SECTION_SHORTCUTS[e.key];
  if (idx === undefined) return;
  const name = topTabs[idx];
  if (!name) return;
  e.preventDefault();
  selectSection(name);
}

onMounted(() => {
  window.addEventListener("keydown", onGlobalKeydown);
});
onUnmounted(() => {
  window.removeEventListener("keydown", onGlobalKeydown);
  clearTimeout(flashTimer);
});

const TAB_KEY = "qba.activeTab";
const savedTab = localStorage.getItem(TAB_KEY);
const activeTab = ref(tabs.includes(savedTab) ? savedTab : "pods");

function selectTab(name) {
  activeTab.value = name;
  try {
    localStorage.setItem(TAB_KEY, name);
  } catch {}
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
</script>

<template>
  <div
    class="app-root"
    :inert="showWelcome || undefined"
    :aria-hidden="showWelcome || undefined"
  >
    <div class="app-shell">
      <header
        class="border-bottom bg-body-tertiary px-3 py-2 qba-app-header"
        :class="headerEnvClass"
      >
        <div
          class="d-flex flex-wrap align-items-center justify-content-between gap-2"
        >
          <div class="d-flex flex-wrap align-items-center gap-2">
            <h1 class="h5 mb-0">QBI</h1>
            <ContextBar ref="contextBarRef" />
          </div>

          <div class="d-flex flex-wrap align-items-center gap-2">
            <nav class="header-nav" aria-label="Main sections">
              <ul class="nav nav-pills">
                <li v-for="(s, idx) in topTabs" :key="s" class="nav-item">
                  <button
                    type="button"
                    class="nav-link text-capitalize"
                    :class="{ active: section === s }"
                    :aria-current="section === s ? 'page' : undefined"
                    :aria-keyshortcuts="
                      s === 'help' ? 'Control+6 F1' : `Control+${idx + 1}`
                    "
                    @click="selectSection(s)"
                  >
                    {{ s }}
                    <span
                      v-if="s === 'forwards' && forwardCount"
                      class="badge text-bg-secondary ms-1"
                      >{{ forwardCount }}</span
                    >
                  </button>
                </li>
              </ul>
            </nav>
          </div>
        </div>
      </header>

      <div
        class="visually-hidden"
        :aria-live="state.statusKind"
        aria-atomic="true"
      >
        {{ state.status }}
      </div>

      <div class="app-body container-fluid py-3">
        <div class="row g-3 h-100">
          <nav
            v-show="state.connected && section === 'namespace'"
            class="col-12 col-md-3 col-lg-2 h-100"
            aria-label="Namespaces"
          >
            <NamespaceList ref="namespaceListRef" />
          </nav>

          <main
            id="main-content"
            :class="[
              state.connected && section === 'namespace'
                ? 'col-12 col-md-9 col-lg-10'
                : 'col-12',
              'h-100 scroll-pane',
            ]"
          >
            <div v-show="section === 'cluster'">
              <h2
                id="section-heading-cluster"
                :ref="(el) => setSectionHeading('cluster', el)"
                class="visually-hidden"
                tabindex="-1"
              >
                Cluster resources
              </h2>
              <ClusterWelcomePanel
                v-if="!state.connected"
                @manage="openClusterManager"
              />
              <NodesView v-else />
            </div>

            <div v-show="section === 'settings'">
              <h2
                id="section-heading-settings"
                :ref="(el) => setSectionHeading('settings', el)"
                tabindex="-1"
              >
                Settings
              </h2>
              <SettingsView />
            </div>

            <div v-show="section === 'about'">
              <h2
                id="section-heading-about"
                :ref="(el) => setSectionHeading('about', el)"
                tabindex="-1"
              >
                About
              </h2>
              <AboutView />
            </div>
            <div v-show="section === 'forwards'">
              <h2
                id="section-heading-forwards"
                :ref="(el) => setSectionHeading('forwards', el)"
                tabindex="-1"
              >
                Port forwards
              </h2>
              <ForwardsView />
            </div>
            <div v-show="section === 'help'">
              <h2
                id="section-heading-help"
                :ref="(el) => setSectionHeading('help', el)"
                tabindex="-1"
              >
                Help
              </h2>
              <HelpView />
            </div>
            <div v-show="section === 'namespace'">
              <h2
                id="section-heading-namespace"
                :ref="(el) => setSectionHeading('namespace', el)"
                class="visually-hidden"
                tabindex="-1"
              >
                Namespace resources
              </h2>
              <ClusterWelcomePanel
                v-if="!state.connected"
                @manage="openClusterManager"
              />
              <template v-else>
                <div
                  v-if="!state.namespace"
                  class="alert alert-secondary"
                  role="status"
                >
                  Select a namespace from the list to view its pods, networking
                  and secrets.
                </div>

                <template v-else>
                  <ul
                    class="nav nav-tabs mb-3"
                    role="tablist"
                    @keydown="onTabKeydown"
                  >
                    <li
                      v-for="t in tabs"
                      :key="t"
                      class="nav-item"
                      role="presentation"
                    >
                      <button
                        :id="`tab-${t}`"
                        :ref="(el) => setTabRef(t, el)"
                        class="nav-link text-capitalize"
                        :class="{ active: activeTab === t }"
                        type="button"
                        role="tab"
                        :tabindex="activeTab === t ? 0 : -1"
                        :aria-selected="activeTab === t"
                        :aria-controls="`panel-${t}`"
                        @click="selectTab(t)"
                      >
                        {{ t === "configmaps" ? "Config maps" : t }}
                      </button>
                    </li>
                  </ul>

                  <div
                    v-show="activeTab === 'pods'"
                    id="panel-pods"
                    role="tabpanel"
                    aria-labelledby="tab-pods"
                  >
                    <PodsView
                      :active="
                        section === 'namespace' &&
                        activeTab === 'pods' &&
                        !showWelcome
                      "
                    />
                  </div>

                  <div
                    v-show="activeTab === 'workloads'"
                    id="panel-workloads"
                    role="tabpanel"
                    aria-labelledby="tab-workloads"
                  >
                    <WorkloadsView />
                  </div>

                  <div
                    v-show="activeTab === 'networking'"
                    id="panel-networking"
                    role="tabpanel"
                    aria-labelledby="tab-networking"
                  >
                    <NetworkingView />
                  </div>

                  <div
                    v-show="activeTab === 'configmaps'"
                    id="panel-configmaps"
                    role="tabpanel"
                    aria-labelledby="tab-configmaps"
                  >
                    <ConfigMapList />
                  </div>

                  <div
                    v-show="activeTab === 'secrets'"
                    id="panel-secrets"
                    role="tabpanel"
                    aria-labelledby="tab-secrets"
                  >
                    <SecretList />
                  </div>

                  <div
                    v-show="activeTab === 'events'"
                    id="panel-events"
                    role="tabpanel"
                    aria-labelledby="tab-events"
                  >
                    <EventsView />
                  </div>
                </template>
              </template>
            </div>
          </main>
        </div>
      </div>
    </div>
  </div>

  <div v-if="state.flashMsg" class="qba-toast" aria-hidden="true">
    {{ state.flashMsg }}
  </div>

  <WelcomeWizard
    v-if="showWelcome"
    :error="welcomeError"
    @acknowledged="onWelcomeAcknowledged"
    @dismiss="onWelcomeDismissed"
  />
</template>

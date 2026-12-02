import { describe, it, expect, vi, beforeEach } from "vitest";
import { nextTick } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import ContextBar from "../components/ContextBar.vue";
import { useStore } from "../store.js";
import { api } from "../api.js";

vi.mock("../api.js", () => ({
  api: {
    listKubeconfigSources: vi.fn(),
    listClusters: vi.fn(),
    connectCluster: vi.fn(),
    reconnectCluster: vi.fn(),
    disconnectCluster: vi.fn(),
    addKubeconfigFiles: vi.fn(),
    removeKubeconfigSource: vi.fn(),
    updateClusterPrefs: vi.fn(),
  },
  onEvent: vi.fn(() => () => {}),
}));

const {
  state,
  clearConnection,
  setConnection,
  setClusters,
  setSources,
  setClusterError,
} = useStore();

const SOURCES = [
  {
    id: "C:\\kube\\prod.yaml",
    path: "C:\\kube\\prod.yaml",
    source: "explicit",
    exists: true,
    contextCount: 1,
    error: "",
  },
  {
    id: "C:\\kube\\staging.yaml",
    path: "C:\\kube\\staging.yaml",
    source: "explicit",
    exists: true,
    contextCount: 1,
    error: "",
  },
];

const PROD = {
  id: "file::C:\\kube\\prod.yaml::default",
  name: "default",
  displayName: "Prod EU",
  alias: "Prod EU",
  environment: "production",
  pinned: true,
  sourceId: "C:\\kube\\prod.yaml",
  sourceLabel: "prod.yaml",
  server: "https://prod.example.com:6443",
  connected: false,
  active: false,
  serverVersion: "",
};

const STAGING = {
  id: "file::C:\\kube\\staging.yaml::default",
  name: "default",
  displayName: "Staging",
  alias: "Staging",
  environment: "staging",
  pinned: true,
  sourceId: "C:\\kube\\staging.yaml",
  sourceLabel: "staging.yaml",
  server: "https://staging.example.com:6443",
  connected: false,
  active: false,
  serverVersion: "",
};

const DEV = {
  id: "file::C:\\kube\\dev.yaml::dev",
  name: "dev",
  displayName: "Local Dev",
  alias: "Local Dev",
  environment: "development",
  pinned: false,
  sourceId: "C:\\kube\\dev.yaml",
  sourceLabel: "dev.yaml",
  server: "https://dev.example.com:6443",
  connected: false,
  active: false,
  serverVersion: "",
};

const rAF = () => new Promise((r) => requestAnimationFrame(r));

beforeEach(() => {
  vi.resetAllMocks();
  clearConnection();
  setClusters([]);
  setSources([]);
  setClusterError("");
  api.listKubeconfigSources.mockResolvedValue(SOURCES);
  api.listClusters.mockResolvedValue([DEV, PROD, STAGING]);
});

async function mountBar() {
  const w = mount(ContextBar, { attachTo: document.body });
  await flushPromises();
  return w;
}

describe("ContextBar - unpinned header & unified switcher", () => {
  it("renders a single full switcher button when no clusters are pinned", async () => {
    api.listClusters.mockResolvedValue([DEV]);
    const w = await mountBar();
    expect(w.find('[aria-label="Pinned clusters"]').exists()).toBe(false);
    const trigger = w.find("#cluster-switcher");
    expect(trigger.exists()).toBe(true);
    expect(trigger.classes()).not.toContain("cluster-switcher-btn--compact");
    expect(trigger.text()).toContain("Select cluster…");
    expect(trigger.attributes("aria-expanded")).toBe("false");
    expect(trigger.attributes("aria-keyshortcuts")).toBe("Control+K");
    w.unmount();
  });

  it("shows 'Connect cluster…' when no clusters are discovered", async () => {
    api.listClusters.mockResolvedValue([]);
    api.listKubeconfigSources.mockResolvedValue([]);
    const w = await mountBar();
    expect(w.find("#cluster-switcher").text()).toContain("Connect cluster…");
    w.unmount();
  });

  it("opens the searchable popover on click, orders pinned clusters first with shortcut badges, and focuses search", async () => {
    const w = await mountBar();
    await w.find("#cluster-switcher").trigger("click");
    await nextTick();

    const dialog = w.find('[role="dialog"][aria-label="Switch cluster"]');
    expect(dialog.exists()).toBe(true);
    const search = w.find("#cluster-switcher-search");
    expect(document.activeElement).toBe(search.element);

    const options = w.findAll('[role="option"]');
    expect(options).toHaveLength(3);
    expect(options[0].text()).toContain("Prod EU");
    expect(options[0].text()).toContain("Ctrl+Alt+1");
    expect(options[0].text()).toContain("PROD");
    expect(options[1].text()).toContain("Staging");
    expect(options[1].text()).toContain("Ctrl+Alt+2");
    expect(options[1].text()).toContain("STG");
    expect(options[2].text()).toContain("Local Dev");
    expect(options[2].text()).not.toContain("Ctrl+Alt+");
    w.unmount();
  });

  it("filters clusters and connects via Enter, then restores focus to the trigger", async () => {
    const connectedDev = {
      ...DEV,
      connected: true,
      active: true,
      serverVersion: "v1.31.2",
    };
    api.connectCluster.mockResolvedValue(connectedDev);
    api.listClusters
      .mockResolvedValueOnce([DEV, PROD, STAGING])
      .mockResolvedValueOnce([connectedDev, PROD, STAGING]);

    const w = await mountBar();
    await w.find("#cluster-switcher").trigger("click");
    await nextTick();

    const search = w.find("#cluster-switcher-search");
    await search.setValue("dev");
    expect(w.findAll('[role="option"]')).toHaveLength(1);

    await search.trigger("keydown", { key: "Enter" });
    await flushPromises();
    await rAF();

    expect(api.connectCluster).toHaveBeenCalledWith(DEV.id);
    expect(state.connected).toBe(true);
    expect(state.activeClusterId).toBe(DEV.id);
    expect(state.status).toContain("Connected to Local Dev (Development)");
    expect(w.find('[role="dialog"]').exists()).toBe(false);
    // Unpinned active cluster is displayed in the switcher trigger without duplicating pinned names.
    expect(w.find("#cluster-switcher").text()).toContain("Local Dev");
    expect(w.find("#cluster-switcher").text()).toContain("DEV");
    expect(w.find("#cluster-switcher").text()).toContain("v1.31.2");
    expect(document.activeElement).toBe(w.find("#cluster-switcher").element);
    w.unmount();
  });

  it("navigates the keyboard cursor with ArrowDown, ArrowUp, Home and End", async () => {
    const w = await mountBar();
    await w.find("#cluster-switcher").trigger("click");
    await nextTick();

    const search = w.find("#cluster-switcher-search");
    const opts = () => w.findAll('[role="option"]');
    expect(opts()[0].classes()).toContain("is-active");
    expect(search.attributes("aria-activedescendant")).toBe(
      opts()[0].attributes("id"),
    );

    await search.trigger("keydown", { key: "ArrowDown" });
    expect(opts()[1].classes()).toContain("is-active");
    expect(opts()[0].classes()).not.toContain("is-active");
    expect(search.attributes("aria-activedescendant")).toBe(
      opts()[1].attributes("id"),
    );

    await search.trigger("keydown", { key: "End" });
    expect(opts()[2].classes()).toContain("is-active");
    expect(search.attributes("aria-activedescendant")).toBe(
      opts()[2].attributes("id"),
    );

    await search.trigger("keydown", { key: "ArrowDown" });
    expect(opts()[0].classes()).toContain("is-active");

    await search.trigger("keydown", { key: "ArrowUp" });
    expect(opts()[2].classes()).toContain("is-active");

    await search.trigger("keydown", { key: "Home" });
    expect(opts()[0].classes()).toContain("is-active");
    w.unmount();
  });

  it("keeps the keyboard cursor fixed when the pointer moves over another row", async () => {
    const w = await mountBar();
    await w.find("#cluster-switcher").trigger("click");
    await nextTick();

    const search = w.find("#cluster-switcher-search");
    const opts = () => w.findAll('[role="option"]');
    const initialActiveId = search.attributes("aria-activedescendant");

    // Hovering is not a focus change: the keyboard cursor must stay put, so
    // only one row ever carries the active styling.
    await opts()[2].trigger("mouseenter");
    await opts()[2].trigger("mousemove");

    expect(search.attributes("aria-activedescendant")).toBe(initialActiveId);
    expect(opts()[0].classes()).toContain("is-active");
    expect(opts()[2].classes()).not.toContain("is-active");
    w.unmount();
  });

  it("marks only the connected cluster aria-selected while the keyboard cursor is separate", async () => {
    const connectedDev = {
      ...DEV,
      connected: true,
      active: true,
      serverVersion: "v1.31.2",
    };
    setConnection(connectedDev);
    api.listClusters.mockResolvedValue([connectedDev, PROD, STAGING]);

    const w = await mountBar();
    await w.find("#cluster-switcher").trigger("click");
    await nextTick();

    const opts = () => w.findAll('[role="option"]');
    const devOption = opts().find((o) => o.text().includes("Local Dev"));
    expect(devOption.attributes("aria-selected")).toBe("true");
    expect(devOption.text()).toContain("Active");
    expect(
      opts().filter((o) => o.attributes("aria-selected") === "true"),
    ).toHaveLength(1);
    w.unmount();
  });
});

describe("ContextBar - direct pinned cluster bar & Ctrl+Alt+1..9", () => {
  it("renders pinned clusters directly in the header with compact switcher trigger and no duplicate names", async () => {
    const w = await mountBar();
    const pinnedGroup = w.find('[aria-label="Pinned clusters"]');
    expect(pinnedGroup.exists()).toBe(true);
    const pills = pinnedGroup.findAll("button");
    expect(pills).toHaveLength(2);
    expect(pills[0].text()).toContain("Prod EU");
    expect(pills[0].attributes("aria-keyshortcuts")).toBe("Control+Alt+1");
    expect(pills[1].text()).toContain("Staging");
    expect(pills[1].attributes("aria-keyshortcuts")).toBe("Control+Alt+2");

    const trigger = w.find("#cluster-switcher");
    expect(trigger.classes()).toContain("cluster-switcher-btn--compact");
    expect(trigger.text()).toContain("All clusters");
    expect(trigger.text()).toContain("switch or manage");
    expect(trigger.text()).not.toContain("Prod EU");
    expect(trigger.text()).not.toContain("Staging");
    expect(w.find(".cluster-pin-name").exists()).toBe(true);
    expect(w.find(".cluster-switcher-anchor #cluster-switcher").exists()).toBe(
      true,
    );
    w.unmount();
  });

  it("connects immediately when clicking an inactive pinned button without opening a dialog, and toggles popover when clicking the active pinned button", async () => {
    const connectedProd = {
      ...PROD,
      connected: true,
      active: true,
      serverVersion: "v1.30.1",
    };
    api.connectCluster.mockResolvedValue(connectedProd);
    api.listClusters
      .mockResolvedValueOnce([DEV, PROD, STAGING])
      .mockResolvedValueOnce([DEV, connectedProd, STAGING]);

    const w = await mountBar();
    const pills = () => w.findAll('[aria-label="Pinned clusters"] button');

    await pills()[0].trigger("click");
    await flushPromises();

    expect(api.connectCluster).toHaveBeenCalledWith(PROD.id);
    expect(state.activeClusterId).toBe(PROD.id);
    expect(w.find('[role="dialog"]').exists()).toBe(false);
    expect(pills()[0].classes()).toContain("is-active");
    expect(pills()[0].attributes("aria-current")).toBe("true");
    expect(pills()[0].text()).toContain("v1.30.1");
    // Active pinned cluster still keeps switcher trigger compact (no duplicate name).
    expect(w.find("#cluster-switcher").classes()).toContain(
      "cluster-switcher-btn--compact",
    );

    // Clicking the already-active pinned pill toggles the switcher popover.
    await pills()[0].trigger("click");
    await nextTick();
    expect(
      w.find('[role="dialog"][aria-label="Switch cluster"]').exists(),
    ).toBe(true);
    w.unmount();
  });

  it("opens the popover with inline error when clicking a pinned button fails to connect", async () => {
    const connectedProd = { ...PROD, connected: true, active: true };
    api.connectCluster
      .mockResolvedValueOnce(connectedProd)
      .mockRejectedValueOnce(new Error("Cannot reach the cluster."));
    api.listClusters
      .mockResolvedValueOnce([PROD, STAGING])
      .mockResolvedValueOnce([connectedProd, STAGING]);

    const w = await mountBar();
    const pills = () => w.findAll('[aria-label="Pinned clusters"] button');
    await pills()[0].trigger("click");
    await flushPromises();
    expect(state.activeClusterId).toBe(PROD.id);

    await pills()[1].trigger("click");
    await flushPromises();
    await rAF();

    expect(state.connected).toBe(true);
    expect(state.activeClusterId).toBe(PROD.id);
    expect(
      w.find('[role="dialog"][aria-label="Switch cluster"]').exists(),
    ).toBe(true);
    expect(w.find('[role="alert"]').text()).toContain(
      "Cannot reach the cluster",
    );
    expect(state.status).toContain("Still connected to Prod EU");
    w.unmount();
  });

  it("switches directly via switchPinned(index), announces out-of-range, and opens switcher when none are pinned", async () => {
    const connectedProd = { ...PROD, connected: true, active: true };
    const connectedStaging = { ...STAGING, connected: true, active: true };
    api.connectCluster
      .mockResolvedValueOnce(connectedProd)
      .mockResolvedValueOnce(connectedStaging);
    api.listClusters
      .mockResolvedValueOnce([DEV, PROD, STAGING])
      .mockResolvedValueOnce([DEV, connectedProd, STAGING])
      .mockResolvedValueOnce([
        DEV,
        { ...PROD, connected: true },
        connectedStaging,
      ]);

    const w = await mountBar();
    await w.vm.switchPinned(0);
    await flushPromises();
    expect(state.activeClusterId).toBe(PROD.id);

    await w.vm.switchPinned(1);
    await flushPromises();
    expect(state.activeClusterId).toBe(STAGING.id);

    await w.vm.switchPinned(4);
    await rAF();
    expect(state.status).toContain("Only 2 pinned clusters");

    // With 0 pinned clusters, switchPinned opens the switcher popover.
    setClusters([DEV]);
    clearConnection();
    await w.vm.switchPinned(0);
    await nextTick();
    await rAF();
    expect(
      w.find('[role="dialog"][aria-label="Switch cluster"]').exists(),
    ).toBe(true);
    expect(state.status).toContain("No pinned clusters");
    w.unmount();
  });
});

describe("ContextBar - one-click pinning and overflow", () => {
  it("pins a cluster from its switcher row without connecting to it", async () => {
    const pinnedDev = { ...DEV, pinned: true };
    api.updateClusterPrefs.mockResolvedValue(pinnedDev);
    api.listClusters
      .mockResolvedValueOnce([DEV, PROD, STAGING])
      .mockResolvedValueOnce([pinnedDev, PROD, STAGING]);

    const w = await mountBar();
    await w.find("#cluster-switcher").trigger("click");
    await nextTick();

    const devOption = w
      .findAll('[role="option"]')
      .find((o) => o.text().includes("Local Dev"));
    const rowPin = devOption.find(".cluster-row-pin");
    // Row pins are a pointer-only shortcut: not a nested interactive element
    // and never a tab stop. Keyboard users get the search-bar toggle instead.
    expect(rowPin.element.tagName).toBe("SPAN");
    expect(rowPin.attributes("aria-hidden")).toBe("true");
    expect(rowPin.element.tabIndex).toBe(-1);

    await rowPin.trigger("click");
    await flushPromises();
    await nextTick();
    await rAF();

    expect(api.updateClusterPrefs).toHaveBeenCalledWith(DEV.id, {
      alias: "Local Dev",
      environment: "development",
      pinned: true,
    });
    expect(api.connectCluster).not.toHaveBeenCalled();
    expect(state.connected).toBe(false);
    expect(state.status).toContain("Pinned Local Dev");
    expect(w.find('[aria-label="Pinned clusters"]').text()).toContain(
      "Local Dev",
    );
    // The keyboard cursor follows the cluster through the re-sort, so the
    // search-bar pin toggle now reflects the same cluster.
    const activeOption = w
      .findAll('[role="option"]')
      .find((o) => o.text().includes("Local Dev"));
    expect(activeOption.classes()).toContain("is-active");
    expect(w.find(".cluster-search-pin").attributes("aria-pressed")).toBe(
      "true",
    );
    w.unmount();
  });

  it("offers a keyboard-reachable pin toggle next to search without adding row tab stops", async () => {
    const pinnedDev = { ...DEV, pinned: true };
    api.updateClusterPrefs.mockResolvedValue(pinnedDev);
    api.listClusters
      .mockResolvedValueOnce([DEV, PROD, STAGING])
      .mockResolvedValueOnce([pinnedDev, PROD, STAGING]);

    const w = await mountBar();
    await w.find("#cluster-switcher").trigger("click");
    await nextTick();

    const searchPin = w.find(".cluster-search-pin");
    expect(searchPin.exists()).toBe(true);
    expect(searchPin.attributes("aria-pressed")).toBe("true");
    expect(searchPin.attributes("aria-label")).toBe(
      "Pin Prod EU to the header",
    );

    // Filtering to one cluster is the fastest keyboard path: type, then Tab
    // once to the pin toggle (row pins are skipped entirely).
    const search = w.find("#cluster-switcher-search");
    await search.setValue("dev");
    await nextTick();
    expect(w.find(".cluster-search-pin").attributes("aria-label")).toBe(
      "Pin Local Dev to the header",
    );
    expect(w.find(".cluster-search-pin").attributes("aria-pressed")).toBe(
      "false",
    );
    expect(
      w.findAll(".cluster-row-pin").every((el) => el.element.tabIndex === -1),
    ).toBe(true);

    await w.find(".cluster-search-pin").trigger("click");
    await flushPromises();
    await nextTick();
    await rAF();

    expect(api.updateClusterPrefs).toHaveBeenCalledWith(DEV.id, {
      alias: "Local Dev",
      environment: "development",
      pinned: true,
    });
    expect(api.connectCluster).not.toHaveBeenCalled();
    expect(state.status).toContain("Pinned Local Dev");
    expect(w.find(".cluster-search-pin").attributes("aria-pressed")).toBe(
      "true",
    );
    w.unmount();
  });

  it("anchors the popover to its trigger rather than the left edge of the pinned bar", async () => {
    const w = await mountBar();
    await w.find("#cluster-switcher").trigger("click");
    await nextTick();

    const anchor = w.find(".cluster-switcher-anchor");
    expect(anchor.find("#cluster-switcher").exists()).toBe(true);
    expect(anchor.find('[role="dialog"]').exists()).toBe(true);
    expect(
      w.find('[aria-label="Pinned clusters"] [role="dialog"]').exists(),
    ).toBe(false);
    w.unmount();
  });

  it("clips long real-world context names in the header while keeping the full name available", async () => {
    const longName =
      "arn:aws:eks:eu-central-1:123456789012:cluster/qbi-production-europe-very-long-context-name";
    const longPinned = {
      ...PROD,
      id: "file::long::arn",
      name: longName,
      alias: "",
      displayName: longName,
      pinned: true,
    };
    api.listClusters.mockResolvedValue([longPinned, STAGING]);

    const w = await mountBar();
    const pill = w.find('[aria-label="Pinned clusters"] button');
    const label = pill.find(".cluster-pin-name");
    expect(label.text()).toBe(longName);
    expect(label.classes()).toContain("text-truncate");
    expect(pill.attributes("title")).toContain(longName);
    w.unmount();

    // The same clipping applies to the active-cluster label in the trigger.
    const longActive = {
      ...longPinned,
      pinned: false,
      connected: true,
      active: true,
    };
    setConnection(longActive);
    api.listClusters.mockResolvedValue([longActive, STAGING]);

    const w2 = await mountBar();
    const activeName = w2.find(".cluster-active-name");
    expect(activeName.text()).toBe(longName);
    expect(activeName.classes()).toContain("text-truncate");
    expect(w2.find("#cluster-switcher").attributes("title")).toContain(
      longName,
    );
    w2.unmount();
  });
});

describe("ContextBar - popover actions & modal focus", () => {
  it("supports Reconnect and Disconnect from the popover footer", async () => {
    const connectedProd = { ...PROD, connected: true, active: true };
    api.connectCluster.mockResolvedValue(connectedProd);
    api.disconnectCluster.mockResolvedValue();
    api.listClusters
      .mockResolvedValueOnce([PROD, STAGING])
      .mockResolvedValueOnce([connectedProd, STAGING])
      .mockResolvedValueOnce([PROD, STAGING]);

    const w = await mountBar();
    await w.find("#cluster-switcher").trigger("click");
    await nextTick();
    await w.findAll('[role="option"]')[0].trigger("click");
    await flushPromises();

    await w.find("#cluster-switcher").trigger("click");
    await nextTick();
    const disconnectBtn = w
      .findAll(".cluster-popover-footer button")
      .find((b) => b.text().includes("Disconnect"));
    await disconnectBtn.trigger("click");
    await flushPromises();
    await rAF();

    expect(api.disconnectCluster).toHaveBeenCalledWith(PROD.id);
    expect(state.connected).toBe(false);
    expect(state.status).toContain("Disconnected from Prod EU");
    expect(w.find('[role="dialog"]').exists()).toBe(false);
    w.unmount();
  });

  it("tears down the active connection when explicit Reconnect fails", async () => {
    const connectedProd = { ...PROD, connected: true, active: true };
    api.connectCluster.mockResolvedValue(connectedProd);
    api.reconnectCluster.mockRejectedValue(new Error("dial tcp: no route"));
    api.listClusters
      .mockResolvedValueOnce([PROD, STAGING])
      .mockResolvedValueOnce([connectedProd, STAGING])
      .mockResolvedValueOnce([PROD, STAGING]);

    const w = await mountBar();
    await w.find("#cluster-switcher").trigger("click");
    await nextTick();
    await w.findAll('[role="option"]')[0].trigger("click");
    await flushPromises();

    await w.find("#cluster-switcher").trigger("click");
    await nextTick();
    const reconnectBtn = w
      .findAll(".cluster-popover-footer button")
      .find((b) => b.text().includes("Reconnect"));
    await reconnectBtn.trigger("click");
    await flushPromises();

    expect(api.reconnectCluster).toHaveBeenCalledWith(PROD.id);
    expect(state.connected).toBe(false);
    expect(state.activeClusterId).toBe("");
    expect(w.find('[role="alert"]').text()).toContain("dial tcp");
    w.unmount();
  });

  it("adds kubeconfig files from the disconnected popover footer", async () => {
    const nextSources = [
      ...SOURCES,
      {
        id: "C:\\kube\\dev.yaml",
        path: "C:\\kube\\dev.yaml",
        source: "explicit",
        exists: true,
        contextCount: 1,
        error: "",
      },
    ];
    api.addKubeconfigFiles.mockResolvedValue(nextSources);
    api.listClusters
      .mockResolvedValueOnce([PROD, STAGING])
      .mockResolvedValueOnce([PROD, STAGING, DEV]);

    const w = await mountBar();
    await w.find("#cluster-switcher").trigger("click");
    await nextTick();
    const addBtn = w
      .findAll(".cluster-popover-footer button")
      .find((b) => b.text().includes("Add kubeconfig"));
    await addBtn.trigger("click");
    await flushPromises();
    await rAF();

    expect(api.addKubeconfigFiles).toHaveBeenCalledTimes(1);
    expect(state.clusters).toHaveLength(3);
    expect(state.status).toContain("1 kubeconfig file added");
    w.unmount();
  });

  it("opens Manage clusters from the popover and returns focus to #cluster-switcher on close", async () => {
    const w = await mountBar();
    await w.find("#cluster-switcher").trigger("click");
    await nextTick();
    const manageBtn = w
      .findAll(".cluster-popover-footer button")
      .find((b) => b.text().includes("Manage clusters"));
    await manageBtn.trigger("click");
    await flushPromises();

    expect(w.find("#cluster-manager-title").text()).toContain(
      "Manage clusters",
    );
    await w.find('[aria-label="Close cluster manager"]').trigger("click");
    await nextTick();
    expect(document.activeElement).toBe(w.find("#cluster-switcher").element);
    w.unmount();
  });

  it("traps Tab focus inside the popover and closes on Escape", async () => {
    const w = await mountBar();
    await w.find("#cluster-switcher").trigger("click");
    await nextTick();

    const search = w.find("#cluster-switcher-search");
    const manageBtn = w
      .findAll(".cluster-popover-footer button")
      .find((b) => b.text().includes("Manage clusters"));

    await search.trigger("keydown", { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(manageBtn.element);

    await manageBtn.trigger("keydown", { key: "Tab" });
    expect(document.activeElement).toBe(search.element);

    await search.trigger("keydown", { key: "Escape" });
    await nextTick();
    expect(w.find('[role="dialog"]').exists()).toBe(false);
    expect(document.activeElement).toBe(w.find("#cluster-switcher").element);
    w.unmount();
  });
});

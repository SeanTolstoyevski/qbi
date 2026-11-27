import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import ContextBar from "../components/ContextBar.vue";
import { useStore } from "../store.js";
import { api } from "../api.js";
import { chooseCombobox } from "./combobox.js";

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

const { state, clearConnection, setClusters, setSources, setClusterError } =
  useStore();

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

const rAF = () => new Promise((r) => requestAnimationFrame(r));

beforeEach(() => {
  vi.resetAllMocks();
  clearConnection();
  setClusters([]);
  setSources([]);
  setClusterError("");
  api.listKubeconfigSources.mockResolvedValue(SOURCES);
  api.listClusters.mockResolvedValue([PROD, STAGING]);
});

async function mountBar() {
  const w = mount(ContextBar, { attachTo: document.body });
  await flushPromises();
  return w;
}

describe("ContextBar - multi-cluster catalog & switcher", () => {
  it("loads clusters on mount and renders distinct options across kubeconfig files", async () => {
    const w = await mountBar();
    expect(api.listKubeconfigSources).toHaveBeenCalledTimes(1);
    expect(api.listClusters).toHaveBeenCalledTimes(1);

    const labels = w
      .findAll("#cluster-select ~ ul [role='option']")
      .map((o) => o.text());
    expect(labels[0]).toContain("Prod EU");
    expect(labels[0]).toContain("[PROD]");
    expect(labels[0]).toContain("prod.yaml");
    expect(labels[1]).toContain("Staging");
    expect(labels[1]).toContain("[STG]");
    expect(labels[1]).toContain("staging.yaml");
    w.unmount();
  });

  it("shows empty state in combobox when no clusters exist", async () => {
    api.listClusters.mockResolvedValue([]);
    api.listKubeconfigSources.mockResolvedValue([]);
    const w = await mountBar();
    expect(w.find("#cluster-select").attributes("disabled")).toBeDefined();
    w.unmount();
  });

  it("connects immediately when selecting a cluster from the combobox", async () => {
    const connectedProd = {
      ...PROD,
      connected: true,
      active: true,
      serverVersion: "v1.30.1",
    };
    api.connectCluster.mockResolvedValue(connectedProd);
    api.listClusters
      .mockResolvedValueOnce([PROD, STAGING])
      .mockResolvedValueOnce([connectedProd, STAGING]);

    const w = await mountBar();
    await chooseCombobox(w, "cluster-select", PROD.id);
    await flushPromises();
    await rAF();

    expect(api.connectCluster).toHaveBeenCalledWith(PROD.id);
    expect(state.connected).toBe(true);
    expect(state.activeClusterId).toBe(PROD.id);
    expect(state.status).toContain("Connected to Prod EU (Production)");
    expect(w.text()).toContain("Reconnect");
    expect(w.text()).toContain("Disconnect");
    w.unmount();
  });

  it("renders quick-switch pills when 2+ clusters are pinned or connected and switches on click", async () => {
    const connectedStaging = { ...STAGING, connected: true, active: true };
    api.connectCluster.mockResolvedValue(connectedStaging);
    api.listClusters
      .mockResolvedValueOnce([PROD, STAGING])
      .mockResolvedValueOnce([PROD, connectedStaging]);

    const w = await mountBar();
    const quickBar = w.find('[aria-label="Quick-switch clusters"]');
    expect(quickBar.exists()).toBe(true);
    const pills = quickBar.findAll("button");
    expect(pills).toHaveLength(2);

    await pills[1].trigger("click");
    await flushPromises();
    expect(api.connectCluster).toHaveBeenCalledWith(STAGING.id);
    expect(state.activeClusterId).toBe(STAGING.id);
    expect(pills[1].attributes("aria-pressed")).toBe("true");
    w.unmount();
  });

  it("keeps the healthy active cluster intact when switching to an unreachable cluster fails", async () => {
    const connectedProd = { ...PROD, connected: true, active: true };
    api.connectCluster
      .mockResolvedValueOnce(connectedProd)
      .mockRejectedValueOnce(new Error("Cannot reach the cluster."));
    api.listClusters
      .mockResolvedValueOnce([PROD, STAGING])
      .mockResolvedValueOnce([connectedProd, STAGING]);

    const w = await mountBar();
    await w
      .findAll('[aria-label="Quick-switch clusters"] button')[0]
      .trigger("click");
    await flushPromises();
    expect(state.connected).toBe(true);
    expect(state.activeClusterId).toBe(PROD.id);

    // Attempt switch to Staging, which fails.
    await w
      .findAll('[aria-label="Quick-switch clusters"] button')[1]
      .trigger("click");
    await flushPromises();
    await rAF();

    expect(state.connected).toBe(true);
    expect(state.activeClusterId).toBe(PROD.id);
    expect(w.find('[role="alert"]').text()).toContain(
      "Cannot reach the cluster",
    );
    expect(state.status).toContain("Still connected to Prod EU");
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
    await w
      .findAll('[aria-label="Quick-switch clusters"] button')[0]
      .trigger("click");
    await flushPromises();
    expect(state.connected).toBe(true);

    await w
      .findAll("button")
      .find((b) => b.text().includes("Reconnect"))
      .trigger("click");
    await flushPromises();

    expect(api.reconnectCluster).toHaveBeenCalledWith(PROD.id);
    expect(state.connected).toBe(false);
    expect(state.activeClusterId).toBe("");
    expect(w.find('[role="alert"]').text()).toContain("dial tcp");
    w.unmount();
  });

  it("disconnects cleanly when clicking Disconnect", async () => {
    const connectedProd = { ...PROD, connected: true, active: true };
    api.connectCluster.mockResolvedValue(connectedProd);
    api.disconnectCluster.mockResolvedValue();
    api.listClusters
      .mockResolvedValueOnce([PROD, STAGING])
      .mockResolvedValueOnce([connectedProd, STAGING])
      .mockResolvedValueOnce([PROD, STAGING]);

    const w = await mountBar();
    await w
      .findAll('[aria-label="Quick-switch clusters"] button')[0]
      .trigger("click");
    await flushPromises();
    expect(state.connected).toBe(true);

    await w
      .findAll("button")
      .find((b) => b.text().includes("Disconnect"))
      .trigger("click");
    await flushPromises();
    await rAF();

    expect(api.disconnectCluster).toHaveBeenCalledWith(PROD.id);
    expect(state.connected).toBe(false);
    expect(state.status).toContain("Disconnected from Prod EU");
    w.unmount();
  });

  it("adds kubeconfig files via native multi-file picker and refreshes clusters", async () => {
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
      .mockResolvedValueOnce([
        PROD,
        STAGING,
        {
          id: "file::C:\\kube\\dev.yaml::dev",
          name: "dev",
          displayName: "dev",
          sourceLabel: "dev.yaml",
        },
      ]);

    const w = await mountBar();
    await w
      .findAll("button")
      .find((b) => b.text().includes("Add kubeconfig"))
      .trigger("click");
    await flushPromises();
    await rAF();

    expect(api.addKubeconfigFiles).toHaveBeenCalledTimes(1);
    expect(state.clusters).toHaveLength(3);
    expect(state.status).toContain("1 kubeconfig file added");
    w.unmount();
  });

  it("opens the Manage clusters dialog", async () => {
    const w = await mountBar();
    await w
      .findAll("button")
      .find((b) => b.text().includes("Manage clusters"))
      .trigger("click");
    await flushPromises();
    expect(w.find('[role="dialog"]').exists()).toBe(true);
    expect(w.find("#cluster-manager-title").text()).toContain(
      "Manage clusters",
    );
    w.unmount();
  });
});

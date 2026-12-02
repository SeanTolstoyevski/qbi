import { describe, it, expect, vi, beforeEach } from "vitest";
import { nextTick } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import ClusterWelcomePanel from "../components/ClusterWelcomePanel.vue";
import { useStore } from "../store.js";
import { api } from "../api.js";

vi.mock("../api.js", () => ({
  api: {
    listKubeconfigSources: vi.fn().mockResolvedValue([]),
    listClusters: vi.fn().mockResolvedValue([]),
    connectCluster: vi.fn(),
    addKubeconfigFiles: vi.fn().mockResolvedValue([]),
    updateClusterPrefs: vi.fn(),
  },
  onEvent: vi.fn(() => () => {}),
}));

const { state, setClusters, setSources, setClusterError, clearConnection } =
  useStore();

function makeCluster(i, extra = {}) {
  return {
    id: `file::C:\\c${i}.yaml::ctx${i}`,
    name: `ctx${i}`,
    displayName: `Cluster ${i}`,
    environment: "",
    sourceLabel: `c${i}.yaml`,
    server: `https://c${i}.example.com`,
    connected: false,
    pinned: false,
    ...extra,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  clearConnection();
  setClusters([]);
  setSources([]);
  setClusterError("");
});

describe("ClusterWelcomePanel", () => {
  it("guides the user to add kubeconfig files when no clusters are discovered", () => {
    const w = mount(ClusterWelcomePanel, { attachTo: document.body });
    expect(w.text()).toContain("Connect to a cluster");
    expect(w.text()).toContain("Add kubeconfig");
    w.unmount();
  });

  it("renders full-row cluster buttons ordered with pinned clusters first and connects on click", async () => {
    const unpinned = makeCluster(1, { displayName: "Dev 1" });
    const pinned = makeCluster(2, {
      displayName: "Prod EU",
      environment: "production",
      pinned: true,
    });
    setClusters([unpinned, pinned]);
    api.connectCluster.mockResolvedValue({
      ...pinned,
      connected: true,
      active: true,
    });
    api.listClusters.mockResolvedValue([
      unpinned,
      { ...pinned, connected: true, active: true },
    ]);

    const w = mount(ClusterWelcomePanel, { attachTo: document.body });
    const rows = w.findAll(".cluster-welcome-item");
    expect(rows).toHaveLength(2);
    expect(rows[0].text()).toContain("Prod EU");
    expect(rows[0].text()).toContain("Ctrl+Alt+1");
    expect(rows[0].text()).toContain("Production");
    expect(rows[1].text()).toContain("Dev 1");
    expect(w.text()).not.toContain("Ctrl+Tab");

    await rows[0].trigger("click");
    await flushPromises();
    expect(api.connectCluster).toHaveBeenCalledWith(pinned.id);
    w.unmount();
  });

  it("pins a cluster directly from its row without connecting to it", async () => {
    const cluster = makeCluster(1);
    const pinned = { ...cluster, pinned: true };
    setClusters([cluster]);
    api.listClusters.mockResolvedValue([pinned]);
    api.updateClusterPrefs.mockResolvedValue(pinned);

    const w = mount(ClusterWelcomePanel, { attachTo: document.body });
    const pinBtn = w.find('[aria-label="Pin Cluster 1 to the header"]');
    expect(pinBtn.attributes("aria-pressed")).toBe("false");
    // The pin control is a real sibling button, not nested inside the row
    // action, so clicking it can never connect to the cluster.
    expect(pinBtn.element.closest(".cluster-welcome-item")).toBeNull();

    await pinBtn.trigger("click");
    await flushPromises();
    await nextTick();
    await new Promise((resolve) => requestAnimationFrame(resolve));

    expect(api.updateClusterPrefs).toHaveBeenCalledWith(cluster.id, {
      alias: "",
      environment: "",
      pinned: true,
    });
    expect(api.connectCluster).not.toHaveBeenCalled();
    expect(state.status).toContain("Pinned Cluster 1");
    expect(
      w
        .find('[aria-label="Pin Cluster 1 to the header"]')
        .attributes("aria-pressed"),
    ).toBe("true");
    w.unmount();
  });

  it("shows a search filter when more than 4 clusters exist and supports arrow-key navigation", async () => {
    const list = [1, 2, 3, 4, 5].map((i) => makeCluster(i));
    setClusters(list);

    const w = mount(ClusterWelcomePanel, { attachTo: document.body });
    const search = w.find('input[type="search"]');
    expect(search.exists()).toBe(true);

    const rows = w.findAll(".cluster-welcome-item");
    rows[0].element.focus();
    await rows[0].trigger("keydown", { key: "ArrowDown" });
    expect(document.activeElement).toBe(rows[1].element);

    await rows[1].trigger("keydown", { key: "End" });
    expect(document.activeElement).toBe(rows[4].element);

    await rows[4].trigger("keydown", { key: "Home" });
    expect(document.activeElement).toBe(rows[0].element);

    await search.setValue("Cluster 3");
    await nextTick();
    expect(w.findAll(".cluster-welcome-item")).toHaveLength(1);
    expect(w.find(".cluster-welcome-item").text()).toContain("Cluster 3");
    w.unmount();
  });

  it("displays state.clusterError inline and forwards Manage clusters button element", async () => {
    setClusters([makeCluster(1)]);
    setClusterError("Connection refused");

    const w = mount(ClusterWelcomePanel, { attachTo: document.body });
    expect(w.find('[role="alert"]').text()).toContain("Connection refused");

    const manageBtn = w
      .findAll("button")
      .find((b) => b.text().trim() === "Manage clusters");
    await manageBtn.trigger("click");
    expect(w.emitted("manage")).toHaveLength(1);
    expect(w.emitted("manage")[0][0]).toBe(manageBtn.element);
    w.unmount();
  });
});

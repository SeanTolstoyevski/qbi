import { describe, it, expect, vi, beforeEach } from "vitest";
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
  },
  onEvent: vi.fn(() => () => {}),
}));

const { setClusters, clearConnection } = useStore();

beforeEach(() => {
  vi.clearAllMocks();
  clearConnection();
  setClusters([]);
});

describe("ClusterWelcomePanel", () => {
  it("guides the user to add kubeconfig files when no clusters are discovered", () => {
    const w = mount(ClusterWelcomePanel, { attachTo: document.body });
    expect(w.text()).toContain("No cluster connected");
    expect(w.text()).toContain("Add kubeconfig");
    w.unmount();
  });

  it("lists discovered clusters with one-click Connect buttons", async () => {
    const cluster = {
      id: "file::C:\\prod.yaml::default",
      name: "default",
      displayName: "Prod EU",
      environment: "production",
      sourceLabel: "prod.yaml",
      server: "https://prod.example.com",
      connected: false,
    };
    setClusters([cluster]);
    api.connectCluster.mockResolvedValue({
      ...cluster,
      connected: true,
      active: true,
    });
    api.listClusters.mockResolvedValue([
      { ...cluster, connected: true, active: true },
    ]);

    const w = mount(ClusterWelcomePanel, { attachTo: document.body });
    expect(w.text()).toContain("Prod EU");
    expect(w.text()).toContain("Production");

    await w
      .findAll("button")
      .find((b) => b.text().includes("Connect") && b.text().includes("Prod EU"))
      .trigger("click");
    await flushPromises();

    expect(api.connectCluster).toHaveBeenCalledWith(cluster.id);
    w.unmount();
  });
});

import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import ClusterManagerDialog from "../components/ClusterManagerDialog.vue";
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

const { setClusters, setSources, clearConnection, setClusterError } =
  useStore();

const SOURCES = [
  {
    id: "default",
    path: "C:\\Users\\me\\.kube\\config",
    source: "default",
    exists: true,
    contextCount: 1,
    error: "",
  },
  {
    id: "C:\\kube\\prod.yaml",
    path: "C:\\kube\\prod.yaml",
    source: "explicit",
    exists: true,
    contextCount: 1,
    error: "",
  },
];

const CLUSTERS = [
  {
    id: "default::minikube",
    name: "minikube",
    displayName: "minikube",
    alias: "",
    environment: "local",
    pinned: false,
    sourceId: "default",
    sourceLabel: "~/.kube/config",
    server: "https://127.0.0.1:8443",
    connected: false,
    active: false,
    serverVersion: "",
  },
  {
    id: "file::C:\\kube\\prod.yaml::default",
    name: "default",
    displayName: "Prod EU",
    alias: "Prod EU",
    environment: "production",
    pinned: true,
    sourceId: "C:\\kube\\prod.yaml",
    sourceLabel: "prod.yaml",
    server: "https://prod.example.com:6443",
    connected: true,
    active: false,
    serverVersion: "v1.30.0",
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  clearConnection();
  setClusterError("");
  setSources(SOURCES);
  setClusters(CLUSTERS);
  api.listKubeconfigSources.mockResolvedValue(SOURCES);
  api.listClusters.mockResolvedValue(CLUSTERS);
});

describe("ClusterManagerDialog", () => {
  it("lists all clusters with status, source and environment badges", () => {
    const w = mount(ClusterManagerDialog, { attachTo: document.body });
    expect(w.find('[role="dialog"]').exists()).toBe(true);
    expect(w.text()).toContain("minikube");
    expect(w.text()).toContain("Prod EU");
    expect(w.text()).toContain("Production");
    expect(w.text()).toContain("Connected · v1.30.0");
    w.unmount();
  });

  it("edits a cluster alias and environment badge and saves via API", async () => {
    const updated = {
      ...CLUSTERS[0],
      alias: "Local Dev",
      displayName: "Local Dev",
      environment: "development",
    };
    api.updateClusterPrefs.mockResolvedValue(updated);
    api.listClusters.mockResolvedValue([updated, CLUSTERS[1]]);

    const w = mount(ClusterManagerDialog, { attachTo: document.body });
    const editBtn = w
      .findAll("button")
      .find((b) => b.text().includes("Edit") && b.text().includes("minikube"));
    await editBtn.trigger("click");
    await flushPromises();

    await w.find(`#alias-${CSS.escape(CLUSTERS[0].id)}`).setValue("Local Dev");
    await w.find(`#env-${CSS.escape(CLUSTERS[0].id)}`).setValue("development");
    await w.find("form").trigger("submit");
    await flushPromises();

    expect(api.updateClusterPrefs).toHaveBeenCalledWith(CLUSTERS[0].id, {
      alias: "Local Dev",
      environment: "development",
      pinned: false,
    });
    w.unmount();
  });

  it("toggles pin state for a cluster", async () => {
    api.updateClusterPrefs.mockResolvedValue({ ...CLUSTERS[0], pinned: true });
    const w = mount(ClusterManagerDialog, { attachTo: document.body });
    const pinBtn = w
      .findAll("button")
      .find((b) => b.text().includes("Pin") && b.text().includes("minikube"));
    await pinBtn.trigger("click");
    await flushPromises();

    expect(api.updateClusterPrefs).toHaveBeenCalledWith(CLUSTERS[0].id, {
      alias: "",
      environment: "local",
      pinned: true,
    });
    w.unmount();
  });

  it("lists kubeconfig files and allows removing only explicitly added files", async () => {
    api.removeKubeconfigSource.mockResolvedValue();
    const w = mount(ClusterManagerDialog, { attachTo: document.body });

    await w.find("#cm-tab-files").trigger("click");
    await flushPromises();

    const removeButtons = w
      .findAll("#cm-panel-files button")
      .filter((b) => b.text().includes("Remove"));
    expect(removeButtons).toHaveLength(1);
    expect(removeButtons[0].text()).toContain("C:\\kube\\prod.yaml");

    await removeButtons[0].trigger("click");
    await flushPromises();
    expect(api.removeKubeconfigSource).toHaveBeenCalledWith(
      "C:\\kube\\prod.yaml",
    );
    w.unmount();
  });

  it("closes on Escape when not editing, and cancels inline edit first when editing", async () => {
    const w = mount(ClusterManagerDialog, { attachTo: document.body });
    const editBtn = w
      .findAll("button")
      .find((b) => b.text().includes("Edit") && b.text().includes("minikube"));
    await editBtn.trigger("click");
    await flushPromises();
    expect(w.find("form").exists()).toBe(true);

    // First Escape cancels edit without closing dialog.
    await w.find('[role="dialog"]').trigger("keydown", { key: "Escape" });
    expect(w.find("form").exists()).toBe(false);
    expect(w.emitted("close")).toBeUndefined();

    // Second Escape closes dialog.
    await w.find('[role="dialog"]').trigger("keydown", { key: "Escape" });
    expect(w.emitted("close")).toHaveLength(1);
    w.unmount();
  });
});

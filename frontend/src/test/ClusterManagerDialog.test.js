import { describe, it, expect, vi, beforeEach } from "vitest";
import { nextTick } from "vue";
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

const {
  setClusters,
  setSources,
  setConnection,
  clearConnection,
  setClusterError,
} = useStore();

// Row menus are teleported to <body>, so the wrapper cannot find them.
const rowMenu = () => document.querySelector(".cluster-row-menu");
const rowMenuItems = () => [
  ...document.querySelectorAll(".cluster-row-menu [role='menuitem']"),
];
const menuItem = (text) =>
  rowMenuItems().find((b) => b.textContent.includes(text));

async function openRowMenu(w, clusterName) {
  await w
    .find(`button[aria-label="Actions for ${clusterName}"]`)
    .trigger("click");
  await nextTick();
  await nextTick();
  return rowMenu();
}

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
  it("lists clusters in stable order without redundant Disconnected or Pinned badges and shows Ctrl+Alt+N shortcut", () => {
    const w = mount(ClusterManagerDialog, { attachTo: document.body });
    expect(w.find('[role="dialog"]').exists()).toBe(true);
    const rows = w.findAll("#cm-panel-clusters li");
    expect(rows).toHaveLength(2);
    expect(rows[0].text()).toContain("minikube");
    expect(rows[1].text()).toContain("Prod EU");
    expect(rows[1].text()).toContain("Ctrl+Alt+1");
    expect(w.text()).toContain("Production");
    expect(w.text()).toContain("Connected · v1.30.0");
    expect(w.text()).not.toContain("Disconnected");
    expect(w.findAll(".badge").map((b) => b.text())).not.toContain("Pinned");
    w.unmount();
  });

  it("switches tabs with ArrowRight, ArrowLeft, Home and End and maintains roving tabindex", async () => {
    const w = mount(ClusterManagerDialog, { attachTo: document.body });
    const tabClusters = w.find("#cm-tab-clusters");
    const tabFiles = w.find("#cm-tab-files");

    expect(tabClusters.attributes("tabindex")).toBe("0");
    expect(tabFiles.attributes("tabindex")).toBe("-1");
    expect(w.find("#cm-panel-clusters").isVisible()).toBe(true);
    expect(w.find("#cm-panel-files").isVisible()).toBe(false);

    await tabClusters.trigger("keydown", { key: "ArrowRight" });
    await nextTick();
    expect(tabFiles.attributes("aria-selected")).toBe("true");
    expect(tabFiles.attributes("tabindex")).toBe("0");
    expect(tabClusters.attributes("tabindex")).toBe("-1");
    expect(document.activeElement).toBe(tabFiles.element);
    expect(w.find("#cm-panel-files").isVisible()).toBe(true);

    await tabFiles.trigger("keydown", { key: "ArrowLeft" });
    await nextTick();
    expect(tabClusters.attributes("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabClusters.element);

    await tabClusters.trigger("keydown", { key: "End" });
    await nextTick();
    expect(tabFiles.attributes("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabFiles.element);

    await tabFiles.trigger("keydown", { key: "Home" });
    await nextTick();
    expect(tabClusters.attributes("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabClusters.element);
    w.unmount();
  });

  it("edits a cluster alias and environment badge from the row menu and returns focus to the menu trigger", async () => {
    const updated = {
      ...CLUSTERS[0],
      alias: "Local Dev",
      displayName: "Local Dev",
      environment: "development",
    };
    api.updateClusterPrefs.mockResolvedValue(updated);
    api.listClusters.mockResolvedValue([updated, CLUSTERS[1]]);

    const w = mount(ClusterManagerDialog, { attachTo: document.body });
    const kebabEl = w.find('button[aria-label="Actions for minikube"]').element;
    await openRowMenu(w, "minikube");
    await menuItem("Edit alias & environment").click();
    await nextTick();
    await nextTick();

    await w.find(`#alias-${CSS.escape(CLUSTERS[0].id)}`).setValue("Local Dev");
    await w.find(`#env-${CSS.escape(CLUSTERS[0].id)}`).setValue("development");
    await w.find("form").trigger("submit");
    await flushPromises();
    await nextTick();

    expect(api.updateClusterPrefs).toHaveBeenCalledWith(CLUSTERS[0].id, {
      alias: "Local Dev",
      environment: "development",
      pinned: false,
    });
    expect(w.find("form").exists()).toBe(false);
    expect(document.activeElement).toBe(kebabEl);
    w.unmount();
  });

  it("toggles pin state from the direct row pin button and keeps row order stable", async () => {
    const pinnedMinikube = { ...CLUSTERS[0], pinned: true };
    api.updateClusterPrefs.mockResolvedValue(pinnedMinikube);
    api.listClusters.mockResolvedValue([pinnedMinikube, CLUSTERS[1]]);
    const w = mount(ClusterManagerDialog, { attachTo: document.body });
    const pinBtn = w.find('button[aria-label="Pin minikube to the header"]');
    expect(pinBtn.attributes("aria-pressed")).toBe("false");
    await pinBtn.trigger("click");
    await flushPromises();
    await nextTick();

    expect(api.updateClusterPrefs).toHaveBeenCalledWith(CLUSTERS[0].id, {
      alias: "",
      environment: "local",
      pinned: true,
    });
    const rows = w.findAll("#cm-panel-clusters li");
    expect(rows[0].text()).toContain("minikube");
    expect(rows[0].text()).toContain("Ctrl+Alt+1");
    expect(rows[1].text()).toContain("Prod EU");
    expect(rows[1].text()).toContain("Ctrl+Alt+2");
    w.unmount();
  });

  it("exposes the secondary actions in a per-row menu instead of a row of framed buttons", async () => {
    const w = mount(ClusterManagerDialog, { attachTo: document.body });
    expect(
      w.findAll("#cm-panel-clusters button").some((b) => b.text() === "Edit"),
    ).toBe(false);
    expect(
      w
        .findAll("#cm-panel-clusters button")
        .some((b) => b.text() === "Disconnect"),
    ).toBe(false);

    await openRowMenu(w, "Prod EU");
    const labels = rowMenuItems().map((b) => b.textContent.trim());
    expect(labels[0]).toContain("Switch to this cluster");
    expect(labels).toContain("Disconnect");
    expect(labels).toContain("Unpin from header");
    expect(labels).toContain("Edit alias & environment…");
    expect(labels).toContain("Copy context name");
    w.unmount();
  });

  it("connects from the row menu and asks the parent to close the dialog", async () => {
    const connected = { ...CLUSTERS[0], connected: true, active: true };
    api.connectCluster.mockResolvedValue(connected);
    api.listClusters.mockResolvedValue([connected, CLUSTERS[1]]);

    const w = mount(ClusterManagerDialog, { attachTo: document.body });
    await openRowMenu(w, "minikube");
    await menuItem("Connect").click();
    await flushPromises();
    await nextTick();

    expect(api.connectCluster).toHaveBeenCalledWith(CLUSTERS[0].id);
    expect(w.emitted("close")).toHaveLength(1);
    w.unmount();
  });

  it("reconnects the active cluster from the row menu instead of closing the dialog", async () => {
    const activeProd = { ...CLUSTERS[1], connected: true, active: true };
    setClusters([CLUSTERS[0], activeProd]);
    setConnection(activeProd);
    api.reconnectCluster.mockResolvedValue(activeProd);
    api.listClusters.mockResolvedValue([CLUSTERS[0], activeProd]);

    const w = mount(ClusterManagerDialog, { attachTo: document.body });
    await openRowMenu(w, "Prod EU");
    const items = rowMenuItems();
    expect(items[0].textContent).toContain("Reconnect");

    items[0].click();
    await flushPromises();
    await nextTick();

    expect(api.reconnectCluster).toHaveBeenCalledWith(activeProd.id);
    expect(api.connectCluster).not.toHaveBeenCalled();
    expect(w.emitted("close")).toBeUndefined();
    expect(w.find("#cm-panel-clusters").text()).toContain("Active");
    w.unmount();
  });

  it("navigates the row menu with the keyboard, closes on Escape and returns focus to its trigger", async () => {
    const w = mount(ClusterManagerDialog, { attachTo: document.body });
    await openRowMenu(w, "minikube");
    const items = rowMenuItems();
    expect(document.activeElement).toBe(items[0]);

    await document.activeElement.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
    expect(document.activeElement.textContent).toContain("Pin to header");

    await document.activeElement.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    await nextTick();
    await nextTick();
    expect(rowMenu()).toBeNull();
    expect(document.activeElement).toBe(
      w.find('button[aria-label="Actions for minikube"]').element,
    );

    // Tab dismisses the menu too and hands focus back to its trigger instead
    // of dropping the user on <body>.
    await openRowMenu(w, "minikube");
    await document.activeElement.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true }),
    );
    await nextTick();
    await nextTick();
    expect(rowMenu()).toBeNull();
    expect(document.activeElement).toBe(
      w.find('button[aria-label="Actions for minikube"]').element,
    );
    w.unmount();
  });

  it("lists kubeconfig files and removes only explicitly added files", async () => {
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

  it("traps Tab focus inside the modal and stops keydown propagation", async () => {
    const parentKeydown = vi.fn();
    window.addEventListener("keydown", parentKeydown);

    const w = mount(ClusterManagerDialog, { attachTo: document.body });
    await nextTick();
    const closeHeaderBtn = w.find('[aria-label="Close cluster manager"]');
    const footerCloseBtn = w
      .findAll("button")
      .find((b) => b.text().trim() === "Close");

    footerCloseBtn.element.focus();
    await footerCloseBtn.trigger("keydown", { key: "Tab" });
    expect(document.activeElement).toBe(closeHeaderBtn.element);

    await closeHeaderBtn.trigger("keydown", { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(footerCloseBtn.element);

    await w
      .find('[role="dialog"]')
      .trigger("keydown", { key: "k", ctrlKey: true });
    expect(parentKeydown).not.toHaveBeenCalled();

    window.removeEventListener("keydown", parentKeydown);
    w.unmount();
  });

  it("closes on Escape when not editing, and cancels inline edit first returning focus to the row menu trigger", async () => {
    const w = mount(ClusterManagerDialog, { attachTo: document.body });
    await openRowMenu(w, "minikube");
    await menuItem("Edit alias & environment").click();
    await nextTick();
    await nextTick();
    expect(w.find("form").exists()).toBe(true);

    // First Escape cancels edit without closing dialog and restores focus to
    // the row's action menu trigger.
    await w.find('[role="dialog"]').trigger("keydown", { key: "Escape" });
    await nextTick();
    expect(w.find("form").exists()).toBe(false);
    expect(w.emitted("close")).toBeUndefined();
    expect(document.activeElement).toBe(
      w.find('button[aria-label="Actions for minikube"]').element,
    );

    // Second Escape closes dialog.
    await w.find('[role="dialog"]').trigger("keydown", { key: "Escape" });
    expect(w.emitted("close")).toHaveLength(1);
    w.unmount();
  });
});

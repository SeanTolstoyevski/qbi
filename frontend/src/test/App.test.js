import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { nextTick, defineComponent, h } from "vue";

const { nsFocusList, focusSwitcher, switchPinned } = vi.hoisted(() => ({
  nsFocusList: vi.fn(),
  focusSwitcher: vi.fn(),
  switchPinned: vi.fn(),
}));

vi.mock("../api.js", () => ({
  api: {
    setWatchNamespace: vi.fn(),
    buildInfo: vi.fn(),
    getSettings: vi.fn(),
    acknowledgeWelcome: vi.fn(),
    listPortForwards: vi.fn().mockResolvedValue([]),
    stopPortForward: vi.fn(),
  },
  onEvent: vi.fn(() => () => {}),
}));

import App from "../App.vue";
import { useStore } from "../store.js";
import { api } from "../api.js";

const { setConnection, clearConnection, setNamespace } = useStore();

const NamespaceListStub = defineComponent({
  name: "NamespaceListStub",
  setup() {
    return { listReady: true, focusList: nsFocusList };
  },
  render() {
    return h("div", { class: "ns-list-stub" }, "namespaces");
  },
});

const ContextBarStub = defineComponent({
  name: "ContextBarStub",
  setup() {
    return { focusSwitcher, openManager: vi.fn(), switchPinned };
  },
  render() {
    return h("div", { class: "context-bar-stub" }, "context-bar");
  },
});

const stubs = {
  ContextBar: ContextBarStub,
  ClusterWelcomePanel: true,
  NamespaceList: NamespaceListStub,
  PodsView: true,
  SecretList: true,
  ConfigMapList: true,
  NetworkingView: true,
  EventsView: true,
  WorkloadsView: true,
  NodesView: true,
  SettingsView: true,
  AboutView: true,
  HelpView: true,
};

beforeEach(() => {
  setConnection({ name: "test-ctx", namespace: "default" });
  setNamespace("default");
  vi.clearAllMocks();
  api.getSettings.mockResolvedValue({
    autoRefresh: false,
    welcomeSeen: true,
    experimental: false,
  });
  api.acknowledgeWelcome.mockResolvedValue();
});

function mountApp() {
  return mount(App, { attachTo: document.body, global: { stubs } });
}

describe("App - primary navigation", () => {
  it("renders the top-level screens and marks the active one", () => {
    const w = mountApp();
    const nav = w.find("nav.header-nav");
    expect(nav.exists()).toBe(true);

    expect(nav.findAll("button").map((b) => b.text())).toEqual([
      "cluster",
      "namespace",
      "settings",
      "about",
      "forwards",
      "help",
    ]);

    const active = nav.findAll("button").find((b) => b.text() === "namespace");
    expect(active.attributes("aria-current")).toBe("page");

    // The section buttons advertise their shortcuts to assistive tech.
    const cluster = nav.findAll("button").find((b) => b.text() === "cluster");
    expect(cluster.attributes("aria-keyshortcuts")).toBe("Control+1");
    const help = nav.findAll("button").find((b) => b.text() === "help");
    expect(help.attributes("aria-keyshortcuts")).toBe("Control+6 F1");
    w.unmount();
  });

  it("switches screens on click, updates the marker and moves focus", async () => {
    const w = mountApp();
    const about = w
      .find("nav.header-nav")
      .findAll("button")
      .find((b) => b.text() === "about");
    await about.trigger("click");
    await nextTick();

    expect(about.attributes("aria-current")).toBe("page");
    expect(w.find("#section-heading-about").isVisible()).toBe(true);
    expect(w.find("#section-heading-namespace").isVisible()).toBe(false);

    expect(document.activeElement).toBe(
      w.find("#section-heading-about").element,
    );
    w.unmount();
  });
});

describe("App - screen shortcuts", () => {
  it("Ctrl+1 switches to the Cluster section", async () => {
    const w = mountApp();
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "1", ctrlKey: true }),
    );
    await nextTick();
    expect(w.find("#section-heading-cluster").isVisible()).toBe(true);
    expect(w.find("#section-heading-namespace").isVisible()).toBe(false);
    w.unmount();
  });

  it("Ctrl+4 switches to the About section", async () => {
    const w = mountApp();
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "4", ctrlKey: true }),
    );
    await nextTick();
    expect(w.find("#section-heading-about").isVisible()).toBe(true);
    w.unmount();
  });

  it("Ctrl+5 switches to the Forwards section", async () => {
    const w = mountApp();
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "5", ctrlKey: true }),
    );
    await nextTick();
    expect(w.find("#section-heading-forwards").isVisible()).toBe(true);
    expect(w.find("#section-heading-namespace").isVisible()).toBe(false);
    w.unmount();
  });

  it("Ctrl+6 switches to the Help section", async () => {
    const w = mountApp();
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "6", ctrlKey: true }),
    );
    await nextTick();
    expect(w.find("#section-heading-help").isVisible()).toBe(true);
    expect(w.find("#section-heading-namespace").isVisible()).toBe(false);
    w.unmount();
  });

  it("F1 switches to the Help section and moves focus to its heading", async () => {
    const w = mountApp();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "F1" }));
    await nextTick();
    expect(w.find("#section-heading-help").isVisible()).toBe(true);
    expect(document.activeElement).toBe(
      w.find("#section-heading-help").element,
    );
    w.unmount();
  });

  it("ignores Ctrl+number combinations without a mapped section", async () => {
    const w = mountApp();
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "9", ctrlKey: true }),
    );
    await nextTick();

    expect(w.find("#section-heading-namespace").isVisible()).toBe(true);
    w.unmount();
  });

  it("Ctrl+E asks the namespace list to take focus and switches from other sections", async () => {
    const w = mountApp();
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "4", ctrlKey: true }),
    );
    await nextTick();
    expect(w.find("#section-heading-about").isVisible()).toBe(true);

    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "e", ctrlKey: true }),
    );
    await nextTick();
    expect(w.find("#section-heading-namespace").isVisible()).toBe(true);
    expect(nsFocusList).toHaveBeenCalledTimes(1);
    w.unmount();
  });

  it("Ctrl+K focuses the cluster switcher", async () => {
    const w = mountApp();
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "k", ctrlKey: true }),
    );
    expect(focusSwitcher).toHaveBeenCalledTimes(1);
    w.unmount();
  });

  it("Ctrl+Alt+1..9 switches to pinned clusters (including Windows international key codes)", async () => {
    const w = mountApp();
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "1", ctrlKey: true, altKey: true }),
    );
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: ">",
        code: "Digit2",
        ctrlKey: true,
        altKey: true,
      }),
    );
    expect(switchPinned).toHaveBeenNthCalledWith(1, 0);
    expect(switchPinned).toHaveBeenNthCalledWith(2, 1);
    w.unmount();
  });

  it("does not intercept AltGr character input inside text fields or Ctrl+Tab", async () => {
    const w = mountApp();
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();

    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "[",
        code: "Digit8",
        ctrlKey: true,
        altKey: true,
        bubbles: true,
      }),
    );
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", ctrlKey: true }),
    );

    expect(switchPinned).not.toHaveBeenCalled();
    input.remove();
    w.unmount();
  });
});

describe("App - active cluster header accent and sidebar visibility", () => {
  it("applies the environment accent class on the header without a redundant static indicator", async () => {
    setConnection({
      id: "file::prod.yaml::default",
      name: "default",
      displayName: "Prod EU",
      environment: "production",
      serverVersion: "v1.30.0",
    });
    const w = mountApp();
    await nextTick();
    expect(w.find("header").classes()).toContain("qba-env-header--production");
    expect(w.find(".cluster-active-indicator").exists()).toBe(false);
    w.unmount();
  });

  it("shows the Namespaces sidebar only when connected and on the namespace section", async () => {
    const w = mountApp();
    await nextTick();
    const nsNav = w.find('nav[aria-label="Namespaces"]');
    const main = w.find("#main-content");
    expect(nsNav.isVisible()).toBe(true);
    expect(main.classes()).toContain("col-md-9");

    // Switching to another section hides the sidebar and expands main.
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "3", ctrlKey: true }),
    );
    await nextTick();
    expect(nsNav.isVisible()).toBe(false);
    expect(main.classes()).toContain("col-12");

    // Returning to namespace while disconnected keeps the sidebar hidden.
    clearConnection();
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "2", ctrlKey: true }),
    );
    await nextTick();
    expect(nsNav.isVisible()).toBe(false);
    expect(main.classes()).toContain("col-12");
    w.unmount();
  });
});

describe("App - welcome wizard", () => {
  function wizardButton(w, text) {
    return w.findAll("button").find((b) => b.text() === text);
  }

  async function completeWizard(w) {
    await wizardButton(w, "Next").trigger("click");
    await wizardButton(w, "Next").trigger("click");
    await w.find("#welcome-acknowledge").setValue(true);
    await wizardButton(w, "Get started").trigger("click");
    await flushPromises();
  }

  it("shows the wizard on first launch and makes the app behind it inert", async () => {
    api.getSettings.mockResolvedValue({
      autoRefresh: false,
      welcomeSeen: false,
      experimental: false,
    });
    const w = mountApp();
    await flushPromises();
    expect(w.find('[role="dialog"]').exists()).toBe(true);

    expect(w.find(".app-root").attributes("inert")).toBeDefined();
    expect(w.find(".app-root").attributes("aria-hidden")).toBe("true");
    w.unmount();
  });

  it("completing the wizard persists the acknowledgment and reveals the app", async () => {
    api.getSettings.mockResolvedValue({
      autoRefresh: false,
      welcomeSeen: false,
      experimental: false,
    });
    const w = mountApp();
    await flushPromises();
    await completeWizard(w);

    expect(api.acknowledgeWelcome).toHaveBeenCalledTimes(1);
    expect(w.find('[role="dialog"]').exists()).toBe(false);
    expect(w.find(".app-root").attributes("inert")).toBeUndefined();

    expect(document.activeElement).toBe(
      w.find("#section-heading-namespace").element,
    );
    w.unmount();
  });

  it("dismissing hides the wizard for this session without persisting", async () => {
    api.getSettings.mockResolvedValue({
      autoRefresh: false,
      welcomeSeen: false,
      experimental: false,
    });
    const w = mountApp();
    await flushPromises();
    await w.find(".btn-close").trigger("click");
    await flushPromises();

    expect(w.find('[role="dialog"]').exists()).toBe(false);
    expect(api.acknowledgeWelcome).not.toHaveBeenCalled();
    expect(w.find(".app-root").attributes("inert")).toBeUndefined();
    w.unmount();
  });

  it("keeps the wizard open and shows the error when saving the acknowledgment fails", async () => {
    api.getSettings.mockResolvedValue({
      autoRefresh: false,
      welcomeSeen: false,
      experimental: false,
    });
    api.acknowledgeWelcome.mockRejectedValue(new Error("save failed"));
    const w = mountApp();
    await flushPromises();
    await completeWizard(w);

    expect(w.find('[role="dialog"]').exists()).toBe(true);
    expect(w.find('[role="alert"]').text()).toContain("save failed");
    w.unmount();
  });

  it("does not show the wizard after it has been acknowledged", async () => {
    api.getSettings.mockResolvedValue({
      autoRefresh: false,
      welcomeSeen: true,
      experimental: false,
    });
    const w = mountApp();
    await flushPromises();
    expect(w.find('[role="dialog"]').exists()).toBe(false);
    w.unmount();
  });

  it("shows the wizard when settings cannot be read", async () => {
    api.getSettings.mockRejectedValue(new Error("bindings unavailable"));
    const w = mountApp();
    await flushPromises();
    expect(w.find('[role="dialog"]').exists()).toBe(true);
    w.unmount();
  });

  it("ignores global screen shortcuts while the wizard is open", async () => {
    api.getSettings.mockResolvedValue({
      autoRefresh: false,
      welcomeSeen: false,
      experimental: false,
    });
    const w = mountApp();
    await flushPromises();
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "1", ctrlKey: true }),
    );
    await nextTick();

    expect(w.find("#section-heading-cluster").isVisible()).toBe(false);
    expect(w.find("#section-heading-namespace").isVisible()).toBe(true);
    expect(w.find('[role="dialog"]').exists()).toBe(true);
    w.unmount();
  });

  it("ignores F1 while the welcome wizard is open", async () => {
    api.getSettings.mockResolvedValue({
      autoRefresh: false,
      welcomeSeen: false,
      experimental: false,
    });
    const w = mountApp();
    await flushPromises();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "F1" }));
    await nextTick();

    expect(w.find("#section-heading-help").isVisible()).toBe(false);
    expect(w.find("#section-heading-namespace").isVisible()).toBe(true);
    w.unmount();
  });
});

describe("App - PodsView active state", () => {
  const PodsViewStub = defineComponent({
    name: "PodsViewStub",
    props: { active: { type: Boolean, default: true } },
    render() {
      return h("div", {
        class: "pods-view-stub",
        "data-active": String(this.active),
      });
    },
  });

  function mountWithPodsStub() {
    return mount(App, {
      attachTo: document.body,
      global: { stubs: { ...stubs, PodsView: PodsViewStub } },
    });
  }

  it("marks PodsView active only on the namespace pods tab", async () => {
    const w = mountWithPodsStub();
    await flushPromises();

    // Ensure starting state is the pods tab.
    await w.find("#tab-pods").trigger("click");
    await nextTick();
    expect(w.find(".pods-view-stub").attributes("data-active")).toBe("true");

    // Switching to another resource tab pauses PodsView.
    await w.find("#tab-secrets").trigger("click");
    await nextTick();
    expect(w.find(".pods-view-stub").attributes("data-active")).toBe("false");

    await w.find("#tab-pods").trigger("click");
    await nextTick();
    expect(w.find(".pods-view-stub").attributes("data-active")).toBe("true");

    // Switching to another top-level section pauses PodsView.
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "3", ctrlKey: true }),
    );
    await nextTick();
    expect(w.find(".pods-view-stub").attributes("data-active")).toBe("false");
    w.unmount();
  });

  it("pauses PodsView while the welcome wizard is open and activates it on dismiss", async () => {
    api.getSettings.mockResolvedValueOnce({
      autoRefresh: false,
      welcomeSeen: false,
      experimental: false,
    });
    const w = mountWithPodsStub();
    await flushPromises();

    expect(w.find('[role="dialog"]').exists()).toBe(true);
    expect(w.find(".pods-view-stub").attributes("data-active")).toBe("false");

    await w.find(".btn-close").trigger("click");
    await flushPromises();

    expect(w.find('[role="dialog"]').exists()).toBe(false);
    expect(w.find(".pods-view-stub").attributes("data-active")).toBe("true");
    w.unmount();
  });
});

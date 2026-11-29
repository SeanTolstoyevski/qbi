import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import HelpView from "../components/HelpView.vue";

const { openURL } = vi.hoisted(() => ({
  openURL: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@wailsio/runtime", () => ({
  Browser: { OpenURL: openURL },
}));

beforeEach(() => {
  vi.clearAllMocks();
});

const sampleDocs = [
  {
    id: "first",
    title: "First topic",
    html: '<p>See <a href="#second" data-doc-link="second">Second</a> and <a href="https://example.com/docs" rel="noopener noreferrer">External</a>.</p>',
  },
  {
    id: "second",
    title: "Second topic",
    html: "<p>Second body</p>",
  },
  {
    id: "third",
    title: "Third topic",
    html: "<p>Third body</p>",
  },
];

describe("HelpView", () => {
  it("renders the built-in embedded docs by default", () => {
    const w = mount(HelpView);
    const tabs = w.findAll('[role="tab"]');
    expect(tabs.map((t) => t.text())).toEqual([
      "Keyboard shortcuts",
      "Clusters & safety",
    ]);
    expect(w.find("article.qbi-doc").text()).toContain("Keyboard shortcuts");
    expect(w.find("article.qbi-doc").text()).toContain("Ctrl+K");
    w.unmount();
  });

  it("switches topics on tab click and keyboard navigation", async () => {
    const w = mount(HelpView, {
      attachTo: document.body,
      props: { docs: sampleDocs },
    });

    const tabs = w.findAll('[role="tab"]');
    expect(tabs[0].attributes("aria-selected")).toBe("true");
    expect(w.find('[role="tabpanel"]').text()).toContain("Second");

    await tabs[1].trigger("click");
    expect(tabs[1].attributes("aria-selected")).toBe("true");
    expect(w.find('[role="tabpanel"]').text()).toContain("Second body");

    const tablist = w.find('[role="tablist"]');
    await tablist.trigger("keydown", { key: "ArrowRight" });
    await nextTick();
    expect(tabs[2].attributes("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[2].element);

    await tablist.trigger("keydown", { key: "ArrowRight" });
    await nextTick();
    expect(tabs[0].attributes("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[0].element);

    await tablist.trigger("keydown", { key: "End" });
    await nextTick();
    expect(tabs[2].attributes("aria-selected")).toBe("true");

    await tablist.trigger("keydown", { key: "Home" });
    await nextTick();
    expect(tabs[0].attributes("aria-selected")).toBe("true");

    await tablist.trigger("keydown", { key: "ArrowLeft" });
    await nextTick();
    expect(tabs[2].attributes("aria-selected")).toBe("true");

    w.unmount();
  });

  it("omits the tab bar when there is only one document", () => {
    const w = mount(HelpView, {
      props: { docs: [sampleDocs[0]] },
    });
    expect(w.find('[role="tablist"]').exists()).toBe(false);
    expect(w.find("article.qbi-doc h3").text()).toBe("First topic");
    w.unmount();
  });

  it("renders an empty status message when no documents exist", () => {
    const w = mount(HelpView, { props: { docs: [] } });
    expect(w.find('[role="status"]').text()).toBe(
      "No documentation available.",
    );
    w.unmount();
  });

  it("opens external links via Browser.OpenURL", async () => {
    const w = mount(HelpView, { props: { docs: sampleDocs } });
    const ext = w.find('a[href="https://example.com/docs"]');
    await ext.trigger("click");
    expect(openURL).toHaveBeenCalledWith("https://example.com/docs");
    w.unmount();
  });

  it("switches to the target topic and focuses its heading on internal #slug link clicks", async () => {
    const w = mount(HelpView, {
      attachTo: document.body,
      props: { docs: sampleDocs },
    });
    const internal = w.find('a[data-doc-link="second"]');
    await internal.trigger("click");
    await nextTick();

    expect(w.find("article.qbi-doc h3").text()).toBe("Second topic");
    expect(document.activeElement).toBe(w.find("article.qbi-doc h3").element);
    w.unmount();
  });
});

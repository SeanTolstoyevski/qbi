import { describe, it, expect } from "vitest";
import { mount } from "@vue/test-utils";
import { ref, readonly, nextTick } from "vue";
import LiveAge from "../components/LiveAge.vue";

describe("LiveAge", () => {
  it("renders <time datetime title> without aria-live and ticks live", async () => {
    const createdAt = "2026-06-15T12:00:00Z";
    const baseMs = Date.parse(createdAt);
    const now = ref(baseMs + 59_000);
    const w = mount(LiveAge, {
      props: { createdAt, clock: { now: readonly(now) } },
    });

    const time = w.find("time");
    expect(time.attributes("datetime")).toBe(createdAt);
    expect(time.attributes("title")).toMatch(/^Created /);
    expect(time.attributes("aria-live")).toBeUndefined();
    expect(time.text()).toBe("59s");

    now.value = baseMs + 60_000;
    await nextTick();
    expect(time.text()).toBe("1m");
    w.unmount();
  });

  it("renders em dash inside a <span> when createdAt is empty", () => {
    const clock = { now: readonly(ref(Date.UTC(2026, 5, 15, 12, 0, 0))) };
    const w = mount(LiveAge, { props: { createdAt: "", clock } });
    expect(w.find("time").exists()).toBe(false);
    expect(w.find("span").text()).toBe("—");
    w.unmount();
  });

  it("toggles dynamically between <time> and <span>", async () => {
    const createdAt = "2026-06-15T12:00:00Z";
    const clock = { now: readonly(ref(Date.parse(createdAt) + 30_000)) };
    const w = mount(LiveAge, { props: { createdAt, clock } });
    expect(w.find("time").text()).toBe("30s");

    await w.setProps({ createdAt: "" });
    expect(w.find("time").exists()).toBe(false);
    expect(w.find("span").text()).toBe("—");

    await w.setProps({ createdAt });
    expect(w.find("time").attributes("datetime")).toBe(createdAt);
    expect(w.find("time").text()).toBe("30s");
    w.unmount();
  });
});

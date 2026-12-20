import { describe, it, expect } from "vitest";
import { mount } from "@vue/test-utils";
import { ref, readonly, nextTick } from "vue";
import LiveAge from "../components/LiveAge.vue";

describe("LiveAge", () => {
  it("renders a semantic <time> element with datetime and Created tooltip and updates live", async () => {
    const createdAt = "2026-06-15T12:00:00Z";
    const baseMs = Date.parse(createdAt);
    const now = ref(baseMs + 59_000);

    const w = mount(LiveAge, {
      props: {
        createdAt,
        clock: { now: readonly(now) },
      },
    });

    const time = w.find("time");
    expect(time.exists()).toBe(true);
    expect(time.attributes("datetime")).toBe(createdAt);
    expect(time.attributes("title")).toMatch(/^Created /);
    expect(time.attributes("aria-live")).toBeUndefined();
    expect(time.text()).toBe("59s");

    now.value = baseMs + 60_000;
    await nextTick();
    expect(time.text()).toBe("1m");

    w.unmount();
  });

  it("renders em dash inside a <span> when createdAt is empty or invalid", () => {
    const clock = { now: readonly(ref(Date.UTC(2026, 5, 15, 12, 0, 0))) };

    const missing = mount(LiveAge, {
      props: { createdAt: "", clock },
    });
    expect(missing.find("time").exists()).toBe(false);
    expect(missing.find("span").text()).toBe("—");
    missing.unmount();

    const invalid = mount(LiveAge, {
      props: { createdAt: "5m", clock },
    });
    expect(invalid.find("time").exists()).toBe(false);
    expect(invalid.find("span").text()).toBe("—");
    invalid.unmount();
  });

  it("switches dynamically between <time> and <span> and normalizes datetime case", async () => {
    const baseMs = Date.UTC(2026, 5, 15, 12, 0, 0);
    const clock = { now: readonly(ref(baseMs + 30_000)) };
    const w = mount(LiveAge, {
      props: { createdAt: "2026-06-15T12:00:00Z", clock },
    });
    expect(w.find("time").text()).toBe("30s");

    await w.setProps({ createdAt: "" });
    expect(w.find("time").exists()).toBe(false);
    expect(w.find("span").text()).toBe("—");

    await w.setProps({ createdAt: "invalid" });
    expect(w.find("time").exists()).toBe(false);
    expect(w.find("span").text()).toBe("—");

    await w.setProps({ createdAt: "2026-06-15t12:00:00z" });
    expect(w.find("time").exists()).toBe(true);
    expect(w.find("time").attributes("datetime")).toBe("2026-06-15T12:00:00Z");
    expect(w.find("time").text()).toBe("30s");
    w.unmount();
  });
});

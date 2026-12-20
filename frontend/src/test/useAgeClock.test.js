import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount } from "@vue/test-utils";
import { defineComponent, ref, watch, nextTick } from "vue";
import { useAgeClock, MAX_TIMEOUT_MS } from "../useAgeClock.js";
import { formatAge, parseTimestampMs, MINUTE_MS, HOUR_MS } from "../age.js";

const START = Date.UTC(2026, 5, 15, 12, 0, 10);
const CREATED = new Date(Date.UTC(2026, 5, 15, 12, 0, 0)).toISOString();
const CREATED_MS = parseTimestampMs(CREATED);

const wrappers = [];
let originalHidden;

function setDocumentHidden(value, dispatch = false) {
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => value,
  });
  if (dispatch) document.dispatchEvent(new Event("visibilitychange"));
}

function mountClockHost(timestampsRef, activeRef = ref(true)) {
  let clock;
  const nowChanges = [];
  const Host = defineComponent({
    setup() {
      clock = useAgeClock(timestampsRef, activeRef);
      watch(
        () => clock.now.value,
        (val) => nowChanges.push(val),
        { flush: "sync" },
      );
      return {};
    },
    template: "<div />",
  });
  const wrapper = mount(Host);
  wrappers.push(wrapper);
  return { wrapper, clock, nowChanges };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  originalHidden = Object.getOwnPropertyDescriptor(document, "hidden");
});

afterEach(() => {
  while (wrappers.length) wrappers.pop().unmount();
  if (originalHidden) Object.defineProperty(document, "hidden", originalHidden);
  else delete document.hidden;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("useAgeClock", () => {
  it("ticks every 1s for sub-minute pods and transitions 59s to 1m", () => {
    vi.setSystemTime(CREATED_MS + 58_000);
    const { clock } = mountClockHost(ref([CREATED]));
    expect(formatAge(CREATED_MS, clock.now.value)).toBe("58s");

    vi.advanceTimersByTime(1000);
    expect(formatAge(CREATED_MS, clock.now.value)).toBe("59s");

    vi.advanceTimersByTime(1000);
    expect(formatAge(CREATED_MS, clock.now.value)).toBe("1m");
  });

  it("caps setTimeout at MAX_TIMEOUT_MS without mutating now until the boundary", () => {
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    vi.setSystemTime(CREATED_MS + HOUR_MS);
    const { clock, nowChanges } = mountClockHost(ref([CREATED]));
    nowChanges.length = 0;

    expect(setTimeoutSpy.mock.calls.at(-1)[1]).toBe(MAX_TIMEOUT_MS);

    vi.advanceTimersByTime(59 * MINUTE_MS);
    expect(nowChanges).toHaveLength(0);
    expect(formatAge(CREATED_MS, clock.now.value)).toBe("1h");

    vi.advanceTimersByTime(MINUTE_MS);
    expect(nowChanges).toHaveLength(1);
    expect(formatAge(CREATED_MS, clock.now.value)).toBe("2h");
  });

  it("wakes at earliest boundary for mixed pods and slows to 1m once young pod reaches 1m", () => {
    const start = CREATED_MS + 10 * MINUTE_MS + 58_000;
    const oldCreated = new Date(start - 2 * HOUR_MS).toISOString();
    const youngCreated = new Date(start - 58_000).toISOString();
    const youngMs = parseTimestampMs(youngCreated);
    vi.setSystemTime(start);

    const { clock, nowChanges } = mountClockHost(
      ref([oldCreated, youngCreated]),
    );
    vi.advanceTimersByTime(2000);
    expect(formatAge(youngMs, clock.now.value)).toBe("1m");
    nowChanges.length = 0;

    vi.advanceTimersByTime(59_000);
    expect(nowChanges).toHaveLength(0);
    vi.advanceTimersByTime(1000);
    expect(nowChanges).toHaveLength(1);
    expect(formatAge(youngMs, clock.now.value)).toBe("2m");
  });

  it("clamps future timestamps to 0s until createdAt + 1s", () => {
    vi.setSystemTime(CREATED_MS - 3000);
    const { clock, nowChanges } = mountClockHost(ref([CREATED]));
    nowChanges.length = 0;
    expect(formatAge(CREATED_MS, clock.now.value)).toBe("0s");

    vi.advanceTimersByTime(3999);
    expect(nowChanges).toHaveLength(0);
    expect(formatAge(CREATED_MS, clock.now.value)).toBe("0s");

    vi.advanceTimersByTime(1);
    expect(nowChanges).toHaveLength(1);
    expect(formatAge(CREATED_MS, clock.now.value)).toBe("1s");
  });

  it("pauses when active is false and syncs on resume", async () => {
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    const active = ref(false);
    const { clock, nowChanges } = mountClockHost(ref([CREATED]), active);
    expect(setTimeoutSpy).not.toHaveBeenCalled();

    active.value = true;
    await nextTick();
    expect(setTimeoutSpy).toHaveBeenCalledTimes(1);

    active.value = false;
    await nextTick();
    nowChanges.length = 0;
    vi.advanceTimersByTime(10_000);
    expect(nowChanges).toHaveLength(0);
    expect(formatAge(CREATED_MS, clock.now.value)).toBe("10s");

    active.value = true;
    await nextTick();
    expect(nowChanges).toHaveLength(1);
    expect(formatAge(CREATED_MS, clock.now.value)).toBe("20s");
  });

  it("pauses when document.hidden is true and catches up when visible again", () => {
    setDocumentHidden(false);
    const { clock, nowChanges } = mountClockHost(ref([CREATED]));
    nowChanges.length = 0;

    setDocumentHidden(true, true);
    vi.advanceTimersByTime(15_000);
    expect(nowChanges).toHaveLength(0);
    expect(formatAge(CREATED_MS, clock.now.value)).toBe("10s");

    setDocumentHidden(false, true);
    expect(nowChanges).toHaveLength(1);
    expect(formatAge(CREATED_MS, clock.now.value)).toBe("25s");

    vi.advanceTimersByTime(1000);
    expect(formatAge(CREATED_MS, clock.now.value)).toBe("26s");
  });

  it("syncs on window focus for forward jumps and backward clock steps", () => {
    const { clock, nowChanges } = mountClockHost(ref([CREATED]));
    nowChanges.length = 0;

    vi.setSystemTime(START + 500);
    window.dispatchEvent(new Event("focus"));
    expect(nowChanges).toHaveLength(0);

    vi.setSystemTime(START - 200);
    window.dispatchEvent(new Event("focus"));
    expect(nowChanges).toEqual([START - 200]);

    vi.setSystemTime(START + 45_000);
    window.dispatchEvent(new Event("focus"));
    expect(nowChanges).toHaveLength(2);
    expect(formatAge(CREATED_MS, clock.now.value)).toBe("55s");
  });

  it("is a no-op when timestamp array values are unchanged", async () => {
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    const timestamps = ref([CREATED]);
    const { nowChanges } = mountClockHost(timestamps);
    nowChanges.length = 0;
    const timersBefore = setTimeoutSpy.mock.calls.length;

    vi.setSystemTime(START + 400);
    timestamps.value = [CREATED];
    await nextTick();

    expect(nowChanges).toHaveLength(0);
    expect(setTimeoutSpy).toHaveBeenCalledTimes(timersBefore);
  });

  it("schedules zero timers and avoids now mutations for empty or invalid lists", () => {
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    mountClockHost(ref(["", "5m", null, undefined]));
    const { nowChanges } = mountClockHost(ref([]));
    expect(setTimeoutSpy).not.toHaveBeenCalled();

    nowChanges.length = 0;
    vi.setSystemTime(START + 5000);
    window.dispatchEvent(new Event("focus"));
    expect(nowChanges).toHaveLength(0);
    expect(setTimeoutSpy).not.toHaveBeenCalled();
  });

  it("clears timers and removes listeners on unmount", () => {
    const docRemove = vi.spyOn(document, "removeEventListener");
    const winRemove = vi.spyOn(window, "removeEventListener");
    const clearSpy = vi.spyOn(globalThis, "clearTimeout");

    const { wrapper, nowChanges } = mountClockHost(ref([CREATED]));
    nowChanges.length = 0;
    wrapper.unmount();
    wrappers.pop();

    expect(clearSpy).toHaveBeenCalled();
    expect(docRemove).toHaveBeenCalledWith(
      "visibilitychange",
      expect.any(Function),
    );
    expect(winRemove).toHaveBeenCalledWith("focus", expect.any(Function));

    vi.advanceTimersByTime(10_000);
    expect(nowChanges).toHaveLength(0);
  });
});

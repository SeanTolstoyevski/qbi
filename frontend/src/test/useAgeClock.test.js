import { describe, it, expect, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { defineComponent, ref, watch, nextTick } from "vue";
import { useAgeClock, MAX_TIMEOUT_MS } from "../useAgeClock.js";
import { formatAge, parseTimestampMs, MINUTE_MS, HOUR_MS } from "../age.js";

function withHidden(initialHidden, fn) {
  let hidden = initialHidden;
  const original = Object.getOwnPropertyDescriptor(document, "hidden");
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => hidden,
  });
  const setHidden = (val) => {
    hidden = val;
    document.dispatchEvent(new Event("visibilitychange"));
  };
  return Promise.resolve()
    .then(() => fn(setHidden))
    .finally(() => {
      if (original) {
        Object.defineProperty(document, "hidden", original);
      } else {
        delete document.hidden;
      }
    });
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
  return { wrapper, clock, nowChanges };
}

describe("useAgeClock", () => {
  it("ticks every 1s for sub-minute pods and transitions 59s to 1m", () => {
    vi.useFakeTimers();
    let wrapper;
    try {
      const start = Date.UTC(2026, 5, 15, 12, 0, 58);
      const created = new Date(Date.UTC(2026, 5, 15, 12, 0, 0)).toISOString();
      const createdMs = parseTimestampMs(created);
      vi.setSystemTime(start);

      const mounted = mountClockHost(ref([created]));
      wrapper = mounted.wrapper;
      const { clock } = mounted;
      expect(formatAge(createdMs, clock.now.value)).toBe("58s");

      vi.advanceTimersByTime(1000);
      expect(formatAge(createdMs, clock.now.value)).toBe("59s");

      vi.advanceTimersByTime(1000);
      expect(formatAge(createdMs, clock.now.value)).toBe("1m");
    } finally {
      wrapper?.unmount();
      vi.useRealTimers();
    }
  });

  it("slows to 1m cadence once past 1m", () => {
    vi.useFakeTimers();
    let wrapper;
    try {
      const start = Date.UTC(2026, 5, 15, 12, 1, 0);
      const created = new Date(Date.UTC(2026, 5, 15, 12, 0, 0)).toISOString();
      const createdMs = parseTimestampMs(created);
      vi.setSystemTime(start);

      const mounted = mountClockHost(ref([created]));
      wrapper = mounted.wrapper;
      const { clock, nowChanges } = mounted;
      nowChanges.length = 0;

      vi.advanceTimersByTime(59_000);
      expect(nowChanges).toHaveLength(0);
      expect(formatAge(createdMs, clock.now.value)).toBe("1m");

      vi.advanceTimersByTime(1000);
      expect(nowChanges).toHaveLength(1);
      expect(formatAge(createdMs, clock.now.value)).toBe("2m");
    } finally {
      wrapper?.unmount();
      vi.useRealTimers();
    }
  });

  it("caps setTimeout at MAX_TIMEOUT_MS without mutating now on intermediate wakeups", () => {
    vi.useFakeTimers();
    let wrapper;
    try {
      const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
      const start = Date.UTC(2026, 5, 15, 13, 0, 0);
      const created = new Date(Date.UTC(2026, 5, 15, 12, 0, 0)).toISOString();
      const createdMs = parseTimestampMs(created);
      vi.setSystemTime(start);

      const mounted = mountClockHost(ref([created]));
      wrapper = mounted.wrapper;
      const { clock, nowChanges } = mounted;
      nowChanges.length = 0;

      const lastCall = setTimeoutSpy.mock.calls.at(-1);
      expect(lastCall[1]).toBe(MAX_TIMEOUT_MS);

      vi.advanceTimersByTime(59 * MINUTE_MS);
      expect(nowChanges).toHaveLength(0);
      expect(formatAge(createdMs, clock.now.value)).toBe("1h");

      vi.advanceTimersByTime(MINUTE_MS);
      expect(nowChanges).toHaveLength(1);
      expect(formatAge(createdMs, clock.now.value)).toBe("2h");
    } finally {
      wrapper?.unmount();
      vi.useRealTimers();
    }
  });

  it("wakes at earliest boundary for mixed pods and slows down once young pod reaches 1m", () => {
    vi.useFakeTimers();
    let wrapper;
    try {
      const start = Date.UTC(2026, 5, 15, 12, 10, 58);
      const oldCreated = new Date(start - 2 * HOUR_MS).toISOString();
      const youngCreated = new Date(start - 58_000).toISOString();
      const youngMs = parseTimestampMs(youngCreated);
      vi.setSystemTime(start);

      const mounted = mountClockHost(ref([oldCreated, youngCreated]));
      wrapper = mounted.wrapper;
      const { clock, nowChanges } = mounted;
      nowChanges.length = 0;

      vi.advanceTimersByTime(1000);
      expect(formatAge(youngMs, clock.now.value)).toBe("59s");
      vi.advanceTimersByTime(1000);
      expect(formatAge(youngMs, clock.now.value)).toBe("1m");
      nowChanges.length = 0;

      vi.advanceTimersByTime(59_000);
      expect(nowChanges).toHaveLength(0);

      vi.advanceTimersByTime(1000);
      expect(nowChanges).toHaveLength(1);
      expect(formatAge(youngMs, clock.now.value)).toBe("2m");
    } finally {
      wrapper?.unmount();
      vi.useRealTimers();
    }
  });

  it("clamps future timestamps to 0s until createdAt + 1s", () => {
    vi.useFakeTimers();
    let wrapper;
    try {
      const createdMs = Date.UTC(2026, 5, 15, 12, 0, 5);
      const created = new Date(createdMs).toISOString();
      vi.setSystemTime(createdMs - 3000);

      const mounted = mountClockHost(ref([created]));
      wrapper = mounted.wrapper;
      const { clock, nowChanges } = mounted;
      nowChanges.length = 0;
      expect(formatAge(createdMs, clock.now.value)).toBe("0s");

      vi.advanceTimersByTime(3999);
      expect(nowChanges).toHaveLength(0);
      expect(formatAge(createdMs, clock.now.value)).toBe("0s");

      vi.advanceTimersByTime(1);
      expect(nowChanges).toHaveLength(1);
      expect(formatAge(createdMs, clock.now.value)).toBe("1s");
    } finally {
      wrapper?.unmount();
      vi.useRealTimers();
    }
  });

  it("handles early timer wakeups without mutating now and reschedules cleanly", () => {
    vi.useFakeTimers();
    let wrapper;
    try {
      const start = Date.UTC(2026, 5, 15, 12, 0, 10);
      const created = new Date(Date.UTC(2026, 5, 15, 12, 0, 0)).toISOString();
      const createdMs = parseTimestampMs(created);
      vi.setSystemTime(start);

      let capturedCallback = null;
      const setTimeoutSpy = vi
        .spyOn(globalThis, "setTimeout")
        .mockImplementation((cb) => {
          capturedCallback = cb;
          return 1;
        });
      vi.spyOn(globalThis, "clearTimeout").mockImplementation(() => {});

      const mounted = mountClockHost(ref([created]));
      wrapper = mounted.wrapper;
      const { clock, nowChanges } = mounted;
      nowChanges.length = 0;

      // Simulate timer firing 1ms before the scheduled boundary.
      vi.setSystemTime(start + 999);
      capturedCallback();
      expect(nowChanges).toHaveLength(0);
      expect(setTimeoutSpy).toHaveBeenCalledTimes(2);
      expect(setTimeoutSpy.mock.calls[1][1]).toBe(1);

      vi.setSystemTime(start + 1000);
      capturedCallback();
      expect(nowChanges).toHaveLength(1);
      expect(formatAge(createdMs, clock.now.value)).toBe("11s");
    } finally {
      wrapper?.unmount();
      vi.useRealTimers();
    }
  });

  it("corrects now downward on backward system clock steps (NTP)", () => {
    vi.useFakeTimers();
    let wrapper;
    try {
      const start = Date.UTC(2026, 5, 15, 12, 0, 20);
      const created = new Date(Date.UTC(2026, 5, 15, 12, 0, 0)).toISOString();
      const createdMs = parseTimestampMs(created);
      vi.setSystemTime(start);

      let capturedCallback = null;
      vi.spyOn(globalThis, "setTimeout").mockImplementation((cb) => {
        capturedCallback = cb;
        return 1;
      });
      vi.spyOn(globalThis, "clearTimeout").mockImplementation(() => {});

      const mounted = mountClockHost(ref([created]));
      wrapper = mounted.wrapper;
      const { clock, nowChanges } = mounted;
      nowChanges.length = 0;

      // Wall clock jumps backward by 5s.
      const steppedBack = start - 5000;
      vi.setSystemTime(steppedBack);
      capturedCallback();

      expect(nowChanges).toEqual([steppedBack]);
      expect(formatAge(createdMs, clock.now.value)).toBe("15s");
    } finally {
      wrapper?.unmount();
      vi.useRealTimers();
    }
  });

  it("syncs on window focus for boundary crossings or backward NTP steps within the same bucket", () => {
    vi.useFakeTimers();
    let wrapper;
    try {
      const start = Date.UTC(2026, 5, 15, 12, 0, 10);
      const created = new Date(Date.UTC(2026, 5, 15, 12, 0, 0)).toISOString();
      const createdMs = parseTimestampMs(created);
      vi.setSystemTime(start);

      let capturedCallback = null;
      vi.spyOn(globalThis, "setTimeout").mockImplementation((cb) => {
        capturedCallback = cb;
        return 1;
      });
      vi.spyOn(globalThis, "clearTimeout").mockImplementation(() => {});

      const mounted = mountClockHost(ref([created]));
      wrapper = mounted.wrapper;
      const { clock, nowChanges } = mounted;
      nowChanges.length = 0;

      // Still inside the same second bucket -> no spurious mutation.
      vi.setSystemTime(start + 500);
      window.dispatchEvent(new Event("focus"));
      expect(nowChanges).toHaveLength(0);
      expect(capturedCallback).toBeTypeOf("function");

      // Backward NTP step within the same bucket -> updates now downward.
      vi.setSystemTime(start - 200);
      window.dispatchEvent(new Event("focus"));
      expect(nowChanges).toEqual([start - 200]);

      // Simulate silent sleep/wake jumping 45s ahead without timers firing.
      vi.setSystemTime(start + 45_000);
      window.dispatchEvent(new Event("focus"));
      expect(nowChanges).toHaveLength(2);
      expect(formatAge(createdMs, clock.now.value)).toBe("55s");
    } finally {
      wrapper?.unmount();
      vi.useRealTimers();
    }
  });

  it("pauses when active flips false, ignores stale ticks, and syncs on resume", async () => {
    vi.useFakeTimers();
    let wrapper;
    try {
      const start = Date.UTC(2026, 5, 15, 12, 0, 10);
      const created = new Date(Date.UTC(2026, 5, 15, 12, 0, 0)).toISOString();
      const createdMs = parseTimestampMs(created);
      vi.setSystemTime(start);

      let capturedCallback = null;
      vi.spyOn(globalThis, "setTimeout").mockImplementation((cb) => {
        capturedCallback = cb;
        return 1;
      });
      vi.spyOn(globalThis, "clearTimeout").mockImplementation(() => {});

      const active = ref(true);
      const mounted = mountClockHost(ref([created]), active);
      wrapper = mounted.wrapper;
      const { clock, nowChanges } = mounted;
      nowChanges.length = 0;

      active.value = false;
      await nextTick();

      // Even if a previously queued timer callback fires after pausing, ignore it.
      vi.setSystemTime(start + 10_000);
      capturedCallback();
      expect(nowChanges).toHaveLength(0);
      expect(formatAge(createdMs, clock.now.value)).toBe("10s");

      active.value = true;
      await nextTick();
      expect(nowChanges).toHaveLength(1);
      expect(formatAge(createdMs, clock.now.value)).toBe("20s");

      vi.setSystemTime(start + 11_000);
      capturedCallback();
      expect(formatAge(createdMs, clock.now.value)).toBe("21s");
    } finally {
      wrapper?.unmount();
      vi.useRealTimers();
    }
  });

  it("schedules zero timers when mounted while inactive or document.hidden and resumes later", async () => {
    vi.useFakeTimers();
    let inactiveWrapper;
    let hiddenWrapper;
    try {
      const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
      const start = Date.UTC(2026, 5, 15, 12, 0, 10);
      const created = new Date(Date.UTC(2026, 5, 15, 12, 0, 0)).toISOString();
      const createdMs = parseTimestampMs(created);
      vi.setSystemTime(start);

      const active = ref(false);
      const inactiveMounted = mountClockHost(ref([created]), active);
      inactiveWrapper = inactiveMounted.wrapper;
      expect(setTimeoutSpy).not.toHaveBeenCalled();

      active.value = true;
      await nextTick();
      expect(setTimeoutSpy).toHaveBeenCalledTimes(1);
      inactiveWrapper.unmount();
      inactiveWrapper = undefined;

      setTimeoutSpy.mockClear();
      await withHidden(true, async (setHidden) => {
        try {
          const hiddenMounted = mountClockHost(ref([created]));
          hiddenWrapper = hiddenMounted.wrapper;
          expect(setTimeoutSpy).not.toHaveBeenCalled();

          vi.advanceTimersByTime(5_000);
          expect(formatAge(createdMs, hiddenMounted.clock.now.value)).toBe(
            "10s",
          );

          setHidden(false);
          expect(setTimeoutSpy).toHaveBeenCalledTimes(1);
          expect(formatAge(createdMs, hiddenMounted.clock.now.value)).toBe(
            "15s",
          );
        } finally {
          hiddenWrapper?.unmount();
          hiddenWrapper = undefined;
        }
      });
    } finally {
      inactiveWrapper?.unmount();
      hiddenWrapper?.unmount();
      vi.useRealTimers();
    }
  });

  it("pauses when document.hidden is true and catches up when visible again", async () => {
    vi.useFakeTimers();
    try {
      await withHidden(false, async (setHidden) => {
        let wrapper;
        try {
          const start = Date.UTC(2026, 5, 15, 12, 0, 10);
          const created = new Date(
            Date.UTC(2026, 5, 15, 12, 0, 0),
          ).toISOString();
          const createdMs = parseTimestampMs(created);
          vi.setSystemTime(start);

          const mounted = mountClockHost(ref([created]));
          wrapper = mounted.wrapper;
          const { clock, nowChanges } = mounted;
          nowChanges.length = 0;

          setHidden(true);
          vi.advanceTimersByTime(15_000);
          expect(nowChanges).toHaveLength(0);
          expect(formatAge(createdMs, clock.now.value)).toBe("10s");

          setHidden(false);
          expect(nowChanges).toHaveLength(1);
          expect(formatAge(createdMs, clock.now.value)).toBe("25s");

          vi.advanceTimersByTime(1000);
          expect(formatAge(createdMs, clock.now.value)).toBe("26s");
        } finally {
          wrapper?.unmount();
        }
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not mutate now or reschedule timers when timestamp array values are unchanged", async () => {
    vi.useFakeTimers();
    let wrapper;
    try {
      const start = Date.UTC(2026, 5, 15, 12, 0, 10);
      const created = new Date(Date.UTC(2026, 5, 15, 12, 0, 0)).toISOString();
      vi.setSystemTime(start);

      const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
      const timestamps = ref([created]);
      const mounted = mountClockHost(timestamps);
      wrapper = mounted.wrapper;
      const { nowChanges } = mounted;
      nowChanges.length = 0;
      const timersBefore = setTimeoutSpy.mock.calls.length;

      vi.setSystemTime(start + 400);
      timestamps.value = [created];
      await nextTick();

      expect(nowChanges).toHaveLength(0);
      expect(setTimeoutSpy).toHaveBeenCalledTimes(timersBefore);
    } finally {
      wrapper?.unmount();
      vi.useRealTimers();
    }
  });

  it("schedules zero timers and avoids now mutations for empty or invalid timestamp lists", () => {
    vi.useFakeTimers();
    let wrapper;
    let emptyWrapper;
    try {
      const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
      const invalidMounted = mountClockHost(ref(["", "5m", null, undefined]));
      wrapper = invalidMounted.wrapper;
      expect(setTimeoutSpy).not.toHaveBeenCalled();

      const emptyMounted = mountClockHost(ref([]));
      emptyWrapper = emptyMounted.wrapper;
      expect(setTimeoutSpy).not.toHaveBeenCalled();

      emptyMounted.nowChanges.length = 0;
      vi.setSystemTime(Date.now() + 5000);
      window.dispatchEvent(new Event("focus"));
      expect(emptyMounted.nowChanges).toHaveLength(0);
      expect(setTimeoutSpy).not.toHaveBeenCalled();
    } finally {
      wrapper?.unmount();
      emptyWrapper?.unmount();
      vi.useRealTimers();
    }
  });

  it("clears timers and removes listeners on unmount", () => {
    vi.useFakeTimers();
    let wrapper;
    try {
      const start = Date.UTC(2026, 5, 15, 12, 0, 10);
      const created = new Date(Date.UTC(2026, 5, 15, 12, 0, 0)).toISOString();
      vi.setSystemTime(start);

      const docRemove = vi.spyOn(document, "removeEventListener");
      const winRemove = vi.spyOn(window, "removeEventListener");
      const clearSpy = vi.spyOn(globalThis, "clearTimeout");

      const mounted = mountClockHost(ref([created]));
      wrapper = mounted.wrapper;
      const { nowChanges } = mounted;
      nowChanges.length = 0;

      wrapper.unmount();
      wrapper = undefined;

      expect(clearSpy).toHaveBeenCalled();
      expect(docRemove).toHaveBeenCalledWith(
        "visibilitychange",
        expect.any(Function),
      );
      expect(winRemove).toHaveBeenCalledWith("focus", expect.any(Function));

      vi.advanceTimersByTime(10_000);
      expect(nowChanges).toHaveLength(0);
    } finally {
      wrapper?.unmount();
      vi.useRealTimers();
    }
  });
});

import {
  ref,
  computed,
  readonly,
  watch,
  onMounted,
  onUnmounted,
  toValue,
} from "vue";
import { earliestAgeBoundaryMs, parseTimestampMs } from "./age.js";

// Cap single setTimeout delay to avoid 32-bit overflow and self-heal within
// 60s after silent OS sleep/wake or NTP clock steps.
export const MAX_TIMEOUT_MS = 60_000;

/**
 * Shared boundary-aligned reactive clock for live-updating age displays.
 *
 * Returns a plain object `{ now: readonly(nowRef) }` so parents can pass it
 * down to <LiveAge> without reading `now.value` during their own render pass.
 */
export function useAgeClock(timestampsSource, activeSource = () => true) {
  const now = ref(Date.now());

  const parsedTimestamps = computed(() => {
    const raw = toValue(timestampsSource);
    if (!Array.isArray(raw)) return [];
    const parsed = [];
    for (const value of raw) {
      const ms = parseTimestampMs(value);
      if (ms !== null) parsed.push(ms);
    }
    return parsed;
  });

  const isActive = computed(() => Boolean(toValue(activeSource)));

  let mounted = false;
  let timerId = null;
  let scheduledBoundaryMs = null;

  function isVisible() {
    return !(typeof document !== "undefined" && document.hidden);
  }

  function isRunning() {
    return mounted && isActive.value && isVisible();
  }

  function clearTimer() {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    scheduledBoundaryMs = null;
  }

  function scheduleFrom(referenceNow) {
    clearTimer();
    if (!isRunning() || parsedTimestamps.value.length === 0) return;

    const nextBoundary = earliestAgeBoundaryMs(
      parsedTimestamps.value,
      referenceNow,
    );
    if (nextBoundary === null) return;

    scheduledBoundaryMs = nextBoundary;
    const delay = Math.max(
      1,
      Math.min(MAX_TIMEOUT_MS, nextBoundary - referenceNow),
    );
    timerId = setTimeout(onTick, delay);
  }

  function onTick() {
    timerId = null;
    if (!isRunning() || parsedTimestamps.value.length === 0) {
      scheduledBoundaryMs = null;
      return;
    }
    const current = Date.now();
    const targetBoundary = scheduledBoundaryMs;
    if (
      targetBoundary === null ||
      current >= targetBoundary ||
      current < now.value
    ) {
      now.value = current;
    }
    scheduleFrom(current);
  }

  function syncAndSchedule({ force = false } = {}) {
    if (!isRunning() || parsedTimestamps.value.length === 0) {
      clearTimer();
      return;
    }
    const current = Date.now();
    if (
      force ||
      scheduledBoundaryMs === null ||
      current >= scheduledBoundaryMs ||
      current < now.value
    ) {
      now.value = current;
    }
    scheduleFrom(current);
  }

  function onVisibilityChange() {
    if (typeof document !== "undefined" && document.hidden) {
      clearTimer();
    } else {
      syncAndSchedule({ force: true });
    }
  }

  function onWindowFocus() {
    syncAndSchedule({ force: false });
  }

  watch([isActive, parsedTimestamps], ([active, ts], [prevActive, prevTs]) => {
    if (!mounted) return;
    if (
      active === prevActive &&
      ts.length === prevTs.length &&
      ts.every((v, i) => v === prevTs[i])
    ) {
      return;
    }
    syncAndSchedule({ force: true });
  });

  onMounted(() => {
    mounted = true;
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }
    if (typeof window !== "undefined") {
      window.addEventListener("focus", onWindowFocus);
    }
    syncAndSchedule({ force: true });
  });

  onUnmounted(() => {
    mounted = false;
    clearTimer();
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("focus", onWindowFocus);
    }
  });

  return { now: readonly(now) };
}

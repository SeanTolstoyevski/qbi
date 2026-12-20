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

// Shared boundary-aligned clock returning `{ now: readonly(nowRef) }` so
// parents pass it to <LiveAge> without reading `now.value` during render.
export function useAgeClock(timestampsSource, activeSource = () => true) {
  const now = ref(Date.now());

  const parsedTimestamps = computed(() => {
    const raw = toValue(timestampsSource);
    return Array.isArray(raw)
      ? raw.map(parseTimestampMs).filter((ms) => ms !== null)
      : [];
  });

  const isActive = computed(() => Boolean(toValue(activeSource)));

  let mounted = false;
  let timerId = null;
  let scheduledBoundaryMs = null;

  function isRunning() {
    return mounted && isActive.value && !document.hidden;
  }

  function clearTimer() {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    scheduledBoundaryMs = null;
  }

  function syncAndSchedule(force = false) {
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
    clearTimer();
    const nextBoundary = earliestAgeBoundaryMs(parsedTimestamps.value, current);
    if (nextBoundary === null) return;
    scheduledBoundaryMs = nextBoundary;
    const delay = Math.max(1, Math.min(MAX_TIMEOUT_MS, nextBoundary - current));
    timerId = setTimeout(onTick, delay);
  }

  function onTick() {
    timerId = null;
    syncAndSchedule();
  }

  function onVisibilityChange() {
    if (document.hidden) clearTimer();
    else syncAndSchedule(true);
  }

  function onWindowFocus() {
    syncAndSchedule();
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
    syncAndSchedule(true);
  });

  onMounted(() => {
    mounted = true;
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", onWindowFocus);
    syncAndSchedule(true);
  });

  onUnmounted(() => {
    mounted = false;
    clearTimer();
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("focus", onWindowFocus);
  });

  return { now: readonly(now) };
}

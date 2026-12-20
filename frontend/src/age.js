export const SECOND_MS = 1000;
export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

const RFC3339_RE =
  /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:[Zz]|([+-])(\d{2}):(\d{2}))$/;

// Strictly parse an RFC3339 timestamp into Unix epoch milliseconds.
// Rejects non-RFC3339 strings (e.g. "5m", "123"), invalid calendar dates,
// times, or timezone offsets, and pre-1970 timestamps (including Go zero-time).
export function parseTimestampMs(value) {
  if (typeof value !== "string") {
    return null;
  }
  const match = RFC3339_RE.exec(value);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return null;
  }
  if (match[7]) {
    const offsetHour = Number(match[8]);
    const offsetMinute = Number(match[9]);
    if (offsetHour > 23 || offsetMinute > 59) {
      return null;
    }
  }
  // Guard against V8/Date.parse silently rolling over dates like Feb 30.
  const cal = new Date(0);
  cal.setUTCFullYear(year, month - 1, day);
  if (
    cal.getUTCFullYear() !== year ||
    cal.getUTCMonth() !== month - 1 ||
    cal.getUTCDate() !== day
  ) {
    return null;
  }
  const ms = Date.parse(value);
  return Number.isFinite(ms) && ms >= 0 ? ms : null;
}

// Match Go's kube.age() formatting: <1m -> s, <1h -> m, <24h -> h, >=24h -> d.
// Negative elapsed times (clock skew) clamp to 0s.
export function formatAge(createdAtMs, nowMs) {
  if (!Number.isFinite(createdAtMs) || !Number.isFinite(nowMs)) {
    return "";
  }
  const elapsed = Math.max(0, nowMs - createdAtMs);
  if (elapsed < MINUTE_MS) {
    return `${Math.floor(elapsed / SECOND_MS)}s`;
  }
  if (elapsed < HOUR_MS) {
    return `${Math.floor(elapsed / MINUTE_MS)}m`;
  }
  if (elapsed < DAY_MS) {
    return `${Math.floor(elapsed / HOUR_MS)}h`;
  }
  return `${Math.floor(elapsed / DAY_MS)}d`;
}

// Compute the exact epoch-ms instant when formatAge(createdAtMs, t) will next change.
export function nextAgeBoundaryMs(createdAtMs, nowMs) {
  if (!Number.isFinite(createdAtMs) || !Number.isFinite(nowMs)) {
    return null;
  }
  const elapsed = nowMs - createdAtMs;
  if (elapsed < 0) {
    return createdAtMs + SECOND_MS;
  }
  if (elapsed < MINUTE_MS) {
    return createdAtMs + (Math.floor(elapsed / SECOND_MS) + 1) * SECOND_MS;
  }
  if (elapsed < HOUR_MS) {
    return createdAtMs + (Math.floor(elapsed / MINUTE_MS) + 1) * MINUTE_MS;
  }
  if (elapsed < DAY_MS) {
    return createdAtMs + (Math.floor(elapsed / HOUR_MS) + 1) * HOUR_MS;
  }
  return createdAtMs + (Math.floor(elapsed / DAY_MS) + 1) * DAY_MS;
}

// Return the earliest upcoming boundary across all valid timestamps, or null.
export function earliestAgeBoundaryMs(timestampsMs, nowMs) {
  if (!Array.isArray(timestampsMs) || !Number.isFinite(nowMs)) {
    return null;
  }
  let earliest = Infinity;
  for (const ts of timestampsMs) {
    const boundary = nextAgeBoundaryMs(ts, nowMs);
    if (boundary !== null && boundary < earliest) {
      earliest = boundary;
    }
  }
  return Number.isFinite(earliest) ? earliest : null;
}

// Human-readable local creation time for tooltip display, with ISO fallback.
export function formatCreatedTooltip(createdAtMs) {
  if (typeof createdAtMs !== "number" || !Number.isFinite(createdAtMs)) {
    return "";
  }
  const date = new Date(createdAtMs);
  if (!Number.isFinite(date.getTime())) {
    return "";
  }
  try {
    return `Created ${date.toLocaleString()}`;
  } catch {
    return `Created ${date.toISOString()}`;
  }
}

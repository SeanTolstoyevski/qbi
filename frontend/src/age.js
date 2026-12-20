export const SECOND_MS = 1000;
export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

export function parseTimestampMs(value) {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

// Match Go's kube.age() formatting: <1m -> s, <1h -> m, <24h -> h, >=24h -> d.
export function formatAge(createdAtMs, nowMs) {
  if (!Number.isFinite(createdAtMs) || !Number.isFinite(nowMs)) return "";
  const elapsed = Math.max(0, nowMs - createdAtMs);
  if (elapsed < MINUTE_MS) return `${Math.floor(elapsed / SECOND_MS)}s`;
  if (elapsed < HOUR_MS) return `${Math.floor(elapsed / MINUTE_MS)}m`;
  if (elapsed < DAY_MS) return `${Math.floor(elapsed / HOUR_MS)}h`;
  return `${Math.floor(elapsed / DAY_MS)}d`;
}

// Exact epoch-ms instant when formatAge(createdAtMs, t) will next change.
export function nextAgeBoundaryMs(createdAtMs, nowMs) {
  if (!Number.isFinite(createdAtMs) || !Number.isFinite(nowMs)) return null;
  const elapsed = nowMs - createdAtMs;
  if (elapsed < 0) return createdAtMs + SECOND_MS;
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

export function earliestAgeBoundaryMs(timestampsMs, nowMs) {
  if (!Array.isArray(timestampsMs) || !Number.isFinite(nowMs)) return null;
  let earliest = Infinity;
  for (const ts of timestampsMs) {
    const boundary = nextAgeBoundaryMs(ts, nowMs);
    if (boundary !== null && boundary < earliest) earliest = boundary;
  }
  return Number.isFinite(earliest) ? earliest : null;
}

export function formatCreatedTooltip(createdAtMs) {
  if (!Number.isFinite(createdAtMs)) return "";
  return `Created ${new Date(createdAtMs).toLocaleString()}`;
}

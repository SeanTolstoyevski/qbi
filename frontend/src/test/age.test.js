import { describe, it, expect } from "vitest";
import {
  SECOND_MS,
  MINUTE_MS,
  HOUR_MS,
  DAY_MS,
  parseTimestampMs,
  formatAge,
  nextAgeBoundaryMs,
  earliestAgeBoundaryMs,
  formatCreatedTooltip,
} from "../age.js";

const BASE = Date.UTC(2026, 5, 15, 12, 0, 0);

describe("parseTimestampMs", () => {
  it("parses RFC3339 timestamps and returns null for empty or invalid values", () => {
    expect(parseTimestampMs("2026-06-15T12:00:00Z")).toBe(BASE);
    expect(parseTimestampMs("2026-06-15T15:00:00+03:00")).toBe(BASE);
    expect(parseTimestampMs("")).toBeNull();
    expect(parseTimestampMs(null)).toBeNull();
    expect(parseTimestampMs(undefined)).toBeNull();
    expect(parseTimestampMs("5m")).toBeNull();
  });
});

describe("formatAge", () => {
  it("formats buckets and clamps negative clock skew to 0s", () => {
    expect(formatAge(BASE + 5 * SECOND_MS, BASE)).toBe("0s");
    expect(formatAge(BASE, BASE)).toBe("0s");
    expect(formatAge(BASE, BASE + 59_999)).toBe("59s");
    expect(formatAge(BASE, BASE + MINUTE_MS)).toBe("1m");
    expect(formatAge(BASE, BASE + HOUR_MS - 1)).toBe("59m");
    expect(formatAge(BASE, BASE + HOUR_MS)).toBe("1h");
    expect(formatAge(BASE, BASE + DAY_MS - 1)).toBe("23h");
    expect(formatAge(BASE, BASE + DAY_MS)).toBe("1d");
    expect(formatAge(NaN, BASE)).toBe("");
  });
});

describe("nextAgeBoundaryMs / earliestAgeBoundaryMs", () => {
  it("returns the exact next unit boundary across ranges", () => {
    expect(nextAgeBoundaryMs(BASE, BASE - 3_500)).toBe(BASE + SECOND_MS);
    expect(nextAgeBoundaryMs(BASE, BASE + 12_400)).toBe(BASE + 13 * SECOND_MS);
    expect(nextAgeBoundaryMs(BASE, BASE + 59_000)).toBe(BASE + MINUTE_MS);
    expect(nextAgeBoundaryMs(BASE, BASE + 5 * MINUTE_MS + 20_000)).toBe(
      BASE + 6 * MINUTE_MS,
    );
    expect(nextAgeBoundaryMs(BASE, BASE + 3 * HOUR_MS + 10 * MINUTE_MS)).toBe(
      BASE + 4 * HOUR_MS,
    );
    expect(nextAgeBoundaryMs(BASE, BASE + 4 * DAY_MS + 6 * HOUR_MS)).toBe(
      BASE + 5 * DAY_MS,
    );
    expect(nextAgeBoundaryMs(NaN, BASE)).toBeNull();
  });

  it("picks the earliest valid boundary or null when none exist", () => {
    const young = BASE - 10 * SECOND_MS;
    expect(earliestAgeBoundaryMs([BASE - 2 * DAY_MS, NaN, young], BASE)).toBe(
      young + 11 * SECOND_MS,
    );
    expect(earliestAgeBoundaryMs([], BASE)).toBeNull();
  });
});

describe("formatCreatedTooltip", () => {
  it("formats valid timestamps with Created prefix and returns empty otherwise", () => {
    expect(formatCreatedTooltip(BASE)).toMatch(/^Created /);
    expect(formatCreatedTooltip(NaN)).toBe("");
  });
});

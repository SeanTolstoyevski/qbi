import { describe, it, expect, vi } from "vitest";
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

describe("parseTimestampMs", () => {
  it("parses valid RFC3339 timestamps", () => {
    const base = Date.UTC(2026, 5, 15, 12, 30, 0);
    expect(parseTimestampMs("2026-06-15T12:30:00Z")).toBe(base);
    expect(parseTimestampMs("2026-06-15T15:30:00+03:00")).toBe(base);
    expect(parseTimestampMs("2026-06-15T07:30:00-05:00")).toBe(base);
    expect(parseTimestampMs("2026-06-15T12:30:00.123Z")).toBe(base + 123);
    expect(parseTimestampMs("2026-06-15t12:30:00z")).toBe(base);
    expect(parseTimestampMs("1970-01-01T00:00:00Z")).toBe(0);
    expect(parseTimestampMs("2024-02-29T00:00:00Z")).toBe(
      Date.UTC(2024, 1, 29, 0, 0, 0),
    );
  });

  it("rejects empty, non-RFC3339, invalid calendar/time/offset, and pre-1970 values", () => {
    expect(parseTimestampMs("")).toBeNull();
    expect(parseTimestampMs(null)).toBeNull();
    expect(parseTimestampMs(undefined)).toBeNull();
    expect(parseTimestampMs(1700000000000)).toBeNull();
    expect(parseTimestampMs("5m")).toBeNull();
    expect(parseTimestampMs("123")).toBeNull();
    expect(parseTimestampMs("2026-13-01T00:00:00Z")).toBeNull();
    expect(parseTimestampMs("2026-02-30T00:00:00Z")).toBeNull();
    expect(parseTimestampMs("2026-02-29T00:00:00Z")).toBeNull();
    expect(parseTimestampMs("2026-04-31T00:00:00Z")).toBeNull();
    expect(parseTimestampMs("2026-06-15T24:00:00Z")).toBeNull();
    expect(parseTimestampMs("2026-06-15T12:60:00Z")).toBeNull();
    expect(parseTimestampMs("2026-06-15T12:00:60Z")).toBeNull();
    expect(parseTimestampMs("2026-06-15T12:00:00+25:00")).toBeNull();
    expect(parseTimestampMs("2026-06-15T12:00:00+00:60")).toBeNull();
    expect(parseTimestampMs("1969-12-31T23:59:59Z")).toBeNull();
    expect(parseTimestampMs("0001-01-01T00:00:00Z")).toBeNull();
  });
});

describe("formatAge", () => {
  const base = Date.UTC(2026, 5, 15, 12, 0, 0);

  it("clamps negative elapsed times (clock skew) to 0s", () => {
    expect(formatAge(base + 5 * SECOND_MS, base)).toBe("0s");
  });

  it("formats seconds, minutes, hours, and days matching Go kube.age()", () => {
    expect(formatAge(base, base)).toBe("0s");
    expect(formatAge(base, base + 59_999)).toBe("59s");
    expect(formatAge(base, base + MINUTE_MS)).toBe("1m");
    expect(formatAge(base, base + HOUR_MS - 1)).toBe("59m");
    expect(formatAge(base, base + HOUR_MS)).toBe("1h");
    expect(formatAge(base, base + DAY_MS - 1)).toBe("23h");
    expect(formatAge(base, base + DAY_MS)).toBe("1d");
    expect(formatAge(base, base + 5 * DAY_MS + 7 * HOUR_MS)).toBe("5d");
  });

  it("returns empty string for invalid or non-finite inputs", () => {
    expect(formatAge(NaN, base)).toBe("");
    expect(formatAge(base, Infinity)).toBe("");
    expect(formatAge(null, base)).toBe("");
    expect(formatAge(base, undefined)).toBe("");
  });
});

describe("nextAgeBoundaryMs", () => {
  const base = Date.UTC(2026, 5, 15, 12, 0, 0);

  it("returns the exact next unit boundary across all ranges", () => {
    const cases = [
      { label: "future timestamp", now: base - 3_500, want: base + SECOND_MS },
      { label: "sub-minute", now: base + 12_400, want: base + 13 * SECOND_MS },
      { label: "59s -> 1m", now: base + 59_000, want: base + MINUTE_MS },
      {
        label: "minute range",
        now: base + 5 * MINUTE_MS + 20_000,
        want: base + 6 * MINUTE_MS,
      },
      {
        label: "59m -> 1h",
        now: base + 59 * MINUTE_MS + 5_000,
        want: base + HOUR_MS,
      },
      {
        label: "hour range",
        now: base + 3 * HOUR_MS + 10 * MINUTE_MS,
        want: base + 4 * HOUR_MS,
      },
      {
        label: "23h -> 1d",
        now: base + 23 * HOUR_MS + 30 * MINUTE_MS,
        want: base + DAY_MS,
      },
      {
        label: "day range",
        now: base + 4 * DAY_MS + 6 * HOUR_MS,
        want: base + 5 * DAY_MS,
      },
    ];

    for (const tc of cases) {
      const next = nextAgeBoundaryMs(base, tc.now);
      expect(next, tc.label).toBe(tc.want);
      expect(formatAge(base, next), tc.label).not.toBe(formatAge(base, tc.now));
    }
  });

  it("returns null for non-finite inputs", () => {
    expect(nextAgeBoundaryMs(NaN, base)).toBeNull();
    expect(nextAgeBoundaryMs(base, Infinity)).toBeNull();
  });
});

describe("earliestAgeBoundaryMs", () => {
  const base = Date.UTC(2026, 5, 15, 12, 0, 0);

  it("picks the earliest boundary from mixed timestamps and ignores non-finite values", () => {
    const oldTs = base - 2 * DAY_MS;
    const midTs = base - 5 * MINUTE_MS;
    const youngTs = base - 10 * SECOND_MS;
    expect(
      earliestAgeBoundaryMs([oldTs, NaN, midTs, youngTs, Infinity], base),
    ).toBe(youngTs + 11 * SECOND_MS);
  });

  it("returns null for empty or invalid arrays", () => {
    expect(earliestAgeBoundaryMs([], base)).toBeNull();
    expect(earliestAgeBoundaryMs([NaN, null], base)).toBeNull();
    expect(earliestAgeBoundaryMs(null, base)).toBeNull();
    expect(earliestAgeBoundaryMs([base], NaN)).toBeNull();
  });
});

describe("formatCreatedTooltip", () => {
  it("formats a valid timestamp with Created prefix", () => {
    const ts = Date.UTC(2026, 5, 15, 12, 0, 0);
    expect(formatCreatedTooltip(ts)).toMatch(/^Created /);
  });

  it("falls back to ISO string if toLocaleString throws", () => {
    const ts = Date.UTC(2026, 5, 15, 12, 0, 0);
    const spy = vi
      .spyOn(Date.prototype, "toLocaleString")
      .mockImplementation(() => {
        throw new Error("locale failure");
      });
    try {
      expect(formatCreatedTooltip(ts)).toBe("Created 2026-06-15T12:00:00.000Z");
    } finally {
      spy.mockRestore();
    }
  });

  it("returns empty string for invalid or out-of-range input", () => {
    expect(formatCreatedTooltip(NaN)).toBe("");
    expect(formatCreatedTooltip(1e16)).toBe("");
    expect(formatCreatedTooltip("2026-06-15T12:00:00Z")).toBe("");
    expect(formatCreatedTooltip(null)).toBe("");
  });
});

import { describe, expect, it } from "vitest";
import {
  buildWibDatePromptContext,
  formatMonthLabel,
  formatWibShortDate,
  getWibDateParts,
  getWibMonthDateRange,
  getWibWeekStartIsoDate,
  parseFlexibleDateInput,
  parseIsoDateToUtcDate,
  shiftWibIsoDate,
} from "@/domain/time/wib";

describe("WIB (Asia/Jakarta) Time Utilities", () => {
  it("handles UTC to WIB midnight boundary accurately", () => {
    // 2026-10-28T18:30:00Z is 2026-10-29 01:30 WIB
    const parts = getWibDateParts(new Date("2026-10-28T18:30:00.000Z"));
    expect(parts.isoDate).toBe("2026-10-29");
    expect(parts.monthKey).toBe("2026-10");
    expect(parts.hour).toBe(1);
    expect(parts.minute).toBe(30);
  });

  it("formats short Indonesian dates as '29 Okt 2026'", () => {
    expect(formatWibShortDate("2026-10-29")).toBe("29 Okt 2026");
    expect(formatWibShortDate("2026-08-05")).toBe("5 Agu 2026");
    expect(formatMonthLabel("2026-10")).toBe("Oktober 2026");
  });

  it("builds explicit WIB prompt context for AI relative-date resolution", () => {
    const context = buildWibDatePromptContext(
      new Date("2026-10-29T05:40:00.000Z"), // 12:40 WIB (Thursday/Kamis)
    );
    expect(context).toContain("Kamis, 29 Okt 2026 (2026-10-29), pukul 12:40 WIB");
  });

  it("computes UTC dates, week start (Monday), month ranges, and rejects invalid dates", () => {
    expect(parseIsoDateToUtcDate("2026-11-01").toISOString()).toBe(
      "2026-11-01T00:00:00.000Z",
    );
    expect(() => parseIsoDateToUtcDate("2026-02-30")).toThrow();

    expect(shiftWibIsoDate("2026-11-01", -1)).toBe("2026-10-31");
    // 2026-11-08 is Sunday -> week started Monday 2026-11-02
    expect(getWibWeekStartIsoDate("2026-11-08")).toBe("2026-11-02");
    expect(getWibMonthDateRange("2026-02")).toEqual({
      startIso: "2026-02-01",
      endIso: "2026-02-28",
    });

    expect(parseFlexibleDateInput("2026-10-28")).toBe("2026-10-28");
    expect(parseFlexibleDateInput("28/10/2026")).toBe("2026-10-28");
    expect(parseFlexibleDateInput("5-8-2026")).toBe("2026-08-05");
    expect(parseFlexibleDateInput("31/02/2026")).toBeNull();
  });
});

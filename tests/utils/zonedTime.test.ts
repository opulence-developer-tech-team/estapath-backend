import { describe, expect, it } from "vitest";
import { zonedTime } from "../../src/utils/zonedTime";

// P3-UI dashboard: "this month", "this week" and "today" in the
// organisation's time zone.
describe("zoned calendar boundaries", () => {
  // Wednesday 3 December 2026, 23:30 UTC = Thursday 00:30 in Lagos (UTC+1).
  const lateWednesdayUtc = new Date("2026-12-03T23:30:00Z");

  it("finds today, this week (Monday) and this month in Lagos", () => {
    expect(zonedTime.startOfDay(lateWednesdayUtc, "Africa/Lagos").toISOString()).toBe("2026-12-03T23:00:00.000Z");
    expect(zonedTime.startOfWeek(lateWednesdayUtc, "Africa/Lagos").toISOString()).toBe("2026-11-29T23:00:00.000Z");
    expect(zonedTime.startOfMonth(lateWednesdayUtc, "Africa/Lagos").toISOString()).toBe("2026-11-30T23:00:00.000Z");
    expect(zonedTime.addDays(new Date("2026-11-29T23:00:00Z"), 7, "Africa/Lagos").toISOString()).toBe("2026-12-06T23:00:00.000Z");
  });

  it("uses the zone's own date, not the server's", () => {
    expect(zonedTime.startOfDay(lateWednesdayUtc, "UTC").toISOString()).toBe("2026-12-03T00:00:00.000Z");
    expect(zonedTime.startOfDay(lateWednesdayUtc, "America/New_York").toISOString()).toBe("2026-12-03T05:00:00.000Z");
  });

  it("handles a daylight-saving change (London, 29 March 2026)", () => {
    const sundayNoon = new Date("2026-03-29T12:00:00Z");
    expect(zonedTime.startOfDay(sundayNoon, "Europe/London").toISOString()).toBe("2026-03-29T00:00:00.000Z");
    expect(zonedTime.addDays(new Date("2026-03-29T00:00:00Z"), 1, "Europe/London").toISOString()).toBe("2026-03-29T23:00:00.000Z");
    expect(zonedTime.startOfWeek(new Date("2026-04-01T10:00:00Z"), "Europe/London").toISOString()).toBe("2026-03-29T23:00:00.000Z");
  });
});

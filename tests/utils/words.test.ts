import { describe, expect, it } from "vitest";
import { words } from "../../src/utils/words";

// Seen on the list on 26 Dec 2026: "Follow-up was due 2 Jan (2550 days ago)"
// for 2 January 2020, which reads as this January.
describe("a day that could be taken for another year's", () => {
  it.each([
    ["2020-01-02", "2 Jan 2020"],
    ["2025-11-20", "20 Nov 2025"],
    ["2026-01-02", "2 Jan"],
    ["2026-12-20", "20 Dec"],
    ["2027-01-02", "2 Jan"],
    ["2027-09-01", "1 Sep 2027"],
  ])("%s read on 26 December 2026: %s", (date, text) => expect(words.dayNear(date, "2026-12-26")).toBe(text));

  it("leaves the year out just after New Year", () => {
    expect(words.dayNear("2026-12-20", "2027-01-11")).toBe("20 Dec");
  });
});

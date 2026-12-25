import { describe, expect, it } from "vitest";
import { maskSensitive } from "../../src/receipt/privacy";

// Final fix 1.1: masking reads digit groups in one pass. The old check for
// "only money or dates" tried every way of splitting a run of three-digit
// groups, so its time doubled with each group: "100 100 … 1" with 40 groups
// (169 characters) took 5.1 s and held the API's only thread. Each case
// here must finish within the time stated, on this machine under the full
// test run's load (a straight pass takes a few milliseconds).

const timed = (text: string) => {
  const start = performance.now();
  const result = maskSensitive(text);
  return { ms: performance.now() - start, result };
};

const groups = (count: number, group: string, last = "") => `${`${group} `.repeat(count - 1)}${group}${last}`;

describe("masking long hostile text takes one pass (final fix 1.1)", () => {
  it("the owner's case, 40 groups of 100 then 1, within 50 ms", () => {
    const { ms } = timed(`${"100 ".repeat(40)}1`);
    expect(ms, `took ${ms.toFixed(0)} ms`).toBeLessThan(50);
  });

  it.each([
    ["100 … 1", `${"100 ".repeat(4_999)}1`],
    ["100 … 100", groups(5_000, "100")],
    ["1 1 1", groups(5_000, "1")],
    ["1-1-1", `${"1-".repeat(4_999)}1`],
    ["12345 12345", groups(5_000, "12345")],
    ["1 000 000 sums", groups(1_667, "1 000 000")],
    ["2026-12-03 dates", groups(1_667, "2026-12-03")],
    ["03-12-26 dates", groups(1_667, "03-12-26")],
    ["0123 456 789 accounts", groups(1_667, "0123 456 789")],
    ["100 … then a letter", `${"100 ".repeat(4_999)}1a`],
    ["100 - 100 with dashes and spaces", `${"100 - ".repeat(4_999)}1`],
  ])("5,000 groups in one message (%s) within 500 ms", (_name, text) => {
    const { ms } = timed(text);
    expect(ms, `took ${ms.toFixed(0)} ms`).toBeLessThan(500);
  });

  it("5 MB of such lines within 5 s", () => {
    const line = `${"100 ".repeat(40)}1\n`;
    const text = line.repeat(Math.floor((5 * 1024 * 1024) / line.length));
    const { ms, result } = timed(text);
    expect(ms, `took ${ms.toFixed(0)} ms`).toBeLessThan(5_000);
    expect(result.text.length).toBeGreaterThan(5_000_000);
  });

  it("a text holding more money runs than there are private-use marks keeps every one", () => {
    // The old code set each money run aside under its own mark from
    // U+E000; past 6,400 runs the marks ran out.
    const text = Array.from({ length: 7_000 }, (_, i) => `${1 + (i % 9)} 000 000`).join(", ");
    expect(maskSensitive(text)).toEqual({ text, removed: 0 });
  });

  it("a private-use character a person typed stays as it is", () => {
    expect(maskSensitive("\uE000 price 1 500 000 \uE001")).toEqual({ text: "\uE000 price 1 500 000 \uE001", removed: 0 });
  });
});

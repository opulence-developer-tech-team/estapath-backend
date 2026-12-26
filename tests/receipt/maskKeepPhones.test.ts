import { describe, expect, it } from "vitest";
import { maskSensitive } from "../../src/receipt/privacy";

// Decision 2.1 (final fixes): in an outcome's saved words, account, card,
// BVN and NIN numbers go and phone numbers stay. Chats and receipts keep
// their own rule: there an unspaced mobile is removed too.
const saved = (text: string) => maskSensitive(text, { keepPhones: true }).text;

describe("words saved with an inspection's outcome", () => {
  it.each([
    "call 08035550101",
    "call 0803 555 0101",
    "call 0803-555-0101",
    "call +2348035550101",
    "call +234 8035550101",
    "call +234 803 555 0101",
    "call 2348035550101",
    "call +14155552671",
    "call 08035550101 15 March",
    "call 08035550101, 09012345678 or 07011112222",
  ])("keeps %j", (text) => {
    expect(saved(text)).toBe(text);
  });

  // Every last digit, so the numbers that pass a card's check are here too.
  it("keeps a mobile whatever its last digits, in every way it is written", () => {
    for (let n = 0; n < 200; n++) {
      const rest = `80355${String(n).padStart(5, "0")}`;
      for (const text of [`0${rest}`, `+234${rest}`, `+234 ${rest}`, `234${rest}`, `0${rest} 12`]) expect(saved(text)).toBe(text);
    }
  });

  it.each([
    ["acct 0123456789", "acct [number removed]"],
    ["acct 0123 456 789", "acct [number removed]"],
    ["BVN 22212345678", "BVN [number removed]"],
    ["NIN 12345678901", "NIN [number removed]"],
    ["card 4111111111111111", "card [number removed]"],
    ["card 4111 1111 1111 1111", "card [number removed]"],
    ["+4111111111111111", "+[number removed]"],
    ["08035550101 0123456789", "08035550101 [number removed]"],
    ["0123****89", "[number removed]"],
  ])("removes %j", (text, expected) => {
    expect(saved(text)).toBe(expected);
  });

  it("chats and receipts are unchanged: an unspaced mobile is still removed", () => {
    expect(maskSensitive("call 08035550101").text).toBe("call [number removed]");
  });
});

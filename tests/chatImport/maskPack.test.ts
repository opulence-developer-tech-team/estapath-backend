import { describe, expect, it } from "vitest";
import { maskBody, maskForPrompt, maskNoteForPrompt, readLabel } from "../../src/chatImport/mask";
import { lineFor, packChat, IPackMessage } from "../../src/chatImport/pack";
import { phrases } from "../../src/chatImport/phrases";
import { messageKeys } from "../../src/chatImport/key";
import { buildPrompt, escapeUntrusted, MAX_UNTRUSTED_CHARS, untrustedLength } from "../../src/llm/promptBuilder";
import { AiTask, PromptSource } from "../../src/llm/enum";
import { ChatMarker } from "../../src/chatImport/enum";
import { CHAT_LIMITS } from "../../src/chatImport/constants";

// 13 §4.7 masking, §5 the packer, §6.6 the phrases (correction 2.5), §4.4 keys.

describe("masking (13 §4.7, correction 2.7)", () => {
  it("bank, card, BVN and NIN numbers never stay in a stored body", () => {
    const stored = maskBody("acct 0123456789, BVN 22212345678, card 4111 1111 1111 1111, my line 08035550100");
    expect(stored).not.toMatch(/0123456789|22212345678|4111|08035550100/);
    expect(stored.match(/\[number removed\]/g)).toHaveLength(4);
  });

  it("an account or BVN written in groups never stays in a stored body or a note's prompt (fault 1.6)", () => {
    const stored = maskBody("acct 0123 456 789 or 0123-456-789, bvn 222 1234 5678; price 5 000 000 000, ₦15,000,000 on 03-12-2026");
    expect(stored).toBe("acct [number removed] or [number removed], bvn [number removed]; price 5 000 000 000, ₦15,000,000 on 03-12-2026");
    expect(maskNoteForPrompt("pays from acct 0123 456 789, bvn 222-1234-5678", "NG")).toBe("pays from acct [number removed], bvn [number removed]");
  });

  it("an international or spaced phone number is kept when stored, and becomes [phone] in a prompt", () => {
    const stored = maskBody("call +234 803 555 0101 or 0803 555 0100");
    expect(stored).toBe("call +234 803 555 0101 or 0803 555 0100");
    expect(maskForPrompt(stored, "NG")).toBe("call [phone] or [phone]");
  });

  it("emails become [email] in a prompt", () => {
    expect(maskForPrompt("mail dayo@example.com please", "NG")).toBe("mail [email] please");
  });

  it("an inspection note reaches a prompt with no account, BVN, card, phone or email", () => {
    const prompt = maskNoteForPrompt("liked plot 12. from his account 0123456789, BVN 22212345678, call +234 803 555 0101 or mail dayo@example.com", "NG");
    expect(prompt).not.toMatch(/0123456789|22212345678|803|dayo@/);
    expect(prompt).toContain("liked plot 12.");
  });

  it("a sender label that is a number: matched in E.164, stored with its last four digits", () => {
    expect(readLabel("+1 (713) 555-0142", "NG")).toEqual({ e164: "+17135550142", stored: "+1 ••• ••• 0142" });
    expect(readLabel("0803 555 0100", "NG")).toEqual({ e164: "+2348035550100", stored: "••• ••• 0100" });
    expect(readLabel("Ada Obi", "NG")).toEqual({ e164: null, stored: "Ada Obi" });
  });
});

const message = (i: number, text: string, role = i % 2 ? "Team 1" : "Buyer"): IPackMessage => ({ ref: `m${i}`, role, at: "2026-12-03 09:14", text });

describe("the packer (13 §5): nothing is ever cut without saying so", () => {
  it("no block is over 3,800 characters, measured as the cap measures", () => {
    const messages = Array.from({ length: 900 }, (_, i) => message(i + 1, `message ${i + 1} ${"word ".repeat(i % 40)}`));
    const packed = packChat(messages);
    for (const block of packed.blocks) expect(untrustedLength(block)).toBeLessThanOrEqual(CHAT_LIMITS.blockChars);
    expect(packed.blocks.join("\n").length).toBeLessThanOrEqual(CHAT_LIMITS.readChars);
  });

  it("reads the most recent messages up to 60,000 characters, cut between messages", () => {
    const messages = Array.from({ length: 2000 }, (_, i) => message(i + 1, "x".repeat(80)));
    const packed = packChat(messages);
    expect(packed.of).toBe(2000);
    expect(packed.read).toBeLessThan(2000);
    expect(packed.refs[packed.refs.length - 1]).toBe("m2000");
    // Every line read is whole.
    const lines = packed.blocks.join("\n").split("\n");
    expect(lines).toHaveLength(packed.read);
    expect(lines.every((line) => line.endsWith("x".repeat(80)))).toBe(true);
  });

  it("a message longer than a block is split with [continues], and no text is lost", () => {
    const long = message(1, `${"a".repeat(3000)}${"b".repeat(1096)}`);
    const packed = packChat([long]);
    expect(packed.blocks.length).toBeGreaterThan(1);
    expect(packed.blocks[0]).toMatch(/\[continues\]$/);
    expect(packed.blocks.join("").replace(/ \[continues\]/g, "")).toBe(lineFor(long));
  });

  it("markers are words, and newlines inside a message stay on its line", () => {
    expect(lineFor({ ref: "m3", role: "Buyer", at: "2026-12-03 09:14", text: "", marker: ChatMarker.Media })).toBe("m3 | Buyer | 2026-12-03 09:14 | [a photo or file]");
    expect(lineFor(message(4, "one\ntwo"))).toBe("m4 | Buyer | 2026-12-03 09:14 | one / two");
  });

  it("hidden characters can't push a block over the cap", () => {
    const hidden = "\u200B".repeat(5000);
    const packed = packChat([message(1, `${hidden}${"y".repeat(3700)}`), message(2, "z".repeat(3700))]);
    for (const block of packed.blocks) expect(escapeUntrusted(block).replace(/&amp;|&lt;|&gt;/g, "_").length).toBe(untrustedLength(block));
  });

  it("buildPrompt in strict mode refuses a block over the cap instead of cutting it", () => {
    const block = { source: PromptSource.ImportedText, ref: "b1", text: "x".repeat(MAX_UNTRUSTED_CHARS + 1) };
    expect(() => buildPrompt(AiTask.ImportReadRows, [], [block], { strict: true })).toThrow(/over the prompt's cap/);
    // Without strict, existing tasks keep today's behaviour.
    expect(() => buildPrompt(AiTask.ImportReadRows, [], [block])).not.toThrow();
  });
});

describe("stop and payment phrases, by market (13 §6.6, correction 2.5)", () => {
  // Fault 1.4: an entry may end in a condition (<end>, <unless-when>); the sentence is the words without it.
  it.each(phrases.lists("NG").stop)("NG stop: %s", (phrase) => {
    expect(phrases.asksToStop(`Hello. ${phrase.replace(/ <[a-z-]+>$/, "").toUpperCase()} please`, "NG")).toBe(true);
  });

  it("the owner's added phrases are in the list", () => {
    const stop = phrases.lists("NG").stop;
    for (const phrase of ["stop disturbing me", "leave me alone", "don't call me again", "stop texting me", "no call me again", "abeg stop"]) expect(stop).toContain(phrase);
  });

  it("Pidgin phrases are Nigeria's, not every market's", () => {
    expect(phrases.asksToStop("abeg stop", "NG")).toBe(true);
    expect(phrases.asksToStop("abeg stop", "GH")).toBe(false);
    expect(phrases.asksToStop("leave me alone", "GH")).toBe(true);
  });

  it("curly apostrophes and extra spaces still match; parts of words don't", () => {
    expect(phrases.asksToStop("Don’t  call me again", "NG")).toBe(true);
    expect(phrases.asksToStop("remove meat from the list", "NG")).toBe(false);
    expect(phrases.asksToStop("nonstop calling all day", "NG")).toBe(false);
  });

  it("payment claims", () => {
    expect(phrases.claimsPayment("I have paid 5 million to your account", "NG")).toBe(true);
    expect(phrases.claimsPayment("I don send am", "NG")).toBe(true);
    expect(phrases.claimsPayment("when should I pay?", "NG")).toBe(false);
  });
});

describe("more ways of saying stop and paid, with or without the apostrophe (fault 1.4)", () => {
  // Each phrase as written with the apostrophe, and without it.
  const both = (phrase: string) => [phrase, phrase.replace(/'/g, "")];
  const STOP = [
    "stop contacting",
    "stop sending me",
    "stop msging",
    "don't message me",
    "do not message me",
    "don't call me",
    "do not call me",
    "don't text me",
    "do not text me",
    "take me off your list",
    "don't contact",
    "don't call me again",
  ];
  const PAID = [
    "i've paid",
    "i have made payment",
    "i have made the payment",
    "i have made the transfer",
    "just paid",
    "i have sent",
    "i have deposited",
    "payment has been made",
    "money sent",
    "i've transferred",
  ];

  it.each(STOP.flatMap(both))("stop: %s", (phrase) => {
    expect(phrases.asksToStop(`Please ${phrase}.`, "NG")).toBe(true);
    expect(phrases.asksToStop(phrase.toUpperCase(), "GH")).toBe(true);
    expect(phrases.asksToStop(phrase.replace(/'/g, "’"), "NG")).toBe(true);
  });

  it.each(PAID.flatMap(both))("paid: %s", (phrase) => {
    expect(phrases.claimsPayment(`Good morning. ${phrase}.`, "NG")).toBe(true);
    expect(phrases.claimsPayment(phrase.toUpperCase(), "GH")).toBe(true);
  });

  it("the phrases are in the one file's lists", () => {
    const lists = phrases.lists("NG");
    for (const phrase of STOP) expect(lists.stop.some((entry) => entry.startsWith(phrase))).toBe(true);
    for (const phrase of PAID) expect(lists.paid.some((entry) => entry.startsWith(phrase))).toBe(true);
  });

  it("a stop or call you mean at a time, or a form you sent, is not a match", () => {
    for (const text of [
      "don't call me before 5pm",
      "Dont call me now, I'm in a meeting",
      "do not call me on Sunday please",
      "don't text me after 9, call instead",
      "I have sent the form",
      "Ive sent the documents you asked for",
      "I have sent my brother to see the site",
      "nonstop contacting is fine",
      "the money sentence was cut",
    ]) {
      expect(phrases.asksToStop(text, "NG"), text).toBe(false);
      expect(phrases.claimsPayment(text, "NG"), text).toBe(false);
    }
  });

  it("the same words meant as stop or paid still match", () => {
    expect(phrases.asksToStop("Don't call me again o", "NG")).toBe(true);
    expect(phrases.asksToStop("dont call me anymore", "NG")).toBe(true);
    expect(phrases.asksToStop("Please don't text me. Thanks", "NG")).toBe(true);
    expect(phrases.claimsPayment("I have sent the money", "NG")).toBe(true);
    expect(phrases.claimsPayment("I have sent 2m to the account", "NG")).toBe(true);
    expect(phrases.claimsPayment("I have sent ₦500,000", "NG")).toBe(true);
    expect(phrases.claimsPayment("ive paid the balance", "NG")).toBe(true);
  });
});

describe("don't call, message or text me is a stop request unless a time or a condition follows (final fix 1.3)", () => {
  const both = (text: string) => [text, text.replace(/'/g, "")];
  it.each(
    [
      "Don't message me, I'm not interested",
      "Dont call me 🙏",
      "don't text me or call me",
      "do not message me on this number",
      "Don't call me I am not interested",
      "Do not call me again, please",
      "don't message me on WhatsApp, use email",
      "don't call me again before 5pm",
      "don't call me anymore after this",
      "don't call me",
      "do not text me!!",
      "don't call me back",
      "don't msg me",
      "don't call me, before you ask I'm not buying",
    ].flatMap(both)
  )("stop: %s", (text) => {
    expect(phrases.asksToStop(text, "NG")).toBe(true);
    expect(phrases.asksToStop(text, "GH")).toBe(true);
  });

  it.each(
    [
      "don't call me before 5pm",
      "don't call me now I'm driving",
      "don't call me right now",
      "don't text me until tomorrow",
      "don't call me till evening",
      "do not call me after 6",
      "don't call me today",
      "don't call me tonight",
      "don't call me tomorrow, call Friday",
      "don't call me this morning",
      "don't call me this afternoon",
      "don't call me this evening",
      "don't call me while I'm at work",
      "don't call me when I'm at work",
      "don't call me if it's about the old plot",
      "don't call me unless the price changes",
      "don't call me at 3pm",
      "don't call me at 10:30",
      "don't call me by 9",
      "do not call me on Monday",
      "don't message me on sundays",
      "don't call me on weekends",
      "don't call me during work hours",
    ].flatMap(both)
  )("not a stop: %s", (text) => {
    expect(phrases.asksToStop(text, "NG")).toBe(false);
  });
});

describe("never call me, don't want you to call me, and a message that is only stop (Phase 6, item 1C.1)", () => {
  const VERBS = ["call", "message", "msg", "text", "contact"];
  const both = (text: string) => [text, text.replace(/'/g, "")];
  it.each(
    [
      ...VERBS.flatMap((verb) => [`never ${verb} me again`, `Never ${verb} me`, `never ever ${verb} me`, `I don't want you to ${verb} me`, `I do not want you to ${verb} me, thanks`]),
      "Please never call me again",
      "I don't want you to call me again before 5pm",
      "STOP",
      "stop",
      "Stop.",
      "Stop!!!",
      "stop 🙏",
      "🛑 STOP 🛑",
      "  stop  ",
      "\u200Estop",
    ].flatMap(both)
  )("stop: %s", (text) => {
    expect(phrases.asksToStop(text, "NG")).toBe(true);
    expect(phrases.asksToStop(text, "GH")).toBe(true);
  });

  it.each(
    [
      ...VERBS.map((verb) => `I don't want you to ${verb} me before 5pm`),
      "I do not want you to call me on Sunday",
      "I don't want you to call me when I'm at work",
      "I don't want you to call my brother",
      "the bus stop",
      "stop at the bus stop",
      "Is the plot near the bus stop?",
      "nonstop",
      "stop by on Saturday",
      "I never got the message",
      "you never called me",
      "Nobody texted",
    ].flatMap(both)
  )("not a stop: %s", (text) => {
    expect(phrases.asksToStop(text, "NG")).toBe(false);
  });
});

describe("\"never\" said of what we failed to do, and short stop messages (Phase 6, items 2.1 and 2.2)", () => {
  it.each([
    "never call me again",
    "never call me",
    "please never call me",
    "you should never call me again",
    "you must never call me",
    "You people should never message me",
    "Thank you. Never call me",
    "Thank you\nnever call me",
    "thank you never call me",
    "I am telling you never call me",
    "I am tired of your calls never text me",
    "not interested, never contact me",
    "I beg never call me again",
  ])("a stop: %s", (text) => {
    expect(phrases.asksToStop(text, "NG")).toBe(true);
  });

  it.each([
    "You never call me back",
    "you never ever call me",
    "u never text me since last week",
    "Una never call me",
    "una never message me since",
    "your people never contact me",
    "Your customer care team never call me",
    "why do you never message me?",
    "Why never call me since Monday?",
    "you guys never msg me",
    "They never call me",
    "nobody never call me",
    "The agent never text me",
    "You still never call me",
    "never call me since last week",
  ])("not a stop, a buyer asking for contact: %s", (text) => {
    expect(phrases.asksToStop(text, "NG")).toBe(false);
  });

  it.each(["please stop", "stop pls", "STOP PLS", "Please stop.", "stop now", "just stop", "Stop, thank you", "STOP STOP", "ok stop 🙏"])("a short stop, in every market: %s", (text) => {
    expect(phrases.asksToStop(text, "NG")).toBe(true);
    expect(phrases.asksToStop(text, "GH")).toBe(true);
  });

  it.each(["abeg stop", "stop o", "stop oo", "oga stop", "stop abeg o"])("a short stop in Nigeria: %s", (text) => {
    expect(phrases.asksToStop(text, "NG")).toBe(true);
  });

  it.each(["please where is the bus stop", "which stop", "don't stop", "stop at Ajah please", "please stop by on Saturday", "please", "pls now", "non stop"])("not a stop: %s", (text) => {
    expect(phrases.asksToStop(text, "NG")).toBe(false);
  });

  it("a long message with \"never\" or \"stop\" thousands of times is read quickly", () => {
    const started = performance.now();
    for (const word of ["you never call me ", "stop pls ", "your people ", "never ", "customer care "]) phrases.asksToStop(word.repeat(20_000), "NG");
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe("message keys (13 §4.4)", () => {
  const chat = [
    { localMinute: "2026-12-03T09:14", sender: "Ada Obi", text: "ok" },
    { localMinute: "2026-12-03T09:14", sender: "Ada Obi", text: "ok" },
    { localMinute: "2026-12-03T09:15", sender: "Bola", text: "hello  there" },
  ];

  it("two identical messages in the same minute are two messages", () => {
    const keys = messageKeys("b1", chat);
    expect(new Set(keys).size).toBe(3);
  });

  it("a longer export of the same chat gives the same keys for the same messages", () => {
    const longer = [...chat, { localMinute: "2026-12-04T10:00", sender: "Ada Obi", text: "new" }];
    expect(messageKeys("b1", longer).slice(0, 3)).toEqual(messageKeys("b1", chat));
  });

  it("spacing, case and invisible marks in the sender don't change a key; another buyer does", () => {
    expect(messageKeys("b1", [{ localMinute: "2026-12-03T09:15", sender: " \u202Abola\u202C ", text: "hello there" }])[0]).toBe(messageKeys("b1", chat)[2]);
    expect(messageKeys("b2", chat)[0]).not.toBe(messageKeys("b1", chat)[0]);
  });
});

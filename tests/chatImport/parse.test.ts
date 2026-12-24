import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { chatParser, IParsedChat, resolveStamp } from "../../src/chatImport/parse";
import { ChatFormat, ChatMarker } from "../../src/chatImport/enum";
import { DateOrder } from "../../src/importBatch/enum";
import { longChat } from "../fixtures/chats/long";

// 13 §4.1: reading an export is code, line by line, and nothing is dropped
// silently. Each sample's expected result was written by hand first
// (tests/fixtures/chats/*.expected.json).

const DIR = path.resolve(__dirname, "../fixtures/chats");
const LRM = "\u200E";
const NNBSP = "\u202F";

const samples = fs
  .readdirSync(DIR)
  .filter((name) => name.endsWith(".txt"))
  .map((name) => ({ name, text: fs.readFileSync(path.join(DIR, name), "utf8"), expected: JSON.parse(fs.readFileSync(path.join(DIR, name.replace(/\.txt$/, ".expected.json")), "utf8")) }));

// Every line is one thing: a message's first line, a later line of one, a
// system line, a blank, or unreadable.
const accountsForEveryLine = (chat: IParsedChat) => {
  const { lines, messages, continuations, system, blank, unreadable } = chat.counts;
  expect(messages + continuations + system + blank + unreadable).toBe(lines);
};

const one = (text: string) => chatParser.parse(text);

describe("the samples (13 §9.2, §9.3)", () => {
  it.each(samples.map((sample) => [sample.name, sample] as const))("%s", (_name, { text, expected }) => {
    const chat = one(text);
    const want = expected.parser;
    accountsForEveryLine(chat);
    expect(chat.counts.messages).toBe(want.messages);
    if (want.format) expect(chat.format).toBe(want.format);
    if (want.media !== undefined) expect(chat.counts.media).toBe(want.media);
    if (want.system !== undefined) expect(chat.counts.system).toBe(want.system);
    if (want.unreadable !== undefined) expect(chat.counts.unreadable).toBe(want.unreadable);
    if (want.continuations !== undefined) expect(chat.counts.continuations).toBe(want.continuations);
    if (want.fileDateOrder !== undefined) expect(chat.fileDateOrder).toBe(want.fileDateOrder);
    if (want.dateExample !== undefined) expect(chat.dateExample).toBe(want.dateExample);
    if (want.group !== undefined) expect(chat.group).toBe(want.group);
    if (want.senders) expect(Object.fromEntries(chat.senders.map((sender) => [sender.label, sender.count]))).toEqual(want.senders);
  });

  it("sample 2: 12-hour times with U+202F become 24-hour", () => {
    const chat = one(samples.find((sample) => sample.name.startsWith("02-"))!.text);
    const first = resolveStamp(chat.messages[0].stamp, DateOrder.DayFirst)!;
    expect(`${first.date} ${first.hour}:${String(first.minute).padStart(2, "0")}`).toBe("2026-12-15 14:05");
  });

  it("sample 5: names with accents and dots below are kept exactly (NFC)", () => {
    const chat = one(samples.find((sample) => sample.name.startsWith("05-"))!.text);
    expect(chat.senders.map((sender) => sender.label)).toContain("Adébáyọ̀ Ọlágúnjú".normalize("NFC"));
    expect(chat.messages[0].text).toContain("Ngozi Okonkwo and Aminu Bello");
  });

  it("sample 11: a buyer's 'I left' and 'Bola joined the call' are messages, not system lines", () => {
    const chat = one(samples.find((sample) => sample.name.startsWith("11-"))!.text);
    expect(chat.counts.system).toBe(0);
    expect(chat.messages[0].text).toBe("I left the office early today, sorry I missed your call");
  });

  it("sample 7: 2,400 messages over 14 months; the 3 broken lines counted with their numbers", () => {
    const long = longChat();
    const chat = one(long.text);
    accountsForEveryLine(chat);
    expect(chat.counts.messages).toBe(long.messages);
    expect(chat.counts.unreadable).toBe(3);
    expect(chat.unreadable.map((line) => line.line)).toEqual(long.brokenLines);
    expect(chat.fileDateOrder).toBe(DateOrder.DayFirst);
    expect(chat.messages.find((message) => message.line === long.stopLine)!.text).toContain("stop messaging me");
  });
});

describe("each kind of line (13 §4.1)", () => {
  it("iPhone, bracketed, 24 hours with seconds", () => {
    const chat = one("[24/12/2026, 14:05:33] Ada Obi: text");
    expect(chat.format).toBe(ChatFormat.Iphone);
    expect(chat.messages[0]).toMatchObject({ sender: "Ada Obi", text: "text", line: 1 });
    expect(resolveStamp(chat.messages[0].stamp, DateOrder.DayFirst)).toEqual({ date: "2026-12-24", hour: 14, minute: 5, second: 33 });
  });

  it("Android, dash, no seconds", () => {
    const chat = one("24/12/2026, 14:05 - Ada Obi: text");
    expect(chat.format).toBe(ChatFormat.Android);
    expect(resolveStamp(chat.messages[0].stamp, DateOrder.DayFirst)).toEqual({ date: "2026-12-24", hour: 14, minute: 5, second: 0 });
  });

  it.each([
    [`24/12/2026, 2:05${NNBSP}PM - Ada: x`, 14],
    ["24/12/2026, 2:05\u00A0pm - Ada: x", 14],
    ["24/12/2026, 2:05 p.m. - Ada: x", 14],
    ["24/12/2026, 12:05 AM - Ada: x", 0],
    ["24/12/2026, 12:05 PM - Ada: x", 12],
    ["[24/12/26, 9:05:00 AM] Ada: x", 9],
  ])("12-hour time %s", (line, hour) => {
    expect(resolveStamp(one(line).messages[0].stamp, DateOrder.DayFirst)!.hour).toBe(hour);
  });

  it("dots and dashes in dates, two-digit years", () => {
    expect(resolveStamp(one("24.12.26, 14:05 - Ada: x").messages[0].stamp, DateOrder.DayFirst)!.date).toBe("2026-12-24");
    expect(resolveStamp(one("24-12-2026, 14:05 - Ada: x").messages[0].stamp, DateOrder.DayFirst)!.date).toBe("2026-12-24");
  });

  it("date order: from the file; contradicting lines are unreadable; all ≤ 12 is left to the market and the person", () => {
    expect(one("[13/01/2026, 10:00:00] A: x\n[02/03/2026, 10:00:00] A: y").fileDateOrder).toBe(DateOrder.DayFirst);
    expect(one("[01/13/2026, 10:00:00] A: x\n[02/03/2026, 10:00:00] A: y").fileDateOrder).toBe(DateOrder.MonthFirst);
    const both = one("[13/01/2026, 10:00:00] A: x\n[14/01/2026, 10:00:00] A: y\n[01/15/2026, 10:00:00] A: z");
    expect(both.fileDateOrder).toBe(DateOrder.DayFirst);
    expect(both.counts.messages).toBe(2);
    expect(both.unreadable.map((line) => line.line)).toEqual([3]);
    const unsure = one("[03/04/2026, 10:00:00] A: x");
    expect(unsure.fileDateOrder).toBeNull();
    expect(unsure.dateExample).toBe("03/04/2026");
  });

  it("invisible marks are removed; a U+200E line keeps its message", () => {
    const chat = one(`${LRM}[24/12/2026, 14:05:33] \u202AAda Obi\u202C: ${LRM}hello`);
    expect(chat.messages[0]).toMatchObject({ sender: "Ada Obi", text: "hello" });
  });

  it("messages over several lines, with a blank line inside", () => {
    const chat = one("[24/12/2026, 14:05:33] Ada: first\nsecond\n\nfourth\n[24/12/2026, 14:06:00] Bola: next");
    expect(chat.messages[0].text).toBe("first\nsecond\n\nfourth");
    expect(chat.counts.continuations).toBe(3);
    accountsForEveryLine(chat);
  });

  it("emoji are kept as they are", () => {
    expect(one("[24/12/2026, 14:05:33] Ada: 👨‍👩‍👧 🙏🏾 ok").messages[0].text).toBe("👨‍👩‍👧 🙏🏾 ok");
  });

  it.each([
    ["24/12/2026, 14:05 - Ada: <Media omitted>", ChatMarker.Media],
    [`${LRM}[24/12/2026, 14:05:33] Ada: ${LRM}image omitted`, ChatMarker.Media],
    [`${LRM}[24/12/2026, 14:05:33] Ada: ${LRM}document omitted`, ChatMarker.Media],
    [`${LRM}[24/12/2026, 14:05:33] Ada: ${LRM}Contact card omitted`, ChatMarker.Media],
    ["[24/12/2026, 14:05:33] Ada: <attached: 00000012-PHOTO-2026-12-24-14-05-33.jpg>", ChatMarker.Media],
    ["24/12/2026, 14:05 - Ada: This message was deleted", ChatMarker.Deleted],
    [`[24/12/2026, 14:05:33] Ada: ${LRM}You deleted this message.`, ChatMarker.Deleted],
    ["24/12/2026, 14:05 - Ada: Missed voice call", ChatMarker.MissedCall],
    [`[24/12/2026, 14:05:33] Ada: ${LRM}Missed video call, Tap to call back`, ChatMarker.MissedCall],
  ])("marker: %s", (line, marker) => {
    const chat = one(line);
    expect(chat.messages[0].marker).toBe(marker);
    expect(chat.messages[0].text).toBe("");
  });

  it("'image omitted' typed without U+200E is a real message", () => {
    expect(one("[24/12/2026, 14:05:33] Ada: image omitted").messages[0].marker).toBeUndefined();
  });

  it("Android media with a file name, with and without a caption under it (correction 2.8)", () => {
    const captioned = one("24/12/2026, 14:05 - Ada: IMG-20261224-WA0003.jpg (file attached)\nThis is the gate\n24/12/2026, 14:06 - Bola: nice");
    expect(captioned.messages[0]).toMatchObject({ marker: ChatMarker.Media, text: "This is the gate" });
    accountsForEveryLine(captioned);
    const bare = one("24/12/2026, 14:05 - Ada: DOC-20261224-WA0004.pdf (file attached)\n24/12/2026, 14:06 - Bola: thanks");
    expect(bare.messages[0]).toMatchObject({ marker: ChatMarker.Media, text: "" });
    expect(bare.messages).toHaveLength(2);
  });

  it("an edited message keeps its text, marked edited", () => {
    const chat = one("[24/12/2026, 14:05:33] Ada: see you at 3 <This message was edited>");
    expect(chat.messages[0]).toMatchObject({ text: "see you at 3", edited: true });
  });

  it("system lines: Android without a sender, iPhone with U+200E and a whole template", () => {
    const android = one("24/12/2026, 14:00 - Messages and calls are end-to-end encrypted.\n24/12/2026, 14:01 - Ada added Bola\n24/12/2026, 14:02 - Ada: hi");
    expect(android.counts.system).toBe(2);
    expect(android.group).toBe(true);
    const subject = one('24/12/2026, 14:00 - Ada changed the subject from "Plots" to "Plots: phase 2"\n24/12/2026, 14:02 - Ada: hi');
    expect(subject.counts.system).toBe(1);
    expect(subject.senders.map((sender) => sender.label)).toEqual(["Ada"]);
    const iphone = one(`[24/12/2026, 14:00:00] Estate group: ${LRM}Ada added Bola\n[24/12/2026, 14:01:00] Ada: hi`);
    expect(iphone.counts.system).toBe(1);
  });

  it.each(["I left", "Bola joined the call", "Ada added Bola", "I deleted the old plan", "the gate photo omitted", "Ada created group plans"])(
    "a real message '%s' is never a system line (no U+200E)",
    (text) => {
      const chat = one(`[24/12/2026, 14:05:33] Kunle: ${text}`);
      expect(chat.counts.system).toBe(0);
      expect(chat.messages[0].text).toBe(text);
    }
  );

  it("lines before the first message, and lines that start like a header but aren't one, are unreadable", () => {
    const chat = one("some text before\n[24/12/2026, 14:05:33] Ada: hi\n[24/12/2026, 14:0] Ada: broken\n[24/12/2026 14:06:00 Ada: no bracket\n[24/12/2026, 14:07:00] Ada: fine");
    expect(chat.unreadable.map((line) => line.line)).toEqual([1, 3, 4]);
    expect(chat.counts.messages).toBe(2);
    accountsForEveryLine(chat);
  });

  it("a date that doesn't exist either way round is unreadable", () => {
    const chat = one("[31/02/2026, 10:00:00] Ada: x\n[13/02/2026, 10:00:00] Ada: y");
    expect(chat.unreadable.map((line) => line.line)).toEqual([1]);
  });

  it("looks like a chat only with a message line among the first 50 non-empty lines", () => {
    expect(chatParser.looksLikeChat("hello\n[24/12/2026, 14:05:33] Ada: hi")).toBe(true);
    expect(chatParser.looksLikeChat("name,phone\nAda,0803")).toBe(false);
    expect(chatParser.looksLikeChat(`${"line\n".repeat(50)}[24/12/2026, 14:05:33] Ada: hi`)).toBe(false);
    expect(chatParser.looksLikeChat("24/12/2026, 14:00 - Messages and calls are end-to-end encrypted.")).toBe(false);
  });
});

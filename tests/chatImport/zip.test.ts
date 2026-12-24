import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import { chatText, decodeText } from "../../src/chatImport/zip";
import { CHAT_LIMITS } from "../../src/chatImport/constants";
import { AppError } from "../../src/utils/error";
import { makeZip } from "../helpers/zip";

// 13 §3.3, §3.5 and correction 2.8: a zip is read from its own directory
// first, only `.txt` entries are unpacked and never past the limit (all of
// them together), and a text file beside the chat doesn't stop it.


const CHAT = "[24/12/2026, 14:05:33] Ada Obi: Good morning\n[24/12/2026, 14:06:00] Bola: Hello\n";
const status = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return { status: (error as AppError).status, message: (error as AppError).message };
  }
  return null;
};

describe("a plain text export", () => {
  it("reads UTF-8, with and without a BOM, and UTF-16 with its BOM", () => {
    expect(chatText(Buffer.from(CHAT)).text).toBe(CHAT);
    expect(chatText(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(CHAT)])).text).toBe(CHAT);
    expect(chatText(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(CHAT, "utf16le")])).text).toBe(CHAT);
  });

  it("refuses by the bytes, whatever the name: invalid UTF-8, a NUL, a PNG, or text that isn't a chat", () => {
    expect(status(() => decodeText(Buffer.from([0x41, 0xff, 0x42])))?.status).toBe(415);
    expect(status(() => chatText(Buffer.from("[24/12/2026, 14:05:33] A: x\u0000")))?.status).toBe(415);
    expect(status(() => chatText(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])))?.status).toBe(415);
    expect(status(() => chatText(Buffer.from("name,phone\nAda,0803 555 0100\n")))?.message).toMatch(/doesn't look like a WhatsApp chat/);
  });

  it("refuses text over 5 MB and uploads over 20 MB", () => {
    expect(status(() => chatText(Buffer.alloc(CHAT_LIMITS.textBytes + 1, 0x61)))?.status).toBe(413);
    expect(status(() => chatText(Buffer.alloc(CHAT_LIMITS.uploadBytes + 1, 0x61)))?.status).toBe(413);
  });
});

describe("a .zip export (13 §3.3)", () => {
  it("reads the one chat and leaves media out, counted", () => {
    const zip = makeZip([
      { name: "WhatsApp Chat - Ada Obi.txt", data: Buffer.from(CHAT) },
      { name: "00000012-PHOTO-2026-12-24-14-05-33.jpg", data: Buffer.alloc(2000, 7), method: 0 },
      { name: "00000013-AUDIO-2026-12-24-14-06-00.opus", data: Buffer.alloc(500, 3) },
      { name: "__MACOSX/._WhatsApp Chat - Ada Obi.txt", data: Buffer.alloc(10, 1) },
    ]);
    const read = chatText(zip);
    expect(read).toEqual({ text: CHAT, zip: true, mediaLeftOut: 2, otherTextLeftOut: 0 });
  });

  it("reads a stored (method 0) entry too", () => {
    expect(chatText(makeZip([{ name: "_chat.txt", data: Buffer.from(CHAT), method: 0 }])).text).toBe(CHAT);
  });

  it("with a buyer's own text file beside the chat, uses the one that reads as a chat (correction 2.8)", () => {
    const zip = makeZip([
      { name: "notes from buyer.txt", data: Buffer.from("My budget is about 20m. Please send the layout.\n") },
      { name: "_chat.txt", data: Buffer.from(CHAT) },
    ]);
    expect(chatText(zip)).toEqual({ text: CHAT, zip: true, mediaLeftOut: 0, otherTextLeftOut: 1 });
  });

  it("refuses a zip with no chat, or with two chats", () => {
    expect(status(() => chatText(makeZip([{ name: "photo.jpg", data: Buffer.alloc(100, 1) }])))?.message).toMatch(/no chat in it/);
    expect(status(() => chatText(makeZip([{ name: "notes.txt", data: Buffer.from("just notes\n") }])))?.message).toMatch(/no chat in it/);
    expect(status(() => chatText(makeZip([{ name: "a.txt", data: Buffer.from(CHAT) }, { name: "b.txt", data: Buffer.from(CHAT) }])))?.message).toMatch(/more than one chat/);
  });

  it("the 5 MB limit covers every text file together", () => {
    const half = Buffer.from(CHAT + "x".repeat(CHAT_LIMITS.textBytes / 2));
    expect(status(() => chatText(makeZip([{ name: "a.txt", data: half }, { name: "b.txt", data: half }])))?.status).toBe(413);
  });

  it("a zip bomb: a small file whose directory claims a small size but unpacks far past the limit stops at the limit", () => {
    const huge = Buffer.alloc(CHAT_LIMITS.textBytes + 1024 * 1024, 0x61);
    const zip = makeZip([{ name: "_chat.txt", data: huge, claimSize: 1000 }]);
    expect(zip.length).toBeLessThan(100_000);
    expect(status(() => chatText(zip))?.status).toBe(413);
  });

  it("a directory claiming a huge size is refused before unpacking", () => {
    expect(status(() => chatText(makeZip([{ name: "_chat.txt", data: Buffer.from(CHAT), claimSize: CHAT_LIMITS.textBytes + 1 }])))?.status).toBe(413);
  });

  it("an encrypted entry is refused", () => {
    expect(status(() => chatText(makeZip([{ name: "_chat.txt", data: Buffer.from(CHAT), flags: 1 }])))?.status).toBe(415);
  });

  it("a path like ../../x is harmless: nothing is written to disk", () => {
    expect(chatText(makeZip([{ name: "../../etc/_chat.txt", data: Buffer.from(CHAT) }])).text).toBe(CHAT);
  });

  it("more than 2,000 entries is refused", () => {
    const entries = Array.from({ length: CHAT_LIMITS.zipEntries + 1 }, (_, i) => ({ name: `f${i}.jpg`, data: Buffer.from("x"), method: 0 as const }));
    expect(status(() => chatText(makeZip(entries)))?.status).toBe(413);
  });
});

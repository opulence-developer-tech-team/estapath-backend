import zlib from "node:zlib";
import { AppError } from "../utils/error";
import { CHAT_LIMITS } from "./constants";
import { chatParser } from "./parse";

// The exported file's bytes to its text (13 §3.3, §3.5), by the bytes and
// never the name: a zip's own directory is checked before anything is
// unpacked, only `.txt` entries are unpacked (in memory, never past the
// limit, all of them together), and media is never read.

const ZIP_LOCAL = 0x04034b50;
const ZIP_CENTRAL = 0x02014b50;
const ZIP_END = 0x06054b50;
const STORED = 0;
const DEFLATED = 8;

export const NOT_A_CHAT = "This doesn't look like a WhatsApp chat export. In WhatsApp, open the chat, then More › Export chat.";
const NOT_TEXT = "This isn't a WhatsApp chat export.";
const TOO_BIG = "This file is too big. Export the chat again and choose Without media.";
const NO_CHAT = "This zip has no chat in it. Export the chat again and choose Without media.";
const TWO_CHATS = "This zip holds more than one chat. Export one chat at a time.";
const DAMAGED = "This zip is damaged or locked. Export the chat again and choose Without media.";

interface IZipEntry {
  name: string;
  method: number;
  flags: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

export interface IChatText {
  text: string;
  zip: boolean;
  // Photos and other files in the export, left out (13 §3.3).
  mediaLeftOut: number;
  // Text files beside the chat that aren't a chat (a file the buyer sent).
  otherTextLeftOut: number;
}

export const isZip = (bytes: Buffer) => bytes.length >= 4 && bytes.readUInt32LE(0) === ZIP_LOCAL;

// UTF-8 (with or without its BOM), or UTF-16 with its BOM; decoded
// strictly: invalid bytes or a NUL mean it isn't a text export.
export const decodeText = (bytes: Buffer): string => {
  const fatal = (encoding: string, body: Buffer) => {
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(body);
    } catch {
      throw new AppError(415, NOT_TEXT);
    }
  };
  let text: string;
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) text = fatal("utf-16le", bytes.subarray(2));
  else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) text = fatal("utf-16be", bytes.subarray(2));
  else {
    if (bytes.includes(0)) throw new AppError(415, NOT_TEXT);
    text = fatal("utf-8", bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? bytes.subarray(3) : bytes);
  }
  if (text.includes("\u0000")) throw new AppError(415, NOT_TEXT);
  return text;
};

const directory = (bytes: Buffer): IZipEntry[] => {
  const from = Math.max(0, bytes.length - 65_557);
  let end = -1;
  for (let i = bytes.length - 22; i >= from; i--) {
    if (bytes.readUInt32LE(i) === ZIP_END) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new AppError(415, DAMAGED);
  const count = bytes.readUInt16LE(end + 10);
  if (count > CHAT_LIMITS.zipEntries) throw new AppError(413, TOO_BIG);
  let offset = bytes.readUInt32LE(end + 16);
  const entries: IZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (offset + 46 > bytes.length || bytes.readUInt32LE(offset) !== ZIP_CENTRAL) throw new AppError(415, DAMAGED);
    const nameLength = bytes.readUInt16LE(offset + 28);
    entries.push({
      flags: bytes.readUInt16LE(offset + 8),
      method: bytes.readUInt16LE(offset + 10),
      compressedSize: bytes.readUInt32LE(offset + 20),
      size: bytes.readUInt32LE(offset + 24),
      localOffset: bytes.readUInt32LE(offset + 42),
      name: bytes.toString("utf8", offset + 46, offset + 46 + nameLength),
    });
    offset += 46 + nameLength + bytes.readUInt16LE(offset + 30) + bytes.readUInt16LE(offset + 32);
  }
  return entries;
};

const isFolder = (entry: IZipEntry) => entry.name.endsWith("/");
// macOS adds "__MACOSX/" copies and "._" files to zips it makes: not media.
const isMacExtra = (entry: IZipEntry) => entry.name.startsWith("__MACOSX/") || /(^|\/)\._/.test(entry.name);
const isText = (entry: IZipEntry) => /\.txt$/i.test(entry.name);

// One entry's bytes, unpacked in memory and never past `budget` bytes.
const unpack = (bytes: Buffer, entry: IZipEntry, budget: number): Buffer => {
  // Encrypted, or sizes kept elsewhere (zip64): not something we read.
  if (entry.flags & 0x1 || entry.size === 0xffffffff || entry.compressedSize === 0xffffffff) throw new AppError(415, DAMAGED);
  if (entry.size > budget) throw new AppError(413, TOO_BIG);
  const at = entry.localOffset;
  if (at + 30 > bytes.length || bytes.readUInt32LE(at) !== ZIP_LOCAL) throw new AppError(415, DAMAGED);
  const start = at + 30 + bytes.readUInt16LE(at + 26) + bytes.readUInt16LE(at + 28);
  const body = bytes.subarray(start, start + entry.compressedSize);
  if (body.length !== entry.compressedSize) throw new AppError(415, DAMAGED);
  if (entry.method === STORED) return body;
  if (entry.method !== DEFLATED) throw new AppError(415, DAMAGED);
  try {
    // A zip whose directory lies about the size still stops here.
    return zlib.inflateRawSync(body, { maxOutputLength: Math.max(1, budget) });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE" || error instanceof RangeError) throw new AppError(413, TOO_BIG);
    throw new AppError(415, DAMAGED);
  }
};

export const chatText = (bytes: Buffer): IChatText => {
  if (bytes.length > CHAT_LIMITS.uploadBytes) throw new AppError(413, TOO_BIG);
  if (!isZip(bytes)) {
    if (bytes.length > CHAT_LIMITS.textBytes) throw new AppError(413, TOO_BIG);
    const text = decodeText(bytes);
    if (!chatParser.looksLikeChat(text)) throw new AppError(415, NOT_A_CHAT);
    return { text, zip: false, mediaLeftOut: 0, otherTextLeftOut: 0 };
  }

  const entries = directory(bytes).filter((entry) => !isFolder(entry) && !isMacExtra(entry));
  const texts = entries.filter(isText);
  const media = entries.length - texts.length;
  // The limit covers every text file together, by what the directory says
  // first and then by what really comes out.
  if (texts.reduce((total, entry) => total + entry.size, 0) > CHAT_LIMITS.textBytes) throw new AppError(413, TOO_BIG);
  let budget: number = CHAT_LIMITS.textBytes;
  const chats: string[] = [];
  let other = 0;
  for (const entry of texts) {
    const body = unpack(bytes, entry, budget);
    budget -= body.length;
    let text: string;
    try {
      text = decodeText(body);
    } catch {
      other++;
      continue;
    }
    // Correction 2.8: a buyer's own text file beside the chat is left out.
    if (chatParser.looksLikeChat(text)) chats.push(text);
    else other++;
  }
  if (chats.length === 0) throw new AppError(415, NO_CHAT);
  if (chats.length > 1) throw new AppError(415, TWO_CHATS);
  return { text: chats[0], zip: true, mediaLeftOut: media, otherTextLeftOut: other };
};

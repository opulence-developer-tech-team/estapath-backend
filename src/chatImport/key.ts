import crypto from "node:crypto";

// A message's key (13 §4.4): the same message in a later, longer export of
// the same chat has the same key, so it is saved once. Its time as written
// (to the minute: Android has no seconds), its sender and its text, all
// normalised, and which of several identical (time, sender, text) it is.

const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;

export const normaliseLabel = (label: string) => label.replace(INVISIBLE, "").normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ");
const normaliseText = (text: string) => text.replace(INVISIBLE, "").normalize("NFC").replace(/\s+/g, " ").trim();

export interface IKeyInput {
  // "2026-12-03T09:14": the local date and time as written.
  localMinute: string;
  sender: string;
  // The stored (masked) text, with the marker for a message without text.
  text: string;
}

// Keys for a whole chat, in order: the occurrence counts as it goes.
export const messageKeys = (buyerId: string, messages: IKeyInput[]): string[] => {
  const seen = new Map<string, number>();
  return messages.map((message) => {
    const base = `${message.localMinute}\u0000${normaliseLabel(message.sender)}\u0000${normaliseText(message.text)}`;
    const occurrence = (seen.get(base) ?? 0) + 1;
    seen.set(base, occurrence);
    return crypto.createHash("sha256").update(`${buyerId}\u0000${base}\u0000${occurrence}`).digest("hex");
  });
};

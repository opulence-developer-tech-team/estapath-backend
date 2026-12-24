import { MAX_UNTRUSTED_CHARS, untrustedLength } from "../llm/promptBuilder";
import { ChatMarker } from "./enum";
import { CHAT_LIMITS } from "./constants";

// 13 §5, §6.7: the part of a chat the AI reads, in untrusted blocks that
// never reach the prompt builder's cap, so nothing is ever cut without
// saying so. The most recent messages up to 60,000 characters, cut between
// messages; the screen says which dates were read.

export interface IPackMessage {
  // m1, m2 … in the order sent (oldest first): what a suggestion cites.
  ref: string;
  // "Buyer", "Team 1" …: never a name or a number.
  role: string;
  // The local time, "2026-12-03 09:14".
  at: string;
  // Already masked for a prompt.
  text: string;
  marker?: ChatMarker;
}

export interface IPacked {
  blocks: string[];
  // The refs read, oldest first.
  refs: string[];
  read: number;
  of: number;
}

const MARKER_WORDS: Record<ChatMarker, string> = {
  [ChatMarker.Media]: "[a photo or file]",
  [ChatMarker.Deleted]: "[deleted message]",
  [ChatMarker.MissedCall]: "[missed call]",
  [ChatMarker.Continued]: "",
};

const CONTINUES = " [continues]";

export const lineFor = (message: IPackMessage) => {
  const marker = message.marker ? MARKER_WORDS[message.marker] : "";
  const text = [marker, message.text.replace(/\n/g, " / ")].filter(Boolean).join(" ");
  return `${message.ref} | ${message.role} | ${message.at} | ${text}`;
};

// A line longer than a block, in pieces each with "[continues]" at the cut.
const pieces = (line: string, size: number): string[] => {
  if (untrustedLength(line) <= size) return [line];
  const out: string[] = [];
  let rest = line;
  while (untrustedLength(rest) > size) {
    // Measured the way the cap measures, so hidden marks can't push a piece over.
    let cut = size - CONTINUES.length;
    while (cut > 0 && untrustedLength(rest.slice(0, cut)) > size - CONTINUES.length) cut--;
    out.push(rest.slice(0, cut) + CONTINUES);
    rest = rest.slice(cut);
  }
  out.push(rest);
  return out;
};

export const packChat = (messages: IPackMessage[], budget: number = CHAT_LIMITS.readChars, blockChars: number = CHAT_LIMITS.blockChars): IPacked => {
  if (blockChars > MAX_UNTRUSTED_CHARS) throw new Error("A block can't be larger than the prompt's cap.");
  // Newest first until the budget is used; never part of a message.
  const chosen: IPackMessage[] = [];
  let used = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const length = untrustedLength(lineFor(messages[i])) + 1;
    if (used + length > budget && chosen.length) break;
    chosen.unshift(messages[i]);
    used += length;
  }
  const blocks: string[] = [];
  let block = "";
  for (const message of chosen) {
    for (const piece of pieces(lineFor(message), blockChars)) {
      const next = block ? `${block}\n${piece}` : piece;
      if (untrustedLength(next) > blockChars) {
        blocks.push(block);
        block = piece;
      } else block = next;
    }
  }
  if (block) blocks.push(block);
  return { blocks, refs: chosen.map((message) => message.ref), read: chosen.length, of: messages.length };
};

import { ChatImportStatus } from "./enum";

// Statuses in which the import's messages are (or are being) saved, and it
// isn't removed: the ones that stop the same file being imported again
// (correction 2.4) and whose messages count as already saved (13 §4.4).
export const SAVED_STATUSES: readonly ChatImportStatus[] = [ChatImportStatus.Saving, ChatImportStatus.Reading, ChatImportStatus.ReadyForReview, ChatImportStatus.Reviewed];

export const CHAT_LIMITS = {
  // 13 §3.4
  uploadBytes: 20 * 1024 * 1024,
  textBytes: 5 * 1024 * 1024,
  messagesPerImport: 20_000,
  pastedChars: 150_000,
  messageChars: 4_096,
  importsPerBuyerPerDay: 20,
  zipEntries: 2_000,
  // What the who-is-who screen and the record keep.
  senders: 50,
  unreadableKept: 200,
  senderLabel: 80,
  // The AI's part of a long chat (13 §6.7), and the packer's block (13 §5).
  readChars: 60_000,
  blockChars: 3_800,
  // Suggestions per read, and quotes per flag card (correction 2.5).
  suggestions: 20,
  // A kept summary (Buyer.aiSummary.text, 13 §6.1).
  summaryChars: 600,
  quotesPerFlag: 50,
  removeReason: 300,
  // Days before an untouched import is abandoned, and before a reviewed or
  // abandoned one's file is deleted (Q49).
  abandonDays: 14,
  purgeDays: 30,
  // How many lines are looked at to tell whether a text is a chat (13 §3.5).
  sniffLines: 50,
  pageSize: 50,
} as const;

// What a card shows in place of a removed import's message, and of its own
// words made from one (correction 2.1, fault 1.2).
export const REMOVED_MESSAGE = "Message removed";
export const REMOVED_WORDS = "Left out: made from messages that were removed.";

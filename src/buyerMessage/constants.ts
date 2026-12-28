import { MessagePurpose } from "../timeline/enum";

export const MESSAGE_LIMITS = {
  // A safe length of our own, not WhatsApp's (15 §7.2).
  text: 1000,
  // A receipt in words with the longest names there can be is 1,140 (17 §A6).
  paperText: 1500,
  nameLength: 30,
  // Open questions kept on a buyer: one per person, five in all (15 §8.2).
  openMessages: 5,
  // "Did you send it?" is asked for this long.
  questionDays: 7,
  // A message about a visit is offered this long after it.
  afterVisitDays: 7,
  // The buyer's latest imported messages read to choose the language.
  languageMessages: 30,
  // More instalments than this are summed up at the end of the breakdown.
  breakdownRows: 6,
  // A phone's clock may be this far ahead of the server's.
  clockSlackMs: 5 * 60_000,
} as const;

// The AI's wording (15 §6.7, §10).
export const DRAFT_LIMITS = {
  // Drafts remembered per buyer: a kind or a language switched back to.
  kept: 6,
  // A timeout or an outage: this many calls for the same facts, and no more.
  tries: 2,
  // "Being written" for longer than this: the server stopped halfway.
  staleMs: 40_000,
  // A second opening of the row waits this long for the first one's answer.
  waitMs: 9_000,
  waitStepMs: 300,
  // The buyer's latest imported messages, and all of them together.
  messages: 5,
  messageChars: 1500,
  noteChars: 1500,
  facts: 6,
  factChars: 220,
} as const;

export const INSTALMENT_PURPOSES: readonly MessagePurpose[] = [MessagePurpose.InstalmentOverdue, MessagePurpose.InstalmentDueToday, MessagePurpose.InstalmentDueSoon];
export const VISIT_PURPOSES: readonly MessagePurpose[] = [MessagePurpose.InspectionConfirm, MessagePurpose.InspectionReminder, MessagePurpose.AfterInspection, MessagePurpose.AfterNoShow];

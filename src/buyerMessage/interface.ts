import { Types } from "mongoose";
import { IFollowUpInput } from "../buyer/interface";
import { IPublicFollowUp } from "../dailyList/interface";
import { IInspection } from "../inspection/interface";
import { IReminderEligibility } from "../reminder/interface";
import { DraftSource, MessageChannel, MessagePurpose } from "../timeline/enum";
import { SentPurpose } from "../timeline/interface";
import { DraftState, MessageAnswer, MessageLanguage, MessageMarker } from "./enum";

export type MessageVisit = Pick<IInspection, "_id" | "estateId" | "unitId" | "scheduledAt" | "status" | "statusChangedAt"> & {
  // Set for a visit on a group day. No version when it isn't known that the
  // words were made after its last change.
  day?: { id: Types.ObjectId; meetingPoint: string; version?: number };
};

// One active sale and what a reminder may say about it.
export interface IMessageSale {
  saleId: Types.ObjectId;
  estateId: Types.ObjectId;
  unitId: Types.ObjectId;
  eligibility: IReminderEligibility;
}

export interface IMessageContext {
  buyer: { name: string; timeZone?: string; estateIds: Types.ObjectId[]; contacted: boolean };
  // Who is sending: the person signed in, never the buyer's rep.
  repName: string;
  company: string;
  now: Date;
  timeZone: string;
  currency: string;
  locale: string;
  visits: MessageVisit[];
  // Visits whose after-visit message was sent already.
  answeredVisits: Set<string>;
  sales: IMessageSale[];
  estates: Map<string, string>;
  units: Map<string, string>;
}

// What the message is about, kept with it when it is logged.
export interface IMessageAbout {
  saleId?: Types.ObjectId;
  instalmentIds?: Types.ObjectId[];
  inspectionId?: Types.ObjectId;
  inspectionDayId?: Types.ObjectId;
  dayVersion?: number;
}

// Everything code puts into a message of one kind.
export interface IMessageFacts {
  purpose: MessagePurpose;
  values: Partial<Record<MessageMarker, string>>;
  // Written by code under the message: the instalments when it covers more
  // than one, or where to meet on a group day.
  breakdown?: string;
  about: IMessageAbout;
  // The facts behind the values, without names: a change makes an AI draft
  // out of date, a renamed buyer or estate doesn't (15 §10).
  basis: string[];
  // Whose approved facts a message of this kind may use.
  estateId?: Types.ObjectId;
}

// One AI draft of a buyer's, by the facts it was made from (15 §10). Kept on
// the buyer, so that asking for it is claimed once whoever asks.
export interface IMessageDraftRow {
  fingerprint: string;
  state: DraftState;
  tries: number;
  at: Date;
  suggestionId?: Types.ObjectId;
}

// What the suggestion holds: the words with their markers, never a name, a
// figure or a date (correction 3.10). `fact` is the approved wording chosen.
export interface IDraftSuggestion {
  purpose: MessagePurpose;
  language: MessageLanguage;
  text: string;
  fact?: string;
  fingerprint: string;
}

export interface IDraftInput {
  // Left out when the row isn't open yet: the server picks as the row would.
  purpose?: MessagePurpose;
  language?: MessageLanguage;
}

export interface IPublicDraft {
  purpose: MessagePurpose;
  language: MessageLanguage;
  // None when the plain message stands: over a limit, an outage, a refusal.
  draft: { id: string; text: string } | null;
}

export interface IPublicMessage {
  purpose: MessagePurpose;
  // Every kind that can be sent to this buyer now.
  kinds: MessagePurpose[];
  language: MessageLanguage;
  languages: { code: MessageLanguage; label: string }[];
  text: string;
  // The channel to offer first: the one they prefer, if their number allows it.
  channel: MessageChannel;
  // The number part of each link; the page adds the words (15 §7.3). None
  // without a number that takes messages.
  whatsapp?: string;
  sms?: string;
  // It is late for the buyer: when their morning starts.
  quietUntil?: string;
  // The next follow-up already chosen for this kind of message.
  followUp: IPublicFollowUp;
}

// "Did you send it?": a message this person opened and hasn't answered for.
export interface IPublicQuestion {
  buyer: { id: string; name: string };
  key: string;
  purpose: SentPurpose;
  channel: MessageChannel;
  openedAt: Date;
  followUp: IPublicFollowUp;
}

export interface IOpenedInput {
  key: string;
  purpose: SentPurpose;
  channel: MessageChannel;
  words: string;
  source: DraftSource;
  edited: boolean;
  // The AI's draft they were shown, if there was one.
  draftId?: string;
  // Only with a paper of ours: which receipt, and "The buyer asked me for
  // this", ticked for a buyer who asked not to be contacted.
  issuedReceiptId?: string;
  // With a statement: which one was made (its activity entry).
  statementId?: string;
  // With a message about a group day: which, and its version on the screen.
  inspectionDayId?: string;
  dayVersion?: number;
  buyerAsked?: boolean;
}

export interface IAnswerInput {
  key: string;
  answer: MessageAnswer;
  followUp?: IFollowUpInput;
  // From the phone, for when "opened" never reached the server (15 §8.2).
  message?: Omit<IOpenedInput, "key"> & { openedAt: Date };
}

export interface INotSentParams {
  id: string;
  eventId: string;
}

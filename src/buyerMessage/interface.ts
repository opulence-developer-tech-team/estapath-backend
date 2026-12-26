import { Types } from "mongoose";
import { IFollowUpInput } from "../buyer/interface";
import { IPublicFollowUp } from "../dailyList/interface";
import { IInspection } from "../inspection/interface";
import { IReminderEligibility } from "../reminder/interface";
import { DraftSource, MessageChannel, MessagePurpose } from "../timeline/enum";
import { MessageAnswer, MessageLanguage, MessageMarker } from "./enum";

export type MessageVisit = Pick<IInspection, "_id" | "estateId" | "unitId" | "scheduledAt" | "status" | "statusChangedAt">;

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
}

// Everything code puts into a message of one kind.
export interface IMessageFacts {
  purpose: MessagePurpose;
  values: Partial<Record<MessageMarker, string>>;
  // Written by code under the message when it covers more than one instalment.
  breakdown?: string;
  about: IMessageAbout;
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
  purpose: MessagePurpose;
  channel: MessageChannel;
  openedAt: Date;
  followUp: IPublicFollowUp;
}

export interface IOpenedInput {
  key: string;
  purpose: MessagePurpose;
  channel: MessageChannel;
  words: string;
  source: DraftSource;
  edited: boolean;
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

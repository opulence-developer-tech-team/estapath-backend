import { Document, Types } from "mongoose";
import { ChatFormat, ChatImportSource, ChatImportStatus, ChatJobKind, ChatJobState, ChatMarker, ChatReadProblem, ChatSenderRole, DateOrderFrom } from "./enum";
import { DateOrder } from "../importBatch/enum";
import { IChatStamp } from "./parse";

export interface IChatSender {
  // As stored: a number shows its last four digits only (13 §4.3).
  label: string;
  messageCount: number;
  role?: ChatSenderRole;
  suggestedRole?: ChatSenderRole;
  // Why it was suggested ("Same number as this buyer").
  why?: string;
}

export interface IChatImportCounts {
  lines: number;
  messages: number;
  continuations: number;
  media: number;
  deleted: number;
  missedCalls: number;
  system: number;
  unreadable: number;
  // Messages from "Someone else", left out (13 §4.3).
  others: number;
  // Saved by this import, and already saved by another (13 §4.4).
  added: number;
  alreadySaved: number;
  // The oldest messages past 20,000, not saved (13 §3.4).
  overLimit: number;
  // Photos and files in a zip, and text files beside the chat.
  mediaLeftOut: number;
  otherTextLeftOut: number;
}

export interface IChatImportJob {
  kind: ChatJobKind;
  state: ChatJobState;
  by: Types.ObjectId;
  queuedAt: Date;
  startedAt?: Date;
  heartbeatAt?: Date;
  attempts: number;
}

export interface IChatRead {
  fromAt?: Date;
  toAt?: Date;
  messages: number;
  of: number;
  // The imports whose messages the read used (13 §4.9).
  importIds: Types.ObjectId[];
}

// One chat put on a buyer (13 §4.5). Never removed; updated in place.
export interface IChatImport extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  buyerId: Types.ObjectId;
  createdBy: Types.ObjectId;
  source: ChatImportSource;
  originalName?: string;
  fileSha256: string;
  storedFileId: Types.ObjectId;
  // Whether the stored file was rewritten without "Someone else" (2.2).
  othersRemovedAt?: Date;
  status: ChatImportStatus;
  format?: ChatFormat;
  group: boolean;
  job?: IChatImportJob;
  progress?: { done: number; total: number };
  dateOrder: DateOrder;
  dateOrderFrom: DateOrderFrom;
  // A date as written, when the person has to say which order (13 §4.1).
  dateExample?: string;
  timezone: string;
  senders: IChatSender[];
  counts: IChatImportCounts;
  unreadableLines: number[];
  firstMessageAt?: Date;
  lastMessageAt?: Date;
  read?: IChatRead;
  readProblem?: ChatReadProblem;
  // 5d slice 3: the checked AI answer, kept so a retry never pays twice.
  aiOutput?: unknown;
  aiRunIds: Types.ObjectId[];
  aiSuggestionIds: Types.ObjectId[];
  // Suggestions left out to stay within 20 (correction 2.5).
  suggestionsLeftOut: number;
  notice?: string;
  confirmedAt?: Date;
  confirmedBy?: Types.ObjectId;
  reviewedAt?: Date;
  closedAt?: Date;
  removedAt?: Date;
  removedBy?: Types.ObjectId;
  removeReason?: string;
  originalPurgeAt?: Date;
  originalPurgedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

// The stored file (13 §4.5): the masked, parsed chat. Bodies and unreadable
// lines are masked; sender labels are as stored.
export interface IStoredChat {
  v: 1;
  format: ChatFormat | null;
  senders: { label: string; count: number }[];
  messages: { seq: number; line: number; span: number; s: number; stamp: IChatStamp; text: string; marker?: ChatMarker; edited?: boolean }[];
  unreadable: { line: number; text: string }[];
}

export interface IUploadChatQuery {
  buyerId: string;
  name?: string;
}

export interface IPasteChatInput {
  buyerId: string;
  text: string;
}

export interface IConfirmChatInput {
  roles: { index: number; role: ChatSenderRole }[];
  dateOrder?: DateOrder;
  timezone?: string;
}

export interface IRemoveChatInput {
  reason: string;
}

export interface IImportedMessagesQuery {
  limit: number;
  cursor?: string;
}

export interface IPublicChatImport {
  id: string;
  buyerId: string;
  status: ChatImportStatus;
  source: ChatImportSource;
  originalName?: string;
  format?: ChatFormat;
  group: boolean;
  senders: (IChatSender & { index: number })[];
  counts: IChatImportCounts;
  unreadableLines: { line: number; text?: string }[];
  dateOrder: DateOrder;
  dateOrderFrom: DateOrderFrom;
  dateExample?: string;
  timezone: string;
  firstMessageAt?: Date;
  lastMessageAt?: Date;
  progress?: { done: number; total: number };
  working: boolean;
  read?: { fromAt?: Date; toAt?: Date; messages: number; of: number };
  readProblem?: ChatReadProblem;
  notice?: string;
  createdAt: Date;
  createdBy: { id: string; name?: string };
  confirmedAt?: Date;
  reviewedAt?: Date;
  removedAt?: Date;
  removedBy?: { id: string; name?: string };
  removeReason?: string;
  fileKept: boolean;
  canRemove: boolean;
  suggestionsLeftOut: number;
}

export interface IPublicImportedMessage {
  id: string;
  chatImportId: string;
  sentAt: Date;
  senderLabel: string;
  senderRole: ChatSenderRole;
  body: string;
  marker?: ChatMarker;
  edited?: boolean;
}

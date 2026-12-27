import { Types } from "mongoose";
import { DuplicateReason, MatchConfidence, ReceiptInputKind, ReceiptWarning } from "./enum";
import { IPublicStoredFile } from "../storedFile/interface";

// Why a candidate is suggested (11 §7). The web app says it in words.
export enum MatchReasonKind {
  NextInstalment = "next_instalment",
  OverdueInstalments = "overdue_instalments",
  FullBalance = "full_balance",
  SameName = "same_name",
  CloseName = "close_name",
  NarrationName = "narration_name",
  NarrationUnit = "narration_unit",
  ChosenBuyer = "chosen_buyer",
}

export interface IReceiptMatchReason {
  kind: MatchReasonKind;
  amountMinor?: number;
  dueDate?: string;
  unitLabel?: string;
}

export interface IReceiptMatch {
  buyer: { id: string; name: string };
  sale?: { id: string; unitLabel: string; estateName: string };
  points: number;
  confidence: MatchConfidence;
  reasons: IReceiptMatchReason[];
}

// The six fields as Estapath understood them (amount in minor units of
// the receipt's own currency).
export interface IReceiptFields {
  amountMinor: number | null;
  currency: string | null;
  paidOn: string | null;
  paidTime: string | null;
  senderName: string | null;
  receivingBank: string | null;
  reference: string | null;
  narration: string | null;
}

// What is kept on the AiSuggestion (already masked; never the pasted text).
export interface IReceiptSuggestionOutput {
  input: ReceiptInputKind;
  isReceipt: boolean;
  read: IReceiptFields;
  amountConfidence: MatchConfidence;
  dateConfidence: MatchConfidence;
  warnings: ReceiptWarning[];
  // The image's SHA-256, or of the masked, whitespace-normalised text.
  receiptHash: string;
  receiptFileId?: Types.ObjectId;
  matches: { buyerId: Types.ObjectId; saleId?: Types.ObjectId; points: number; confidence: MatchConfidence; reasons: IReceiptMatchReason[] }[];
}

// What the person recorded, when it differs from what was read.
export interface IReceiptSuggestionEdit {
  amountMinor: number;
  paidOn: string;
  reference?: string;
  senderName?: string;
  buyerId?: Types.ObjectId;
  saleId?: Types.ObjectId;
}

export interface IReadReceiptBody {
  receiptFileId?: string;
  text?: string;
  buyerId?: string;
}

export interface IReceiptDuplicateOut {
  // No id or reference for a payment the viewer may not open.
  paymentId?: string;
  amountMinor: number;
  currency: string;
  paidAt: Date;
  reference?: string;
  why: DuplicateReason;
}

export interface IPublicReceiptRead {
  suggestionId: string;
  input: ReceiptInputKind;
  isReceipt: boolean;
  read: IReceiptFields;
  confidence: { amount: MatchConfidence; date: MatchConfidence };
  warnings: ReceiptWarning[];
  matches: IReceiptMatch[];
  duplicates: IReceiptDuplicateOut[];
  receipt?: IPublicStoredFile;
  expiresAt: Date;
}

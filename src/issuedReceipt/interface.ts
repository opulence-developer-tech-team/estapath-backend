import { Document, Types } from "mongoose";
import { PaymentMethod } from "../payment/enum";
import { MessageLanguage } from "../buyerMessage/enum";
import { DayPurpose, PaperPurpose } from "../timeline/enum";
import { ReceiptReason, ReceiptStanding } from "./enum";

export interface IReceiptCompany {
  name: string;
  phone?: string;
  address?: string;
  registrationNumber?: string;
  logoFileId?: Types.ObjectId;
}

export interface IPaidBack {
  amountMinor: number;
  // Calendar dates, in the organisation's time zone.
  on: string;
}

// What the receipt said when it was made. Never read live again (17 §A2).
export interface IReceiptFacts {
  amountMinor: number;
  currency: string;
  // "₦" and 2: kept, so a later change to how currencies are written
  // anywhere can't change an old receipt.
  symbol: string;
  digits: number;
  amountInWords: string;
  paidOn: string;
  madeOn: string;
  method: PaymentMethod;
  // Left out when the privacy filter would change it (correction 2).
  reference?: string;
  estateName?: string;
  unitLabel?: string;
  // Money not yet put towards a plot.
  heldMinor?: number;
  paidAheadMinor?: number;
  paidBack: IPaidBack[];
  saleCancelledOn?: string;
  leftMinor?: number;
  company: IReceiptCompany;
}

export interface IIssuedReceipt extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  paymentId: Types.ObjectId;
  buyerId: Types.ObjectId;
  // The sale it names, and the sale the payment's own match named: a payment
  // matched to nobody's plot has neither.
  saleId?: Types.ObjectId;
  matchedSaleId?: Types.ObjectId;
  number: string;
  version: number;
  reason: ReceiptReason;
  // Never across two buyers.
  replacesReceiptId?: Types.ObjectId;
  replacesNumber?: string;
  // What it is compared with, to know whether it is still true.
  reversedMinor: number;
  refundedMinor: number;
  facts: IReceiptFacts;
  layout: number;
  madeByUserId: Types.ObjectId;
  createdAt: Date;
}

export interface IIssuedReceiptParty extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  receiptId: Types.ObjectId;
  buyerId: Types.ObjectId;
  buyerName: string;
  confirmedByName?: string;
  anonymisedAt?: Date;
}

export interface IPaperRow {
  label: string;
  value: string;
}

// The receipt in words: the file, the screen and "Send as text" all come
// from it, so they can't differ.
export interface IReceiptPaper {
  forLine: string;
  title: string;
  number: string;
  madeOn: string;
  replaces?: string;
  amount: string;
  amountInWords: string;
  rows: IPaperRow[];
  notes: string[];
  company: Omit<IReceiptCompany, "logoFileId">;
}

export interface IReceiptNames {
  buyerName: string;
  confirmedByName?: string;
  isAnonymised: boolean;
}

export interface IReceiptLayout {
  paper(receipt: Pick<IIssuedReceipt, "facts" | "number" | "replacesNumber">, names: IReceiptNames): IReceiptPaper;
  draw(paper: IReceiptPaper, logo: Buffer | null, at: Date): Promise<Buffer>;
}

export interface IMakeReceiptBody {
  reason?: ReceiptReason.NamesPlot | ReceiptReason.NameCorrected;
}

export interface IPublicIssuedReceipt {
  id: string;
  paymentId: string;
  buyer: { id: string; name: string };
  number: string;
  standing: ReceiptStanding;
  // The number of the one in its place.
  replacedBy?: string;
  reason: ReceiptReason;
  createdAt: Date;
  madeBy: string;
  paper: IReceiptPaper;
}

// A buyer holds this one, it is no longer true, and nobody has told them.
export interface IReceiptToTell {
  id: string;
  paymentId: string;
  number: string;
  buyer: { id: string; name: string };
  canReplace: boolean;
}

// One found by its number, for the header's search.
export interface IFoundReceipt {
  id: string;
  number: string;
  paymentId: string;
  buyer: { id: string; name: string };
  amountMinor: number;
  currency: string;
  standing: ReceiptStanding;
}

// What a person needs to send a paper of ours, or a message about a group
// day, from their own phone (17 §A6, §B6).
export interface IPaperMessage {
  purpose: PaperPurpose | DayPurpose;
  optedOut: boolean;
  // Ready to send, in each language of the market.
  texts: { code: MessageLanguage; label: string; text: string }[];
  // Whose chat to choose. No links for a landline.
  phoneE164?: string;
  whatsapp?: string;
  sms?: string;
  quietUntil?: string;
}

export interface IListedReceipt extends IPublicIssuedReceipt {
  needsTelling: boolean;
  // The receipt itself while it stands; that it is no longer valid, while
  // the buyer hasn't been told. None for the rest.
  message?: IPaperMessage;
}

export interface IPaymentReceipts {
  // Whether one can be made now, and in words why not.
  canMake: boolean;
  why?: string;
  // The money was held when the newest was made and is on a plot now.
  canNamePlot: boolean;
  // The buyer's name was put right since: an Owner/Admin may make it again.
  canCorrectName: boolean;
  buyer?: { id: string; name: string };
  receipts: IListedReceipt[];
}

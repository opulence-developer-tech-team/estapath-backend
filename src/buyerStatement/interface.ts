import { Types } from "mongoose";
import { IBuyerRef } from "../buyer/interface";
import { IPaperMessage, IPaperRow, IReceiptCompany } from "../issuedReceipt/interface";
import { IBuyerStatement } from "../ledger/interface";
import { IPayment } from "../payment/interface";
import { IPaymentEvent } from "../paymentEvent/interface";
import { InstalmentStanding } from "./enum";

// The words around one sale's figures.
export interface IStatementSaleNames {
  unitLabel: string;
  estateName: string;
  // Only when it was cancelled by the statement's day.
  cancelledOn?: string;
}

// One receipt of this buyer's, as the statement needs it (17 §A5, correction 6).
export interface IStatementReceipt {
  paymentId: string;
  number: string;
  paidOn: string;
  isStillTrue: boolean;
  // A newer one that is still true stands in its place.
  isReplaced: boolean;
  wasShared: boolean;
}

export interface IStatementInput {
  buyerName: string;
  statement: IBuyerStatement;
  sales: Map<string, IStatementSaleNames>;
  payments: Map<string, Pick<IPayment, "method" | "reference">>;
  events: Pick<IPaymentEvent, "paymentId" | "type" | "amountMinor" | "createdAt" | "effectiveAt" | "refund">[];
  receipts: IStatementReceipt[];
  company: IReceiptCompany;
  currency: string;
  timezone: string;
  // Today, in the organisation's time zone.
  today: string;
}

export interface IStatementInstalment {
  due: string;
  amount: string;
  paid: string;
  left: string;
  standing: InstalmentStanding;
  words: string;
}

export interface IStatementSale {
  title: string;
  rows: IPaperRow[];
  instalments: IStatementInstalment[];
}

export interface IStatementPayment {
  on: string;
  how: string;
  reference?: string;
  amount: string;
  receipt?: string;
}

// The statement in words: the file, the screen and "Send as text" all come
// from it, so they can't differ.
export interface IStatementPaper {
  forLine: string;
  title: string;
  asAt: string;
  totals: IPaperRow[];
  sales: IStatementSale[];
  payments: IStatementPayment[];
  corrections: string[];
  held: IPaperRow[];
  checking: string[];
  notes: string[];
  company: Omit<IReceiptCompany, "logoFileId">;
}

export interface IStatementTotals {
  paidMinor: number;
  paidBackMinor: number;
  leftMinor: number;
  heldMinor: number;
}

export interface IStatementQuery {
  asOf?: string;
}

export interface IStatementFileParams {
  id: string;
  statementId: string;
}

export interface IPublicStatement {
  buyer: IBuyerRef;
  asOf: string;
  today: string;
  // None when there was nothing by that day; `why` says so in words.
  paper: IStatementPaper | null;
  why?: string;
}

// Made: its id is the activity entry that holds the day and the totals.
export interface IMadeStatement {
  id: string;
  asOf: string;
  madeOn: string;
  paper: IStatementPaper;
  // None for a buyer whose details were removed: there is no one to send it to.
  message?: IPaperMessage;
}

// What the activity entry holds of a statement; never the buyer's name.
export interface IStatementRecord {
  _id: Types.ObjectId;
  asOf: string;
  fingerprint: string;
  createdAt: Date;
}

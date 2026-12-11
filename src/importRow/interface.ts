import { Document, Types } from "mongoose";
import { DecisionBy, ImportConfidence, ImportField, ImportIssue, ImportRowDecision, ImportSkipReason, ImportValueSource } from "../importBatch/enum";

// One cell as it was in the file (text only: nothing is evaluated).
export interface IImportCell {
  column: string;
  text: string;
}

// What a field of the row says, where it came from, and whether code could
// read it. `text` is the source: the cell, or the words read from a photo.
export interface IImportFieldValue {
  field: ImportField;
  text: string;
  source: ImportValueSource;
  // The value read: a name, an E.164 phone, YYYY-MM-DD, or minor units.
  value?: string | number;
  // A photo reading's own confidence, 0 to 1.
  confidence?: number;
  ambiguous?: boolean;
  negative?: boolean;
}

// The values the row contributes, after conversion and after taking the
// buyer from the row above when a sheet only names them once (merged cells).
export interface IImportRowValues {
  buyerName?: string;
  phoneE164?: string;
  email?: string;
  unitLabel?: string;
  priceMinor?: number;
  planName?: string;
  saleDate?: string;
  paymentDate?: string;
  amountMinor?: number;
  reference?: string;
  notes?: string;
}

export interface IImportRowIssue {
  issue: ImportIssue;
  blocking: boolean;
  detail?: string;
}

export interface IImportCreated {
  buyerId?: Types.ObjectId;
  unitId?: Types.ObjectId;
  saleId?: Types.ObjectId;
  paymentId?: Types.ObjectId;
}

export interface IImportRow extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  batchId: Types.ObjectId;
  // Order in the batch, from 1.
  number: number;
  // Where it came from: "ledger.csv row 14" or "photo 2 line 7".
  ref: string;
  sourceRow?: number;
  block?: number;
  page?: number;
  line?: number;
  // Photos: the line's band on the page, for the crop shown beside it.
  top?: number;
  bottom?: number;
  cells: IImportCell[];
  fields: IImportFieldValue[];
  values: IImportRowValues;
  // Which row the buyer (and unit) were carried down from.
  inheritedFrom?: number;
  buyerKey?: string;
  saleKey?: string;
  issues: IImportRowIssue[];
  confidence: ImportConfidence;
  skipReason?: ImportSkipReason;
  decision: ImportRowDecision;
  decidedBy: DecisionBy;
  // Q51: "already verified against our records", ticked by an Owner/Admin.
  verified: boolean;
  edited: boolean;
  dryRunError?: string;
  created?: IImportCreated;
  importedAt?: Date;
  // Raw cells are personal data: removed with the row at this time (D11).
  purgeAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

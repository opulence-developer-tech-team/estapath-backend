import { Document, Types } from "mongoose";
import {
  DateOrder,
  BulkRowAction,
  ImportBatchStatus,
  ImportField,
  ImportIssue,
  ImportRowDecision,
  MappingSource,
  ImportJobKind,
  ImportJobState,
  ImportSourceKind,
  SheetFormat,
  UndoBlock,
} from "./enum";
import { ITermsInput } from "../ledger/interface";

export interface IImportFile {
  fileId: Types.ObjectId;
  name?: string;
  // Sheets: CSV or Excel. Photos: the page number, from 1.
  format?: SheetFormat;
  page?: number;
  // Photos: when the page was read (a page that failed is read again).
  readAt?: Date;
}

export interface IColumnMapping {
  column: string;
  header: string;
  field: ImportField;
}

export interface IBlockMapping {
  block: number;
  headerRow: number;
  columns: IColumnMapping[];
}

export interface IImportMapping {
  blocks: IBlockMapping[];
  // Who proposed the mapping shown: the AI, the header guess (when the AI
  // was unavailable), or the person, once they saved it.
  proposedBy: MappingSource;
}

// The reviewer's answer for a plan name in the file that matches no plan on
// the estate (D3): one of the estate's plans, or terms typed in.
export interface IPlanChoice {
  // As written in the file, compared without case or spacing.
  name: string;
  paymentPlanId?: Types.ObjectId;
  terms?: ITermsInput;
}

export interface IImportJob {
  kind: ImportJobKind;
  state: ImportJobState;
  // Who started it: the actor of everything the job records.
  by: Types.ObjectId;
  queuedAt: Date;
  startedAt?: Date;
  heartbeatAt?: Date;
  attempts: number;
}

export interface IImportProgress {
  kind: ImportJobKind;
  done: number;
  total: number;
}

export interface IImportCounts {
  rows: number;
  records: number;
  toImport: number;
  skipped: number;
  high: number;
  check: number;
  low: number;
  blocking: number;
  verified: number;
}

// Totals of the dry run (09 §6), as the ledger computed them. "If
// confirmed": every payment confirmed. "As imported": only those marked
// verified (Q51); the rest stay pending and count nowhere.
export interface IImportTotals {
  buyers: number;
  newBuyers: number;
  matchedBuyers: number;
  sales: number;
  payments: number;
  verifiedPayments: number;
  verifiedMinor: number;
  priceMinor: number;
  paidMinor: number;
  balanceMinor: number;
  overdueMinor: number;
  creditMinor: number;
  paidAsImportedMinor: number;
  balanceAsImportedMinor: number;
  overdueAsImportedMinor: number;
  rowsSkipped: number;
}

export interface IDryRunSale {
  unitLabel: string;
  priceMinor: number;
  paidMinor: number;
  balanceMinor: number;
  overdueMinor: number;
  creditMinor: number;
  instalments: { dueDate: string; amountDueMinor: number; paidMinor: number }[];
}

export interface IDryRunBuyer {
  key: string;
  name: string;
  phoneE164?: string;
  existingBuyerId?: Types.ObjectId;
  sales: IDryRunSale[];
  priceMinor: number;
  paidMinor: number;
  balanceMinor: number;
  overdueMinor: number;
  creditMinor: number;
  paidAsImportedMinor: number;
  // Paid more than the price, or credit created: shown at the top.
  flagged: boolean;
  error?: string;
}

export interface IDryRun {
  at: Date;
  // The batch's revision it ran on: confirm refuses a dry run of an older one.
  revision: number;
  ok: boolean;
  totals: IImportTotals;
  buyers: IDryRunBuyer[];
  errors: { rowNumber: number; message: string }[];
  durationMs: number;
}

export interface IImportResult {
  buyersCreated: number;
  buyersMatched: number;
  unitsCreated: number;
  sales: number;
  payments: number;
  verified: number;
  durationMs: number;
}

export interface IUndoBlocker {
  block: UndoBlock;
  message: string;
}

export interface IImportBatch extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  code: string;
  estateId: Types.ObjectId;
  kind: ImportSourceKind;
  status: ImportBatchStatus;
  files: IImportFile[];
  sheetNames: string[];
  sheet?: string;
  // SHA-256 of the normalised content: the same file twice is refused (09 §7.3).
  contentHash: string;
  dateOrder: DateOrder;
  currency: string;
  mapping?: IImportMapping;
  planChoices: IPlanChoice[];
  // Every change to rows, mapping or plan choices adds one.
  revision: number;
  counts: IImportCounts;
  dryRun?: IDryRun;
  job?: IImportJob;
  progress?: IImportProgress;
  // Shown until the next action: why the last background step stopped.
  notice?: string;
  aiRunIds: Types.ObjectId[];
  aiCostMicroUsd: number;
  confirmedBy?: Types.ObjectId;
  confirmedAt?: Date;
  importedAt?: Date;
  result?: IImportResult;
  undoneBy?: Types.ObjectId;
  undoneAt?: Date;
  undoReason?: string;
  filesPurgedAt?: Date;
  namesPurgedAt?: Date;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

// ---- requests ----------------------------------------------------------------

export interface IUploadImportQuery {
  estateId: string;
  kind: ImportSourceKind;
  name?: string;
  sheet?: string;
}

export interface IAddPageQuery {
  name?: string;
}

export interface ISaveMappingInput {
  blocks: { block: number; columns: { column: string; field: ImportField }[] }[];
  dateOrder: DateOrder;
}

export interface IPlanChoiceInput {
  name: string;
  paymentPlanId?: string;
  terms?: ITermsInput;
}

export interface IEditRowInput {
  values?: Partial<Record<ImportField, string>>;
  decision?: ImportRowDecision;
  verified?: boolean;
}

export interface IBulkRowsInput {
  // "Accept all High", "Skip all rows with this issue", "Mark all verified".
  action: BulkRowAction;
  issue?: ImportIssue;
}

export interface IUndoInput {
  reason: string;
}

export interface IListRowsQuery {
  confidence?: string;
  cursor?: string;
  limit?: number;
}

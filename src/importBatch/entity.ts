import mongoose, { Schema } from "mongoose";
import { IImportBatch } from "./interface";
import { DateOrder, ImportBatchStatus, ImportField, ImportJobKind, ImportJobState, ImportSourceKind, MappingSource, SheetFormat } from "./enum";
import { tenantPlugin } from "../plugins/tenant";
import { neverDeletedPlugin } from "../plugins/neverDeleted";
import { DepositType, InstalmentAmountRule, PlanFrequency } from "../paymentPlan/enum";
import { LEDGER_LIMITS } from "../ledger/constants";
import { moneyUtil } from "../utils/money";

const termsSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    depositType: { type: String, enum: Object.values(DepositType), required: true },
    depositMinor: { type: Number, validate: moneyUtil.minorValidator },
    depositBasisPoints: { type: Number, min: 0, max: 10_000 },
    instalmentCount: { type: Number, required: true, min: 0, max: LEDGER_LIMITS.instalmentCount },
    instalmentAmountRule: { type: String, enum: Object.values(InstalmentAmountRule), required: true },
    instalmentAmountMinor: { type: Number, validate: moneyUtil.minorValidator },
    frequency: { type: String, enum: Object.values(PlanFrequency), required: true },
  },
  { _id: false }
);

const minor = { type: Number, default: 0 };

// One import (09 §3). Kept for good: its totals and who confirmed it are the
// record of where imported money came from. Its rows go after 90 days.
const importBatchSchema = new Schema<IImportBatch>(
  {
    code: { type: String, required: true, match: /^IMP-\d{4,}$/, immutable: true },
    estateId: { type: Schema.Types.ObjectId, ref: "Estate", required: true },
    kind: { type: String, enum: Object.values(ImportSourceKind), required: true, immutable: true },
    status: { type: String, enum: Object.values(ImportBatchStatus), required: true },
    files: {
      type: [
        {
          _id: false,
          fileId: { type: Schema.Types.ObjectId, ref: "StoredFile", required: true },
          name: { type: String, maxlength: 200 },
          format: { type: String, enum: Object.values(SheetFormat) },
          page: { type: Number, min: 1 },
          readAt: { type: Date },
        },
      ],
      default: [],
    },
    sheetNames: { type: [String], default: [] },
    sheet: { type: String, maxlength: 200 },
    contentHash: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
    dateOrder: { type: String, enum: Object.values(DateOrder), required: true },
    currency: { type: String, required: true, match: /^[A-Z]{3}$/ },
    mapping: {
      blocks: [
        {
          _id: false,
          block: { type: Number, required: true },
          headerRow: { type: Number, required: true },
          columns: [
            {
              _id: false,
              column: { type: String, required: true, maxlength: 3 },
              header: { type: String, maxlength: 200, default: "" },
              field: { type: String, enum: Object.values(ImportField), required: true },
            },
          ],
        },
      ],
      proposedBy: { type: String, enum: Object.values(MappingSource) },
    },
    planChoices: {
      type: [{ _id: false, name: { type: String, required: true, maxlength: 80 }, paymentPlanId: { type: Schema.Types.ObjectId, ref: "PaymentPlan" }, terms: termsSchema }],
      default: [],
    },
    revision: { type: Number, default: 0, required: true },
    counts: {
      rows: { type: Number, default: 0 },
      records: { type: Number, default: 0 },
      toImport: { type: Number, default: 0 },
      skipped: { type: Number, default: 0 },
      high: { type: Number, default: 0 },
      check: { type: Number, default: 0 },
      low: { type: Number, default: 0 },
      blocking: { type: Number, default: 0 },
      verified: { type: Number, default: 0 },
    },
    dryRun: { type: Schema.Types.Mixed },
    job: {
      kind: { type: String, enum: Object.values(ImportJobKind) },
      state: { type: String, enum: Object.values(ImportJobState) },
      by: { type: Schema.Types.ObjectId, ref: "User" },
      queuedAt: Date,
      startedAt: Date,
      heartbeatAt: Date,
      attempts: { type: Number },
    },
    progress: {
      kind: { type: String, enum: Object.values(ImportJobKind) },
      done: Number,
      total: Number,
    },
    notice: { type: String, maxlength: 500 },
    aiRunIds: { type: [{ type: Schema.Types.ObjectId, ref: "AiRun" }], default: [] },
    aiCostMicroUsd: minor,
    confirmedBy: { type: Schema.Types.ObjectId, ref: "User" },
    confirmedAt: Date,
    importedAt: Date,
    result: { type: Schema.Types.Mixed },
    undoneBy: { type: Schema.Types.ObjectId, ref: "User" },
    undoneAt: Date,
    undoReason: { type: String, maxlength: 300 },
    // Kept for a time only (18 §E8): the original files, then the names in the trial run.
    filesPurgedAt: Date,
    namesPurgedAt: Date,
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  },
  { timestamps: true, minimize: false }
);

importBatchSchema.plugin(tenantPlugin);
importBatchSchema.plugin(neverDeletedPlugin);

importBatchSchema.index({ organizationId: 1, code: 1 }, { unique: true });
importBatchSchema.index({ organizationId: 1, createdAt: -1 });
importBatchSchema.index({ organizationId: 1, contentHash: 1 });
// The worker's queue: the oldest waiting job across organisations.
importBatchSchema.index({ "job.state": 1, "job.queuedAt": 1 }, { partialFilterExpression: { "job.state": { $exists: true } } });

export const ImportBatch = mongoose.model<IImportBatch>("ImportBatch", importBatchSchema);

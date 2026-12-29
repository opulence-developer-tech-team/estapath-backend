import mongoose, { Schema } from "mongoose";
import { IImportRow } from "./interface";
import { DecisionBy, ImportConfidence, ImportField, ImportIssue, ImportRowDecision, ImportSkipReason, ImportValueSource } from "../importBatch/enum";
import { tenantPlugin } from "../plugins/tenant";

const TEXT = 500;

// One source row or photo line of an import (09 §3). Not a record of
// money: until the import, nothing here exists anywhere else.
const importRowSchema = new Schema<IImportRow>(
  {
    batchId: { type: Schema.Types.ObjectId, ref: "ImportBatch", required: true, immutable: true },
    number: { type: Number, required: true, min: 1 },
    ref: { type: String, required: true, maxlength: 200 },
    sourceRow: { type: Number },
    block: { type: Number },
    page: { type: Number },
    line: { type: Number },
    top: { type: Number, min: 0, max: 1 },
    bottom: { type: Number, min: 0, max: 1 },
    cells: { type: [{ _id: false, column: { type: String, required: true, maxlength: 3 }, text: { type: String, maxlength: TEXT, default: "" } }], default: [] },
    fields: {
      type: [
        {
          _id: false,
          field: { type: String, enum: Object.values(ImportField), required: true },
          text: { type: String, maxlength: TEXT, default: "" },
          source: { type: String, enum: Object.values(ImportValueSource), required: true },
          value: { type: Schema.Types.Mixed },
          confidence: { type: Number, min: 0, max: 1 },
          ambiguous: { type: Boolean },
          negative: { type: Boolean },
        },
      ],
      default: [],
    },
    values: {
      buyerName: String,
      phoneE164: String,
      email: String,
      unitLabel: String,
      priceMinor: Number,
      planName: String,
      saleDate: String,
      paymentDate: String,
      amountMinor: Number,
      reference: String,
      notes: { type: String, maxlength: TEXT },
    },
    inheritedFrom: { type: Number },
    buyerKey: { type: String },
    saleKey: { type: String },
    issues: {
      type: [{ _id: false, issue: { type: String, enum: Object.values(ImportIssue), required: true }, blocking: { type: Boolean, required: true }, detail: { type: String, maxlength: 300 } }],
      default: [],
    },
    confidence: { type: String, enum: Object.values(ImportConfidence), required: true },
    skipReason: { type: String, enum: Object.values(ImportSkipReason) },
    decision: { type: String, enum: Object.values(ImportRowDecision), required: true },
    decidedBy: { type: String, enum: Object.values(DecisionBy), required: true, default: DecisionBy.Rules },
    verified: { type: Boolean, default: false, required: true },
    edited: { type: Boolean, default: false, required: true },
    dryRunError: { type: String, maxlength: 300 },
    created: {
      buyerId: { type: Schema.Types.ObjectId, ref: "Buyer" },
      unitId: { type: Schema.Types.ObjectId, ref: "Unit" },
      saleId: { type: Schema.Types.ObjectId, ref: "Sale" },
      paymentId: { type: Schema.Types.ObjectId, ref: "Payment" },
    },
    importedAt: { type: Date },
    purgeAt: { type: Date },
  },
  { timestamps: true }
);

importRowSchema.plugin(tenantPlugin);

importRowSchema.index({ organizationId: 1, batchId: 1, number: 1 }, { unique: true });
importRowSchema.index({ organizationId: 1, batchId: 1, confidence: 1, number: 1 });
// D11 and 09 §7.2: rows go when their batch's time is up.
importRowSchema.index({ purgeAt: 1 }, { expireAfterSeconds: 0 });

// Phase 8.1: the rows a buyer came from, when their details are removed (18 §H).
importRowSchema.index({ organizationId: 1, "created.buyerId": 1 }, { partialFilterExpression: { "created.buyerId": { $exists: true } }, name: "row_buyer" });

export const ImportRow = mongoose.model<IImportRow>("ImportRow", importRowSchema);

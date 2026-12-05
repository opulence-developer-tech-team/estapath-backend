import mongoose, { Schema } from "mongoose";
import { ISaleAccount } from "./interface";
import { tenantPlugin } from "../plugins/tenant";
import { neverDeletedPlugin } from "../plugins/neverDeleted";
import { CALENDAR_DATE, LEDGER_LIMITS } from "../ledger/constants";
import { moneyUtil } from "../utils/money";

const minor = { type: Number, required: true, validate: moneyUtil.minorValidator };

// A sale's latest figures and its lock (07 §5). Only ledgerService writes it,
// always with { version: v } in the filter; it can be rebuilt from the
// ledger at any time. Never deleted. Overdue is computed when read.
const saleAccountSchema = new Schema<ISaleAccount>(
  {
    saleId: { type: Schema.Types.ObjectId, ref: "Sale", required: true, immutable: true },
    version: { type: Number, required: true, min: 0 },
    currency: { type: String, required: true, match: /^[A-Z]{3}$/ },
    scheduleVersionId: { type: Schema.Types.ObjectId, ref: "ScheduleVersion", required: true },
    paidMinor: minor,
    balanceMinor: minor,
    creditMinor: minor,
    refundedMinor: minor,
    reversedMinor: minor,
    instalments: {
      type: [
        {
          _id: false,
          instalmentId: { type: Schema.Types.ObjectId, ref: "Instalment", required: true },
          sequence: { type: Number, required: true },
          dueDate: { type: String, required: true, match: CALENDAR_DATE },
          amountDueMinor: minor,
          paidMinor: minor,
        },
      ],
      validate: { validator: (rows: unknown[]) => rows.length <= LEDGER_LIMITS.instalmentsPerSchedule, message: "At most 241 instalments." },
    },
    nextDueDate: { type: String, match: CALENDAR_DATE },
    isFullyPaid: { type: Boolean, required: true },
    isActive: { type: Boolean, required: true },
    lastOperationId: { type: String, required: true },
    rebuiltAt: { type: Date },
  },
  { timestamps: true }
);

saleAccountSchema.plugin(tenantPlugin);
saleAccountSchema.plugin(neverDeletedPlugin);

saleAccountSchema.index({ saleId: 1 }, { unique: true });
saleAccountSchema.index({ organizationId: 1, isFullyPaid: 1, nextDueDate: 1 });

export const SaleAccount = mongoose.model<ISaleAccount>("SaleAccount", saleAccountSchema);

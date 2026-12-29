import mongoose, { Schema } from "mongoose";
import { BUYER_LIMITS } from "../buyer/constants";
import { LEDGER_LIMITS } from "../ledger/constants";
import { neverDeletedPlugin } from "../plugins/neverDeleted";
import { tenantPlugin } from "../plugins/tenant";
import { E164_REGEX } from "../utils/phone";
import { RemovalStep } from "./enum";
import { IBuyerRemoval, IIdentityRecord } from "./interface";

const lockedSchema = new Schema<IIdentityRecord>(
  {
    name: { type: String, maxlength: BUYER_LIMITS.name },
    phoneE164: { type: String, match: E164_REGEX },
    senderNames: { type: [{ type: String, maxlength: LEDGER_LIMITS.senderName }], default: undefined },
    receiptFileIds: { type: [{ type: Schema.Types.ObjectId, ref: "StoredFile" }], default: undefined },
  },
  { _id: false }
);

// A buyer whose personal details were removed (18 §E). The locked record is
// read only by an Owner/Admin who gives a reason, and never by a search or a
// download.
const buyerRemovalSchema = new Schema<IBuyerRemoval>(
  {
    buyerId: { type: Schema.Types.ObjectId, ref: "Buyer", required: true, immutable: true },
    requestedBy: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    requestedAt: { type: Date, required: true, immutable: true },
    hadMoneyConfirmed: { type: Boolean, required: true },
    step: { type: String, enum: Object.values(RemovalStep), required: true },
    dueAt: { type: Date },
    finishedAt: { type: Date },
    listedAt: { type: Date },
    importIds: { type: [{ type: Schema.Types.ObjectId, ref: "ImportBatch" }], default: [] },
    sharedUntil: { type: Date },
    locked: { type: lockedSchema },
    eraseAt: { type: Date },
    erasedAt: { type: Date },
  },
  { timestamps: true }
);

buyerRemovalSchema.plugin(tenantPlugin);
buyerRemovalSchema.plugin(neverDeletedPlugin, { message: "The record of a removal is never deleted." });

// Two people removing the same buyer at once: one removal.
buyerRemovalSchema.index({ organizationId: 1, buyerId: 1 }, { unique: true });
buyerRemovalSchema.index({ organizationId: 1, requestedAt: -1 });
// The worker's next one, and the locked records whose time is up.
buyerRemovalSchema.index({ dueAt: 1 }, { partialFilterExpression: { dueAt: { $exists: true } } });
buyerRemovalSchema.index({ eraseAt: 1 }, { partialFilterExpression: { eraseAt: { $exists: true } } });

export const BuyerRemoval = mongoose.model<IBuyerRemoval>("BuyerRemoval", buyerRemovalSchema);

import mongoose, { Schema } from "mongoose";
import { IIssuedReceipt, IIssuedReceiptParty, IReceiptFacts } from "./interface";
import { ReceiptReason } from "./enum";
import { ISSUED_RECEIPT, RECEIPT_NUMBER } from "./constants";
import { PaymentMethod } from "../payment/enum";
import { tenantPlugin } from "../plugins/tenant";
import { appendOnlyPlugin } from "../plugins/appendOnly";
import { neverDeletedPlugin } from "../plugins/neverDeleted";
import { CALENDAR_DATE } from "../ledger/constants";
import { moneyUtil } from "../utils/money";

const minor = { type: Number, validate: moneyUtil.minorValidator };
const date = { type: String, match: CALENDAR_DATE };
const text = { type: String, maxlength: ISSUED_RECEIPT.text };

const factsSchema = new Schema<IReceiptFacts>(
  {
    amountMinor: { ...minor, required: true, min: 1 },
    currency: { type: String, required: true, match: /^[A-Z]{3}$/ },
    symbol: { type: String, required: true, maxlength: 8 },
    digits: { type: Number, required: true, min: 0, max: 4 },
    amountInWords: { ...text, required: true },
    paidOn: { ...date, required: true },
    madeOn: { ...date, required: true },
    method: { type: String, enum: Object.values(PaymentMethod), required: true },
    reference: text,
    estateName: text,
    unitLabel: text,
    heldMinor: minor,
    paidAheadMinor: minor,
    paidBack: { type: [new Schema({ amountMinor: { ...minor, required: true }, on: { ...date, required: true } }, { _id: false })], default: [] },
    saleCancelledOn: date,
    leftMinor: minor,
    company: {
      name: { ...text, required: true },
      phone: text,
      address: text,
      registrationNumber: text,
      logoFileId: { type: Schema.Types.ObjectId, ref: "StoredFile" },
    },
  },
  { _id: false }
);

// A receipt made for a buyer (17 §A2): what it said, copied when it was made
// and never changed. Whether it is still true is worked out from the
// payment each time, never kept here.
const issuedReceiptSchema = new Schema<IIssuedReceipt>(
  {
    paymentId: { type: Schema.Types.ObjectId, ref: "Payment", required: true },
    buyerId: { type: Schema.Types.ObjectId, ref: "Buyer", required: true },
    saleId: { type: Schema.Types.ObjectId, ref: "Sale" },
    matchedSaleId: { type: Schema.Types.ObjectId, ref: "Sale" },
    number: { type: String, required: true, match: RECEIPT_NUMBER },
    version: { type: Number, required: true, min: 1 },
    reason: { type: String, enum: Object.values(ReceiptReason), required: true },
    replacesReceiptId: { type: Schema.Types.ObjectId, ref: "IssuedReceipt" },
    replacesNumber: { type: String, match: RECEIPT_NUMBER },
    reversedMinor: { ...minor, required: true },
    refundedMinor: { ...minor, required: true },
    facts: { type: factsSchema, required: true },
    layout: { type: Number, required: true, min: 1 },
    madeByUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

issuedReceiptSchema.plugin(tenantPlugin);
issuedReceiptSchema.plugin(appendOnlyPlugin);

issuedReceiptSchema.pre("validate", function (this: IIssuedReceipt) {
  if ((this.reason === ReceiptReason.First) === Boolean(this.replacesReceiptId)) this.invalidate("reason", "Only the first receipt replaces nothing.");
  if (Boolean(this.replacesReceiptId) !== Boolean(this.replacesNumber)) this.invalidate("replacesNumber", "A replacement prints the number it replaces.");
});

issuedReceiptSchema.index({ organizationId: 1, number: 1 }, { unique: true, name: "issued_receipt_number" });
// Two people asking at once make one receipt, not two (17 §A3).
issuedReceiptSchema.index({ paymentId: 1, version: 1 }, { unique: true, name: "issued_receipt_version" });
issuedReceiptSchema.index({ organizationId: 1, buyerId: 1, createdAt: -1 });

export const IssuedReceipt = mongoose.model<IIssuedReceipt>("IssuedReceipt", issuedReceiptSchema);

// The names on it, kept apart as PaymentParty's are: only a deletion request
// may overwrite them (Q48).
const issuedReceiptPartySchema = new Schema<IIssuedReceiptParty>(
  {
    receiptId: { type: Schema.Types.ObjectId, ref: "IssuedReceipt", required: true, immutable: true },
    buyerId: { type: Schema.Types.ObjectId, ref: "Buyer", required: true, immutable: true },
    buyerName: { type: String, required: true, maxlength: ISSUED_RECEIPT.name },
    confirmedByName: { type: String, maxlength: ISSUED_RECEIPT.name },
    anonymisedAt: { type: Date },
  },
  { timestamps: true }
);

issuedReceiptPartySchema.plugin(tenantPlugin);
issuedReceiptPartySchema.plugin(neverDeletedPlugin);

issuedReceiptPartySchema.index({ receiptId: 1 }, { unique: true });
issuedReceiptPartySchema.index({ organizationId: 1, buyerId: 1 });

export const IssuedReceiptParty = mongoose.model<IIssuedReceiptParty>("IssuedReceiptParty", issuedReceiptPartySchema);

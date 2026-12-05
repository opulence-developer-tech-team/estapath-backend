import mongoose, { Schema } from "mongoose";
import { IBuyerContact } from "./interface";
import { ContactChannel, ContactSource } from "./enum";
import { tenantPlugin } from "../plugins/tenant";

// The ways to reach a buyer (07 §4). A phone number is one contact each for
// WhatsApp, SMS and calls, so each can be opted out of on its own.
const buyerContactSchema = new Schema<IBuyerContact>(
  {
    buyerId: { type: Schema.Types.ObjectId, ref: "Buyer", required: true, immutable: true },
    channel: { type: String, enum: Object.values(ContactChannel), required: true },
    address: { type: String, required: true, trim: true, maxlength: 120 },
    isPreferred: { type: Boolean, default: false, required: true },
    optedOut: { type: Boolean, default: false, required: true },
    optedOutAt: { type: Date },
    verified: { type: Boolean, default: false, required: true },
    source: { type: String, enum: Object.values(ContactSource), default: ContactSource.Manual, required: true },
    active: { type: Boolean, default: true, required: true },
  },
  { timestamps: true }
);

buyerContactSchema.plugin(tenantPlugin);

// One active buyer per channel and address in an organisation.
buyerContactSchema.index(
  { organizationId: 1, channel: 1, address: 1 },
  { name: "buyer_contact_unique", unique: true, partialFilterExpression: { active: true } }
);
buyerContactSchema.index({ organizationId: 1, buyerId: 1 });

export const BuyerContact = mongoose.model<IBuyerContact>("BuyerContact", buyerContactSchema);

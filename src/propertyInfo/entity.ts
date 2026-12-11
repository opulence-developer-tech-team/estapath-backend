import crypto from "node:crypto";
import mongoose, { Query, Schema, Types } from "mongoose";
import { IPropertyInfoContent, IPropertyInfoVersion } from "./interface";
import { FeeTiming, InfrastructureStatus, PropertyInfoStatus, TitleDocumentStatus, VideoHost, Weekday } from "./enum";
import { PhotoKind } from "../estatePhoto/enum";
import { VIDEO_URL_MAX } from "./media";
import { UnitType } from "../unit/enum";
import { tenantPlugin } from "../plugins/tenant";
import { AppError } from "../utils/error";
import { moneyUtil } from "../utils/money";
import { houseSchema } from "../unit/house";

const line = (fields: Record<string, unknown>) => new Schema(fields, { _id: false });
const max = (limit: number) => ({ validator: (value: unknown[]) => value.length <= limit, message: `At most ${limit} entries.` });

const contentSchema = new Schema<IPropertyInfoContent>(
  {
    prices: {
      type: [
        line({
          unitType: { type: String, enum: Object.values(UnitType), required: true },
          sizeLabel: { type: String, trim: true, maxlength: 60 },
          house: { type: houseSchema },
          priceMinor: { type: Number, required: true, validate: moneyUtil.minorValidator },
          currency: { type: String, required: true, match: /^[A-Z]{3}$/ },
          note: { type: String, trim: true, maxlength: 300 },
        }),
      ],
      validate: max(50),
    },
    paymentPlans: {
      type: [line({ paymentPlanId: { type: Schema.Types.ObjectId, ref: "PaymentPlan", required: true }, summary: { type: String, required: true, maxlength: 300 } })],
      validate: max(20),
    },
    titleDocuments: {
      type: [
        line({
          type: { type: String, required: true, maxlength: 40 },
          status: { type: String, enum: Object.values(TitleDocumentStatus), required: true },
          note: { type: String, trim: true, maxlength: 300 },
        }),
      ],
      validate: max(20),
    },
    infrastructure: {
      type: [
        line({
          item: { type: String, required: true, trim: true, maxlength: 120 },
          status: { type: String, enum: Object.values(InfrastructureStatus), required: true },
          note: { type: String, trim: true, maxlength: 300 },
        }),
      ],
      validate: max(30),
    },
    inspection: {
      days: { type: [{ type: String, enum: Object.values(Weekday) }], default: [] },
      times: { type: String, trim: true, maxlength: 120 },
      meetingPoint: { type: String, trim: true, maxlength: 300 },
      videoAvailable: { type: Boolean, default: false },
    },
    approvedOffers: {
      type: [line({ code: { type: String, trim: true, maxlength: 40 }, description: { type: String, required: true, maxlength: 300 }, validUntil: { type: Date } })],
      validate: max(20),
    },
    faqs: {
      type: [
        line({
          key: { type: String, match: /^[a-z_]+$/, maxlength: 40 },
          question: { type: String, required: true, maxlength: 300 },
          answer: { type: String, default: "", maxlength: 2000 },
        }),
      ],
      validate: max(50),
    },
    locationDescription: { type: String, trim: true, maxlength: 2000 },
    included: { type: [{ type: String, trim: true, maxlength: 120 }], default: [], validate: max(30) },
    extraFees: {
      type: [
        line({
          name: { type: String, required: true, trim: true, maxlength: 80 },
          amountMinor: { type: Number, required: true, validate: moneyUtil.minorValidator },
          currency: { type: String, required: true, match: /^[A-Z]{3}$/ },
          whenPaid: { type: String, enum: Object.values(FeeTiming), required: true },
          note: { type: String, trim: true, maxlength: 300 },
        }),
      ],
      validate: max(20),
    },
    noExtraFees: { type: Boolean, default: false },
    photos: {
      type: [
        line({
          photoId: { type: Schema.Types.ObjectId, ref: "EstatePhoto", required: true },
          caption: { type: String, trim: true, maxlength: 140 },
          kind: { type: String, enum: Object.values(PhotoKind), required: true },
        }),
      ],
      default: [],
      validate: max(20),
    },
    videos: {
      type: [
        line({
          url: { type: String, required: true, trim: true, maxlength: VIDEO_URL_MAX, match: /^https:\/\/\S+$/ },
          title: { type: String, required: true, trim: true, maxlength: 120 },
          host: { type: String, enum: Object.values(VideoHost), required: true },
        }),
      ],
      default: [],
      validate: max(10),
    },
  },
  { _id: false }
);

// One numbered version of an estate's property information. Drafts are
// edited; an approved version never changes again (editing starts a new
// draft); a draft that isn't wanted is discarded, never deleted (07 §3).
const propertyInfoVersionSchema = new Schema<IPropertyInfoVersion>(
  {
    estateId: { type: Schema.Types.ObjectId, ref: "Estate", required: true, immutable: true },
    version: { type: Number, required: true, min: 1, immutable: true },
    status: { type: String, enum: Object.values(PropertyInfoStatus), default: PropertyInfoStatus.Draft, required: true },
    basedOnVersionId: { type: Schema.Types.ObjectId, ref: "PropertyInfoVersion", immutable: true },
    content: { type: contentSchema, required: true, default: () => ({}) },
    contentHash: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User" },
    approvedAt: { type: Date },
  },
  { timestamps: true }
);

// The same content always gives the same text: keys sorted, dates as ISO
// strings, ids as hex, empty values left out.
const canonical = (value: unknown): unknown => {
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Types.ObjectId) return value.toHexString();
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .filter((key) => (value as Record<string, unknown>)[key] != null)
        .map((key) => [key, canonical((value as Record<string, unknown>)[key])])
    );
  }
  return value;
};

// SHA-256 of the content, so the AI's answers can name exactly which
// approved information they came from, and a copy can be compared.
export const hashContent = (content: unknown) => crypto.createHash("sha256").update(JSON.stringify(canonical(content))).digest("hex");

propertyInfoVersionSchema.pre("validate", function () {
  this.contentHash = hashContent(this.toObject().content);
});

// Remember the status as loaded, so a save can tell an approved version.
propertyInfoVersionSchema.post("init", function () {
  this.$locals.loadedStatus = this.status;
});

const IMMUTABLE = "An approved version of the property information can never change. Edit it to start a new draft.";

propertyInfoVersionSchema.pre("save", function () {
  if (!this.isNew && this.$locals.loadedStatus === PropertyInfoStatus.Approved) throw new AppError(409, IMMUTABLE);
});

// Updates through queries never touch an approved version.
propertyInfoVersionSchema.pre(
  ["updateOne", "updateMany", "findOneAndUpdate", "replaceOne", "findOneAndReplace"],
  function (this: Query<unknown, unknown>) {
    this.and([{ status: { $ne: PropertyInfoStatus.Approved } }]);
  }
);

propertyInfoVersionSchema.pre(["deleteOne", "deleteMany", "findOneAndDelete"], function () {
  throw new AppError(500, "Property information versions are never deleted; discard a draft instead.");
});

propertyInfoVersionSchema.plugin(tenantPlugin);

propertyInfoVersionSchema.index({ organizationId: 1, estateId: 1, version: 1 }, { unique: true });
propertyInfoVersionSchema.index({ organizationId: 1, estateId: 1, status: 1, version: -1 });
// At most one open draft per estate, enforced by the database.
propertyInfoVersionSchema.index(
  { organizationId: 1, estateId: 1 },
  { name: "property_info_one_draft", unique: true, partialFilterExpression: { status: PropertyInfoStatus.Draft } }
);

export const PropertyInfoVersion = mongoose.model<IPropertyInfoVersion>("PropertyInfoVersion", propertyInfoVersionSchema);

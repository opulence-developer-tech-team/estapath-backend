import mongoose, { Schema } from "mongoose";
import { tenantPlugin } from "../../src/plugins/tenant";
import { appendOnlyPlugin } from "../../src/plugins/appendOnly";
import { softDeletePlugin } from "../../src/plugins/softDelete";
import { ITestEntry, ITestRecord, ITestTag, ITestWidget } from "./interface";

// Small models that exercise one plugin each, so plugin tests do not depend
// on the business entities.

const testTagSchema = new Schema<ITestTag>({ name: { type: String, required: true } });
testTagSchema.plugin(tenantPlugin);
export const TestTag = mongoose.model<ITestTag>("TestTag", testTagSchema);

const testWidgetSchema = new Schema<ITestWidget>({
  name: { type: String, required: true },
  count: { type: Number, default: 0 },
  tagId: { type: Schema.Types.ObjectId, ref: "TestTag" },
});
testWidgetSchema.plugin(tenantPlugin);
export const TestWidget = mongoose.model<ITestWidget>("TestWidget", testWidgetSchema);

const testEntrySchema = new Schema<ITestEntry>({ amount: { type: Number, required: true } });
testEntrySchema.plugin(appendOnlyPlugin);
export const TestEntry = mongoose.model<ITestEntry>("TestEntry", testEntrySchema);

const testRecordSchema = new Schema<ITestRecord>({ name: { type: String, required: true } });
testRecordSchema.plugin(softDeletePlugin);
export const TestRecord = mongoose.model<ITestRecord>("TestRecord", testRecordSchema);

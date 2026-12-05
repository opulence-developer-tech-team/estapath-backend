import { Types } from "mongoose";
import { beforeEach, describe, expect, it } from "vitest";
import { TestRecord } from "../helpers/models";
import { clearDatabase } from "../helpers/db";
import { AppError } from "../../src/utils/error";
import { ISoftDeleteFields } from "../../src/plugins/interface";

// Spec §8a.8: business records are soft-deleted, never removed.
describe("softDeletePlugin", () => {
  beforeEach(clearDatabase);

  it("hides soft-deleted documents from reads, counts and aggregates", async () => {
    await TestRecord.create({ name: "kept" });
    const gone = await TestRecord.create({ name: "gone" });
    const deletedBy = new Types.ObjectId();
    await (gone as unknown as { softDelete: (by: Types.ObjectId) => Promise<unknown> }).softDelete(deletedBy);

    expect((await TestRecord.find().lean()).map((r) => r.name)).toEqual(["kept"]);
    expect(await TestRecord.countDocuments()).toBe(1);
    expect(await TestRecord.aggregate([{ $count: "n" }])).toEqual([{ n: 1 }]);

    const withDeleted = await TestRecord.findById(gone._id, null, { withDeleted: true }).lean<ISoftDeleteFields>();
    expect(withDeleted).toMatchObject({ isDeleted: true, deletedBy });
    expect(withDeleted?.deletedAt).toBeInstanceOf(Date);
  });

  it("refuses hard deletes", async () => {
    const record = await TestRecord.create({ name: "x" });
    await expect(TestRecord.deleteOne({ _id: record._id }).exec()).rejects.toBeInstanceOf(AppError);
    await expect(TestRecord.deleteMany({}).exec()).rejects.toBeInstanceOf(AppError);
    await expect(TestRecord.findOneAndDelete({ _id: record._id }).exec()).rejects.toBeInstanceOf(AppError);
    // bulkWrite and document.deleteOne skip the query hooks (found in P4-S1).
    await expect(TestRecord.bulkWrite([{ deleteOne: { filter: { _id: record._id } } }])).rejects.toBeInstanceOf(AppError);
    await expect(TestRecord.bulkWrite([{ deleteMany: { filter: {} } }])).rejects.toBeInstanceOf(AppError);
    await expect(record.deleteOne()).rejects.toBeInstanceOf(AppError);
    expect(await TestRecord.countDocuments()).toBe(1);
  });
});

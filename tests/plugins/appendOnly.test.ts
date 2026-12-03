import { beforeEach, describe, expect, it } from "vitest";
import { TestEntry } from "../helpers/models";
import { clearDatabase } from "../helpers/db";
import { ITestEntry } from "../helpers/interface";
import { AppendOnlyViolationError } from "../../src/utils/error";

// Spec §8a.2: financial and audit history is written once, never changed.
const refused = (promise: PromiseLike<unknown>) => expect(promise).rejects.toBeInstanceOf(AppendOnlyViolationError);

describe("appendOnlyPlugin", () => {
  beforeEach(clearDatabase);

  it("allows create, insertMany and bulkWrite inserts", async () => {
    await TestEntry.create({ amount: 1 });
    await TestEntry.insertMany([{ amount: 2 }]);
    await TestEntry.bulkWrite([{ insertOne: { document: { amount: 3 } as ITestEntry } }]);
    expect(await TestEntry.countDocuments()).toBe(3);
  });

  it("refuses every query update, replace and delete", async () => {
    const entry = await TestEntry.create({ amount: 1 });
    await refused(TestEntry.updateOne({ _id: entry._id }, { amount: 9 }).exec());
    await refused(TestEntry.updateMany({}, { amount: 9 }).exec());
    await refused(TestEntry.findOneAndUpdate({ _id: entry._id }, { amount: 9 }).exec());
    await refused(TestEntry.findOneAndReplace({ _id: entry._id }, { amount: 9 }).exec());
    await refused(TestEntry.replaceOne({ _id: entry._id }, { amount: 9 }).exec());
    await refused(TestEntry.deleteOne({ _id: entry._id }).exec());
    await refused(TestEntry.deleteMany({}).exec());
    await refused(TestEntry.findOneAndDelete({ _id: entry._id }).exec());
    expect((await TestEntry.findById(entry._id).lean())?.amount).toBe(1);
  });

  it("refuses saving, updating or deleting an existing document", async () => {
    const entry = await TestEntry.create({ amount: 1 });
    entry.amount = 5;
    await refused(entry.save());
    await refused(entry.updateOne({ amount: 5 }).exec());
    await refused(entry.deleteOne());
  });

  it("refuses bulkWrite updates and deletes", async () => {
    const entry = await TestEntry.create({ amount: 1 });
    await refused(TestEntry.bulkWrite([{ updateOne: { filter: { _id: entry._id }, update: { amount: 2 } } }]));
    await refused(TestEntry.bulkWrite([{ deleteOne: { filter: { _id: entry._id } } }]));
    expect(await TestEntry.countDocuments()).toBe(1);
  });
});

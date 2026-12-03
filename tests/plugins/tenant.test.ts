import { AnyBulkWriteOperation, Types } from "mongoose";
import { beforeEach, describe, expect, it } from "vitest";
import { TestTag, TestWidget } from "../helpers/models";
import { clearDatabase } from "../helpers/db";
import { requestContext } from "../../src/utils/requestContext";
import { TenantViolationError } from "../../src/utils/error";
import { UnscopedReason } from "../../src/utils/enum";
import { ITestWidget } from "../helpers/interface";

// Correction 1: tenant isolation through the request context, on every path
// Mongoose has. Two organisations, A and B, each with their own data.
const orgA = new Types.ObjectId();
const orgB = new Types.ObjectId();

// Awaited inside the context: a Mongoose query only runs when awaited, so
// returning it un-awaited would run it outside the organisation.
const asA = <T>(fn: () => PromiseLike<T>) => requestContext.runInOrganization(orgA, async () => await fn());
const asB = <T>(fn: () => PromiseLike<T>) => requestContext.runInOrganization(orgB, async () => await fn());

const rejectsAsTenantViolation = (promise: Promise<unknown>) => expect(promise).rejects.toBeInstanceOf(TenantViolationError);

let widgetA: Types.ObjectId;
let widgetB: Types.ObjectId;
let tagA: Types.ObjectId;
let tagB: Types.ObjectId;

beforeEach(async () => {
  await clearDatabase();
  tagA = (await asA(() => TestTag.create({ name: "tag A" })))._id;
  tagB = (await asB(() => TestTag.create({ name: "tag B" })))._id;
  widgetA = (await asA(() => TestWidget.create({ name: "widget A", tagId: tagA })))._id;
  widgetB = (await asB(() => TestWidget.create({ name: "widget B", tagId: tagB })))._id;
});

describe("context", () => {
  it("refuses any query with no organisation in the context", async () => {
    await rejectsAsTenantViolation(TestWidget.find().exec());
    await rejectsAsTenantViolation(TestWidget.create({ name: "orphan" }));
  });

  it("refuses queries in a platform context", async () => {
    await rejectsAsTenantViolation(requestContext.runAsPlatform(() => TestWidget.find().exec()));
  });

  it("does not leak a nested organisation back into the caller", async () => {
    await asA(async () => {
      await asB(async () => expect(requestContext.getOrganizationId()).toEqual(orgB));
      expect(requestContext.getOrganizationId()).toEqual(orgA);
    });
  });
});

describe("create and save", () => {
  it("sets organizationId from the context", async () => {
    const created = await asA(() => TestWidget.create({ name: "new" }));
    expect(created.organizationId).toEqual(orgA);
  });

  it("refuses a document naming another organisation", async () => {
    await rejectsAsTenantViolation(asA(() => TestWidget.create({ name: "x", organizationId: orgB })));
  });

  it("refuses saving another organisation's document", async () => {
    const foreign = await asB(() => TestWidget.findById(widgetB).orFail().exec());
    foreign.name = "changed by A";
    await rejectsAsTenantViolation(asA(() => foreign.save()));
  });

  it("organizationId cannot be changed on an existing document", async () => {
    const own = await asA(() => TestWidget.findById(widgetA).orFail().exec());
    own.organizationId = orgB;
    await asA(() => own.save());
    const stored = await asA(() => TestWidget.findById(widgetA).lean());
    expect(stored?.organizationId).toEqual(orgA);
  });
});

describe("reads", () => {
  it("find, findOne, findById, countDocuments and distinct see one organisation", async () => {
    await asA(async () => {
      expect((await TestWidget.find()).map((w) => w.name)).toEqual(["widget A"]);
      expect(await TestWidget.findById(widgetB)).toBeNull();
      expect(await TestWidget.findOne({ name: "widget B" })).toBeNull();
      expect(await TestWidget.countDocuments()).toBe(1);
      expect(await TestWidget.distinct("name")).toEqual(["widget A"]);
    });
  });

  it("refuses a filter naming another organisation", async () => {
    await rejectsAsTenantViolation(asA(() => TestWidget.find({ organizationId: orgB }).exec()));
  });

  it("accepts a filter naming its own organisation", async () => {
    expect(await asA(() => TestWidget.countDocuments({ organizationId: orgA }))).toBe(1);
  });

  it("refuses estimatedDocumentCount, which cannot be filtered", async () => {
    await rejectsAsTenantViolation(asA(() => TestWidget.estimatedDocumentCount().exec()));
  });

  it("populate does not load another organisation's documents", async () => {
    // A's widget points at B's tag (a bad reference); populate must not cross.
    await asA(() => TestWidget.updateOne({ _id: widgetA }, { tagId: tagB }));
    const populated = await asA(() => TestWidget.findById(widgetA).populate("tagId").lean());
    expect(populated?.tagId).toBeNull();
  });

  it("populate loads the organisation's own documents", async () => {
    const populated = await asA(() => TestWidget.findById(widgetA).populate<{ tagId: { name: string } }>("tagId").lean());
    expect(populated?.tagId?.name).toBe("tag A");
  });
});

describe("query writes", () => {
  it("updateOne, updateMany, findOneAndUpdate leave other organisations alone", async () => {
    await asA(async () => {
      expect((await TestWidget.updateOne({ _id: widgetB }, { count: 9 })).matchedCount).toBe(0);
      expect((await TestWidget.updateMany({}, { count: 5 })).matchedCount).toBe(1);
      expect(await TestWidget.findOneAndUpdate({ _id: widgetB }, { count: 7 })).toBeNull();
    });
    const b = await asB(() => TestWidget.findById(widgetB).lean());
    expect(b?.count).toBe(0);
  });

  it("deleteOne, deleteMany, findOneAndDelete leave other organisations alone", async () => {
    await asA(async () => {
      expect((await TestWidget.deleteOne({ _id: widgetB })).deletedCount).toBe(0);
      expect(await TestWidget.findOneAndDelete({ _id: widgetB })).toBeNull();
      expect((await TestWidget.deleteMany({})).deletedCount).toBe(1);
    });
    expect(await asB(() => TestWidget.countDocuments())).toBe(1);
  });

  it("findOneAndReplace is scoped and keeps the organisation", async () => {
    await asA(async () => {
      expect(await TestWidget.findOneAndReplace({ _id: widgetB }, { name: "stolen" })).toBeNull();
      await TestWidget.findOneAndReplace({ _id: widgetA }, { name: "replaced" });
    });
    const a = await asA(() => TestWidget.findById(widgetA).lean());
    expect(a?.name).toBe("replaced");
    expect(a?.organizationId).toEqual(orgA);
    expect((await asB(() => TestWidget.findById(widgetB).lean()))?.name).toBe("widget B");
  });

  it("findOneAndReplace refuses a replacement naming another organisation", async () => {
    await rejectsAsTenantViolation(
      asA(() => TestWidget.findOneAndReplace({ _id: widgetA }, { name: "moved", organizationId: orgB }).exec()),
    );
  });

  it("replaceOne is scoped", async () => {
    expect((await asA(() => TestWidget.replaceOne({ _id: widgetB }, { name: "stolen" }))).matchedCount).toBe(0);
  });

  it("document deleteOne and updateOne refuse another organisation's document", async () => {
    const foreign = await asB(() => TestWidget.findById(widgetB).orFail().exec());
    await rejectsAsTenantViolation(asA(() => foreign.deleteOne()));
    await rejectsAsTenantViolation(asA(() => foreign.updateOne({ count: 3 }).exec()));
  });
});

describe("insertMany", () => {
  it("sets the organisation on every document", async () => {
    const docs = await asA(() => TestWidget.insertMany([{ name: "one" }, { name: "two" }]));
    expect(docs.every((doc) => String(doc.organizationId) === String(orgA))).toBe(true);
    expect(await asB(() => TestWidget.countDocuments())).toBe(1);
  });

  it("refuses a document naming another organisation", async () => {
    await rejectsAsTenantViolation(asA(() => TestWidget.insertMany([{ name: "ok" }, { name: "bad", organizationId: orgB }])));
    expect(await asA(() => TestWidget.countDocuments())).toBe(1);
  });

  it("refuses with no organisation in the context", async () => {
    await rejectsAsTenantViolation(TestWidget.insertMany([{ name: "orphan" }]));
  });
});

describe("bulkWrite", () => {
  it("scopes inserts, updates, replaces and deletes", async () => {
    // The plugin fills organizationId in, so documents here leave it out.
    const operations: AnyBulkWriteOperation<ITestWidget>[] = [
      { insertOne: { document: { name: "bulk" } as ITestWidget } },
      { updateOne: { filter: { _id: widgetB }, update: { count: 11 } } },
      { updateMany: { filter: {}, update: { count: 2 } } },
      { replaceOne: { filter: { _id: widgetB }, replacement: { name: "stolen" } as ITestWidget } },
      { deleteOne: { filter: { _id: widgetB } } },
      { deleteMany: { filter: { name: "widget B" } } },
    ];
    await asA(() => TestWidget.bulkWrite(operations));

    const b = await asB(() => TestWidget.findById(widgetB).lean());
    expect(b).toMatchObject({ name: "widget B", count: 0 });
    const inserted = await asA(() => TestWidget.findOne({ name: "bulk" }).lean());
    expect(inserted?.organizationId).toEqual(orgA);
  });

  it("refuses a filter naming another organisation", async () => {
    await rejectsAsTenantViolation(
      asA(() => TestWidget.bulkWrite([{ updateOne: { filter: { organizationId: orgB }, update: { count: 1 } } }])),
    );
  });

  it("refuses an insert naming another organisation", async () => {
    await rejectsAsTenantViolation(
      asA(() => TestWidget.bulkWrite([{ insertOne: { document: { name: "bad", organizationId: orgB } as ITestWidget } }])),
    );
  });

  it("refuses a replacement naming another organisation", async () => {
    await rejectsAsTenantViolation(
      asA(() =>
        TestWidget.bulkWrite([
          { replaceOne: { filter: { _id: widgetA }, replacement: { name: "moved", organizationId: orgB } as ITestWidget } },
        ]),
      ),
    );
  });
});

describe("aggregate", () => {
  it("adds the organisation $match", async () => {
    const rows = await asA(() => TestWidget.aggregate([{ $group: { _id: null, total: { $sum: 1 } } }]));
    expect(rows[0].total).toBe(1);
  });

  it("refuses a first $match naming another organisation", async () => {
    await rejectsAsTenantViolation(asA(() => TestWidget.aggregate([{ $match: { organizationId: orgB } }]).exec()));
  });

  it("refuses $lookup into a tenant collection without the organisation match", async () => {
    await rejectsAsTenantViolation(
      asA(() =>
        TestWidget.aggregate([{ $lookup: { from: "testtags", localField: "tagId", foreignField: "_id", as: "tag" } }]).exec(),
      ),
    );
  });

  it("allows $lookup whose pipeline starts with the organisation match", async () => {
    const rows = await asA(() =>
      TestWidget.aggregate([
        {
          $lookup: {
            from: "testtags",
            localField: "tagId",
            foreignField: "_id",
            pipeline: [{ $match: { organizationId: orgA } }],
            as: "tag",
          },
        },
      ]),
    );
    expect(rows[0].tag[0].name).toBe("tag A");
  });

  it("refuses a $lookup naming another organisation", async () => {
    await rejectsAsTenantViolation(
      asA(() =>
        TestWidget.aggregate([
          { $lookup: { from: "testtags", pipeline: [{ $match: { organizationId: orgB } }], as: "tag" } },
        ]).exec(),
      ),
    );
  });

  it("checks $lookup inside $facet", async () => {
    await rejectsAsTenantViolation(
      asA(() =>
        TestWidget.aggregate([
          { $facet: { tags: [{ $lookup: { from: "testtags", localField: "tagId", foreignField: "_id", as: "tag" } }] } },
        ]).exec(),
      ),
    );
  });

  it("refuses $unionWith a tenant collection without the organisation match", async () => {
    await rejectsAsTenantViolation(asA(() => TestWidget.aggregate([{ $unionWith: "testtags" }]).exec()));
  });

  it("refuses $graphLookup without restrictSearchWithMatch on the organisation", async () => {
    await rejectsAsTenantViolation(
      asA(() =>
        TestWidget.aggregate([
          {
            $graphLookup: { from: "testtags", startWith: "$tagId", connectFromField: "_id", connectToField: "_id", as: "chain" },
          },
        ]).exec(),
      ),
    );
  });
});

describe("read-only support access", () => {
  const asSupport = <T>(fn: () => PromiseLike<T>) =>
    requestContext.runInOrganization(orgA, async () => await fn(), { readOnly: true });

  it("reads work", async () => {
    expect(await asSupport(() => TestWidget.countDocuments())).toBe(1);
  });

  it("every write path is refused", async () => {
    await rejectsAsTenantViolation(asSupport(() => TestWidget.create({ name: "x" })));
    await rejectsAsTenantViolation(asSupport(() => TestWidget.updateOne({ _id: widgetA }, { count: 1 }).exec()));
    await rejectsAsTenantViolation(asSupport(() => TestWidget.deleteMany({}).exec()));
    await rejectsAsTenantViolation(asSupport(() => TestWidget.insertMany([{ name: "x" }])));
    await rejectsAsTenantViolation(asSupport(() => TestWidget.bulkWrite([{ deleteOne: { filter: { _id: widgetA } } }])));
    const own = await asSupport(() => TestWidget.findById(widgetA).orFail().exec());
    own.name = "edited";
    await rejectsAsTenantViolation(asSupport(() => own.save()));
  });
});

describe("unscoped reasons (correction 2)", () => {
  it.each(Object.values(UnscopedReason))("%s is allowed and sees every organisation", async (reason) => {
    expect(await TestWidget.countDocuments({}, { unscoped: reason })).toBe(2);
    expect(await TestWidget.aggregate([{ $count: "n" }], { unscoped: reason })).toEqual([{ n: 2 }]);
  });

  it("any other reason throws", async () => {
    await rejectsAsTenantViolation(TestWidget.find({}, null, { unscoped: "because" as UnscopedReason }).exec());
  });

  it("an empty reason throws", async () => {
    await rejectsAsTenantViolation(TestWidget.find({}, null, { unscoped: "" as UnscopedReason }).exec());
  });
});

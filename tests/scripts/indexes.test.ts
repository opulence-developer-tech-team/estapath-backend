import { execFile } from "child_process";
import path from "path";
import { isDeepStrictEqual, promisify } from "util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import mongoose, { IndexDefinition, IndexOptions, Model, Types } from "mongoose";
import "../../src/scripts/entities";
import { syncDeclaredIndexes } from "../../src/scripts/indexes";
import { ImportedMessage, TimelineEvent } from "../../src/timeline/entity";
import { TimelineKind } from "../../src/timeline/enum";

// 1 January 2027: `npm run db:sync-indexes` left out five indexes of the
// timeline and said "in sync", because Mongoose skips an index whose partial
// filter names the discriminator key. What should exist is read from every
// schema here, never from a typed list, so an index added later is checked too.

const ROOT = path.resolve(__dirname, "../..");
const run = promisify(execFile);

const models = () => Object.values(mongoose.models) as Model<any>[];
const declared = () =>
  models().flatMap((model) => (model.schema.indexes() as [IndexDefinition, IndexOptions][]).map(([keys, options]) => ({ model, collection: model.collection.collectionName, keys: keys as Record<string, unknown>, options })));
const existing = async (model: Model<any>) => (await model.collection.indexes()) as ({ name: string; key: Record<string, unknown> } & IndexOptions)[];

const isThisOne = (index: { key: Record<string, unknown> } & IndexOptions, keys: Record<string, unknown>, options: IndexOptions) =>
  isDeepStrictEqual(Object.entries(index.key), Object.entries(keys)) &&
  Boolean(index.unique) === Boolean(options.unique) &&
  Boolean(index.sparse) === Boolean(options.sparse) &&
  index.expireAfterSeconds === options.expireAfterSeconds &&
  isDeepStrictEqual(index.partialFilterExpression, options.partialFilterExpression) &&
  index.collation?.locale === options.collation?.locale &&
  index.collation?.strength === options.collation?.strength;

const missing = async () => {
  const out: string[] = [];
  for (const { model, collection, keys, options } of declared()) {
    if (!(await existing(model)).some((index) => isThisOne(index, keys, options))) out.push(`${collection}: ${options.name ?? JSON.stringify(keys)}`);
  }
  return out;
};

const message = (organizationId: Types.ObjectId, chatImportId: Types.ObjectId, seq: number, body: string) => ({
  organizationId, chatImportId, seq, body, kind: TimelineKind.ImportedMessage, messageKey: String(seq).padStart(64, "0"),
});

describe("the index sync", () => {
  beforeEach(async () => {
    await TimelineEvent.collection.deleteMany({});
    await syncDeclaredIndexes();
  });
  afterEach(async () => {
    await TimelineEvent.collection.deleteMany({});
  });

  it("builds every index that any schema declares, with the same keys, filter and unique setting", async () => {
    expect(declared().length).toBeGreaterThan(0);
    expect(await missing()).toEqual([]);
  });

  it("run a second time, drops nothing and builds nothing", async () => {
    expect(await syncDeclaredIndexes()).toMatchObject({ built: [], dropped: [] });
  });

  it("keeps an index that is already there, whoever built it", async () => {
    for (const { model, keys, options } of declared()) await model.collection.createIndex(keys as never, options as never);
    expect((await syncDeclaredIndexes()).dropped).toEqual([]);
    expect(await missing()).toEqual([]);
  });

  it("still drops an index that no schema declares, and builds again one that is declared another way", async () => {
    await TimelineEvent.collection.createIndex({ occurredAt: 1 }, { name: "nobody_asked" });
    await TimelineEvent.collection.dropIndex("imported_message_seq").catch(() => undefined);
    await TimelineEvent.collection.createIndex({ organizationId: 1, chatImportId: 1, seq: 1 }, { name: "imported_message_seq" });
    const { built, dropped } = await syncDeclaredIndexes();
    expect(dropped.sort()).toEqual(["timelineevents: imported_message_seq", "timelineevents: nobody_asked"]);
    expect(built).toEqual(["timelineevents: imported_message_seq"]);
    expect(await missing()).toEqual([]);
  });

  it("stops before it changes anything when records are doubled: the index and how many, never what they say", async () => {
    for (const name of ["imported_message_seq", "imported_message_key"]) await TimelineEvent.collection.dropIndex(name).catch(() => undefined);
    await TimelineEvent.collection.createIndex({ occurredAt: 1 }, { name: "nobody_asked" });
    const [organizationId, chatImportId] = [new Types.ObjectId(), new Types.ObjectId()];
    const twice = [0, 1, 2].flatMap((seq) => [message(organizationId, chatImportId, seq, "Obinna owes me"), message(organizationId, chatImportId, seq, "Obinna owes me")]);
    await TimelineEvent.collection.insertMany([...twice, message(organizationId, chatImportId, 3, "once"), message(organizationId, new Types.ObjectId(), 3, "another chat")]);

    const error = (await syncDeclaredIndexes().then(() => null, (reason) => reason)) as Error;
    expect(error?.message).toContain("imported_message_seq on timelineevents: 3 doubled records");
    expect(error.message).toContain("imported_message_key on timelineevents: 3 doubled records");
    expect(error.message).not.toMatch(/Obinna|0000|ObjectId|[a-f0-9]{24}/);
    // Nothing was deleted, dropped or built.
    expect(await TimelineEvent.collection.countDocuments()).toBe(8);
    const names = (await existing(TimelineEvent)).map((index) => index.name);
    expect(names).toContain("nobody_asked");
    expect(names).not.toContain("imported_message_seq");
    await TimelineEvent.collection.dropIndex("nobody_asked");
  });

  it("counts doubles as the index would: letter case, missing values, and two values inside one record", async () => {
    const Estate = mongoose.models.Estate;
    const EstatePhoto = mongoose.models.EstatePhoto;
    const Instalment = mongoose.models.Instalment;
    await Estate.collection.dropIndex("estate_name_unique_ci");
    await EstatePhoto.collection.dropIndexes();
    await Instalment.collection.dropIndexes();
    const organizationId = new Types.ObjectId();
    try {
      await Estate.collection.insertMany([{ organizationId, name: "Palm", isDeleted: false }, { organizationId, name: "PALM", isDeleted: false }, { organizationId, name: "palm", isDeleted: true }]);
      // One photo may name a file twice; two photos may not name the same one.
      await EstatePhoto.collection.insertMany([{ variants: [{ storageKey: "a" }, { storageKey: "a" }] }, { variants: [{ storageKey: "b" }] }, { variants: [{ storageKey: "b" }, { storageKey: "c" }] }]);
      // No value and null are the same to a unique index.
      await Instalment.collection.insertMany([{ organizationId, sequence: 1 }, { organizationId, sequence: 1, saleId: null }]);
      const error = (await syncDeclaredIndexes().then(() => null, (reason) => reason)) as Error;
      expect(error?.message).toContain("estate_name_unique_ci on estates: 1 doubled record");
      expect(error.message).toContain("variants.storageKey_1 on estatephotos: 1 doubled record");
      expect(error.message).toContain("on instalments: 1 doubled record");
    } finally {
      for (const model of [Estate, EstatePhoto, Instalment]) await model.collection.deleteMany({});
    }
    await syncDeclaredIndexes();
    expect(await missing()).toEqual([]);
  });

  it("never says all is well when an index is missing: it names it", async () => {
    await TimelineEvent.collection.dropIndex("imported_message_page").catch(() => undefined);
    const build = TimelineEvent.collection.createIndex;
    // As Mongoose's sync did: it says it is done and builds nothing.
    TimelineEvent.collection.createIndex = (async () => "") as never;
    try {
      await expect(syncDeclaredIndexes()).rejects.toThrow("imported_message_page on timelineevents");
    } finally {
      TimelineEvent.collection.createIndex = build;
    }
  });

  it("an index declared on one kind's own schema covers only that kind", async () => {
    ImportedMessage.schema.index({ lineNumber: 1 }, { name: "zz_one_kind" });
    try {
      expect((await syncDeclaredIndexes()).built).toEqual(["timelineevents: zz_one_kind"]);
      const index = (await existing(TimelineEvent)).find(({ name }) => name === "zz_one_kind");
      expect(index?.partialFilterExpression).toEqual({ kind: TimelineKind.ImportedMessage });
      expect(await syncDeclaredIndexes()).toMatchObject({ built: [], dropped: [] });
    } finally {
      ImportedMessage.schema.clearIndexes();
    }
    expect((await syncDeclaredIndexes()).dropped).toEqual(["timelineevents: zz_one_kind"]);
  });

  it("npm run db:sync-indexes itself: says how many, and ends with an error and no content when records are doubled", async () => {
    const script = () =>
      run(path.join(ROOT, "node_modules/.bin/tsx"), ["src/scripts/sync_indexes.ts"], { cwd: ROOT, env: { ...process.env, LOG_LEVEL: "info", MIGRATION_MONGODB_URI: process.env.MONGODB_URI } }).then(
        ({ stdout, stderr }) => ({ code: 0, out: stdout + stderr }),
        (error) => ({ code: error.code as number, out: `${error.stdout}${error.stderr}` })
      );
    const good = await script();
    expect(good.code, good.out).toBe(0);
    expect(good.out).toContain(`All ${declared().length} declared indexes are in place`);
    await TimelineEvent.collection.dropIndex("imported_message_seq").catch(() => undefined);
    await TimelineEvent.collection.dropIndex("imported_message_key").catch(() => undefined);
    const [organizationId, chatImportId] = [new Types.ObjectId(), new Types.ObjectId()];
    await TimelineEvent.collection.insertMany([message(organizationId, chatImportId, 0, "Obinna owes me"), message(organizationId, chatImportId, 0, "Obinna owes me")]);
    const bad = await script();
    expect(bad.code, bad.out).toBe(1);
    expect(bad.out).toContain("imported_message_seq on timelineevents: 1 doubled record");
    expect(bad.out).not.toMatch(/Obinna|in place/);
  }, 90_000);
});

import { isDeepStrictEqual } from "util";
import mongoose, { IndexDefinition, IndexOptions, Model, PipelineStage } from "mongoose";
import { IDeclaredIndex, IExistingIndex, IIndexSyncResult, IKindSchema } from "./interface";

/**
 * Builds every index that a schema declares and drops those that none does.
 * The one place for it: `npm run db:sync-indexes`, the tests' databases and
 * the e2e server all use this function.
 *
 * Not Mongoose's own syncIndexes(): it skips an index of a base schema whose
 * partial filter names the discriminator key (`kind` on the timeline), and
 * each kind's model then drops it. Five indexes were missing that way from
 * 24 December 2026 to 1 January 2027, while the script said "in sync". So the
 * comparison is made here, straight on the collection, with no hook between.
 */

const DUPLICATE_KEY = 11000;

const nameOf = (keys: Record<string, unknown>, options: IndexOptions) =>
  options.name ?? Object.entries(keys).map(([path, kind]) => `${path}_${String(kind)}`).join("_");

const declaredBy = (model: Model<unknown>): IDeclaredIndex[] => {
  // Mongoose keeps which kind a model is on its schema, outside its types.
  const kind = model.baseModelName ? (model.schema as unknown as IKindSchema).discriminatorMapping : undefined;
  return (model.schema.indexes() as [IndexDefinition, IndexOptions][]).map(([definition, declared]) => {
    const keys = definition as Record<string, unknown>;
    const options: IndexOptions = { ...declared };
    // An index on one kind's own schema is for that kind only, as in Mongoose.
    if (kind?.key && !options.sparse) options.partialFilterExpression = { ...options.partialFilterExpression, [kind.key]: kind.value };
    return { keys, options, name: nameOf(keys, options) };
  });
};

// The collections, each once, with what all its models declare.
const collections = () => {
  const models = Object.values(mongoose.models) as Model<unknown>[];
  return models
    .filter((model) => !model.baseModelName)
    .map((model) => ({
      model,
      collection: model.collection.collectionName,
      declared: models.filter((other) => other.collection.collectionName === model.collection.collectionName).flatMap(declaredBy),
    }));
};

// By what an index does, not by its name. The order of the keys matters.
const isSame = (index: IExistingIndex, { keys, options }: IDeclaredIndex) =>
  isDeepStrictEqual(Object.entries(index.key), Object.entries(keys)) &&
  Boolean(index.unique) === Boolean(options.unique) &&
  Boolean(index.sparse) === Boolean(options.sparse) &&
  index.expireAfterSeconds === options.expireAfterSeconds &&
  isDeepStrictEqual(index.partialFilterExpression, options.partialFilterExpression) &&
  // MongoDB adds a collation's defaults to what was declared.
  (options.collation ? Object.entries(options.collation).every(([key, value]) => (index.collation as Record<string, unknown> | undefined)?.[key] === value) : !index.collation || index.collation.locale === "simple");

const existingOn = async (model: Model<unknown>) => ((await model.collection.indexes()) as IExistingIndex[]).filter((index) => index.name !== "_id_");

// How many records a unique index would refuse: each one after the first with
// the same values. Counted as the index counts: its filter and its collation,
// no value the same as null, and a value twice inside one record allowed.
const doubledRecords = async (model: Model<unknown>, { keys, options }: IDeclaredIndex) => {
  const paths = Object.keys(keys);
  const fields = paths.map((_, position) => `k${position}`);
  const each = Object.fromEntries(fields.map((field) => [field, `$${field}`]));
  const pipeline = [
    ...(options.partialFilterExpression ? [{ $match: options.partialFilterExpression }] : []),
    ...(options.sparse ? [{ $match: { $or: paths.map((path) => ({ [path]: { $exists: true } })) } }] : []),
    { $project: Object.fromEntries(fields.map((field, position) => [field, `$${paths[position]}`])) },
    ...fields.map((field) => ({ $unwind: { path: `$${field}`, preserveNullAndEmptyArrays: true } })),
    { $project: Object.fromEntries(fields.map((field) => [field, { $ifNull: [`$${field}`, null] }])) },
    { $group: { _id: { record: "$_id", ...each } } },
    { $group: { _id: Object.fromEntries(fields.map((field) => [field, `$_id.${field}`])), records: { $sum: 1 } } },
    { $match: { records: { $gt: 1 } } },
    { $group: { _id: null, doubled: { $sum: { $subtract: ["$records", 1] } } } },
  ] as PipelineStage[];
  const [found] = await model.collection.aggregate(pipeline, { allowDiskUse: true, ...(options.collation && { collation: options.collation }) }).toArray();
  return (found?.doubled as number | undefined) ?? 0;
};

const doubledLine = (collection: string, name: string, doubled: number) => `${name} on ${collection}: ${doubled} doubled ${doubled === 1 ? "record" : "records"}`;
// Never MongoDB's own words: they hold the doubled values.
const doubledError = (lines: string[]) =>
  new Error(`A unique index can't be built, because records it should keep apart are already doubled. No record was deleted or changed. ${lines.join("; ")}.`);

export const syncDeclaredIndexes = async (): Promise<IIndexSyncResult> => {
  const all = collections();

  // First look, and stop before anything is changed.
  const blocked: string[] = [];
  for (const { model, collection, declared } of all) {
    await model.createCollection();
    const existing = await existingOn(model);
    for (const index of declared) {
      if (!index.options.unique || existing.some((other) => isSame(other, index))) continue;
      const doubled = await doubledRecords(model, index);
      if (doubled) blocked.push(doubledLine(collection, index.name, doubled));
    }
  }
  if (blocked.length) throw doubledError(blocked);

  const built: string[] = [];
  const dropped: string[] = [];
  for (const { model, collection, declared } of all) {
    const existing = await existingOn(model);
    for (const index of existing) {
      if (declared.some((other) => isSame(index, other))) continue;
      await model.collection.dropIndex(index.name);
      dropped.push(`${collection}: ${index.name}`);
    }
    for (const index of declared) {
      if (existing.some((other) => isSame(other, index))) continue;
      try {
        await model.collection.createIndex(index.keys as never, index.options as never);
      } catch (error) {
        // Doubled between the look and the build.
        if ((error as { code?: number }).code === DUPLICATE_KEY) throw doubledError([doubledLine(collection, index.name, await doubledRecords(model, index))]);
        throw error;
      }
      built.push(`${collection}: ${index.name}`);
    }
  }

  // Then look again: never "in place" on trust.
  const missing: string[] = [];
  let declaredCount = 0;
  for (const { model, collection, declared } of all) {
    const existing = await existingOn(model);
    declaredCount += declared.length;
    missing.push(...declared.filter((index) => !existing.some((other) => isSame(other, index))).map((index) => `${index.name} on ${collection}`));
  }
  if (missing.length) throw new Error(`${missing.length} of ${declaredCount} declared indexes are missing: ${missing.join("; ")}.`);
  return { declared: declaredCount, built, dropped };
};

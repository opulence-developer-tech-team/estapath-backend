import { Expression, PipelineStage } from "mongoose";

/**
 * The last step of a question whose answer is thousands of small records: each
 * field comes as one list, in the same order as the others, in one record for
 * each different `by`. Reading a few records with long lists takes the API far
 * less work than thousands of records that repeat every name (measured, 10
 * §8.21). Every field must always be there, or the lists wouldn't match.
 *
 * MongoDB's largest record is 16 MB: about 300,000 rows for one `by`.
 */
export const asLists = (fields: Record<string, Expression | string>, by: Record<string, string> | null = null): PipelineStage.Group => ({
  $group: { _id: by, ...Object.fromEntries(Object.entries(fields).map(([name, path]) => [name, { $push: path }])) },
});

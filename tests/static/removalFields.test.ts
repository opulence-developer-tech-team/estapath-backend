import fs from "fs";
import path from "path";
import mongoose, { Schema } from "mongoose";
import { describe, expect, it } from "vitest";
import "../../src/scripts/entities";
import { KEPT, NOT_ABOUT, REMOVED } from "../helpers/textFields";

// A pattern that takes neither a name nor a phone number holds a date, a code
// or a fingerprint, never words.
const WORDS = ["amaka", "Amaka", "Amaka Obi", "+2348091234567", "08091234567"];

interface IPath {
  instance: string;
  schema?: Schema;
  embeddedSchemaType?: IPath;
  options?: { enum?: unknown; match?: RegExp };
}

/** Every field of a schema that can hold words. */
const textFields = (schema: Schema, at = ""): string[] => {
  const fields: string[] = [];
  schema.eachPath((name, type) => {
    const outer = type as unknown as IPath;
    const field = outer.instance === "Array" && !outer.schema ? (outer.embeddedSchemaType ?? outer) : outer;
    const here = `${at}${name}`;
    if (field.schema) return void fields.push(...textFields(field.schema, `${here}.`));
    const { match, enum: choices } = field.options ?? {};
    if (!["String", "Mixed", "Map"].includes(field.instance) || choices) return;
    if (match && !WORDS.some((word) => match.test(word))) return;
    fields.push(here);
  });
  return fields;
};

const unlisted = (collection: string, schema: Schema) => {
  const known = [...(REMOVED[collection] ?? []), ...Object.keys(KEPT[collection] ?? {}), ...(NOT_ABOUT[collection] ?? [])];
  return textFields(schema).filter((field) => !known.includes(field)).map((field) => `${collection}.${field}`);
};

const models = () => Object.values(mongoose.models).filter((model) => !model.modelName.startsWith("Test"));

describe("a buyer's removal knows every field that can hold words (18 §E6)", () => {
  it("each one is removed, kept with a reason, or never about a buyer. A new field: say which in tests/helpers/textFields.ts", () => {
    expect(models().length).toBeGreaterThan(45);
    expect([...new Set(models().flatMap((model) => unlisted(model.collection.collectionName, model.schema)))]).toEqual([]);
  });

  it("each is on one list only, and still exists", () => {
    const real = new Set(models().flatMap((model) => textFields(model.schema).map((field) => `${model.collection.collectionName}.${field}`)));
    const listed = [REMOVED, KEPT, NOT_ABOUT].flatMap((list) => Object.entries(list).flatMap(([collection, fields]) => (Array.isArray(fields) ? fields : Object.keys(fields)).map((field) => `${collection}.${field}`)));
    expect(listed.filter((field, index) => listed.indexOf(field) !== index)).toEqual([]);
    // These two have a pattern that takes no words, and are removed all the same.
    const also = ["buyers.messageDrafts.fingerprint", "buyers.openMessages.key", "buyers.countryCode", "chatimports.dateExample"];
    expect(listed.filter((field) => !real.has(field) && !also.includes(field))).toEqual([]);
  });

  // The proof that a forgotten field is noticed.
  it("a new text field nobody listed fails, wherever it is", () => {
    const deep = new Schema({ rows: [new Schema({ remark: String, on: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ } })], anything: Schema.Types.Mixed, tags: [String], kind: { type: String, enum: ["a"] }, holiday: String });
    expect(unlisted("inspections", deep)).toEqual(["inspections.rows.remark", "inspections.anything", "inspections.tags", "inspections.holiday"]);
  });
});

describe("the two places a removal goes past a model's own rule (18 §E7)", () => {
  const SRC = path.resolve(__dirname, "../../src");
  const sources = (fs.readdirSync(SRC, { recursive: true }) as string[]).filter((name) => name.endsWith(".ts")).map((name) => ({ name, text: fs.readFileSync(path.join(SRC, name), "utf8") }));
  const using = (pattern: RegExp) => sources.filter(({ text }) => pattern.test(text)).map(({ name }) => name).sort();

  it("only the removal's worker overwrites a timeline or a suggestion", () => {
    expect(using(/overwriteTimeline/)).toEqual(["buyerRemoval/steps.ts", "timeline/overwrite.ts"]);
    expect(using(/overwriteSuggestions/)).toEqual(["aiSuggestion/overwrite.ts", "buyerRemoval/steps.ts"]);
  });

  it("nothing else writes past a model", () => {
    expect(using(/\.collection\s*\.\s*(update|replace|delete|insert|bulkWrite|findOneAnd)|=\s*\w+\.collection;/)).toEqual(["aiSuggestion/overwrite.ts", "timeline/overwrite.ts"]);
  });
});

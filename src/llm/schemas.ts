import * as z from "zod/v4";
import { AiTask } from "./enum";
import { DateOrder, ImportField } from "../importBatch/enum";

// Zod is for LLM output only (Q2); HTTP input stays on Joi. Every object is
// strict: a key we didn't ask for fails the answer. Lengths aren't enforced
// by the provider's structured output, so these checks are the real ones.

export const suggestBuyerQuestionsSchema = z
  .object({
    questions: z
      .array(
        z
          .object({
            question: z.string().min(8).max(200),
            reason: z.string().max(300),
          })
          .strict()
      )
      .max(5),
  })
  .strict();

export type ISuggestBuyerQuestionsOutput = z.infer<typeof suggestBuyerQuestionsSchema>;

// 5b. Field names are values, never keys: no answer can carry a key that
// reads like an effect ("paid", "status" …), and each value is checked
// against its source cell by code (09 §9.3).
const field = z.enum(ImportField);
const COLUMN = /^[A-Z]{1,2}$/;

export const importMapColumnsSchema = z
  .object({
    blocks: z
      .array(
        z
          .object({
            block: z.number().int().min(1).max(20),
            columns: z.array(z.object({ column: z.string().regex(COLUMN), field }).strict()).max(40),
          })
          .strict()
      )
      .max(20),
    dateOrder: z.enum(DateOrder).nullable(),
  })
  .strict();

export const importReadRowsSchema = z
  .object({
    cells: z.array(z.object({ ref: z.string().max(20), value: z.string().max(120) }).strict()).max(60),
  })
  .strict();

export const importReadPhotoSchema = z
  .object({
    lines: z
      .array(
        z
          .object({
            line: z.number().int().min(1).max(80),
            top: z.number().min(0).max(1),
            bottom: z.number().min(0).max(1),
            cells: z
              .array(
                z
                  .object({
                    field,
                    text: z.string().max(120),
                    value: z.string().max(120),
                    confidence: z.number().min(0).max(1),
                  })
                  .strict()
              )
              .max(12),
          })
          .strict()
      )
      .max(80),
  })
  .strict();

export type IImportMapColumnsOutput = z.infer<typeof importMapColumnsSchema>;
export type IImportReadRowsOutput = z.infer<typeof importReadRowsSchema>;
export type IImportReadPhotoOutput = z.infer<typeof importReadPhotoSchema>;

export const OUTPUT_SCHEMAS = {
  [AiTask.SuggestBuyerQuestions]: suggestBuyerQuestionsSchema,
  [AiTask.ImportMapColumns]: importMapColumnsSchema,
  [AiTask.ImportReadRows]: importReadRowsSchema,
  [AiTask.ImportReadPhoto]: importReadPhotoSchema,
} satisfies Record<AiTask, z.ZodType>;

export interface ITaskOutputs {
  [AiTask.SuggestBuyerQuestions]: ISuggestBuyerQuestionsOutput;
  [AiTask.ImportMapColumns]: IImportMapColumnsOutput;
  [AiTask.ImportReadRows]: IImportReadRowsOutput;
  [AiTask.ImportReadPhoto]: IImportReadPhotoOutput;
}

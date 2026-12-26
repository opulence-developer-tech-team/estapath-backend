import * as z from "zod/v4";
import { AiTask } from "./enum";
import { DateOrder, ImportField } from "../importBatch/enum";
import { ChatDetailField, ChatFlagType } from "../chatImport/enum";
import { BuyerStage, LostReason } from "../buyer/enum";
import { InterestLevel } from "../inspection/enum";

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

// 5c (11 §5): the six fields of a receipt, each as written or null. Key
// names avoid the forbidden words (amount, currency, paid …): the answer
// transcribes, code turns it into money.
const text = (max: number) => z.string().max(max).nullable();

export const receiptReadSchema = z
  .object({
    isReceipt: z.boolean(),
    sum: text(40),
    isoCode: z.string().regex(/^[A-Z]{3}$/).nullable(),
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    time: z.string().regex(/^\d{2}:\d{2}$/).nullable(),
    sender: text(120),
    toBank: text(80),
    reference: text(100),
    narration: text(200),
    sumConfidence: z.number().min(0).max(1),
    dayConfidence: z.number().min(0).max(1),
  })
  .strict();

export type IReceiptReadOutput = z.infer<typeof receiptReadSchema>;

// 5d (13 §5, §7): an imported chat read. Only "stage" and "nextAction" hold
// a forbidden part, and the checker exempts exactly those two names for this
// task (stage only to the four values below); the stage's other keys are
// named move* so nothing else needs an exemption (correction 2.6).
export const CHAT_READ_STAGES = [BuyerStage.Contacted, BuyerStage.Qualified, BuyerStage.Negotiation, BuyerStage.Lost] as const;
const messageRef = z.string().regex(/^m\d{1,6}$/);
const score = z.number().min(0).max(1);

export const chatReadSchema = z
  .object({
    summary: z.string().max(600).nullable(),
    details: z
      .array(z.object({ field: z.enum(ChatDetailField), text: z.string().min(1).max(500), ref: messageRef, confidence: score }).strict())
      .max(12),
    stage: z.enum(CHAT_READ_STAGES).nullable(),
    lostReason: z.enum(LostReason).nullable(),
    moveRef: messageRef.nullable(),
    moveWhy: z.string().max(300).nullable(),
    moveConfidence: score.nullable(),
    nextAction: z.string().max(280).nullable(),
    nextDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    nextRef: messageRef.nullable(),
    nextConfidence: score.nullable(),
    flags: z.array(z.object({ type: z.enum(ChatFlagType), quote: z.string().min(1).max(300), ref: messageRef }).strict()).max(60),
  })
  .strict();

export type IChatReadOutput = z.infer<typeof chatReadSchema>;

// 5d (13 §7, §8): a rep's inspection note into the outcome form. Only
// "nextAction" holds a forbidden part, exempt by its exact name. Units are
// text: code matches them against the inspection's estate.
export const inspectionOutcomeSchema = z
  .object({
    interest: z.enum(InterestLevel).nullable(),
    concerns: z.array(z.string().min(1).max(120)).max(10),
    tidyNotes: z.string().max(2000).nullable(),
    unitsText: z.array(z.string().min(1).max(60)).max(5),
    nextAction: z.string().max(280).nullable(),
    nextDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  })
  .strict();

export type IInspectionOutcomeOutput = z.infer<typeof inspectionOutcomeSchema>;

// Phase 6 (15 §6.2): the words, with markers; and the number of the approved
// fact chosen, if {{fact}} is in them. buyerMessage/checks.ts reads the words.
export const draftMessageSchema = z
  .object({
    message: z.string().min(20).max(900),
    fact: z.number().int().min(1).max(6).nullable(),
  })
  .strict();

export type IDraftMessageOutput = z.infer<typeof draftMessageSchema>;

export const OUTPUT_SCHEMAS = {
  [AiTask.SuggestBuyerQuestions]: suggestBuyerQuestionsSchema,
  [AiTask.ImportMapColumns]: importMapColumnsSchema,
  [AiTask.ImportReadRows]: importReadRowsSchema,
  [AiTask.ImportReadPhoto]: importReadPhotoSchema,
  [AiTask.ReceiptReadImage]: receiptReadSchema,
  [AiTask.ReceiptReadText]: receiptReadSchema,
  [AiTask.ChatRead]: chatReadSchema,
  [AiTask.InspectionOutcome]: inspectionOutcomeSchema,
  [AiTask.DraftMessage]: draftMessageSchema,
} satisfies Record<AiTask, z.ZodType>;

export interface ITaskOutputs {
  [AiTask.SuggestBuyerQuestions]: ISuggestBuyerQuestionsOutput;
  [AiTask.ImportMapColumns]: IImportMapColumnsOutput;
  [AiTask.ImportReadRows]: IImportReadRowsOutput;
  [AiTask.ImportReadPhoto]: IImportReadPhotoOutput;
  [AiTask.ReceiptReadImage]: IReceiptReadOutput;
  [AiTask.ReceiptReadText]: IReceiptReadOutput;
  [AiTask.ChatRead]: IChatReadOutput;
  [AiTask.InspectionOutcome]: IInspectionOutcomeOutput;
  [AiTask.DraftMessage]: IDraftMessageOutput;
}

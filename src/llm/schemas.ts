import * as z from "zod/v4";
import { AiTask } from "./enum";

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

export const OUTPUT_SCHEMAS = {
  [AiTask.SuggestBuyerQuestions]: suggestBuyerQuestionsSchema,
} satisfies Record<AiTask, z.ZodType>;

export interface ITaskOutputs {
  [AiTask.SuggestBuyerQuestions]: ISuggestBuyerQuestionsOutput;
}

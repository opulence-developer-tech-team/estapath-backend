import { AiErrorCode, AiTask } from "./enum";
import { ITaskOutputs, OUTPUT_SCHEMAS } from "./schemas";

// No answer we ask for is anywhere near this long; a longer one is refused
// before it is parsed.
export const MAX_OUTPUT_CHARS = 8000;

// Per task: the longest answer, and whether figures may appear in its text.
// The import tasks transcribe figures from the developer's own records; their
// guard is the check of every value against its source cell (09 §9.3), and
// their keys are still checked like every other answer's.
const OUTPUT_POLICY: Record<AiTask, { maxChars: number; figures: boolean }> = {
  [AiTask.SuggestBuyerQuestions]: { maxChars: MAX_OUTPUT_CHARS, figures: false },
  [AiTask.ImportMapColumns]: { maxChars: 12_000, figures: true },
  [AiTask.ImportReadRows]: { maxChars: 16_000, figures: true },
  [AiTask.ImportReadPhoto]: { maxChars: 40_000, figures: true },
  // 5c: a receipt states its amount; code parses and checks it (11 §5).
  [AiTask.ReceiptReadImage]: { maxChars: 4000, figures: true },
  [AiTask.ReceiptReadText]: { maxChars: 4000, figures: true },
};

// Keys that would mean the answer is trying to change money, prices or a
// stage. No output schema has them; an answer that has one is refused
// whatever else it says (spec §15: the AI never changes money or stages).
const FORBIDDEN_KEY_PARTS = [
  "price",
  "discount",
  "amount",
  "balance",
  "stage",
  "status",
  "payment",
  "paid",
  "refund",
  "confirm",
  "offer",
  "deposit",
  "instalment",
  "installment",
  "minor",
  "currency",
  "effect",
  "action",
  "update",
];

// Text that states money or a percentage: the AI may only quote figures
// from approved information, and no 5a task needs any.
const MONEY_OR_PERCENT = /[₦$€£]\s?\d|\b(NGN|USD|GBP|EUR|naira|dollars?)\b|\d\s?%|\bper\s?cent\b|\bpercent\b/i;

type Failure = { ok: false; code: AiErrorCode; detail: string };
export type ValidationResult<T extends AiTask> = { ok: true; value: ITaskOutputs[T] } | Failure;

const normalise = (key: string) => key.toLowerCase().replace(/[^a-z]/g, "");

// Every key and string in the answer, however deeply nested.
const walk = (value: unknown, visit: (key: string | null, text: string | null) => string | null): string | null => {
  if (typeof value === "string") return visit(null, value);
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = walk(item, visit);
      if (found) return found;
    }
    return null;
  }
  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      const found = visit(key, null) ?? walk(item, visit);
      if (found) return found;
    }
  }
  return null;
};

// What the answer would do that no AI answer may do, or null.
export const forbiddenEffect = (value: unknown, figures = false): string | null =>
  walk(value, (key, text) => {
    if (key !== null) {
      const plain = normalise(key);
      const part = FORBIDDEN_KEY_PARTS.find((forbidden) => plain.includes(forbidden));
      return part ? `key "${key.slice(0, 40)}"` : null;
    }
    return !figures && text !== null && MONEY_OR_PERCENT.test(text) ? "money or a percentage in the text" : null;
  });

/**
 * The only way an answer becomes usable: not too long, JSON, free of
 * forbidden effects, and exactly the task's schema. Anything else is
 * refused; the caller logs it and shows nothing.
 */
export const validateOutput = <T extends AiTask>(task: T, text: string): ValidationResult<T> => {
  const policy = OUTPUT_POLICY[task];
  if (text.length > policy.maxChars) return { ok: false, code: AiErrorCode.TooLong, detail: `${text.length} characters` };

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, code: AiErrorCode.NotJson, detail: "not JSON" };
  }

  const forbidden = forbiddenEffect(raw, policy.figures);
  if (forbidden) return { ok: false, code: AiErrorCode.ForbiddenEffect, detail: forbidden };

  const parsed = OUTPUT_SCHEMAS[task].safeParse(raw);
  if (!parsed.success) {
    // Paths and codes only: never the values (they may quote buyer text).
    const detail = parsed.error.issues
      .slice(0, 5)
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.code}`)
      .join("; ");
    return { ok: false, code: AiErrorCode.SchemaMismatch, detail };
  }
  return { ok: true, value: parsed.data as ITaskOutputs[T] };
};

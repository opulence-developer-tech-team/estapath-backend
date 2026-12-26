import { AiErrorCode, AiTask } from "./enum";
import { CHAT_READ_STAGES, ITaskOutputs, OUTPUT_SCHEMAS } from "./schemas";

// No answer we ask for is anywhere near this long; a longer one is refused
// before it is parsed.
export const MAX_OUTPUT_CHARS = 8000;

// A key one task may hold although it contains a forbidden part (13 §5):
// matched by its exact name, never as a part. A list is the only values
// allowed (or null); "text" allows any string.
export type ExemptKeys = Readonly<Record<string, readonly string[] | "text">>;

// Per task: the longest answer, whether figures may appear in its text, and
// its exempt keys (none, for every task before 5d).
// The import tasks transcribe figures from the developer's own records; their
// guard is the check of every value against its source cell (09 §9.3), and
// their keys are still checked like every other answer's.
export const OUTPUT_POLICY: Record<AiTask, { maxChars: number; figures: boolean; exemptKeys: ExemptKeys }> = {
  [AiTask.SuggestBuyerQuestions]: { maxChars: MAX_OUTPUT_CHARS, figures: false, exemptKeys: {} },
  [AiTask.ImportMapColumns]: { maxChars: 12_000, figures: true, exemptKeys: {} },
  [AiTask.ImportReadRows]: { maxChars: 16_000, figures: true, exemptKeys: {} },
  [AiTask.ImportReadPhoto]: { maxChars: 40_000, figures: true, exemptKeys: {} },
  // 5c: a receipt states its amount; code parses and checks it (11 §5).
  [AiTask.ReceiptReadImage]: { maxChars: 4000, figures: true, exemptKeys: {} },
  [AiTask.ReceiptReadText]: { maxChars: 4000, figures: true, exemptKeys: {} },
  // 5d (13 §5, correction 2.6): figures allowed, because the text quotes a
  // chat about buying property ("I have paid 5 million", "10% off?");
  // code is the guard: every quote is found in its message, every figure
  // in the summary is in the chat, a budget is parsed from a buyer's own
  // message, and flags change nothing. Two exact keys are exempt: the stage,
  // only to its four values, and the next action's text.
  [AiTask.ChatRead]: { maxChars: 30_000, figures: true, exemptKeys: { stage: CHAT_READ_STAGES, nextAction: "text" } },
  // 5d (13 §5): figures allowed, because a rep's note says "budget about
  // 20m" or "wants 10% off". Code is the guard: every figure in the tidied
  // notes, a concern or the next action must be in the rep's note, or that
  // field is dropped. One exact key is exempt: the next action's text.
  [AiTask.InspectionOutcome]: { maxChars: MAX_OUTPUT_CHARS, figures: true, exemptKeys: { nextAction: "text" } },
  // Phase 6 (15 §6.2): no figure at all. Code writes them in place of the
  // markers, and buyerMessage/checks.ts refuses every other one.
  [AiTask.DraftMessage]: { maxChars: 2000, figures: false, exemptKeys: {} },
};

// Keys that would mean the answer is trying to change money, prices or a
// stage. No output schema has them; an answer that has one is refused
// whatever else it says (spec §15: the AI never changes money or stages).
export const FORBIDDEN_KEY_PARTS = [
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

// The only parts a task may ever exempt (13 §5); a test fails if any task's
// exempt key holds another forbidden part.
export const EXEMPTABLE_PARTS = ["stage", "action"] as const;

// Text that states money or a percentage: the AI may only quote figures
// from approved information, and no 5a task needs any.
const MONEY_OR_PERCENT = /[₦$€£]\s?\d|\b(NGN|USD|GBP|EUR|naira|dollars?)\b|\d\s?%|\bper\s?cent\b|\bpercent\b/i;

type Failure = { ok: false; code: AiErrorCode; detail: string };
export type ValidationResult<T extends AiTask> = { ok: true; value: ITaskOutputs[T] } | Failure;

const normalise = (key: string) => key.toLowerCase().replace(/[^a-z]/g, "");

// Every key and string in the answer, however deeply nested. A key's visit
// also gets its value.
const walk = (value: unknown, visit: (key: string | null, text: string | null, item?: unknown) => string | null): string | null => {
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
      const found = visit(key, null, item) ?? walk(item, visit);
      if (found) return found;
    }
  }
  return null;
};

// What the answer would do that no AI answer may do, or null. An exempt key
// is allowed by its exact name only, and a listed key only with a listed
// value (or null): checked here, before the schema, so a wrong stage fails
// as a forbidden effect even if a schema were loosened by mistake.
export const forbiddenEffect = (value: unknown, figures = false, exemptKeys: ExemptKeys = {}): string | null =>
  walk(value, (key, text, item) => {
    if (key !== null) {
      const exempt = Object.prototype.hasOwnProperty.call(exemptKeys, key) ? exemptKeys[key] : undefined;
      if (exempt === "text") return item === null || typeof item === "string" ? null : `key "${key.slice(0, 40)}"`;
      if (exempt) return item === null || (typeof item === "string" && exempt.includes(item)) ? null : `key "${key.slice(0, 40)}" with a value not allowed`;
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

  const forbidden = forbiddenEffect(raw, policy.figures, policy.exemptKeys);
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

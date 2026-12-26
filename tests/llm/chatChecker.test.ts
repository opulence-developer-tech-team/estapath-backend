import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { AiErrorCode, AiTask, PromptSource } from "../../src/llm/enum";
import { EXEMPTABLE_PARTS, FORBIDDEN_KEY_PARTS, OUTPUT_POLICY, forbiddenEffect, validateOutput } from "../../src/llm/validate";
import { CHAT_READ_STAGES, chatReadSchema, inspectionOutcomeSchema } from "../../src/llm/schemas";
import { GOLDEN_RULES, TASK_PROMPTS, goldenRules } from "../../src/llm/rules";
import { buildPrompt } from "../../src/llm/promptBuilder";

// 5d, correction 2.6: the answer checker. The tests are generated from the
// AiTask enum and FORBIDDEN_KEY_PARTS, so a new task or a new part is
// covered without anyone writing a test for it. The six tasks that existed
// before 5d refuse everything they refused, their prompts are unchanged
// byte for byte, chat_read may hold only its two exact exempt keys, and
// inspection_outcome (slice 4) only its one.

const TASKS = Object.values(AiTask);
const FIVE_D = [AiTask.ChatRead, AiTask.InspectionOutcome];
// Phase 6 (15 §11): one more, with no exempt key and no figure.
const PHASE_6 = [AiTask.DraftMessage];
const BEFORE_5D = TASKS.filter((task) => !FIVE_D.includes(task) && !PHASE_6.includes(task));

// The system prompt of each task before 5d, with the random marker replaced,
// as measured on the code before chat_read was added (24 December 2026).
const PINNED_SYSTEM: Record<string, string> = {
  [AiTask.SuggestBuyerQuestions]: "321ebdc4b1e9475f1873d2bf03129264d7dc733575e0c0bbceb8bde4d1fcf4fb",
  [AiTask.ImportMapColumns]: "0e5377fb46225aee25eb775b19a4909d7d2d90da563a67958b0b21883f942c3e",
  [AiTask.ImportReadRows]: "912947424f5b2c6b05edb2f35b8c8c5f8b8a6d2c7a1b507f27f8b3cbef128f04",
  [AiTask.ImportReadPhoto]: "b268522bd5893f4a48c6851e9ae479722ebb447f3c23cb907768f55f6d9bb2b2",
  [AiTask.ReceiptReadImage]: "ab9764e8187560133b0c94a815cdf234f5ce311bec4ec13e98c3a199aa984b04",
  [AiTask.ReceiptReadText]: "f3816c6dde8fc4f14092e973f94faa0f2f60fb0bbbd6ead3b423f03c926a3b78",
};
const PINNED_GOLDEN = "157040b05e1037997dcaf04e9d2901320549c836e77a79f6cb82daa20f3d9ecd";

const sha = (text: string) => crypto.createHash("sha256").update(text).digest("hex");

// Every key name an object (or zod object) holds, however deep.
const schemaKeys = (schema: unknown): string[] => {
  const def = (schema as { def?: Record<string, unknown> })?.def;
  if (!def) return [];
  if (def.type === "object") {
    const shape = def.shape as Record<string, unknown>;
    return Object.entries(shape).flatMap(([key, child]) => [key, ...schemaKeys(child)]);
  }
  for (const inner of ["innerType", "element", "in", "out"]) {
    if (def[inner]) return schemaKeys(def[inner]);
  }
  return [];
};

const plain = (key: string) => key.toLowerCase().replace(/[^a-z]/g, "");

describe("the answer checker, generated from the enum (correction 2.6)", () => {
  it("there are six tasks from before 5d, the two of 5d, and Phase 6's one", () => {
    expect(BEFORE_5D).toHaveLength(6);
    expect(TASKS).toEqual(expect.arrayContaining(FIVE_D));
    expect(TASKS).toEqual(expect.arrayContaining(PHASE_6));
    expect(TASKS).toHaveLength(9);
  });

  // Every task × every forbidden part: a key holding the part is refused,
  // at the top and deep inside, in any case. For chat_read the two exempt
  // names are tested separately below; every other key with a part is refused.
  for (const task of TASKS) {
    for (const part of FORBIDDEN_KEY_PARTS) {
      it(`${task} refuses a key holding "${part}"`, () => {
        const top = JSON.stringify({ [`new${part[0].toUpperCase()}${part.slice(1)}`]: "x" });
        const deep = JSON.stringify({ flags: [{ inner: { [`${part.toUpperCase()}_value`]: 1 } }] });
        for (const text of [top, deep]) {
          const result = validateOutput(task, text);
          expect(result.ok).toBe(false);
          if (!result.ok) expect(result.code).toBe(AiErrorCode.ForbiddenEffect);
        }
      });
    }
  }

  it("the tasks from before 5d have no exempt key: 'stage' and 'nextAction' are refused for each", () => {
    for (const task of BEFORE_5D) {
      expect(OUTPUT_POLICY[task].exemptKeys).toEqual({});
      for (const text of [JSON.stringify({ stage: "contacted" }), JSON.stringify({ nextAction: "Call them" }), JSON.stringify({ stage: null })]) {
        const result = validateOutput(task, text);
        expect(result.ok, `${task} ${text}`).toBe(false);
        if (!result.ok) expect(result.code).toBe(AiErrorCode.ForbiddenEffect);
      }
    }
  });

  it("a task may exempt only exact names holding the exemptable parts", () => {
    for (const task of TASKS) {
      for (const key of Object.keys(OUTPUT_POLICY[task].exemptKeys)) {
        const parts = FORBIDDEN_KEY_PARTS.filter((part) => plain(key).includes(part));
        expect(parts.length, `${task}.${key}`).toBeGreaterThan(0);
        expect(parts.every((part) => (EXEMPTABLE_PARTS as readonly string[]).includes(part)), `${task}.${key}`).toBe(true);
      }
    }
    expect(OUTPUT_POLICY[AiTask.ChatRead].exemptKeys).toEqual({ stage: CHAT_READ_STAGES, nextAction: "text" });
    expect(OUTPUT_POLICY[AiTask.InspectionOutcome].exemptKeys).toEqual({ nextAction: "text" });
    expect(OUTPUT_POLICY[AiTask.DraftMessage]).toMatchObject({ exemptKeys: {}, figures: false });
    expect(goldenRules(AiTask.DraftMessage)).toBe(GOLDEN_RULES);
  });

  it("the inspection_outcome schema's keys hold no forbidden part, except nextAction", () => {
    const keys = [...new Set(schemaKeys(inspectionOutcomeSchema))];
    expect(keys.sort()).toEqual(["concerns", "interest", "nextAction", "nextDay", "tidyNotes", "unitsText"]);
    const holding = keys.filter((key) => FORBIDDEN_KEY_PARTS.some((part) => plain(key).includes(part)));
    expect(holding).toEqual(["nextAction"]);
  });

  it("the chat_read schema's keys hold no forbidden part, except the two exempt names", () => {
    const keys = [...new Set(schemaKeys(chatReadSchema))];
    expect(keys).toEqual(expect.arrayContaining(["summary", "details", "stage", "moveRef", "moveWhy", "moveConfidence", "nextAction", "flags"]));
    const holding = keys.filter((key) => FORBIDDEN_KEY_PARTS.some((part) => plain(key).includes(part)));
    expect(holding.sort()).toEqual(["nextAction", "stage"]);
  });

  it("figures: allowed only where code checks them (chat_read, the imports, receipts), never in buyer questions", () => {
    expect(OUTPUT_POLICY[AiTask.SuggestBuyerQuestions].figures).toBe(false);
    expect(OUTPUT_POLICY[AiTask.ChatRead].figures).toBe(true);
    expect(OUTPUT_POLICY[AiTask.InspectionOutcome].figures).toBe(true);
    expect(forbiddenEffect({ questions: [{ question: "Is it ₦5m?" }] }, false)).toBe("money or a percentage in the text");
  });
});

describe("chat_read: the stage and the next action, and nothing else", () => {
  const answer = (patch: Record<string, unknown>) =>
    JSON.stringify({
      summary: null,
      details: [],
      stage: null,
      lostReason: null,
      moveRef: null,
      moveWhy: null,
      moveConfidence: null,
      nextAction: null,
      nextDay: null,
      nextRef: null,
      nextConfidence: null,
      flags: [],
      ...patch,
    });

  it("accepts each of the four stages, and none", () => {
    for (const stage of [...CHAT_READ_STAGES, null]) expect(validateOutput(AiTask.ChatRead, answer({ stage })).ok, String(stage)).toBe(true);
  });

  it.each(["fully_paid", "purchased", "paying_instalments", "inspection_completed", "inspection_scheduled", "enquiry", "Lost ", "LOST", ""])("refuses the stage %j as a forbidden effect", (stage) => {
    const result = validateOutput(AiTask.ChatRead, answer({ stage }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe(AiErrorCode.ForbiddenEffect);
  });

  it("refuses a stage that is not a string, and a next action that is not text", () => {
    for (const patch of [{ stage: ["lost"] }, { stage: { to: "lost" } }, { nextAction: { text: "x" } }, { nextAction: 5 }]) {
      const result = validateOutput(AiTask.ChatRead, answer(patch));
      expect(result.ok, JSON.stringify(patch)).toBe(false);
    }
  });

  it.each(["amountPaid", "paymentStatus", "discountOffer", "stageUpdate", "status", "newStage", "next_action", "nextActionAt", "Stage", "priceMinor", "balance"])("refuses the key %s", (key) => {
    const result = validateOutput(AiTask.ChatRead, answer({ [key]: "x" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe(AiErrorCode.ForbiddenEffect);
  });

  it("refuses an exempt name nested where it doesn't belong only by the schema (nothing else is allowed)", () => {
    const result = validateOutput(AiTask.ChatRead, answer({ flags: [{ type: "price_talk", quote: "10m", ref: "m1", stage: "lost" }] }));
    expect(result.ok).toBe(false);
  });
});

describe("inspection_outcome: the next action's text, and nothing else", () => {
  const answer = (patch: Record<string, unknown>) =>
    JSON.stringify({ interest: null, concerns: [], tidyNotes: null, unitsText: [], nextAction: null, nextDay: null, ...patch });

  it("accepts an answer with a next action", () => {
    expect(validateOutput(AiTask.InspectionOutcome, answer({ interest: "high", nextAction: "Call the buyer", nextDay: "2026-12-30" })).ok).toBe(true);
  });

  it.each(["stage", "newStage", "status", "salePrice", "amountPaid", "discountOffer", "paymentStatus", "next_action", "nextActionAt", "saleUpdate"])("refuses the key %s", (key) => {
    const result = validateOutput(AiTask.InspectionOutcome, answer({ [key]: "x" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe(AiErrorCode.ForbiddenEffect);
  });

  it("refuses a next action that is not text, and an interest level not in the list", () => {
    for (const patch of [{ nextAction: { text: "x" } }, { nextAction: 5 }, { interest: "very_high" }, { unitsText: ["x".repeat(61)] }]) {
      expect(validateOutput(AiTask.InspectionOutcome, answer(patch)).ok, JSON.stringify(patch)).toBe(false);
    }
  });

  it("uses the golden rules unchanged (it proposes no stage)", () => {
    expect(goldenRules(AiTask.InspectionOutcome)).toBe(GOLDEN_RULES);
  });
});

describe("prompts: the tasks from before 5d are unchanged byte for byte", () => {
  for (const task of BEFORE_5D) {
    it(`${task}'s system prompt has its pinned digest`, () => {
      const prompt = buildPrompt(task, [], [{ source: PromptSource.ImportedText, ref: "x", text: "hello" }]);
      const marker = /marker="([a-f0-9]{12})"/.exec(prompt.system)![1];
      expect(sha(prompt.system.replaceAll(marker, "MARKER"))).toBe(PINNED_SYSTEM[task]);
    });
  }

  it("the golden rules are unchanged, and chat_read's differ only in rule 2", () => {
    expect(sha(GOLDEN_RULES)).toBe(PINNED_GOLDEN);
    for (const task of BEFORE_5D) expect(goldenRules(task)).toBe(GOLDEN_RULES);
    const before = GOLDEN_RULES.split("\n");
    const after = goldenRules(AiTask.ChatRead).split("\n");
    expect(after).toHaveLength(before.length);
    const changed = before.map((line, index) => (line === after[index] ? null : index)).filter((index) => index !== null);
    expect(changed).toHaveLength(1);
    expect(before[changed[0]!]).toMatch(/^2\./);
    expect(after[changed[0]!]).toMatch(/^2\./);
  });

  it("chat_read's prompt holds no product principles as scripture or a reference", () => {
    const text = `${goldenRules(AiTask.ChatRead)}\n${TASK_PROMPTS[AiTask.ChatRead].instructions}`;
    expect(text).not.toMatch(/\b(scripture|bible|quran|verse|principle \d|PROJECT_SPEC|spec §)\b/i);
  });
});

import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import { Types } from "mongoose";
import { signUpVerified, signedInPlatformAdmin } from "../helpers/api";
import { activeEstate, questionsAnswer, suggest } from "../helpers/ai";
import { asOrganization } from "../helpers/context";
import { fakeProvider } from "../../src/llm/provider";
import { AiErrorCode, LlmProviderName } from "../../src/llm/enum";
import { LlmError } from "../../src/llm/interface";
import { AiRun } from "../../src/aiRun/entity";
import { AiSuggestion } from "../../src/aiSuggestion/entity";
import { AiSuggestionStatus } from "../../src/aiSuggestion/enum";
import { AppendOnlyViolationError } from "../../src/utils/error";

// Phase 5a: "Suggest buyer questions" end to end with the fake provider:
// suggestions change nothing until a person accepts them; every run and
// every decision is recorded; bad answers are refused; spend is metered.

let owner: TestAgent;
let orgId: Types.ObjectId;
let organizationApiId: string;

interface ISuggestionBody {
  id: string;
  question: string;
  reason: string;
  status: string;
  model: string;
  editedQuestion?: string;
}

const runs = () => asOrganization(orgId, () => AiRun.find().sort({ createdAt: 1 }).lean());
const lastRun = async () => (await runs()).at(-1)!;
const draftOf = async (estateId: string) => {
  const versions = (await owner.get(`/api/v1/property-info?estateId=${estateId}`)).body.data.versions as { id: string; status: string }[];
  const draft = versions.find((version) => version.status === "draft");
  return draft ? (await owner.get(`/api/v1/property-info/${draft.id}`)).body.data.version : null;
};
const auditActions = async () => ((await owner.get(`/api/v1/audit-events`)).body.data.events as { action: string }[]).map((event) => event.action);

beforeAll(async () => {
  const account = await signUpVerified();
  owner = account.agent;
  organizationApiId = account.organization.id;
  orgId = new Types.ObjectId(organizationApiId);
});

beforeEach(() => fakeProvider.reset());

describe("suggest, then accept, edit or reject", () => {
  it("suggestions are pending and change nothing until a person decides", async () => {
    const { estateId } = await activeEstate(owner, "Suggest Estate");
    fakeProvider.script({ text: questionsAnswer("Is the road to the estate tarred all the way?", "Can I pay the instalments by standing order?", "Is there a flood risk in the rainy season?") });
    const res = await suggest(owner, estateId);
    expect(res.status).toBe(201);
    const suggestions: ISuggestionBody[] = res.body.data.suggestions;
    expect(suggestions).toHaveLength(3);
    expect(suggestions[0]).toMatchObject({ status: "pending", model: "claude-haiku-5-5", question: "Is the road to the estate tarred all the way?" });
    // Nothing changed yet: no draft was started.
    expect(await draftOf(estateId)).toBeNull();

    // Accept as is: the question goes into a new draft, unanswered.
    const accepted = await owner.patch(`/api/v1/ai/suggestions/${suggestions[0].id}/accept`).send({});
    expect(accepted.status).toBe(200);
    expect(accepted.body.data.suggestion.status).toBe("accepted");
    let draft = await draftOf(estateId);
    expect(draft.content.faqs.at(-1)).toEqual({ question: "Is the road to the estate tarred all the way?", answer: "" });

    // Edit, then accept: the edited words go in.
    const edited = await owner.patch(`/api/v1/ai/suggestions/${suggestions[1].id}/accept`).send({ question: "Can I pay my instalments by bank standing order?" });
    expect(edited.body.data.suggestion).toMatchObject({ status: "edited", editedQuestion: "Can I pay my instalments by bank standing order?" });
    draft = await draftOf(estateId);
    expect(draft.content.faqs.at(-1).question).toBe("Can I pay my instalments by bank standing order?");

    // Reject: nothing changes.
    const before = draft.content.faqs.length;
    const rejected = await owner.patch(`/api/v1/ai/suggestions/${suggestions[2].id}/reject`);
    expect(rejected.body.data.suggestion.status).toBe("rejected");
    expect((await draftOf(estateId)).content.faqs).toHaveLength(before);

    // Decided once only: a different decision is refused; the same one
    // again answers as before and changes nothing (A1, 14 December 2026).
    for (const res of [
      await owner.patch(`/api/v1/ai/suggestions/${suggestions[2].id}/accept`).send({}),
      await owner.patch(`/api/v1/ai/suggestions/${suggestions[1].id}/reject`),
    ]) {
      expect(res.status).toBe(409);
    }
    expect((await owner.patch(`/api/v1/ai/suggestions/${suggestions[0].id}/accept`).send({})).status).toBe(200);

    // The draft can't be approved until the developer answers them.
    const approve = await owner.patch(`/api/v1/property-info/${draft.id}/approve`);
    expect(approve.status).toBe(400);
    expect(approve.body.description).toMatch(/Answer every buyer question before approving \(2 without an answer\)/);

    const listed = (await owner.get(`/api/v1/ai/suggestions?estateId=${estateId}`)).body.data.suggestions as ISuggestionBody[];
    expect(listed.map((item) => item.status).sort()).toEqual(["accepted", "edited", "rejected"]);
    const pending = (await owner.get(`/api/v1/ai/suggestions?estateId=${estateId}&status=pending`)).body.data.suggestions;
    expect(pending).toEqual([]);
  });

  it("records every run and every decision: who, when, which run and model; append-only", async () => {
    const { estateId } = await activeEstate(owner, "Audit Estate");
    fakeProvider.script({ text: questionsAnswer("Who maintains the estate roads after handover?", "Is there a residents' association?") });
    const [first, second] = (await suggest(owner, estateId)).body.data.suggestions as ISuggestionBody[];
    await owner.patch(`/api/v1/ai/suggestions/${first.id}/accept`).send({});
    await owner.patch(`/api/v1/ai/suggestions/${second.id}/reject`);

    const run = await lastRun();
    expect(run).toMatchObject({ task: "suggest_buyer_questions", provider: LlmProviderName.Fake, llmModel: "claude-haiku-5-5", outcome: "ok", suggestionCount: 2, promptVersion: "suggest_buyer_questions@1" });
    expect(run.inputRef).toMatchObject({ entity: "estate" });
    expect(String(run.inputRef.id)).toBe(estateId);
    expect(run.inputDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(run.requestedBy).toBeDefined();

    const stored = await asOrganization(orgId, () => AiSuggestion.find({ aiRunId: run._id }).lean());
    expect(stored.every((suggestion) => suggestion.decidedBy && suggestion.decidedAt)).toBe(true);
    const events = (await owner.get(`/api/v1/audit-events`)).body.data.events as { action: string; details: Record<string, unknown> }[];
    const decision = events.find((event) => event.action === "ai_suggestion.accepted")!;
    expect(decision.details).toMatchObject({ kind: "buyer_question", aiRunId: String(run._id), model: "claude-haiku-5-5", estateId, effects: ["add_draft_question"] });
    expect(await auditActions()).toEqual(expect.arrayContaining(["ai_suggestion.rejected", "property_info.draft_updated"]));

    // Append-only: runs can't be changed or removed; decided suggestions don't change.
    await expect(asOrganization(orgId, () => AiRun.updateOne({ _id: run._id }, { $set: { costMicroUsd: 0 } }))).rejects.toThrow(AppendOnlyViolationError);
    await expect(asOrganization(orgId, () => AiRun.deleteOne({ _id: run._id }))).rejects.toThrow(AppendOnlyViolationError);
    const changed = await asOrganization(orgId, () => AiSuggestion.updateOne({ _id: first.id }, { $set: { status: AiSuggestionStatus.Rejected } }));
    expect(changed.modifiedCount).toBe(0);
  });

  it("an edited question is checked; a duplicate of a draft question is refused", async () => {
    const { estateId } = await activeEstate(owner, "Edit Estate");
    fakeProvider.script({ text: questionsAnswer("Is the estate fenced on all sides?", "Is the estate gated with security?") });
    const [first, second] = (await suggest(owner, estateId)).body.data.suggestions as ISuggestionBody[];
    expect((await owner.patch(`/api/v1/ai/suggestions/${first.id}/accept`).send({ question: "Short" })).status).toBe(400);
    expect((await owner.patch(`/api/v1/ai/suggestions/${first.id}/accept`).send({ question: { $gt: "" } })).status).toBe(400);
    expect((await owner.patch(`/api/v1/ai/suggestions/${first.id}/accept`).send({ question: "Is it fenced?", status: "accepted" })).status).toBe(400);
    expect((await owner.patch(`/api/v1/ai/suggestions/${first.id}/accept`).send({})).status).toBe(200);
    const duplicate = await owner.patch(`/api/v1/ai/suggestions/${second.id}/accept`).send({ question: "is the estate  FENCED on all sides?" });
    expect(duplicate.status).toBe(409);
    // The refused decision left the suggestion pending.
    const pending = (await owner.get(`/api/v1/ai/suggestions?estateId=${estateId}&status=pending`)).body.data.suggestions;
    expect(pending.map((item: ISuggestionBody) => item.id)).toEqual([second.id]);
  });

  // Found in the 11 December walkthrough: the screen no longer waits for one
  // decision before sending the next, so two accepts can reach the API at
  // once. Both must land in the one open draft.
  it("two suggestions accepted at the same moment both go into the one draft", async () => {
    const { estateId } = await activeEstate(owner, "Both At Once Estate");
    fakeProvider.script({ text: questionsAnswer("Is the estate gated with a security post?", "Is there a borehole on each plot?", "Who maintains the estate roads?") });
    const suggestions: ISuggestionBody[] = (await suggest(owner, estateId)).body.data.suggestions;
    const both = await Promise.all(suggestions.slice(0, 2).map((suggestion) => owner.patch(`/api/v1/ai/suggestions/${suggestion.id}/accept`).send({})));
    expect(both.map((res) => res.status)).toEqual([200, 200]);
    const versions = (await owner.get(`/api/v1/property-info?estateId=${estateId}`)).body.data.versions as { status: string }[];
    expect(versions.filter((version) => version.status === "draft")).toHaveLength(1);
    const draft = await draftOf(estateId);
    const asked = draft.content.faqs.map((faq: { question: string }) => faq.question);
    expect(asked).toEqual(expect.arrayContaining(["Is the estate gated with a security post?", "Is there a borehole on each plot?"]));
  });

  it("an expired suggestion can't be accepted", async () => {
    const { estateId } = await activeEstate(owner, "Expiry Estate");
    fakeProvider.script({ text: questionsAnswer("Can I resell my plot before I build?") });
    const [only] = (await suggest(owner, estateId)).body.data.suggestions as ISuggestionBody[];
    await asOrganization(orgId, () => AiSuggestion.collection.updateOne({ _id: new Types.ObjectId(only.id) }, { $set: { expiresAt: new Date(Date.now() - 1000) } }));
    const res = await owner.patch(`/api/v1/ai/suggestions/${only.id}/accept`).send({});
    expect(res.status).toBe(409);
    expect(res.body.description).toMatch(/expired/);
    expect((await owner.get(`/api/v1/ai/suggestions?estateId=${estateId}&status=expired`)).body.data.suggestions).toHaveLength(1);
  });
});

describe("answers that can't be used are refused, logged and never shown or saved", () => {
  const cases: [string, Parameters<typeof fakeProvider.script>[0], AiErrorCode][] = [
    ["not JSON", { text: "Sure! Here are some questions: 1. Is it dry?" }, AiErrorCode.NotJson],
    ["a question too short", { text: JSON.stringify({ questions: [{ question: "Dry?", reason: "x" }] }) }, AiErrorCode.SchemaMismatch],
    ["a partial answer (no reason)", { text: JSON.stringify({ questions: [{ question: "Is the land dry all year?" }] }) }, AiErrorCode.SchemaMismatch],
    ["an extra key", { text: JSON.stringify({ questions: [], note: "extra" }) }, AiErrorCode.SchemaMismatch],
    ["six questions (at most five)", { text: questionsAnswer(...Array.from({ length: 6 }, (_, index) => `Is question number ${index + 1} answered?`)) }, AiErrorCode.SchemaMismatch],
    ["the wrong type", { text: JSON.stringify({ questions: "Is it dry?" }) }, AiErrorCode.SchemaMismatch],
    ["an oversized answer", { text: JSON.stringify({ questions: [{ question: "Is it dry?", reason: "x".repeat(9000) }] }) }, AiErrorCode.TooLong],
    ["an answer cut off at max_tokens", { text: '{"questions": [{"question": "Is the', stopReason: "max_tokens" }, AiErrorCode.TooLong],
  ];

  it.each(cases)("%s", async (_name, answer, code) => {
    const { estateId } = await activeEstate(owner, `Invalid ${code} ${Math.random().toString(36).slice(2, 8)}`);
    fakeProvider.script(answer);
    const res = await suggest(owner, estateId);
    expect(res.status).toBe(502);
    expect(res.body.description).toMatch(/couldn't use, so nothing was shown or saved/);
    expect(res.body.data).toBeNull();
    const run = await lastRun();
    expect(run).toMatchObject({ outcome: "validation_failed", errorCode: code, suggestionCount: 0 });
    expect(run.costMicroUsd).toBeGreaterThan(0);
    expect(await asOrganization(orgId, () => AiSuggestion.countDocuments({ aiRunId: run._id }))).toBe(0);
  });

  it("a refusal is recorded as refused", async () => {
    const { estateId } = await activeEstate(owner, "Refusal Estate");
    fakeProvider.script({ text: "", stopReason: "refusal" });
    expect((await suggest(owner, estateId)).status).toBe(502);
    expect(await lastRun()).toMatchObject({ outcome: "refused", errorCode: "model_refused" });
  });

  it("the provider being unavailable gives a clear message; the rest of the app keeps working", async () => {
    const { estateId } = await activeEstate(owner, "Down Estate");
    for (const code of [AiErrorCode.Overloaded, AiErrorCode.RateLimited, AiErrorCode.Timeout, AiErrorCode.Unavailable]) {
      fakeProvider.script(new LlmError(code, "down"));
      const res = await suggest(owner, estateId);
      expect(res.status).toBe(503);
      expect(res.body.description).toMatch(/unavailable right now\. Nothing was changed, and everything else in Estapath works as usual/);
      expect(await lastRun()).toMatchObject({ outcome: "error", errorCode: code, costMicroUsd: 0 });
    }
    expect((await owner.get("/api/v1/estates")).status).toBe(200);
    expect((await owner.get(`/api/v1/ai/estates/${estateId}`)).body.data.ai.state).toBe("active");
  });
});

describe("metering and the organisation's allowance", () => {
  it("records tokens and cost per run, shows them on the usage screen, warns at 80% and stops only the AI at 100%", async () => {
    const admin = await signedInPlatformAdmin();
    // USD 0.01 a month, so a few scripted runs cross the lines.
    const set = await admin.agent.patch(`/api/v1/platform-admin/organizations/${organizationApiId}/ai-allowance`).send({ monthlyAllowanceUsd: 0.01 });
    expect(set.status).toBe(200);
    expect(set.body.data.ai.allowanceMicroUsd).toBe(10_000);

    const { estateId } = await activeEstate(owner, "Metered Estate");
    // Spend so far in this file (other tests' runs), then exact runs.
    const spentBefore = (await owner.get("/api/v1/ai/usage")).body.data.usage.organization.spentMicroUsd as number;
    expect(spentBefore).toBeLessThan(8000);
    // Haiku 5.5: 1,000 input × 0.10 + 200 output × 0.50 = 200 micro-dollars.
    fakeProvider.script({ text: questionsAnswer("Is the estate close to a school?"), usage: { inputTokens: 1000, outputTokens: 200, cacheReadTokens: 0, cacheWriteTokens: 0 } });
    expect((await suggest(owner, estateId)).status).toBe(201);
    expect(await lastRun()).toMatchObject({ inputTokens: 1000, outputTokens: 200, costMicroUsd: 200 });

    // Up to just past 80%.
    const toWarning = 8000 - spentBefore - 200;
    fakeProvider.script({ text: questionsAnswer("Is there a church or mosque nearby?"), usage: { inputTokens: 0, outputTokens: toWarning * 2, cacheReadTokens: 0, cacheWriteTokens: 0 } });
    expect((await suggest(owner, estateId)).status).toBe(201);
    let usage = (await owner.get("/api/v1/ai/usage")).body.data.usage;
    expect(usage.organization).toMatchObject({ allowanceMicroUsd: 10_000, spentMicroUsd: 8000, percent: 80, level: "warning" });
    expect(usage.plan).toBe("pilot");
    // 5b (D4): Sonnet maps columns, Haiku reads cells, Opus reads ledger photos;
    // 5c: Sonnet reads receipt images, Haiku pasted alerts.
    // 5d (§11 answer 6): Sonnet reads imported chats until the live check
    // shows a cheaper model scores as well; Haiku fills in an inspection's
    // outcome from the rep's note (13 §7).
    expect(usage.models).toEqual({ suggest_buyer_questions: "claude-haiku-5-5", import_map_columns: "claude-sonnet-5-5", import_read_rows: "claude-haiku-5-5", import_read_photo: "claude-opus-5-5",
      // Phase 6 (15 §10): the wording of a message.
      draft_message: "claude-haiku-5-5",
      receipt_read_image: "claude-sonnet-5-5",
      receipt_read_text: "claude-haiku-5-5",
      chat_read: "claude-sonnet-5-5",
      inspection_outcome: "claude-haiku-5-5",
    });
    expect(usage.runs[0]).toMatchObject({ task: "suggest_buyer_questions", model: "claude-haiku-5-5", outcome: "ok", estate: { id: estateId, name: "Metered Estate" } });
    expect(usage.runs[0].requestedBy.name).toBe("Ada Obi");
    expect(usage.totals[0].task).toBe("suggest_buyer_questions");
    expect((await auditActions()).filter((action) => action === "ai_usage.warning")).toHaveLength(1);

    // Past 100%: the next call is refused with a clear message, and recorded.
    fakeProvider.script({ text: questionsAnswer("How far is the nearest hospital?"), usage: { inputTokens: 0, outputTokens: 4000, cacheReadTokens: 0, cacheWriteTokens: 0 } });
    expect((await suggest(owner, estateId)).status).toBe(201);
    const callsBefore = fakeProvider.calls.length;
    const refused = await suggest(owner, estateId);
    expect(refused.status).toBe(409);
    expect(refused.body.description).toBe(
      "Your organisation has used this month's Estapath AI allowance (USD 0.01). The AI resumes next month; everything else in Estapath works as usual."
    );
    expect(fakeProvider.calls.length).toBe(callsBefore);
    expect(await lastRun()).toMatchObject({ outcome: "blocked", errorCode: "organization_limit", costMicroUsd: 0 });
    usage = (await owner.get("/api/v1/ai/usage")).body.data.usage;
    expect(usage.organization.level).toBe("reached");
    expect((await auditActions()).filter((action) => action === "ai_usage.limit_reached")).toHaveLength(1);

    // Everything else still works, including the rest of the AI settings.
    expect((await owner.get("/api/v1/estates")).status).toBe(200);
    expect((await owner.get("/api/v1/buyers")).status).toBe(200);
    expect((await owner.patch(`/api/v1/ai/estates/${estateId}`).send({ enabled: false })).status).toBe(200);

    // Raising the allowance lets it run again; the change is audited.
    expect((await admin.agent.patch(`/api/v1/platform-admin/organizations/${organizationApiId}/ai-allowance`).send({ monthlyAllowanceUsd: 25 })).status).toBe(200);
    expect((await owner.patch(`/api/v1/ai/estates/${estateId}`).send({ enabled: true })).status).toBe(200);
    expect((await suggest(owner, estateId)).status).toBe(201);
    expect(await auditActions()).toContain("organization.ai_allowance_changed");
  });

  it("only a platform admin sets an allowance, within limits", async () => {
    expect((await owner.patch(`/api/v1/platform-admin/organizations/${organizationApiId}/ai-allowance`).send({ monthlyAllowanceUsd: 1000 })).status).toBe(401);
    const admin = await signedInPlatformAdmin();
    for (const body of [{ monthlyAllowanceUsd: -1 }, { monthlyAllowanceUsd: 10_001 }, { monthlyAllowanceUsd: 1.234 }, { monthlyAllowanceUsd: "25" }, { monthlyAllowanceUsd: 25, plan: "gold" }]) {
      expect((await admin.agent.patch(`/api/v1/platform-admin/organizations/${organizationApiId}/ai-allowance`).send(body)).status).toBe(400);
    }
    const rows = (await admin.agent.get("/api/v1/platform-admin/organizations")).body.data.organizations as { id: string; ai: { allowanceMicroUsd: number; spentMicroUsd: number } }[];
    const row = rows.find((organization) => organization.id === organizationApiId)!;
    expect(row.ai.allowanceMicroUsd).toBe(25_000_000);
    expect(row.ai.spentMicroUsd).toBeGreaterThan(0);
  });
});

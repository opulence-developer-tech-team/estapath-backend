import crypto from "node:crypto";
import { Types } from "mongoose";
import { AiRunError, aiRunner } from "../ai/runner";
import { aiReadinessService } from "../ai/readiness";
import { EstateAiState } from "../ai/enum";
import { aiSuggestionService } from "../aiSuggestion/service";
import { AuditEntity } from "../auditEvent/enum";
import { Buyer } from "../buyer/entity";
import { chatImportService } from "../chatImport/service";
import config from "../config";
import { marketConfig } from "../config/market";
import { IPlaybook } from "../config/playbook";
import { dailyListService } from "../dailyList/service";
import { estateService } from "../estate/service";
import { Inspection } from "../inspection/entity";
import { InspectionStatus } from "../inspection/enum";
import { IInspection } from "../inspection/interface";
import { AiErrorCode, AiTask } from "../llm/enum";
import { TASK_PROMPTS } from "../llm/rules";
import { IOrganization } from "../organization/interface";
import { propertyInfoService } from "../propertyInfo/service";
import { IUser } from "../user/interface";
import { AppError } from "../utils/error";
import { requestContext } from "../utils/requestContext";
import { transactionUtil } from "../utils/transaction";
import { zonedTime } from "../utils/zonedTime";
import { draftRefusal, isInstalment } from "./checks";
import { DRAFT_LIMITS, MESSAGE_LIMITS } from "./constants";
import { DraftRefusal, DraftState, MessageMarker } from "./enum";
import { IDraftInput, IDraftSuggestion, IMessageDraftRow, IMessageFacts, IPublicDraft } from "./interface";
import { draftPrompt, approvedFacts, IDraftNotes } from "./prompt";
import { fillMarkers } from "./text";

const OPTED_OUT = "This buyer asked not to be contacted.";
const BLOCKED: readonly AiErrorCode[] = [AiErrorCode.OrganizationLimit, AiErrorCode.PlatformCap];
const OUTAGE: readonly AiErrorCode[] = [AiErrorCode.Timeout, AiErrorCode.Unavailable, AiErrorCode.Overloaded, AiErrorCode.RateLimited, AiErrorCode.ProviderRejected];

const sha = (value: unknown) => crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// The words as this person would send them to this buyer now: names, dates
// and figures go in as it is read (correction 3.10).
const fillDraft = (draft: Pick<IDraftSuggestion, "text" | "fact">, facts: IMessageFacts): string | null => {
  const text = fillMarkers(draft.text, { ...facts, values: { ...facts.values, ...(draft.fact && { [MessageMarker.Fact]: draft.fact }) } });
  return text && text.length <= MESSAGE_LIMITS.text ? text : null;
};

/**
 * Estapath AI's wording for one message (15 §6, §10). The plain message is
 * already on the page, so nothing here is an error to the person: whatever
 * goes wrong, the answer is "no draft" and the plain message stands. The one
 * exception is a buyer who asked not to be contacted, who gets neither.
 *
 * A draft belongs to the facts it was made from (its fingerprint), not to
 * who asked: the first asking claims it on the buyer, so two people opening
 * the same row make one call.
 */
class MessageDraftService {
  public async draft(user: IUser, organization: IOrganization, buyerId: string, input: IDraftInput): Promise<IPublicDraft> {
    const now = new Date();
    const source = await dailyListService.messageSource(user, organization, buyerId, input, now);
    const { buyer, facts, language, playbook } = source;
    if (buyer.optedOut) throw new AppError(409, OPTED_OUT);
    if (!facts || !playbook) throw new AppError(409, "There is no message to write for this buyer.");
    const none: IPublicDraft = { purpose: facts.purpose, language, draft: null };

    const [notes, offered] = await Promise.all([this.notes(buyer, facts), this.facts(organization, facts, playbook)]);
    const { version } = TASK_PROMPTS[AiTask.DraftMessage];
    // Everything the draft is made from, names apart (correction 3.9).
    const fingerprint = sha({
      purpose: facts.purpose,
      language,
      day: zonedTime.calendarDate(now, organization.timezone),
      basis: facts.basis,
      markers: Object.keys(facts.values),
      estate: facts.estateId && String(facts.estateId),
      stage: buyer.stage,
      nextAction: [buyer.nextAction, buyer.nextActionAt],
      lastContactAt: buyer.lastContactAt,
      notes,
      offered: offered.facts,
      approvedVersion: offered.version,
      playbook: [playbook.followUps, playbook.reminders, playbook.refused],
      prompt: version,
      model: config.ai.models[AiTask.DraftMessage],
    });

    const held = await this.claim(buyer._id, buyer.messageDrafts, fingerprint);
    if (held === null) return none;
    if (held !== true) {
      const stored = await aiSuggestionService.findDraft(held, buyer._id);
      const text = stored && fillDraft(stored, facts);
      return text ? { ...none, draft: { id: String(held), text } } : none;
    }

    const prompt = draftPrompt({ facts, language, playbook, offered: offered.facts, buyer, notes, country: organization.country, now });
    let written: IDraftSuggestion | undefined;
    let run;
    try {
      ({ run } = await aiRunner.runDataTask({
        task: AiTask.DraftMessage,
        organization,
        requestedBy: user._id,
        inputRef: { entity: AuditEntity.Buyer, id: buyer._id },
        ...prompt,
        count: () => 1,
        strict: true,
        timeoutMs: config.ai.draftTimeoutMs,
        maxRetries: config.ai.draftMaxRetries,
        check: (answer) => {
          const refusal = draftRefusal(answer, facts, offered.facts.length, playbook);
          if (refusal) return refusal;
          const draft = { purpose: facts.purpose, language, text: answer.message, fingerprint, ...(answer.fact !== null && { fact: offered.facts[answer.fact - 1] }) };
          if (!fillDraft(draft, facts)) return DraftRefusal.TooLong;
          written = draft;
          return null;
        },
      }));
    } catch (error) {
      const code = error instanceof AiRunError ? error.code : undefined;
      // Over a limit, or a fault of ours: nothing was asked, so it may be
      // asked again. An outage has one more try; a refused answer has none.
      if (!code || BLOCKED.includes(code)) await this.release(buyer._id, fingerprint);
      else await this.settle(buyer._id, fingerprint, OUTAGE.includes(code) ? DraftState.Failed : DraftState.Refused);
      if (!code) throw error;
      return none;
    }

    const id = new Types.ObjectId();
    // The answer may have taken most of the request's time; storing it is quick.
    requestContext.setDeadline(Date.now() + config.http.writeDeadlineMs);
    const stored = await transactionUtil.run(async (session) => {
      // Marked not to be contacted, or an import removed, while the AI was
      // writing: its place is gone, and so is the draft.
      const kept = await Buyer.updateOne(
        { _id: buyer._id, optedOut: false, messageDrafts: { $elemMatch: { fingerprint, state: DraftState.Asking } } },
        { $set: { "messageDrafts.$.state": DraftState.Ready, "messageDrafts.$.suggestionId": id } },
        { session, timestamps: false }
      );
      if (!kept.modifiedCount) return false;
      await aiSuggestionService.createDraft({ id, buyerId: buyer._id, aiRunId: run._id, llmModel: run.llmModel, draft: written! }, session);
      return true;
    });
    if (!stored) {
      const after = await Buyer.findById(buyer._id).select("optedOut").lean();
      if (!after || after.optedOut) throw new AppError(409, OPTED_OUT);
      return none;
    }
    return { ...none, draft: { id: String(id), text: fillDraft(written!, facts)! } };
  }

  /**
   * True: this request asks the AI. An id: the draft already made. Null: no
   * draft, and none to ask for.
   */
  private async claim(buyerId: Types.ObjectId, known: IMessageDraftRow[] | undefined, fingerprint: string): Promise<true | Types.ObjectId | null> {
    const until = Date.now() + DRAFT_LIMITS.waitMs;
    let rows = known;
    for (;;) {
      const row = rows?.find((one) => one.fingerprint === fingerprint);
      if (row?.state === DraftState.Ready) return row.suggestionId!;
      if (row?.state === DraftState.Refused) return null;
      const busy = row?.state === DraftState.Asking && row.at.getTime() > Date.now() - DRAFT_LIMITS.staleMs;
      if (row && !busy && row.tries >= DRAFT_LIMITS.tries) return null;
      if (!busy && (await this.take(buyerId, fingerprint, row))) return true;
      if (Date.now() > until) return null;
      // Another opening of the row is asking: its answer is this one's too.
      if (busy) await wait(DRAFT_LIMITS.waitStepMs);
      const buyer = await Buyer.findById(buyerId).select("optedOut messageDrafts").lean<{ optedOut: boolean; messageDrafts?: IMessageDraftRow[] }>();
      if (!buyer || buyer.optedOut) throw new AppError(409, OPTED_OUT);
      rows = buyer.messageDrafts;
    }
  }

  private async take(buyerId: Types.ObjectId, fingerprint: string, row?: IMessageDraftRow) {
    const mine: IMessageDraftRow = { fingerprint, state: DraftState.Asking, tries: (row?.tries ?? 0) + 1, at: new Date() };
    // Only from what was read: of two askings, one changes it.
    const result = row
      ? await Buyer.updateOne(
          { _id: buyerId, optedOut: false, messageDrafts: { $elemMatch: { fingerprint, state: row.state, tries: row.tries } } },
          { $set: { "messageDrafts.$": mine } },
          { timestamps: false }
        )
      : await Buyer.updateOne(
          { _id: buyerId, optedOut: false, "messageDrafts.fingerprint": { $ne: fingerprint } },
          { $push: { messageDrafts: { $each: [mine], $slice: -DRAFT_LIMITS.kept } } },
          { timestamps: false }
        );
    return result.modifiedCount === 1;
  }

  private async settle(buyerId: Types.ObjectId, fingerprint: string, state: DraftState) {
    await Buyer.updateOne({ _id: buyerId, "messageDrafts.fingerprint": fingerprint }, { $set: { "messageDrafts.$.state": state } }, { timestamps: false });
  }

  private async release(buyerId: Types.ObjectId, fingerprint: string) {
    await Buyer.updateOne({ _id: buyerId }, { $pull: { messageDrafts: { fingerprint } } }, { timestamps: false });
  }

  // What was written about this buyer. None for an instalment reminder.
  private async notes(buyer: { _id: Types.ObjectId; nextAction?: string | null; aiSummary?: { text: string } }, facts: IMessageFacts): Promise<IDraftNotes & { importIds: string[] }> {
    if (isInstalment(facts.purpose)) return { messages: [], importIds: [] };
    const [chat, inspection] = await Promise.all([
      chatImportService.forDraft(buyer._id, DRAFT_LIMITS.messages),
      Inspection.findOne({ buyerId: buyer._id, status: InspectionStatus.Completed }).sort({ scheduledAt: -1 }).select("outcome.notes outcome.objections").lean<Pick<IInspection, "_id" | "outcome">>(),
    ]);
    const said = [inspection?.outcome?.notes, inspection?.outcome?.objections?.length ? `Concerns: ${inspection.outcome.objections.join("; ")}` : ""].filter(Boolean).join("\n");
    const nextAction = buyer.nextAction && !chat.removedActions.includes(buyer.nextAction) ? buyer.nextAction : undefined;
    return {
      messages: chat.messages,
      importIds: chat.importIds,
      ...(nextAction && { nextAction }),
      ...(buyer.aiSummary && { summary: buyer.aiSummary.text }),
      ...(said && { inspection: { id: String(inspection!._id), text: said } }),
    };
  }

  // The estate's approved facts, through the same gate as every AI feature
  // (15 §6.3). Closed: none, and the draft is made without them.
  private async facts(organization: IOrganization, facts: IMessageFacts, playbook: IPlaybook): Promise<{ facts: string[]; version: number | null }> {
    const closed = { facts: [], version: null };
    if (!facts.estateId || isInstalment(facts.purpose)) return closed;
    const estate = await estateService.findById(String(facts.estateId));
    if (!estate?.ai?.enabled) return closed;
    const status = await aiReadinessService.forEstate(estate, marketConfig.buyerQuestions(organization.country));
    const approved = status.state === EstateAiState.Active ? await propertyInfoService.getApprovedForAi(estate._id) : null;
    return approved ? { facts: approvedFacts(approved, playbook), version: approved.version } : closed;
  }
}

export const messageDraftService = new MessageDraftService();

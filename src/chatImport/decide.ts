import { ClientSession, Types } from "mongoose";
import { transactionUtil } from "../utils/transaction";
import { AppError } from "../utils/error";
import { zonedTime } from "../utils/zonedTime";
import { IUser } from "../user/interface";
import { userService } from "../user/service";
import { IOrganization } from "../organization/interface";
import { IBuyer } from "../buyer/interface";
import { BuyerLocationType, BuyerStage, LostReason, PreferredChannel } from "../buyer/enum";
import { BUYER_LIMITS } from "../buyer/constants";
import { setManualStage } from "../buyer/stage";
import { setNextAction } from "../buyer/nextAction";
import { buyerOptOutService } from "../buyer/optOut";
import { estateService } from "../estate/service";
import { buyerContactService } from "../buyerContact/service";
import { UnitType } from "../unit/enum";
import { AiSuggestion } from "../aiSuggestion/entity";
import { AiEffect, AiSuggestionKind, AiSuggestionStatus, ALLOWED_EFFECTS, CHAT_SUGGESTION_KINDS } from "../aiSuggestion/enum";
import { IAiSuggestion, IAppliedEffect } from "../aiSuggestion/interface";
import { aiSuggestionService } from "../aiSuggestion/service";
import { SystemEvent } from "../timeline/entity";
import { SystemEventType } from "../timeline/enum";
import { timelineService } from "../timeline/service";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { ChatImport } from "./entity";
import { ChatDetailField, ChatFlagType, ChatImportStatus, ChatJobKind, ChatJobState, ChatLanguage } from "./enum";
import { CHAT_LIMITS } from "./constants";
import { IChatDecisionInput, IChatImport, IChatSuggestionEdit } from "./interface";
import { chatImportService } from "./service";
import { allowedStages } from "./read";

// 13 §6: a person decides each chat suggestion. Accepting runs in one
// transaction: the decision from pending, the effect through the service
// that owns the field, a `suggestion_accepted` timeline event and an audit
// entry with the suggestion and its AI run. Nothing here touches money.

const DAY_MS = 24 * 60 * 60 * 1000;
// A next action's date from the chat is a day; it is set for 09:00 that day
// in the organisation's time zone, the start of a working day.
const NEXT_ACTION_HOUR = 9;
// Statuses whose suggestions can still be decided.
const DECIDABLE: readonly ChatImportStatus[] = [ChatImportStatus.ReadyForReview, ChatImportStatus.Reviewed];

const STAGE_WORDS: Record<BuyerStage, string> = {
  [BuyerStage.Enquiry]: "Enquiry",
  [BuyerStage.Contacted]: "Contacted",
  [BuyerStage.Qualified]: "Qualified",
  [BuyerStage.InspectionScheduled]: "Inspection scheduled",
  [BuyerStage.InspectionCompleted]: "Inspection completed",
  [BuyerStage.Negotiation]: "Negotiation",
  [BuyerStage.Purchased]: "Purchased",
  [BuyerStage.PayingInstalments]: "Paying instalments",
  [BuyerStage.FullyPaid]: "Fully paid",
  [BuyerStage.Lost]: "Lost",
};

const FIELD_WORDS: Record<ChatDetailField, string> = {
  [ChatDetailField.Country]: "country",
  [ChatDetailField.City]: "city",
  [ChatDetailField.Language]: "language",
  [ChatDetailField.UnitType]: "unit types",
  [ChatDetailField.Estate]: "estates of interest",
  [ChatDetailField.InterestNotes]: "interest notes",
  [ChatDetailField.Channel]: "preferred channel",
  [ChatDetailField.Budget]: "budget",
};

// Which edits each kind takes; anything else sent is refused.
const EDIT_KEYS: Record<string, (keyof IChatDecisionInput)[]> = {
  [AiSuggestionKind.ChatSummary]: ["text"],
  [AiSuggestionKind.StageChange]: ["stage", "lostReason", "lostNote"],
  [AiSuggestionKind.NextAction]: ["nextAction", "nextActionAt"],
  [AiSuggestionKind.BuyerFieldUpdate]: ["value"],
  [AiSuggestionKind.ChatFlag]: [],
};
// Fields a person may change before accepting; the others are a choice made by code.
const EDITABLE_FIELDS: readonly ChatDetailField[] = [ChatDetailField.City, ChatDetailField.InterestNotes, ChatDetailField.Budget, ChatDetailField.Channel, ChatDetailField.Language];

const NOTHING_CHANGED = "Nothing was changed.";

// A stable text of a value, for the stale check (key order doesn't matter).
const stable = (value: unknown): string => {
  if (value === undefined || value === null) return "null";
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (value instanceof Types.ObjectId) return JSON.stringify(String(value));
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (typeof value === "object") {
    return `{${Object.keys(value as object)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stable((value as Record<string, unknown>)[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
};

const clock = (at: Date, timeZone: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(at);

// The field's value now, in the shape `before` was stored in (read.ts).
const currentValue = (buyer: IBuyer, field: ChatDetailField): unknown => {
  switch (field) {
    case ChatDetailField.Country:
      return { countryCode: buyer.countryCode, locationType: buyer.locationType, timezone: buyer.timezone };
    case ChatDetailField.City:
      return buyer.city ?? null;
    case ChatDetailField.Language:
      return buyer.language ?? null;
    case ChatDetailField.UnitType:
      return buyer.interests?.unitTypes ?? [];
    case ChatDetailField.Estate:
      return (buyer.interests?.estateIds ?? []).map(String);
    case ChatDetailField.InterestNotes:
      return buyer.interests?.notes ?? null;
    case ChatDetailField.Channel:
      return buyer.preferredChannel;
    case ChatDetailField.Budget:
      return { budgetMinMinor: buyer.budgetMinMinor ?? null, budgetMaxMinor: buyer.budgetMaxMinor ?? null };
  }
};

const bad = (message: string) => new AppError(400, message);

class ChatDecisionService {
  // ---- loading ---------------------------------------------------------------------

  private async load(user: IUser, importId: string, suggestionId: string, session: ClientSession) {
    const { chatImport, buyer } = await chatImportService.findForUser(importId, user, session);
    const suggestion = await AiSuggestion.findOne({ _id: suggestionId, "chat.chatImportId": chatImport._id }).session(session);
    if (!suggestion || !CHAT_SUGGESTION_KINDS.includes(suggestion.kind)) throw new AppError(404, "Suggestion not found.");
    return { chatImport, buyer, suggestion };
  }

  // Pending and not expired, or a clear reason why not (13 §6: "Ada already
  // accepted this at 14:03").
  private async refuseDecided(suggestion: IAiSuggestion, chatImport: IChatImport, user: IUser, organization: IOrganization) {
    if (chatImport.status === ChatImportStatus.Removed) throw new AppError(409, "This import was removed, so its suggestions were withdrawn. " + NOTHING_CHANGED);
    if (suggestion.status === AiSuggestionStatus.Expired || (suggestion.status === AiSuggestionStatus.Pending && suggestion.expiresAt <= new Date())) {
      throw new AppError(409, "This suggestion has expired. " + NOTHING_CHANGED);
    }
    if (suggestion.status === AiSuggestionStatus.Pending) {
      if (!DECIDABLE.includes(chatImport.status)) throw new AppError(409, "This import isn't ready for review.");
      return;
    }
    const who = String(suggestion.decidedBy) === String(user._id) ? "You" : ((await userService.namesByIds([suggestion.decidedBy!])).get(String(suggestion.decidedBy)) ?? "Someone");
    const verb = suggestion.status === AiSuggestionStatus.Rejected ? "rejected" : "accepted";
    throw new AppError(409, `${who} already ${verb} this at ${clock(suggestion.decidedAt!, organization.timezone)}.`);
  }

  // ---- accept ------------------------------------------------------------------------

  public async accept(user: IUser, organization: IOrganization, importId: string, suggestionId: string, input: IChatDecisionInput) {
    return transactionUtil.run(async (session) => {
      const { chatImport, buyer, suggestion } = await this.load(user, importId, suggestionId, session);
      await this.refuseDecided(suggestion, chatImport, user, organization);
      const edit = this.editOf(suggestion, input, buyer);
      const extra = { suggestionId: String(suggestion._id), aiRunId: String(suggestion.aiRunId), chatImportId: String(chatImport._id) };
      const effects = await this.apply(suggestion, edit, { buyer, chatImport, organization, user, extra }, session);
      for (const effect of effects) {
        if (!ALLOWED_EFFECTS[suggestion.kind].includes(effect.effect)) throw new AppError(500, "This suggestion can't make that change.");
      }
      const edited = Object.keys(edit).length > 0;
      const decided = await aiSuggestionService.decide(
        suggestion,
        { status: edited ? AiSuggestionStatus.Edited : AiSuggestionStatus.Accepted, decidedBy: user._id, appliedEffects: effects, ...(edited && { editedChat: edit }) },
        session
      );
      const flagType = suggestion.chat!.proposal.flagType;
      const data = { ...extra, kind: suggestion.kind, edited, ...(flagType && { flagType }), changed: effects.length > 0 };
      await timelineService.recordSystem([{ buyerId: buyer._id, eventType: SystemEventType.SuggestionAccepted, data, relatedEntity: "AiSuggestion", relatedEntityId: suggestion._id }], session);
      await auditEventService.record(
        { action: AuditAction.ChatSuggestionAccepted, entity: AuditEntity.ChatImport, entityId: chatImport._id, details: { ...data, buyerId: String(buyer._id), effects: effects.map((effect) => effect.effect) } },
        session
      );
      return { chatImport, buyer, suggestion: decided };
    });
  }

  // ---- reject ------------------------------------------------------------------------

  public async reject(user: IUser, organization: IOrganization, importId: string, suggestionId: string) {
    return transactionUtil.run(async (session) => {
      const { chatImport, buyer, suggestion } = await this.load(user, importId, suggestionId, session);
      await this.refuseDecided(suggestion, chatImport, user, organization);
      const decided = await aiSuggestionService.decide(suggestion, { status: AiSuggestionStatus.Rejected, decidedBy: user._id }, session);
      await auditEventService.record(
        {
          action: AuditAction.ChatSuggestionRejected,
          entity: AuditEntity.ChatImport,
          entityId: chatImport._id,
          details: { suggestionId: String(suggestion._id), aiRunId: String(suggestion.aiRunId), kind: suggestion.kind, buyerId: String(buyer._id) },
        },
        session
      );
      return { chatImport, buyer, suggestion: decided };
    });
  }

  // ---- what the person changed --------------------------------------------------------

  // Only the keys this kind takes, each checked as the route that owns the
  // field checks it.
  private editOf(suggestion: IAiSuggestion, input: IChatDecisionInput, buyer: IBuyer): IChatSuggestionEdit {
    const allowed = EDIT_KEYS[suggestion.kind];
    const sent = (Object.keys(input) as (keyof IChatDecisionInput)[]).filter((key) => input[key] !== undefined);
    if (sent.some((key) => !allowed.includes(key))) throw bad("This suggestion can only be accepted as it is, or rejected.");
    if (!sent.length) return {};
    const proposal = suggestion.chat!.proposal;
    switch (suggestion.kind) {
      case AiSuggestionKind.ChatSummary:
        return input.text!.trim() === proposal.text ? {} : { text: input.text!.trim() };
      case AiSuggestionKind.StageChange: {
        const stage = input.stage ?? proposal.stage!;
        if (!allowedStages(buyer.stage).includes(stage)) throw bad("Choose Contacted, Qualified, Negotiation or Lost, moving forward.");
        const lostReason = input.lostReason ?? (stage === BuyerStage.Lost ? proposal.lostReason : undefined);
        if (stage === BuyerStage.Lost && !lostReason) throw bad("Please choose why the buyer was lost.");
        if (stage !== BuyerStage.Lost && (input.lostReason || input.lostNote)) throw bad("Only a lost buyer has a reason.");
        const edit: IChatSuggestionEdit = {};
        if (stage !== proposal.stage) edit.stage = stage;
        if (lostReason && lostReason !== proposal.lostReason) edit.lostReason = lostReason;
        if (input.lostNote?.trim()) edit.lostNote = input.lostNote.trim();
        return edit;
      }
      case AiSuggestionKind.NextAction: {
        const edit: IChatSuggestionEdit = {};
        if (input.nextAction !== undefined && input.nextAction.trim() !== proposal.nextAction) edit.nextAction = input.nextAction.trim();
        // A cleared date (null) is an edit too.
        if (input.nextActionAt !== undefined) edit.nextActionAt = input.nextActionAt;
        return edit;
      }
      case AiSuggestionKind.BuyerFieldUpdate: {
        const field = proposal.field!;
        if (!EDITABLE_FIELDS.includes(field)) throw bad("This suggestion can only be accepted as it is, or rejected.");
        const value = this.checkValue(field, input.value);
        return stable(value) === stable(proposal.value) ? {} : { value };
      }
      default:
        return {};
    }
  }

  private checkValue(field: ChatDetailField, value: unknown): unknown {
    const text = (max: number, words: string) => {
      if (typeof value !== "string" || !value.trim()) throw bad(`Please write the ${words}.`);
      if (value.trim().length > max) throw bad(`The ${words} must be at most ${max} characters.`);
      return value.trim();
    };
    switch (field) {
      case ChatDetailField.City:
        return text(BUYER_LIMITS.city, "city");
      case ChatDetailField.InterestNotes:
        return text(BUYER_LIMITS.interestNotes, "interest notes");
      case ChatDetailField.Channel:
        if (!(Object.values(PreferredChannel) as unknown[]).includes(value)) throw bad("Please choose call, WhatsApp or SMS.");
        return value;
      case ChatDetailField.Language:
        if (!(Object.values(ChatLanguage) as unknown[]).includes(value)) throw bad("Please choose a language from the list.");
        return value;
      case ChatDetailField.Budget: {
        const budget = value as { budgetMinMinor?: unknown; budgetMaxMinor?: unknown } | null;
        const whole = (n: unknown) => n === null || n === undefined || (Number.isSafeInteger(n) && (n as number) >= 0);
        if (!budget || typeof budget !== "object" || !whole(budget.budgetMinMinor) || !whole(budget.budgetMaxMinor)) throw bad("Please enter the budget as whole amounts.");
        const min = (budget.budgetMinMinor as number | null | undefined) ?? null;
        const max = (budget.budgetMaxMinor as number | null | undefined) ?? null;
        if (min === null && max === null) throw bad("Please enter the budget.");
        if (min !== null && max !== null && min > max) throw bad("The lowest budget can't be more than the highest.");
        return { budgetMinMinor: min, budgetMaxMinor: max };
      }
      default:
        throw bad("This suggestion can only be accepted as it is, or rejected.");
    }
  }

  // ---- the effects (13 §6.1–6.6), each through the service that owns the field ---------

  private async apply(
    suggestion: IAiSuggestion,
    edit: IChatSuggestionEdit,
    context: { buyer: IBuyer; chatImport: IChatImport; organization: IOrganization; user: IUser; extra: Record<string, string> },
    session: ClientSession
  ): Promise<IAppliedEffect[]> {
    const { buyer, chatImport, organization, user, extra } = context;
    const chat = suggestion.chat!;
    const proposal = chat.proposal;
    const effect = (name: AiEffect): IAppliedEffect[] => [{ effect: name, entity: AuditEntity.Buyer, entityId: buyer._id }];

    switch (suggestion.kind) {
      case AiSuggestionKind.ChatSummary: {
        const current = buyer.aiSummary?.text ?? null;
        if (stable(current) !== stable(chat.before)) {
          const who = buyer.aiSummary ? (await userService.namesByIds([buyer.aiSummary.keptBy])).get(String(buyer.aiSummary.keptBy)) : undefined;
          throw new AppError(409, `${who ?? "Someone"} ${current ? "kept another summary" : "cleared the summary"} since this was suggested. ${NOTHING_CHANGED}`);
        }
        const read = chatImport.read;
        buyer.set({
          aiSummary: {
            text: edit.text ?? proposal.text!,
            keptAt: new Date(),
            keptBy: user._id,
            aiRunId: suggestion.aiRunId,
            chatImportId: chatImport._id,
            chatImportIds: read?.importIds?.length ? read.importIds : [chatImport._id],
            ...(read?.fromAt && { readFrom: read.fromAt }),
            ...(read?.toAt && { readTo: read.toAt }),
            ...(read && { readMessages: read.messages, ofMessages: read.of }),
          },
        });
        await buyer.save({ session });
        await auditEventService.record({ action: AuditAction.BuyerSummaryKept, entity: AuditEntity.Buyer, entityId: buyer._id, details: { ...extra, edited: edit.text !== undefined } }, session);
        return effect(AiEffect.SetBuyerSummary);
      }

      case AiSuggestionKind.StageChange: {
        if (buyer.stage !== chat.before) {
          const last = await SystemEvent.findOne({ buyerId: buyer._id, eventType: SystemEventType.StageChanged }).sort({ occurredAt: -1 }).select("actorUserId").session(session).lean();
          const name = last?.actorUserId ? (await userService.namesByIds([last.actorUserId])).get(String(last.actorUserId)) : undefined;
          const to = STAGE_WORDS[buyer.stage];
          throw new AppError(409, `${name ? `${name} changed the stage` : "The stage was changed"} to ${to} since this was suggested. ${NOTHING_CHANGED}`);
        }
        const stage = edit.stage ?? proposal.stage!;
        if (!allowedStages(buyer.stage).includes(stage)) throw new AppError(409, `The buyer can't move to ${STAGE_WORDS[stage]} from here. ${NOTHING_CHANGED}`);
        const lostReason: LostReason | undefined = stage === BuyerStage.Lost ? (edit.lostReason ?? proposal.lostReason) : undefined;
        const changed = await setManualStage(buyer, { stage, lostReason, lostNote: edit.lostNote }, session, { via: "chat_suggestion", ...extra });
        return changed ? effect(AiEffect.MoveBuyerStage) : [];
      }

      case AiSuggestionKind.NextAction: {
        const before = chat.before as { nextAction: string | null; nextActionAt: string | null } | undefined;
        const now = { nextAction: buyer.nextAction ?? null, nextActionAt: buyer.nextActionAt?.toISOString() ?? null };
        if (stable(now) !== stable(before)) throw new AppError(409, `The next action was changed since this was suggested. ${NOTHING_CHANGED}`);
        const nextAction = edit.nextAction ?? proposal.nextAction!;
        let nextActionAt: Date | undefined;
        if ("nextActionAt" in edit) nextActionAt = edit.nextActionAt ?? undefined;
        else if (proposal.nextDay) nextActionAt = zonedTime.localInstant(proposal.nextDay, NEXT_ACTION_HOUR, 0, 0, organization.timezone);
        const changed = await setNextAction(buyer, { nextAction, nextActionAt }, session, extra);
        return changed ? effect(AiEffect.SetNextAction) : [];
      }

      case AiSuggestionKind.BuyerFieldUpdate: {
        const field = proposal.field!;
        if (stable(currentValue(buyer, field)) !== stable(chat.before)) {
          throw new AppError(409, `The buyer's ${FIELD_WORDS[field]} was changed since this was suggested. ${NOTHING_CHANGED}`);
        }
        const fields = await this.setField(buyer, field, edit.value ?? proposal.value, organization, session);
        await auditEventService.record({ action: AuditAction.BuyerUpdated, entity: AuditEntity.Buyer, entityId: buyer._id, details: { fields, source: "ai_suggestion", ...extra } }, session);
        return effect(AiEffect.SetBuyerField);
      }

      case AiSuggestionKind.ChatFlag: {
        // Only a stop request changes anything; every other flag is "Got it".
        if (proposal.flagType !== ChatFlagType.StopContact) return [];
        const marked = await buyerOptOutService.mark(buyer, user._id, session, extra);
        return marked ? effect(AiEffect.MarkOptedOut) : [];
      }

      default:
        return [];
    }
  }

  // One buyer detail, checked again here (the value was made by code from
  // the chat, or changed by a person). Returns the fields it set (names only:
  // the audit log holds no personal data).
  private async setField(buyer: IBuyer, field: ChatDetailField, value: unknown, organization: IOrganization, session: ClientSession): Promise<string[]> {
    switch (field) {
      case ChatDetailField.Country: {
        const country = value as { countryCode: string; locationType: BuyerLocationType; timezone?: string };
        if (!/^[A-Z]{2}$/.test(country.countryCode)) throw bad("This country isn't one we know.");
        const abroad = country.countryCode !== organization.country;
        buyer.set({ countryCode: country.countryCode, locationType: abroad ? BuyerLocationType.Abroad : BuyerLocationType.InCountry, ...(country.timezone && { timezone: country.timezone }) });
        await buyer.save({ session });
        return ["countryCode", "locationType", ...(country.timezone ? ["timezone"] : [])];
      }
      case ChatDetailField.City:
        buyer.set({ city: value as string });
        await buyer.save({ session });
        return ["city"];
      case ChatDetailField.Language:
        buyer.set({ language: value as string });
        await buyer.save({ session });
        return ["language"];
      case ChatDetailField.UnitType: {
        const types = value as UnitType[];
        if (!Array.isArray(types) || types.some((type) => !(Object.values(UnitType) as unknown[]).includes(type))) throw bad("Please choose unit types from the list.");
        buyer.set("interests.unitTypes", [...new Set(types)]);
        await buyer.save({ session });
        return ["interests.unitTypes"];
      }
      case ChatDetailField.Estate: {
        const ids = [...new Set((value as string[]).map(String))].map((id) => new Types.ObjectId(id));
        if (ids.length > BUYER_LIMITS.interestEstates) throw bad(`A buyer can be interested in at most ${BUYER_LIMITS.interestEstates} estates.`);
        if ((await estateService.countByIds(ids, session)) !== ids.length) throw new AppError(409, "That estate is no longer in your list. " + NOTHING_CHANGED);
        buyer.set("interests.estateIds", ids);
        await buyer.save({ session });
        return ["interests.estateIds"];
      }
      case ChatDetailField.InterestNotes:
        buyer.set("interests.notes", value as string);
        await buyer.save({ session });
        return ["interests.notes"];
      case ChatDetailField.Channel:
        buyer.set({ preferredChannel: value as PreferredChannel });
        await buyer.save({ session });
        await buyerContactService.setPreferred(buyer._id, value as PreferredChannel, session);
        return ["preferredChannel"];
      case ChatDetailField.Budget: {
        const budget = value as { budgetMinMinor: number | null; budgetMaxMinor: number | null };
        buyer.set({ budgetMinMinor: budget.budgetMinMinor ?? undefined, budgetMaxMinor: budget.budgetMaxMinor ?? undefined });
        await buyer.save({ session });
        return ["budgetMinMinor", "budgetMaxMinor"];
      }
    }
  }

  // ---- done and read again ------------------------------------------------------------

  // "Done": the import is reviewed; its file goes 30 days later (Q49).
  // Suggestions not decided stay pending until they expire.
  public async done(user: IUser, importId: string) {
    const { chatImport, buyer } = await chatImportService.findForUser(importId, user);
    if (chatImport.status === ChatImportStatus.Reviewed) return { chatImport, buyer };
    if (chatImport.status === ChatImportStatus.Reading || chatImport.status === ChatImportStatus.Saving) throw new AppError(409, "Estapath AI is still working on this chat. Try again in a moment.");
    if (chatImport.status !== ChatImportStatus.ReadyForReview) throw new AppError(409, "This import isn't ready for review.");
    const now = new Date();
    const reviewed = await ChatImport.findOneAndUpdate(
      { _id: chatImport._id, status: ChatImportStatus.ReadyForReview },
      { $set: { status: ChatImportStatus.Reviewed, reviewedAt: now, closedAt: now, originalPurgeAt: new Date(now.getTime() + CHAT_LIMITS.purgeDays * DAY_MS) } },
      { returnDocument: "after" }
    );
    if (!reviewed) return { chatImport: (await ChatImport.findById(chatImport._id))!, buyer };
    const decided = await AiSuggestion.find({ "chat.chatImportId": reviewed._id, status: { $ne: AiSuggestionStatus.Expired } }).select("status").lean();
    const count = (status: AiSuggestionStatus) => decided.filter((row) => row.status === status).length;
    await auditEventService.record({
      action: AuditAction.ChatImportReviewed,
      entity: AuditEntity.ChatImport,
      entityId: reviewed._id,
      details: {
        buyerId: String(buyer._id),
        accepted: count(AiSuggestionStatus.Accepted) + count(AiSuggestionStatus.Edited),
        rejected: count(AiSuggestionStatus.Rejected),
        pending: count(AiSuggestionStatus.Pending),
      },
    });
    return { chatImport: reviewed, buyer };
  }

  // After the AI failed with no answer stored: read once more. The cards the
  // word check made from the failed read are withdrawn (the new read makes
  // them again, in new slots).
  public async readAgain(user: IUser, importId: string) {
    const { chatImport, buyer } = await chatImportService.findForUser(importId, user);
    if (chatImport.status === ChatImportStatus.Reading) return { chatImport, buyer };
    if (chatImport.status !== ChatImportStatus.ReadyForReview || chatImport.aiOutput !== undefined || chatImport.job?.state) {
      throw new AppError(409, "Estapath AI already read this chat.");
    }
    const last = await AiSuggestion.findOne({ "chat.chatImportId": chatImport._id }).sort({ "chat.slot": -1 }).select("chat.slot").lean();
    const slotBase = last ? last.chat!.slot + 1 : 0;
    const now = new Date();
    const queued = await ChatImport.findOneAndUpdate(
      { _id: chatImport._id, status: ChatImportStatus.ReadyForReview, aiOutput: { $exists: false }, "job.state": { $exists: false } },
      {
        $set: { status: ChatImportStatus.Reading, slotBase, aiSuggestionIds: [], suggestionsLeftOut: 0, figuresLeftOut: 0, job: { kind: ChatJobKind.Read, state: ChatJobState.Queued, by: user._id, queuedAt: now, attempts: 0 } },
        $unset: { readProblem: 1, notice: 1, summaryLeftOut: 1 },
      },
      { returnDocument: "after" }
    );
    if (!queued) return { chatImport: (await ChatImport.findById(chatImport._id))!, buyer };
    if (chatImport.aiSuggestionIds.length) {
      await AiSuggestion.updateMany({ _id: { $in: chatImport.aiSuggestionIds }, status: AiSuggestionStatus.Pending }, { $set: { status: AiSuggestionStatus.Expired } });
    }
    return { chatImport: queued, buyer };
  }
}

export const chatDecisionService = new ChatDecisionService();

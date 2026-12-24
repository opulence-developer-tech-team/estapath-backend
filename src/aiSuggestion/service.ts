import { ClientSession, Types } from "mongoose";
import { AiSuggestion } from "./entity";
import { AiEffect, AiSuggestionKind, AiSuggestionStatus, ALLOWED_EFFECTS } from "./enum";
import { IAiSuggestion, IAppliedEffect, IBuyerQuestionOutput, IPublicAiSuggestion } from "./interface";
import { AiModel } from "../llm/enum";
import { IChatSuggestionEdit } from "../chatImport/interface";
import { IInspectionProposal } from "../inspection/interface";
import { AppError } from "../utils/error";
import { PropertyInfoVersion } from "../propertyInfo/entity";
import { PropertyInfoStatus } from "../propertyInfo/enum";
import { propertyInfoService } from "../propertyInfo/service";
import { IEstate } from "../estate/interface";
import { EstateStatus } from "../estate/enum";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";

// A suggestion nobody decided on expires: the information it was based on
// may have changed.
const SUGGESTION_TTL_DAYS = 14;
const MAX_FAQS = 50;

const sameQuestion = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, " ") === b.trim().toLowerCase().replace(/\s+/g, " ");

const isExpired = (suggestion: Pick<IAiSuggestion, "status" | "expiresAt">, now = new Date()) =>
  suggestion.status === AiSuggestionStatus.Pending && suggestion.expiresAt <= now;

class AiSuggestionService {
  public async createBuyerQuestions(
    input: { estateId: Types.ObjectId; aiRunId: Types.ObjectId; llmModel: AiModel; questions: IBuyerQuestionOutput[] },
    now = new Date()
  ) {
    if (!input.questions.length) return [];
    const expiresAt = new Date(now.getTime() + SUGGESTION_TTL_DAYS * 24 * 60 * 60 * 1000);
    return AiSuggestion.insertMany(
      input.questions.map((output) => ({
        kind: AiSuggestionKind.BuyerQuestion,
        subjectEntity: AuditEntity.Estate,
        subjectId: input.estateId,
        aiRunId: input.aiRunId,
        llmModel: input.llmModel,
        output,
        schemaVersion: 1,
        reasons: output.reason ? [output.reason] : [],
        expiresAt,
      }))
    );
  }

  public async list(estateId: Types.ObjectId | string, status?: AiSuggestionStatus) {
    const now = new Date();
    const filter: Record<string, unknown> = { kind: AiSuggestionKind.BuyerQuestion, subjectEntity: AuditEntity.Estate, subjectId: estateId };
    if (status === AiSuggestionStatus.Pending) Object.assign(filter, { status, expiresAt: { $gt: now } });
    else if (status === AiSuggestionStatus.Expired) Object.assign(filter, { status: AiSuggestionStatus.Pending, expiresAt: { $lte: now } });
    else if (status) filter.status = status;
    return AiSuggestion.find(filter).sort({ createdAt: -1 }).limit(100).lean<IAiSuggestion[]>();
  }

  // The same decision sent again (the first answer was lost): the decided
  // suggestion, so the person gets the same success; nothing is applied
  // twice. Any other decision on a decided suggestion is still refused
  // (A1, 14 December 2026).
  public async sameDecision(
    id: string,
    status: AiSuggestionStatus.Accepted | AiSuggestionStatus.Rejected,
    question: string | undefined,
    session: ClientSession,
    kind = AiSuggestionKind.BuyerQuestion
  ) {
    const suggestion = await AiSuggestion.findOne({ _id: id, kind }).session(session);
    if (!suggestion || suggestion.status === AiSuggestionStatus.Pending) return null;
    if (status === AiSuggestionStatus.Rejected) return suggestion.status === AiSuggestionStatus.Rejected ? suggestion : null;
    if (suggestion.status === AiSuggestionStatus.Accepted) return question === undefined || question === suggestion.output!.question ? suggestion : null;
    if (suggestion.status === AiSuggestionStatus.Edited) return question === suggestion.editedOutput?.question ? suggestion : null;
    return null;
  }

  // Pending and not expired, or a clear reason why not.
  // Only suggestions of the kind the route handles: a receipt read is never
  // decided through the buyer-question routes, and the other way round.
  public async loadPending(id: string, session: ClientSession, kind = AiSuggestionKind.BuyerQuestion): Promise<IAiSuggestion> {
    const suggestion = await AiSuggestion.findOne({ _id: id, kind }).session(session);
    if (!suggestion) throw new AppError(404, "Suggestion not found.");
    if (isExpired(suggestion)) throw new AppError(409, "This suggestion has expired. Ask Estapath AI for new ones.");
    if (suggestion.status !== AiSuggestionStatus.Pending) throw new AppError(409, "This suggestion has already been decided.");
    return suggestion;
  }

  /**
   * The registry of effects: the only code that changes a record because of
   * a suggestion, and only effects the kind allows. Runs in the decision's
   * transaction.
   */
  public async applyEffects(suggestion: IAiSuggestion, estate: IEstate, output: IBuyerQuestionOutput, decidedBy: Types.ObjectId, session: ClientSession) {
    const effects: IAppliedEffect[] = [];
    for (const effect of ALLOWED_EFFECTS[suggestion.kind]) {
      if (effect === AiEffect.AddDraftQuestion) effects.push(await this.addDraftQuestion(estate, output.question, decidedBy, session));
    }
    return effects;
  }

  // The question goes into the estate's open draft (started from the
  // approved version if there is none), unanswered, for the developer.
  private async addDraftQuestion(estate: IEstate, question: string, decidedBy: Types.ObjectId, session: ClientSession): Promise<IAppliedEffect> {
    if (estate.status !== EstateStatus.Active) throw new AppError(409, "This estate is archived. Restore it to change its property information.");
    const draft =
      (await PropertyInfoVersion.findOne({ estateId: estate._id, status: PropertyInfoStatus.Draft }).session(session)) ??
      (await propertyInfoService.createDraft(estate._id, decidedBy, session));
    const faqs = draft.content.faqs ?? [];
    if (faqs.some((faq) => sameQuestion(faq.question, question))) throw new AppError(409, "This question is already in the draft.");
    if (faqs.length >= MAX_FAQS) throw new AppError(409, `The draft already has ${MAX_FAQS} questions. Remove one first.`);
    draft.content.faqs = [...faqs, { question: question.trim(), answer: "" }];
    await draft.save({ session });
    await auditEventService.record(
      {
        action: AuditAction.PropertyInfoDraftUpdated,
        entity: AuditEntity.PropertyInfo,
        entityId: draft._id,
        details: { version: draft.version, estateId: String(estate._id), estateName: estate.name, source: "ai_suggestion" },
      },
      session
    );
    return { effect: AiEffect.AddDraftQuestion, entity: AuditEntity.PropertyInfo, entityId: draft._id };
  }

  // The decision, from pending only: if another person decided first,
  // nothing matches and the whole transaction (effects included) is undone.
  public async decide(
    suggestion: IAiSuggestion,
    decision: { status: AiSuggestionStatus; decidedBy: Types.ObjectId; editedOutput?: IBuyerQuestionOutput; editedChat?: IChatSuggestionEdit; editedInspection?: IInspectionProposal; appliedEffects?: IAppliedEffect[] },
    session: ClientSession
  ) {
    const decided = await AiSuggestion.findOneAndUpdate(
      { _id: suggestion._id, status: AiSuggestionStatus.Pending },
      {
        $set: {
          status: decision.status,
          decidedBy: decision.decidedBy,
          decidedAt: new Date(),
          appliedEffects: decision.appliedEffects ?? [],
          ...(decision.editedOutput && { editedOutput: decision.editedOutput }),
          ...(decision.editedChat && { editedChat: decision.editedChat }),
          ...(decision.editedInspection && { editedInspection: decision.editedInspection }),
        },
      },
      { session, returnDocument: "after" }
    );
    if (!decided) throw new AppError(409, "This suggestion has already been decided.");
    return decided;
  }

  public toPublic(suggestion: Pick<IAiSuggestion, "_id" | "kind" | "subjectId" | "llmModel" | "output" | "status" | "editedOutput" | "decidedAt" | "expiresAt" | "createdAt">): IPublicAiSuggestion {
    return {
      id: String(suggestion._id),
      kind: suggestion.kind,
      estateId: String(suggestion.subjectId),
      model: suggestion.llmModel,
      question: suggestion.output!.question,
      reason: suggestion.output!.reason,
      status: isExpired(suggestion) ? AiSuggestionStatus.Expired : suggestion.status,
      ...(suggestion.editedOutput && { editedQuestion: suggestion.editedOutput.question }),
      ...(suggestion.decidedAt && { decidedAt: suggestion.decidedAt }),
      expiresAt: suggestion.expiresAt,
      createdAt: suggestion.createdAt,
    };
  }
}

export const aiSuggestionService = new AiSuggestionService();

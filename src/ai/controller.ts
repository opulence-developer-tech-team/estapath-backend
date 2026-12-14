import { Response } from "express";
import { Types } from "mongoose";
import config from "../config";
import { CustomRequest, IQueryId } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { AppError } from "../utils/error";
import { utils } from "../utils";
import { transactionUtil } from "../utils/transaction";
import { marketConfig } from "../config/market";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { Estate } from "../estate/entity";
import { estateService } from "../estate/service";
import { EstateStatus } from "../estate/enum";
import { IEstate } from "../estate/interface";
import { PropertyInfoVersion } from "../propertyInfo/entity";
import { PropertyInfoStatus } from "../propertyInfo/enum";
import { PaymentPlan } from "../paymentPlan/entity";
import { userService } from "../user/service";
import { aiRunService, monthRange } from "../aiRun/service";
import { aiSuggestionService } from "../aiSuggestion/service";
import { AiSuggestionStatus } from "../aiSuggestion/enum";
import { IAcceptSuggestionInput, IListSuggestionsQuery } from "../aiSuggestion/interface";
import { AiPlan } from "../organization/enum";
import { aiReadinessService, missingItems } from "./readiness";
import { aiLimitService } from "./limits";
import { aiRunner } from "./runner";
import { AiImpactChange, EstateAiState } from "./enum";
import { IAiImpact, IAiImpactQuery, IAiUsage, IEstateAiSwitchInput, IUsageQuery } from "./interface";
import { IPropertyInfoContent } from "../propertyInfo/interface";

const RUNS_SHOWN = 50;

const loadEstate = async (id: string) => {
  const estate = await estateService.findById(id);
  if (!estate) throw new AppError(404, "Estate not found.");
  return estate;
};

const questionsOf = (req: CustomRequest) => marketConfig.buyerQuestions(req.organization!.country);

class AiController {
  // The estate's AI: on or off, active or not, and exactly what's missing.
  // Everyone signed in may read it (sales reps see the badge).
  public async estateStatus(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const estate = await loadEstate(id);
    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Estate AI status fetched successfully.",
      data: { ai: await aiReadinessService.forEstate(estate, questionsOf(req)) },
    });
  }

  /**
   * Switch the AI on or off for one estate (spec §15 item 13). Switching on
   * is refused while anything is missing, with the list; switching off is
   * always allowed.
   */
  public async setEstateAi(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { enabled }: IEstateAiSwitchInput = req.body;

    const estate = await transactionUtil.run(async (session) => {
      const existing = await estateService.findById(id, session);
      if (!existing) throw new AppError(404, "Estate not found.");
      if (Boolean(existing.ai?.enabled) === enabled) return existing;
      if (enabled) {
        if (existing.status === EstateStatus.Archived) throw new AppError(409, "This estate is archived. Restore it before switching the AI on.");
        const { readiness } = await aiReadinessService.forEstate(existing, questionsOf(req), session);
        if (!readiness.ready) {
          throw new AppError(
            409,
            `Estapath AI can't be switched on for ${existing.name} yet: ${readiness.missingCount} ${readiness.missingCount === 1 ? "item is" : "items are"} missing from its approved property information.`,
            undefined,
            { readiness }
          );
        }
      }
      existing.set({ ai: { enabled, changedBy: req.userId, changedAt: new Date() } });
      await existing.save({ session });
      await auditEventService.record(
        { action: enabled ? AuditAction.EstateAiEnabled : AuditAction.EstateAiDisabled, entity: AuditEntity.Estate, entityId: existing._id, details: { name: existing.name } },
        session
      );
      return existing;
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: enabled ? `Estapath AI is on for ${estate.name}.` : `Estapath AI is off for ${estate.name}.`,
      data: { ai: await aiReadinessService.forEstate(estate, questionsOf(req)) },
    });
  }

  // Asked before a change that could leave the AI without what it needs, so
  // the person is warned first (spec §15 item 13).
  public async impact(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { change, targetId } = utils.input<IAiImpactQuery>(res, RequestSource.Query);
    const estate = await loadEstate(id);
    const questions = questionsOf(req);
    const now = await aiReadinessService.forEstate(estate, questions);

    const [approved, plansByEstate] = await Promise.all([aiReadinessService.approvedContent([estate._id]), aiReadinessService.plansByEstate([estate._id])]);
    let content: Partial<IPropertyInfoContent> | null = approved.get(String(estate._id))?.content ?? null;
    let plans = plansByEstate.get(String(estate._id)) ?? [];

    if (change === AiImpactChange.ApproveVersion) {
      const draft = await PropertyInfoVersion.findOne({ _id: targetId, estateId: estate._id, status: PropertyInfoStatus.Draft }).lean();
      if (!draft) throw new AppError(404, "Draft not found.");
      content = draft.content;
    } else if (change === AiImpactChange.DeactivatePlan || change === AiImpactChange.DeletePlan) {
      if (!(await PaymentPlan.exists({ _id: targetId, estateId: estate._id }))) throw new AppError(404, "Payment plan not found.");
      plans =
        change === AiImpactChange.DeletePlan
          ? plans.filter((plan) => String(plan._id) !== targetId)
          : plans.map((plan) => (String(plan._id) === targetId ? { ...plan, isActive: false } : plan));
    }

    const missingAfter = change === AiImpactChange.ArchiveEstate ? now.readiness.missing : missingItems(content, plans, questions);
    const readyAfter = change !== AiImpactChange.ArchiveEstate && missingAfter.length === 0;
    const data: IAiImpact = {
      enabled: now.enabled,
      readyNow: now.readiness.ready,
      readyAfter,
      wouldDeactivate: now.state === EstateAiState.Active && !readyAfter,
      missingAfter,
    };
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Impact on Estapath AI fetched successfully.", data: { impact: data } });
  }

  // "Suggest buyer questions": gated, metered, validated; suggestions only.
  public async suggestQuestions(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { suggestions } = await aiRunner.suggestBuyerQuestions({ organization: req.organization!, estateId: id, requestedBy: req.userId! });
    return utils.customResponse({
      status: 201,
      res,
      message: MessageResponse.Success,
      description: suggestions.length ? `Estapath AI suggested ${suggestions.length} questions. Accept, edit or reject each one.` : "Estapath AI had no new questions to suggest.",
      data: { suggestions: suggestions.map((suggestion) => aiSuggestionService.toPublic(suggestion)) },
    });
  }

  public async listSuggestions(_req: CustomRequest, res: Response) {
    const { estateId, status } = utils.input<IListSuggestionsQuery>(res, RequestSource.Query);
    await loadEstate(estateId);
    const suggestions = await aiSuggestionService.list(estateId, status);
    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Suggestions fetched successfully.",
      data: { suggestions: suggestions.map((suggestion) => aiSuggestionService.toPublic(suggestion)) },
    });
  }

  // Accept as suggested, or edited: the person's decision, recorded with
  // its effects in one transaction.
  public async accept(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { question }: IAcceptSuggestionInput = req.body;

    const decided = await transactionUtil.run(async (session) => {
      const already = await aiSuggestionService.sameDecision(id, AiSuggestionStatus.Accepted, question, session);
      if (already) return already;
      const suggestion = await aiSuggestionService.loadPending(id, session);
      const estate = (await Estate.findById(suggestion.subjectId).session(session)) as IEstate | null;
      if (!estate) throw new AppError(404, "Estate not found.");
      const edited = question !== undefined && question !== suggestion.output!.question;
      const output = edited ? { question: question!, reason: suggestion.output!.reason } : suggestion.output!;
      const appliedEffects = await aiSuggestionService.applyEffects(suggestion, estate, output, req.userId!, session);
      const result = await aiSuggestionService.decide(
        suggestion,
        { status: edited ? AiSuggestionStatus.Edited : AiSuggestionStatus.Accepted, decidedBy: req.userId!, appliedEffects, ...(edited && { editedOutput: output }) },
        session
      );
      await auditEventService.record(
        {
          action: edited ? AuditAction.AiSuggestionEdited : AuditAction.AiSuggestionAccepted,
          entity: AuditEntity.AiSuggestion,
          entityId: suggestion._id,
          details: {
            kind: suggestion.kind,
            aiRunId: String(suggestion.aiRunId),
            model: suggestion.llmModel,
            estateId: String(estate._id),
            estateName: estate.name,
            effects: appliedEffects.map((effect) => effect.effect),
          },
        },
        session
      );
      return result;
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Question added to the draft. Answer it there, then approve the draft.",
      data: { suggestion: aiSuggestionService.toPublic(decided) },
    });
  }

  public async reject(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const decided = await transactionUtil.run(async (session) => {
      const already = await aiSuggestionService.sameDecision(id, AiSuggestionStatus.Rejected, undefined, session);
      if (already) return already;
      const suggestion = await aiSuggestionService.loadPending(id, session);
      const result = await aiSuggestionService.decide(suggestion, { status: AiSuggestionStatus.Rejected, decidedBy: req.userId! }, session);
      await auditEventService.record(
        {
          action: AuditAction.AiSuggestionRejected,
          entity: AuditEntity.AiSuggestion,
          entityId: suggestion._id,
          details: { kind: suggestion.kind, aiRunId: String(suggestion.aiRunId), model: suggestion.llmModel, estateId: String(suggestion.subjectId) },
        },
        session
      );
      return result;
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Suggestion rejected. Nothing was changed.",
      data: { suggestion: aiSuggestionService.toPublic(decided) },
    });
  }

  // The AI usage screen: this month's spend against the allowance, totals
  // per task, and the latest runs.
  public async usage(req: CustomRequest, res: Response) {
    const { month } = utils.input<IUsageQuery>(res, RequestSource.Query);
    const at = month ? new Date(`${month}-01T00:00:00.000Z`) : new Date();
    const [limit, { runs, totals }] = await Promise.all([aiLimitService.organization(req.organization!, at), aiRunService.forMonth(at, RUNS_SHOWN)]);

    const estateIds = [...new Set(runs.flatMap((run) => (run.estateId ? [String(run.estateId)] : [])))].map((value) => new Types.ObjectId(value));
    const [estates, users] = await Promise.all([
      Estate.find({ _id: { $in: estateIds } })
        .setOptions({ withDeleted: true })
        .select("name")
        .lean(),
      userService.namesByIds([...new Set(runs.map((run) => String(run.requestedBy)))].map((value) => new Types.ObjectId(value))),
    ]);
    const estateNames = new Map(estates.map((estate) => [String(estate._id), estate.name]));

    const data: IAiUsage = {
      month: monthRange(at).key,
      plan: req.organization!.ai?.plan ?? AiPlan.Pilot,
      organization: limit,
      warnAtPercent: config.ai.warnAtPercent,
      models: config.ai.models,
      totals: totals.map(({ _id, ...rest }) => ({ task: _id as IAiUsage["totals"][number]["task"], ...rest })),
      runs: runs.map((run) => aiRunService.toSummary(run, estateNames, users)),
    };
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "AI usage fetched successfully.", data: { usage: data } });
  }
}

export const aiController = new AiController();

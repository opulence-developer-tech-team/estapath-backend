import { Types } from "mongoose";
import config from "../config";
import { AiErrorCode, AiRunOutcome, AiTask } from "../llm/enum";
import { ILlmImage, IReferenceBlock, IUntrustedBlock, LlmError } from "../llm/interface";
import { llmProvider } from "../llm/provider";
import { buildPrompt } from "../llm/promptBuilder";
import { TASK_PROMPTS } from "../llm/rules";
import { ITaskOutputs, OUTPUT_SCHEMAS } from "../llm/schemas";
import { validateOutput } from "../llm/validate";
import { costMicroUsd } from "../llm/pricing";
import { aiRunService } from "../aiRun/service";
import { IAiInputRef, IAiRun, IAiRunInput } from "../aiRun/interface";
import { aiSuggestionService } from "../aiSuggestion/service";
import { aiReadinessService } from "./readiness";
import { aiLimitService, formatUsd } from "./limits";
import { aiContextService } from "./context";
import { AiLimitLevel, EstateAiState } from "./enum";
import { estateService } from "../estate/service";
import { IEstate } from "../estate/interface";
import { EstateStatus } from "../estate/enum";
import { IOrganization } from "../organization/interface";
import { marketConfig } from "../config/market";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { AppError } from "../utils/error";
import Logging from "../utils/loggin";

const UNAVAILABLE = "Estapath AI is unavailable right now. Nothing was changed, and everything else in Estapath works as usual. Please try again in a few minutes.";
const UNUSABLE = "Estapath AI gave an answer we couldn't use, so nothing was shown or saved. Please try again.";

export type ImportAiTask = AiTask.ImportMapColumns | AiTask.ImportReadRows | AiTask.ImportReadPhoto;
// Tasks on data the organisation gives us, with no estate gate: imports
// (5b) and receipts (5c).
// 5d: an imported chat (13 §7) is the organisation's data too: no estate
// information goes into its prompt, so it has no estate gate.
export type DataAiTask = ImportAiTask | AiTask.ReceiptReadImage | AiTask.ReceiptReadText | AiTask.ChatRead | AiTask.InspectionOutcome | AiTask.DraftMessage;

// Why runDataTask gave no answer, for a caller that has something else to
// show (Phase 6: the plain message). Status and words as for every task.
export class AiRunError extends AppError {
  constructor(public code: AiErrorCode, status: number, description: string, data: unknown = null) {
    super(status, description, undefined, data);
  }
}

interface IRunDataTask<T extends DataAiTask> {
  task: T;
  organization: IOrganization;
  requestedBy: Types.ObjectId;
  inputRef: IAiInputRef;
  reference: IReferenceBlock[];
  untrusted: IUntrustedBlock[];
  images?: ILlmImage[];
  // What the answer holds, for AiRun.suggestionCount (cells, lines, columns).
  count: (value: ITaskOutputs[T]) => number;
  // 5d: refuse, rather than cut, an untrusted block over the cap (13 §5).
  strict?: boolean;
  // Phase 6: the task's own check of the checked answer: why it is refused,
  // or null. Recorded on the run like any other refused answer.
  check?: (value: ITaskOutputs[T]) => string | null;
  timeoutMs?: number;
  maxRetries?: number;
}

interface IRunEstateTask {
  task: AiTask.SuggestBuyerQuestions;
  organization: IOrganization;
  estateId: string;
  requestedBy: Types.ObjectId;
}

/**
 * Every AI action about an estate goes through here, in this order:
 *   1. the gate (spec §15 item 13), checked now, not when the AI was
 *      switched on: AI on, estate active, approved information complete;
 *   2. the limits: the platform cap, then the organisation's allowance;
 *   3. the context (approved information, this organisation only);
 *   4. the call, with timeout and retries;
 *   5. the answer: length, JSON, forbidden effects, the task's schema;
 *   6. suggestions, pending until a person decides.
 * Every outcome, refusals included, is one AiRun (metered and audited).
 */
class AiRunner {
  public async suggestBuyerQuestions(input: Omit<IRunEstateTask, "task">) {
    return this.runEstateTask({ ...input, task: AiTask.SuggestBuyerQuestions });
  }

  private async runEstateTask({ task, organization, estateId, requestedBy }: IRunEstateTask) {
    const estate = await estateService.findById(estateId);
    if (!estate) throw new AppError(404, "Estate not found.");

    const provider = llmProvider();
    const llmModel = config.ai.models[task];
    const { version: promptVersion, maxTokens } = TASK_PROMPTS[task];
    const base: IAiRunInput = {
      task,
      provider: provider.name,
      llmModel,
      promptVersion,
      inputRef: { entity: AuditEntity.Estate, id: estate._id },
      estateId: estate._id,
      untrustedSections: 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      costMicroUsd: 0,
      latencyMs: 0,
      outcome: AiRunOutcome.Blocked,
      suggestionCount: 0,
      requestedBy,
    };

    await this.checkGate(estate, organization, base);
    await this.checkLimits(organization, base);

    const context = await aiContextService.suggestQuestions(estate._id);
    // The gate passed, so approved information exists; this is a race with
    // archiving, handed over like any incomplete estate.
    if (!context) return this.block(base, AiErrorCode.EstateNotReady, 409, `Estapath AI isn't active for ${estate.name}: its approved property information isn't available.`);

    const prompt = buildPrompt(task, context.reference, context.untrusted);
    const ran: IAiRunInput = {
      ...base,
      inputDigest: prompt.inputDigest,
      untrustedSections: prompt.untrustedSections,
      propertyInfoVersion: context.approved.version,
    };

    const started = Date.now();
    let response;
    try {
      response = await provider.complete({ task, model: llmModel, system: prompt.system, content: prompt.content, schema: OUTPUT_SCHEMAS[task], maxTokens });
    } catch (error) {
      const code = error instanceof LlmError ? error.code : AiErrorCode.Unavailable;
      Logging.warn(`AI ${task} failed: ${code}`);
      await aiRunService.record({ ...ran, outcome: AiRunOutcome.Error, errorCode: code, latencyMs: Date.now() - started, providerRequestId: (error as LlmError).requestId });
      throw new AppError(503, UNAVAILABLE);
    }

    const metered: IAiRunInput = {
      ...ran,
      ...response.usage,
      costMicroUsd: costMicroUsd(llmModel, response.usage),
      latencyMs: Date.now() - started,
      providerRequestId: response.requestId,
    };

    // A refusal or a cut-off answer is never parsed.
    if (response.stopReason === "refusal") {
      await this.finish(organization, { ...metered, outcome: AiRunOutcome.Refused, errorCode: AiErrorCode.ModelRefused });
      throw new AppError(502, UNUSABLE);
    }
    const checked =
      response.stopReason === "max_tokens"
        ? ({ ok: false, code: AiErrorCode.TooLong, detail: "stopped at max_tokens" } as const)
        : validateOutput(AiTask.SuggestBuyerQuestions, response.text);
    if (!checked.ok) {
      Logging.warn(`AI ${task} answer rejected: ${checked.code} (${checked.detail})`);
      await this.finish(organization, { ...metered, outcome: AiRunOutcome.ValidationFailed, errorCode: checked.code, errorDetail: checked.detail.slice(0, 500) });
      throw new AppError(502, UNUSABLE);
    }

    const run = await this.finish(organization, { ...metered, outcome: AiRunOutcome.Ok, suggestionCount: checked.value.questions.length });
    const suggestions = await aiSuggestionService.createBuyerQuestions({ estateId: estate._id, aiRunId: run._id, llmModel, questions: checked.value.questions });
    return { run, suggestions };
  }

  /**
   * A task on data the organisation gave us (5b imports, 5c receipts): no estate gate,
   * since no approved information is used, but everything else in the same
   * order: the limits, one prompt builder with untrusted blocks, the call,
   * the checks of the answer, and one metered AiRun for every outcome.
   * Returns the checked answer; the caller still checks each value against
   * its source.
   */
  public async runDataTask<T extends DataAiTask>(input: IRunDataTask<T>): Promise<{ value: ITaskOutputs[T]; run: IAiRun }> {
    const { task, organization, requestedBy } = input;
    const provider = llmProvider();
    const llmModel = config.ai.models[task];
    const { version: promptVersion, maxTokens } = TASK_PROMPTS[task];
    const base: IAiRunInput = {
      task,
      provider: provider.name,
      llmModel,
      promptVersion,
      inputRef: input.inputRef,
      untrustedSections: 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      costMicroUsd: 0,
      latencyMs: 0,
      outcome: AiRunOutcome.Blocked,
      suggestionCount: 0,
      requestedBy,
    };
    await this.checkLimits(organization, base);

    const prompt = buildPrompt(task, input.reference, input.untrusted, { strict: input.strict });
    const ran: IAiRunInput = { ...base, inputDigest: prompt.inputDigest, untrustedSections: prompt.untrustedSections + (input.images?.length ?? 0) };
    const started = Date.now();
    let response;
    try {
      response = await provider.complete({ task, model: llmModel, system: prompt.system, content: prompt.content, schema: OUTPUT_SCHEMAS[task], maxTokens, images: input.images, timeoutMs: input.timeoutMs, maxRetries: input.maxRetries });
    } catch (error) {
      const code = error instanceof LlmError ? error.code : AiErrorCode.Unavailable;
      Logging.warn(`AI ${task} failed: ${code}`);
      await aiRunService.record({ ...ran, outcome: AiRunOutcome.Error, errorCode: code, latencyMs: Date.now() - started, providerRequestId: (error as LlmError).requestId });
      throw new AiRunError(code, 503, UNAVAILABLE);
    }
    const metered: IAiRunInput = { ...ran, ...response.usage, costMicroUsd: costMicroUsd(llmModel, response.usage), latencyMs: Date.now() - started, providerRequestId: response.requestId };
    if (response.stopReason === "refusal") {
      await this.finish(organization, { ...metered, outcome: AiRunOutcome.Refused, errorCode: AiErrorCode.ModelRefused });
      throw new AiRunError(AiErrorCode.ModelRefused, 502, UNUSABLE);
    }
    const read =
      response.stopReason === "max_tokens" ? ({ ok: false, code: AiErrorCode.TooLong, detail: "stopped at max_tokens" } as const) : validateOutput(task, response.text);
    const refused = read.ok ? input.check?.(read.value) : null;
    const checked = refused ? ({ ok: false, code: AiErrorCode.ForbiddenEffect, detail: refused } as const) : read;
    if (!checked.ok) {
      Logging.warn(`AI ${task} answer rejected: ${checked.code} (${checked.detail})`);
      await this.finish(organization, { ...metered, outcome: AiRunOutcome.ValidationFailed, errorCode: checked.code, errorDetail: checked.detail.slice(0, 500) });
      throw new AiRunError(checked.code, 502, UNUSABLE);
    }
    const run = await this.finish(organization, { ...metered, outcome: AiRunOutcome.Ok, suggestionCount: input.count(checked.value) });
    return { value: checked.value, run };
  }

  // Recorded, then the alerts checked (never failing the run).
  private async finish(organization: IOrganization, run: IAiRunInput) {
    const recorded = await aiRunService.record(run);
    await aiLimitService.alertOnCrossing(organization);
    return recorded;
  }

  private async checkGate(estate: IEstate, organization: IOrganization, base: IAiRunInput) {
    const status = await aiReadinessService.forEstate(estate, marketConfig.buyerQuestions(organization.country));
    if (status.state === EstateAiState.Off) {
      return this.block(base, AiErrorCode.EstateAiOff, 409, `Estapath AI is off for ${estate.name}. An Owner/Admin can switch it on once the estate's information is complete.`);
    }
    if (status.state === EstateAiState.Inactive) {
      await auditEventService.record({
        action: AuditAction.EstateAiHandedOver,
        entity: AuditEntity.Estate,
        entityId: estate._id,
        details: { name: estate.name, missing: status.readiness.missing.map((item) => item.item) },
      });
      const reason = estate.status === EstateStatus.Archived ? "the estate is archived" : `${status.readiness.missingCount} ${status.readiness.missingCount === 1 ? "item" : "items"} missing`;
      return this.block(base, AiErrorCode.EstateNotReady, 409, `Estapath AI isn't active for ${estate.name}: ${reason}. A person handles it until the information is complete.`, {
        readiness: status.readiness,
      });
    }
  }

  private async checkLimits(organization: IOrganization, base: IAiRunInput) {
    const platform = await aiLimitService.platform();
    if (platform.level === AiLimitLevel.Reached) {
      return this.block(base, AiErrorCode.PlatformCap, 503, "Estapath AI has reached its monthly limit for everyone and is paused until next month. Everything else in Estapath works as usual.");
    }
    const own = await aiLimitService.organization(organization);
    if (own.level === AiLimitLevel.Reached) {
      return this.block(
        base,
        AiErrorCode.OrganizationLimit,
        409,
        `Your organisation has used this month's Estapath AI allowance (${formatUsd(own.allowanceMicroUsd)}). The AI resumes next month; everything else in Estapath works as usual.`,
        { limit: own }
      );
    }
  }

  private async block(base: IAiRunInput, code: AiErrorCode, status: number, message: string, data: unknown = null): Promise<never> {
    await aiRunService.record({ ...base, outcome: AiRunOutcome.Blocked, errorCode: code });
    throw new AiRunError(code, status, message, data);
  }
}

export const aiRunner = new AiRunner();

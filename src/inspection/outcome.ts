import { ClientSession, Types } from "mongoose";
import config from "../config";
import { aiRunner } from "../ai/runner";
import { AiTask, PromptSource } from "../llm/enum";
import { IInspectionOutcomeOutput } from "../llm/schemas";
import { AiSuggestion } from "../aiSuggestion/entity";
import { AiEffect, AiSuggestionKind, AiSuggestionStatus } from "../aiSuggestion/enum";
import { IAiSuggestion } from "../aiSuggestion/interface";
import { aiSuggestionService } from "../aiSuggestion/service";
import { AuditEntity } from "../auditEvent/enum";
import { buyerService } from "../buyer/service";
import { maskNoteForPrompt } from "../chatImport/mask";
import { figuresIn } from "../chatImport/read";
import { IOrganization } from "../organization/interface";
import { Unit } from "../unit/entity";
import { IUser } from "../user/interface";
import { AppError } from "../utils/error";
import { zonedTime } from "../utils/zonedTime";
import { INSPECTION_LIMITS } from "./constants";
import { Inspection } from "./entity";
import { InspectionStatus, InterestLevel, OutcomeField } from "./enum";
import { needsOutcome } from "./written";
import { IInspection, IInspectionProposal, IInspectionSuggestion, IPublicOutcomeDraft } from "./interface";

// 5d (13 §8): Fill in with AI. The rep's note (masked first, correction 2.7)
// becomes a proposed outcome; code checks it; the rep checks the form and
// saves it with the existing route. Nothing here changes the inspection,
// the buyer or anything else.

const NOT_FOUND = "Inspection not found.";
const NOT_SCHEDULED = "This inspection has already happened or was cancelled.";
const DRAFT_USED = "This Estapath AI draft has expired or was replaced by a newer one. Your form is unchanged: save again to keep it as it is.";
// A suggestion nobody saved expires, like every other (aiSuggestion/service).
const TTL_MS = 14 * 24 * 60 * 60 * 1000;
// A next action's date from the note is a day; it is set for 09:00 that day
// in the organisation's time zone, as a chat's is (13 §14).
const NEXT_ACTION_HOUR = 9;
// An estate this large is far beyond any developer's; units past it are
// not matched (and so shown as not found).
const MAX_UNITS_READ = 5000;
// "plot 12", "unit 12", "no. 12" and "12" all name 12.
const GENERIC = /^(?:plot|unit|house|apartment|flat|number|no\.?)(?=[a-z0-9-])/;

const compact = (text: string) => text.toLowerCase().replace(/\s+/g, "");
const core = (text: string) => compact(text).replace(GENERIC, "");

// The note's units matched against this estate's: an exact match (case and
// spaces ignored), or else a unique match once "plot", "unit" and the like
// are set aside. Anything else is not chosen and is shown as text.
export const matchUnits = (texts: string[], units: { _id: Types.ObjectId; label: string }[]) => {
  const ids: string[] = [];
  const notFound: string[] = [];
  for (const text of texts) {
    const exact = units.filter((unit) => compact(unit.label) === compact(text));
    const loose = exact.length ? exact : units.filter((unit) => core(unit.label) === core(text));
    if (loose.length === 1) {
      const id = String(loose[0]._id);
      if (!ids.includes(id)) ids.push(id);
    } else if (!notFound.some((seen) => compact(seen) === compact(text))) notFound.push(text.trim());
  }
  return { ids: ids.slice(0, INSPECTION_LIMITS.unitsOfInterest), notFound };
};

// The proposal from the answer: figures must be in the note (13 §5), the
// date after today, and the units this estate's own.
export const checkOutcome = (
  answer: IInspectionOutcomeOutput,
  input: { maskedNote: string; currency: string; today: string; timeZone: string; units: { _id: Types.ObjectId; label: string }[] }
): Omit<IInspectionSuggestion, "inspectionId"> => {
  const dropped: OutcomeField[] = [];
  const fits = (text: string) => figuresIn(text, [input.maskedNote], input.currency);

  const concerns = answer.concerns.map((concern) => concern.trim()).filter(Boolean);
  const objections = concerns.filter(fits).slice(0, INSPECTION_LIMITS.objections);
  if (objections.length < concerns.length) dropped.push(OutcomeField.Objections);

  let notes = answer.tidyNotes?.trim() || null;
  if (notes && !fits(notes)) {
    notes = null;
    dropped.push(OutcomeField.Notes);
  }

  let nextAction = answer.nextAction?.trim() || null;
  if (nextAction && !fits(nextAction)) {
    nextAction = null;
    dropped.push(OutcomeField.NextAction);
  }
  let nextActionAt: Date | null = null;
  if (nextAction && answer.nextDay) {
    if (answer.nextDay > input.today) nextActionAt = zonedTime.localInstant(answer.nextDay, NEXT_ACTION_HOUR, 0, 0, input.timeZone);
    else dropped.push(OutcomeField.NextActionAt);
  }

  const units = matchUnits(answer.unitsText, input.units);
  // A unit the estate doesn't have goes into the notes, so it isn't lost.
  if (units.notFound.length) {
    const line = `Not found in this estate: ${units.notFound.join(", ")}.`;
    const withLine = notes ? `${notes}\n${line}` : line;
    if (withLine.length <= INSPECTION_LIMITS.notes) notes = withLine;
  }

  const interestLevel = answer.interest && Object.values(InterestLevel).includes(answer.interest) ? answer.interest : null;
  return { proposal: { interestLevel, objections, notes, unitIdsOfInterest: units.ids, nextAction, nextActionAt }, unitsNotFound: units.notFound, dropped };
};

// The outcome as saved, in the proposal's shape, for the accepted/edited
// decision (stable: ids sorted, empty values as null).
export const proposalOf = (outcome: Pick<IInspection, "outcome">["outcome"]): IInspectionProposal => ({
  interestLevel: outcome?.interestLevel ?? null,
  objections: outcome?.objections ?? [],
  notes: outcome?.notes ?? null,
  unitIdsOfInterest: (outcome?.unitIdsOfInterest ?? []).map(String),
  nextAction: outcome?.nextAction ?? null,
  nextActionAt: outcome?.nextActionAt ?? null,
});

const sameProposal = (a: IInspectionProposal, b: IInspectionProposal) => {
  const stable = (p: IInspectionProposal) =>
    JSON.stringify({ ...p, unitIdsOfInterest: [...p.unitIdsOfInterest].sort(), nextActionAt: p.nextActionAt ? new Date(p.nextActionAt).toISOString() : null });
  return stable(a) === stable(b);
};

class InspectionOutcomeService {
  public async draft(user: IUser, organization: IOrganization, inspectionId: string, note: string): Promise<IPublicOutcomeDraft> {
    const inspection = await Inspection.findById(inspectionId);
    if (!inspection) throw new AppError(404, NOT_FOUND);
    if (!(await buyerService.findForUser(inspection.buyerId, user))) throw new AppError(404, NOT_FOUND);
    if (inspection.status !== InspectionStatus.Scheduled && !needsOutcome(inspection)) throw new AppError(409, NOT_SCHEDULED);

    // Only the masked copy is ever sent (correction 2.7); the note as typed
    // stays in the rep's form and is saved with the outcome.
    const maskedNote = maskNoteForPrompt(note, organization.country);
    const today = zonedTime.calendarDate(new Date(), organization.timezone);
    const { value, run } = await aiRunner.runDataTask({
      task: AiTask.InspectionOutcome,
      organization,
      requestedBy: user._id,
      inputRef: { entity: AuditEntity.Inspection, id: inspection._id },
      reference: [
        {
          label: "inspection",
          source: PromptSource.InspectionNote,
          data: {
            interestLevels: Object.values(InterestLevel),
            inspectionDate: zonedTime.calendarDate(inspection.scheduledAt, inspection.timezone),
            inspectionType: inspection.type,
            today,
            timeZone: organization.timezone,
          },
        },
      ],
      untrusted: [{ source: PromptSource.InspectionNote, ref: "note", text: maskedNote }],
      strict: true,
      count: (answer) => (answer.interest ? 1 : 0) + answer.concerns.length + (answer.tidyNotes ? 1 : 0) + answer.unitsText.length + (answer.nextAction ? 1 : 0),
    });

    const units = await Unit.find({ estateId: inspection.estateId }).select("label").limit(MAX_UNITS_READ).batchSize(MAX_UNITS_READ).lean<{ _id: Types.ObjectId; label: string }[]>();
    const checked = checkOutcome(value, { maskedNote, currency: organization.currency, today, timeZone: organization.timezone, units });

    // A new draft replaces the last one nobody saved.
    await AiSuggestion.updateMany(
      { kind: AiSuggestionKind.InspectionOutcome, subjectEntity: AuditEntity.Inspection, subjectId: inspection._id, status: AiSuggestionStatus.Pending },
      { $set: { status: AiSuggestionStatus.Expired } }
    );
    const suggestion = await AiSuggestion.create({
      kind: AiSuggestionKind.InspectionOutcome,
      subjectEntity: AuditEntity.Inspection,
      subjectId: inspection._id,
      aiRunId: run._id,
      llmModel: config.ai.models[AiTask.InspectionOutcome],
      inspection: { inspectionId: inspection._id, ...checked },
      schemaVersion: 1,
      expiresAt: new Date(Date.now() + TTL_MS),
    });

    const labels = new Map(units.map((unit) => [String(unit._id), unit.label]));
    const { unitIdsOfInterest, ...rest } = checked.proposal;
    return {
      suggestionId: String(suggestion._id),
      proposal: { ...rest, units: unitIdsOfInterest.map((id) => ({ id, label: labels.get(id) ?? "" })) },
      unitsNotFound: checked.unitsNotFound,
      dropped: checked.dropped,
      expiresAt: suggestion.expiresAt,
    };
  }

  // On "Mark as completed" with a draft: the suggestion must be this
  // inspection's and still pending.
  // A draft that expired or was already used is refused with what to do:
  // the form keeps what the rep typed, and saving again without it works.
  public async loadFor(inspection: IInspection, suggestionId: string, session: ClientSession) {
    const suggestion = await AiSuggestion.findOne({ _id: suggestionId, kind: AiSuggestionKind.InspectionOutcome, subjectId: inspection._id }).session(session);
    if (!suggestion) throw new AppError(404, "Suggestion not found.");
    if (suggestion.status !== AiSuggestionStatus.Pending || suggestion.expiresAt <= new Date()) throw new AppError(409, DRAFT_USED);
    return suggestion;
  }

  // In the save's transaction: accepted if the rep saved what was proposed,
  // edited (with what they saved) if not.
  public async decide(suggestion: IAiSuggestion, inspection: IInspection, decidedBy: Types.ObjectId, session: ClientSession) {
    const saved = proposalOf(inspection.outcome);
    const accepted = sameProposal(saved, suggestion.inspection!.proposal);
    return aiSuggestionService.decide(
      suggestion,
      {
        status: accepted ? AiSuggestionStatus.Accepted : AiSuggestionStatus.Edited,
        decidedBy,
        ...(!accepted && { editedInspection: saved }),
        appliedEffects: [{ effect: AiEffect.SaveInspectionOutcome, entity: AuditEntity.Inspection, entityId: inspection._id }],
      },
      session
    );
  }
}

export const inspectionOutcomeService = new InspectionOutcomeService();

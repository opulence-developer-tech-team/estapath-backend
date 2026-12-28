import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { followUpSchema } from "../buyer/followUp";
import { InspectionStatus, InspectionType, InterestLevel } from "./enum";
import { INSPECTION_LIMITS } from "./constants";
import { IAddOutcomeInput, IInspectionStatusInput, IListInspectionsQuery, IOutcomeDraftInput, IOutcomeInput, IRescheduleInput, IScheduleInspectionInput } from "./interface";

const params = commonValidator.idParams("Inspection");

// When it is: a real moment, not years away, and at most a week back.
const scheduledAt = Joi.date()
  .iso()
  .required()
  .custom((value: Date, helpers) => {
    const now = Date.now();
    if (value.getTime() > now + INSPECTION_LIMITS.aheadMs) return helpers.error("date.far");
    if (value.getTime() < now - INSPECTION_LIMITS.behindMs) return helpers.error("date.old");
    return value;
  })
  .messages({
    "any.required": "Please choose the date and time.",
    "date.base": "Please choose a valid date and time.",
    "date.format": "Please choose a valid date and time.",
    "date.far": "An inspection can be booked at most a year ahead.",
    "date.old": "An inspection more than a week ago can't be booked.",
  });

const placeFields = {
  estateId: commonValidator.id("Estate").required().messages({ "any.required": "Please choose the estate." }),
  unitId: commonValidator.id("Unit").allow(null),
  type: Joi.string()
    .valid(...Object.values(InspectionType))
    .required()
    .messages({ "any.required": "Please choose a site visit or a video tour.", "any.only": "Please choose a site visit or a video tour." }),
  scheduledAt,
  handledByUserId: commonValidator.id("Team member").allow(null),
};

const outcome = Joi.object<IOutcomeInput>({
  interestLevel: Joi.string()
    .valid(...Object.values(InterestLevel))
    .messages({ "any.only": "Please choose how interested they are." }),
  objections: Joi.array()
    .items(Joi.string().trim().min(1).max(INSPECTION_LIMITS.objection))
    .max(INSPECTION_LIMITS.objections)
    .messages({ "array.max": `At most ${INSPECTION_LIMITS.objections} concerns.`, "string.max": `A concern can be at most ${INSPECTION_LIMITS.objection} characters.` }),
  notes: Joi.string().trim().max(INSPECTION_LIMITS.notes).allow("").messages({ "string.max": `Notes can be at most ${INSPECTION_LIMITS.notes} characters.` }),
  unitIdsOfInterest: Joi.array().items(commonValidator.id("Unit")).max(INSPECTION_LIMITS.unitsOfInterest).unique(),
  nextAction: Joi.string().trim().max(INSPECTION_LIMITS.nextAction).allow(""),
  nextActionAt: Joi.date().iso().min("2000-01-01").max("2100-01-01").messages({ "date.base": "Please choose a valid follow-up date." }),
  // Kept exactly as typed, so not trimmed (correction 2.7).
  repNote: Joi.string().max(INSPECTION_LIMITS.repNote).allow("").messages({ "string.max": `Your note can be at most ${INSPECTION_LIMITS.repNote} characters.` }),
}).and("nextAction", "nextActionAt");

class InspectionValidator {
  public list(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IListInspectionsQuery>({
      buyerId: commonValidator.id("Buyer"),
      status: Joi.string().valid(...Object.values(InspectionStatus)),
      from: Joi.date().iso(),
      to: Joi.date().iso(),
      limit: Joi.number().integer().min(1).max(INSPECTION_LIMITS.maxPageSize).default(INSPECTION_LIMITS.pageSize),
    });
    return commonValidator.validate({ query: schema }, req, res, next);
  }

  public schedule(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IScheduleInspectionInput>({
      buyerId: commonValidator.id("Buyer").required().messages({ "any.required": "Please choose the buyer." }),
      ...placeFields,
    });
    return commonValidator.validate({ body: schema }, req, res, next);
  }

  public reschedule(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ body: Joi.object<IRescheduleInput>({ ...placeFields, leaveDay: Joi.boolean() }), params }, req, res, next);
  }

  public status(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IInspectionStatusInput>({
      status: Joi.string()
        .valid(InspectionStatus.Completed, InspectionStatus.NoShow, InspectionStatus.Cancelled)
        .required()
        .messages({ "any.required": "Please choose what happened.", "any.only": "Please choose what happened." }),
      cancelReason: Joi.when("status", {
        is: InspectionStatus.Cancelled,
        then: Joi.string().trim().min(1).max(INSPECTION_LIMITS.cancelReason).required().messages({
          "any.required": "Please say why the inspection was cancelled.",
          "string.empty": "Please say why the inspection was cancelled.",
        }),
        otherwise: Joi.forbidden().messages({ "any.unknown": "Only a cancelled inspection has a reason." }),
      }),
      outcome: Joi.when("status", {
        is: InspectionStatus.Completed,
        then: outcome,
        otherwise: Joi.forbidden().messages({ "any.unknown": "Only a completed inspection has an outcome." }),
      }),
      outcomeSuggestionId: Joi.when("status", {
        is: InspectionStatus.Completed,
        then: commonValidator.id("Suggestion"),
        otherwise: Joi.forbidden().messages({ "any.unknown": "Only a completed inspection has an outcome." }),
      }),
      // A completed inspection's follow-up is in its outcome.
      followUp: Joi.when("status", {
        is: InspectionStatus.NoShow,
        then: followUpSchema,
        otherwise: Joi.forbidden().messages({ "any.unknown": "Only a no-show sets the next follow-up here." }),
      }),
    });
    return commonValidator.validate({ body: schema, params }, req, res, next);
  }

  public addOutcome(req: Request, res: Response, next: NextFunction) {
    const body = Joi.object<IAddOutcomeInput>({ outcome: outcome.required(), outcomeSuggestionId: commonValidator.id("Suggestion") });
    return commonValidator.validate({ body, params }, req, res, next);
  }

  // 5d (13 §8): the rep's note for Fill in with AI.
  public outcomeDraft(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IOutcomeDraftInput>({
      note: Joi.string()
        .trim()
        .min(1)
        .max(INSPECTION_LIMITS.repNote)
        .required()
        .messages({
          "any.required": "Type a short note about the inspection first.",
          "string.empty": "Type a short note about the inspection first.",
          "string.max": `Your note can be at most ${INSPECTION_LIMITS.repNote} characters.`,
        }),
    });
    return commonValidator.validate({ body: schema, params }, req, res, next);
  }

  public inspectionId(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params }, req, res, next);
  }
}

export const inspectionValidator = new InspectionValidator();

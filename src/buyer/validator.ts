import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { cursorUtil } from "../utils/cursor";
import { UnitType } from "../unit/enum";
import { CallDirection, CallOutcome, MessagePurpose } from "../timeline/enum";
import { followUpSchema, seenSchema } from "./followUp";
import { BuyerLocationType, BuyerStage, LostReason, PreferredChannel } from "./enum";
import { BUYER_LIMITS, MANUAL_CAPTURES, MANUAL_SOURCES, MANUAL_STAGES } from "./constants";
import {
  IAssignInput,
  IBuyerDetailsInput,
  IBuyerTimelineQuery,
  ICreateBuyerInput,
  IListBuyersQuery,
  IBuyerCampaignInput,
  ICallLogInput,
  INextActionInput,
  INoteInput,
  INoteParams,
  IStageInput,
  IUndoOptOutInput,
  ISwitchesInput,
} from "./interface";

const SALE_STAGE_MESSAGE = "Purchased, Paying instalments and Fully paid are set when a sale is recorded.";

// The phone is turned into E.164 in the controller, with the organisation's
// country for numbers typed without a country code.
const detailFields = {
  name: Joi.string().trim().min(1).max(BUYER_LIMITS.name).required().messages({
    "any.required": "Name is required.",
    "string.empty": "Name is required.",
    "string.max": `Name must be at most ${BUYER_LIMITS.name} characters.`,
  }),
  phone: Joi.string()
    .trim()
    .max(30)
    .pattern(/^[\d\s+().-]+$/)
    .required()
    .messages({
      "any.required": "Phone number is required.",
      "string.empty": "Phone number is required.",
      "string.pattern.base": "Please enter a valid phone number.",
      "string.max": "Please enter a valid phone number.",
    }),
  source: Joi.string()
    .valid(...MANUAL_SOURCES)
    .required()
    .messages({ "any.required": "Please choose where the buyer came from.", "any.only": "Please choose where the buyer came from." }),
  locationType: Joi.string()
    .valid(...Object.values(BuyerLocationType))
    .default(BuyerLocationType.InCountry)
    .messages({ "any.only": "Please choose where the buyer lives." }),
  countryCode: Joi.string()
    .trim()
    .uppercase()
    .pattern(/^[A-Z]{2}$/)
    .when("locationType", {
      is: BuyerLocationType.Abroad,
      then: Joi.required(),
    })
    .messages({ "any.required": "Please choose the country the buyer lives in.", "string.pattern.base": "Please choose a country." }),
  city: Joi.string().trim().max(BUYER_LIMITS.city).allow(""),
  budgetMinMinor: commonValidator.minorUnits("Lowest budget"),
  budgetMaxMinor: commonValidator.minorUnits("Highest budget"),
  interests: Joi.object({
    estateIds: Joi.array().items(commonValidator.id("Estate")).max(BUYER_LIMITS.interestEstates).unique(),
    unitTypes: Joi.array().items(Joi.string().valid(...Object.values(UnitType))).unique(),
    notes: Joi.string().trim().max(BUYER_LIMITS.interestNotes).allow(""),
  }),
  preferredChannel: Joi.string()
    .valid(...Object.values(PreferredChannel))
    .messages({ "any.only": "Please choose how the buyer prefers to be contacted." }),
  notes: Joi.string().trim().max(BUYER_LIMITS.notes).allow(""),
};

const budgetOrder = (value: IBuyerDetailsInput, helpers: Joi.CustomHelpers) => {
  if (value.budgetMinMinor !== undefined && value.budgetMaxMinor !== undefined && value.budgetMinMinor > value.budgetMaxMinor) {
    return helpers.message({ custom: "The lowest budget can't be more than the highest." });
  }
  return value;
};

const nextActionAt = Joi.date().iso().min("2000-01-01").max("2100-01-01").messages({
  "date.base": "Please choose a valid date and time.",
  "date.format": "Please choose a valid date and time.",
  "date.min": "Please choose a valid date and time.",
  "date.max": "Please choose a valid date and time.",
});

const nextActionText = Joi.string().trim().max(BUYER_LIMITS.nextAction).messages({
  "string.max": `The next action must be at most ${BUYER_LIMITS.nextAction} characters.`,
});

const params = commonValidator.idParams("Buyer");
const noteParams = Joi.object<INoteParams>({ id: commonValidator.id("Buyer").required(), noteId: commonValidator.id("Note").required() });

// A logged call can't start in the future (a few minutes of clock drift
// allowed) or more than a year ago.
const CALL_CLOCK_SLACK_MS = 5 * 60 * 1000;
const CALL_MAX_AGE_MS = 366 * 24 * 60 * 60 * 1000;

class BuyerValidator {
  public list(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IListBuyersQuery>({
      stage: Joi.string().valid(...Object.values(BuyerStage)),
      search: Joi.string().trim().max(BUYER_LIMITS.search).allow(""),
      assignedUserId: commonValidator.id("Team member"),
      unassigned: Joi.boolean(),
      imported: Joi.boolean(),
      enquiredFrom: Joi.date().iso().min("2000-01-01"),
      limit: Joi.number().integer().min(1).max(BUYER_LIMITS.maxPageSize).default(BUYER_LIMITS.pageSize),
      cursor: cursorUtil.schema(),
    }).oxor("assignedUserId", "unassigned");
    return commonValidator.validate({ query: schema }, req, res, next);
  }

  public create(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<ICreateBuyerInput>({
      ...detailFields,
      enquiredAt: Joi.date().iso().min("2000-01-01").max("now").messages({
        "date.max": "The enquiry date can't be in the future.",
        "date.base": "Please choose a valid enquiry date.",
        "date.format": "Please choose a valid enquiry date.",
        "date.min": "Please choose a valid enquiry date.",
      }),
      stage: Joi.string()
        .valid(...MANUAL_STAGES.filter((stage) => stage !== BuyerStage.Lost))
        .messages({ "any.only": "A new buyer starts at Enquiry, Contacted, Qualified, an inspection stage or Negotiation." }),
      nextAction: nextActionText.allow(""),
      nextActionAt,
      assignedUserId: commonValidator.id("Team member"),
      campaignId: commonValidator.id("Campaign"),
      campaignCapturedVia: Joi.string()
        .valid(...MANUAL_CAPTURES)
        .when("campaignId", { not: Joi.exist(), then: Joi.forbidden() }),
      confirmSimilar: Joi.boolean(),
    }).custom(budgetOrder);
    return commonValidator.validate({ body: schema }, req, res, next);
  }

  public update(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ body: Joi.object<IBuyerDetailsInput>(detailFields).custom(budgetOrder), params }, req, res, next);
  }

  public stage(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IStageInput>({
      stage: Joi.string()
        .valid(...MANUAL_STAGES)
        .required()
        .messages({ "any.only": SALE_STAGE_MESSAGE, "any.required": "Please choose a stage." }),
      lostReason: Joi.string()
        .valid(...Object.values(LostReason))
        .when("stage", { is: BuyerStage.Lost, then: Joi.required(), otherwise: Joi.forbidden() })
        .messages({ "any.required": "Please choose why the buyer was lost.", "any.unknown": "Only a lost buyer has a reason." }),
      lostNote: Joi.string()
        .trim()
        .max(BUYER_LIMITS.lostNote)
        .allow("")
        .when("stage", { is: BuyerStage.Lost, otherwise: Joi.forbidden() })
        .messages({ "any.unknown": "Only a lost buyer has a reason." }),
    });
    return commonValidator.validate({ body: schema, params }, req, res, next);
  }

  // 5d (correction 2.3): the reason is kept on the timeline and in the audit log.
  public undoOptOut(req: Request, res: Response, next: NextFunction) {
    const reason = "Say why the buyer may be contacted again.";
    const schema = Joi.object<IUndoOptOutInput>({
      reason: Joi.string().trim().min(3).max(BUYER_LIMITS.optOutUndoReason).required().messages({
        "any.required": reason,
        "string.empty": reason,
        "string.min": reason,
        "string.max": `The reason must be at most ${BUYER_LIMITS.optOutUndoReason} characters.`,
      }),
    });
    return commonValidator.validate({ body: schema, params }, req, res, next);
  }

  public assign(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IAssignInput>({
      assignedUserId: commonValidator.id("Team member").allow(null).required(),
    });
    return commonValidator.validate({ body: schema, params }, req, res, next);
  }

  public nextAction(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<INextActionInput>({
      nextAction: nextActionText.allow("", null).required().messages({ "any.required": "Please write the next action." }),
      nextActionAt: nextActionAt.allow(null).required().messages({ "any.required": "Please choose when." }),
      seen: seenSchema,
    });
    return commonValidator.validate({ body: schema, params }, req, res, next);
  }

  public switches(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<ISwitchesInput>({
      salesAutomation: Joi.boolean().strict(),
      paymentReminders: Joi.boolean().strict(),
      paymentRemindersPausedUntil: Joi.date().iso().greater("now").max("2100-01-01").allow(null).messages({
        "date.base": "Please choose a valid date.",
        "date.format": "Please choose a valid date.",
        "date.greater": "Please choose a day after today.",
      }),
      // A pause says why; lifting one doesn't.
      pauseReason: Joi.when("paymentRemindersPausedUntil", {
        is: Joi.date().required(),
        then: Joi.string().trim().max(BUYER_LIMITS.pauseReason).required().messages({
          "any.required": "Please say why reminders are paused.",
          "string.empty": "Please say why reminders are paused.",
          "string.max": `The reason must be at most ${BUYER_LIMITS.pauseReason} characters.`,
        }),
        otherwise: Joi.forbidden(),
      }),
    })
      .or("salesAutomation", "paymentReminders", "paymentRemindersPausedUntil")
      .messages({ "object.missing": "Please choose a switch to change." });
    return commonValidator.validate({ body: schema, params }, req, res, next);
  }

  public timeline(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IBuyerTimelineQuery>({
      limit: Joi.number().integer().min(1).max(100).default(30),
      cursor: cursorUtil.schema(),
    });
    return commonValidator.validate({ query: schema, params }, req, res, next);
  }

  public note(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<INoteInput>({
      body: Joi.string().trim().min(1).max(BUYER_LIMITS.noteBody).required().messages({
        "any.required": "Please write the note.",
        "string.empty": "Please write the note.",
        "string.max": `A note must be at most ${BUYER_LIMITS.noteBody} characters.`,
      }),
    });
    return commonValidator.validate({ body: schema, params }, req, res, next);
  }

  public hideNote(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: noteParams }, req, res, next);
  }

  public call(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<ICallLogInput>({
      direction: Joi.string()
        .valid(...Object.values(CallDirection))
        .required()
        .messages({ "any.required": "Please choose who called.", "any.only": "Please choose who called." }),
      outcome: Joi.string()
        .valid(...Object.values(CallOutcome))
        .required()
        .messages({ "any.required": "Please choose how the call went.", "any.only": "Please choose how the call went." }),
      startedAt: Joi.date()
        .iso()
        .required()
        .custom((value: Date, helpers) => {
          const now = Date.now();
          if (value.getTime() > now + CALL_CLOCK_SLACK_MS) return helpers.error("date.future");
          if (value.getTime() < now - CALL_MAX_AGE_MS) return helpers.error("date.old");
          return value;
        })
        .messages({
          "any.required": "Please choose when the call was.",
          "date.base": "Please choose a valid date and time.",
          "date.format": "Please choose a valid date and time.",
          "date.future": "A call can't be logged in the future.",
          "date.old": "A call more than a year ago can't be logged.",
        }),
      durationSeconds: Joi.number().integer().strict().min(0).max(BUYER_LIMITS.callDurationSeconds).messages({
        "number.base": "Please enter the length in minutes.",
        "number.integer": "Please enter the length in minutes.",
        "number.min": "Please enter the length in minutes.",
        "number.max": "A call can be at most 24 hours long.",
      }),
      notes: Joi.string().trim().max(BUYER_LIMITS.callNotes).allow("").messages({
        "string.max": `Call notes must be at most ${BUYER_LIMITS.callNotes} characters.`,
      }),
      purpose: Joi.string().valid(...Object.values(MessagePurpose)),
      // Only an answered call moves a follow-up on (15 §4.1).
      followUp: Joi.when("outcome", {
        is: CallOutcome.Answered,
        then: followUpSchema,
        otherwise: Joi.forbidden().messages({ "any.unknown": "Only an answered call sets the next follow-up." }),
      }),
    });
    return commonValidator.validate({ body: schema, params }, req, res, next);
  }

  public campaign(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IBuyerCampaignInput>({
      campaignId: commonValidator.id("Campaign").required().messages({ "any.required": "Please choose a campaign." }),
      capturedVia: Joi.string()
        .valid(...MANUAL_CAPTURES)
        .required()
        .messages({ "any.required": "Please say how the campaign was found.", "any.only": "Please say how the campaign was found." }),
    });
    return commonValidator.validate({ body: schema, params }, req, res, next);
  }

  public buyerId(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params }, req, res, next);
  }
}

export const buyerValidator = new BuyerValidator();

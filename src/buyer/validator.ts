import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { cursorUtil } from "../utils/cursor";
import { UnitType } from "../unit/enum";
import { BuyerLocationType, BuyerStage, LostReason, PreferredChannel } from "./enum";
import { BUYER_LIMITS, MANUAL_SOURCES, MANUAL_STAGES } from "./constants";
import {
  IAssignInput,
  IBuyerDetailsInput,
  IBuyerTimelineQuery,
  ICreateBuyerInput,
  IListBuyersQuery,
  INextActionInput,
  IStageInput,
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

class BuyerValidator {
  public list(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IListBuyersQuery>({
      stage: Joi.string().valid(...Object.values(BuyerStage)),
      search: Joi.string().trim().max(BUYER_LIMITS.search).allow(""),
      assignedUserId: commonValidator.id("Team member"),
      unassigned: Joi.boolean(),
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
    });
    return commonValidator.validate({ body: schema, params }, req, res, next);
  }

  public switches(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<ISwitchesInput>({
      salesAutomation: Joi.boolean().strict(),
      paymentReminders: Joi.boolean().strict(),
    })
      .or("salesAutomation", "paymentReminders")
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

  public buyerId(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params }, req, res, next);
  }
}

export const buyerValidator = new BuyerValidator();

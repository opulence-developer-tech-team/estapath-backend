import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { UnitType } from "../unit/enum";
import { houseValidator } from "../unit/house";
import { FeeTiming, InfrastructureStatus, TitleDocumentStatus, Weekday } from "./enum";
import { PhotoKind } from "../estatePhoto/enum";
import { VIDEO_LINK_REFUSED, VIDEO_URL_MAX, videoHostOf } from "./media";
import { ICreateDraftInput, IListVersionsQuery, IUpdateDraftInput } from "./interface";

const text = (label: string, limit: number) =>
  Joi.string()
    .trim()
    .max(limit)
    .messages({ "string.max": `${label} must be at most ${limit} characters.`, "any.required": `${label} is required.`, "string.empty": `${label} is required.` });

const optionalText = (label: string, limit: number) => text(label, limit).allow("");

const list = (item: Joi.Schema, limit: number, label: string) =>
  Joi.array()
    .items(item)
    .max(limit)
    .default([])
    .messages({ "array.max": `At most ${limit} ${label}.` });

// The whole content of a draft, sent on every save. Prices carry no
// currency: the organisation's is stamped on.
const content = Joi.object({
  prices: list(
    Joi.object({
      unitType: Joi.string()
        .valid(...Object.values(UnitType))
        .required()
        .messages({ "any.only": "Please choose the unit type for each price." }),
      sizeLabel: optionalText("Size", 60),
      house: houseValidator("unitType"),
      priceMinor: commonValidator.minorUnits("Price").min(1).required().messages({ "number.min": "Each price must be more than zero." }),
      note: optionalText("Price note", 300),
    }),
    50,
    "prices"
  ),
  paymentPlans: list(
    Joi.object({ paymentPlanId: commonValidator.id("Payment plan").required(), summary: text("Plan summary", 300).required() }),
    20,
    "payment plans"
  ),
  titleDocuments: list(
    Joi.object({
      type: text("Title document", 40).required(),
      status: Joi.string()
        .valid(...Object.values(TitleDocumentStatus))
        .required()
        .messages({ "any.only": "Please choose the status of each title document." }),
      note: optionalText("Title document note", 300),
    }),
    20,
    "title documents"
  ),
  infrastructure: list(
    Joi.object({
      item: text("Infrastructure item", 120).required(),
      status: Joi.string()
        .valid(...Object.values(InfrastructureStatus))
        .required()
        .messages({ "any.only": "Please choose the status of each infrastructure item." }),
      note: optionalText("Infrastructure note", 300),
    }),
    30,
    "infrastructure items"
  ),
  inspection: Joi.object({
    days: Joi.array()
      .items(Joi.string().valid(...Object.values(Weekday)))
      .unique()
      .max(7)
      .default([]),
    times: optionalText("Inspection times", 120),
    meetingPoint: optionalText("Meeting point", 300),
    videoAvailable: Joi.boolean().strict().default(false),
  }).default({ days: [], videoAvailable: false }),
  approvedOffers: list(
    Joi.object({
      code: optionalText("Offer code", 40),
      description: text("Offer", 300).required(),
      validUntil: Joi.date().iso().allow(null).messages({ "date.format": "Offer end dates must be dates (YYYY-MM-DD)." }),
    }),
    20,
    "offers"
  ),
  faqs: list(
    Joi.object({
      key: Joi.string().pattern(/^[a-z_]+$/).max(40).messages({ "string.pattern.base": "Please choose a question from the list." }),
      question: text("Question", 300).required(),
      // Empty until the developer answers it; approval needs every answer.
      answer: optionalText("Answer", 2000).default(""),
    }),
    50,
    "questions"
  ),
  locationDescription: optionalText("Location description", 2000),
  // An item inside .items() must not be .required(): Joi then needs at least
  // one in the list, and an empty list is a valid draft (text refuses blanks).
  included: list(text("Included item", 120), 30, "included items"),
  extraFees: list(
    Joi.object({
      name: text("Fee name", 80).required(),
      amountMinor: commonValidator.minorUnits("Fee amount").min(1).required().messages({ "number.min": "Each fee must be more than zero." }),
      whenPaid: Joi.string()
        .valid(...Object.values(FeeTiming))
        .required()
        .messages({ "any.only": "Please choose when each fee is paid.", "any.required": "Please choose when each fee is paid." }),
      note: optionalText("Fee note", 300),
    }),
    20,
    "extra fees"
  ),
  noExtraFees: Joi.boolean().strict().default(false),
  // In the order shown; the first is the cover.
  photos: list(
    Joi.object({
      photoId: commonValidator.id("Photo").required(),
      caption: optionalText("Caption", 140),
      kind: Joi.string()
        .valid(...Object.values(PhotoKind))
        .required()
        .messages({ "any.only": "Please choose what each photo shows.", "any.required": "Please choose what each photo shows." }),
    }),
    20,
    "photos"
  ),
  videos: list(
    Joi.object({
      url: Joi.string()
        .trim()
        .max(VIDEO_URL_MAX)
        .required()
        .custom((value: string, helpers) => (videoHostOf(value) ? value : helpers.error("video.host")))
        .messages({ "video.host": VIDEO_LINK_REFUSED, "string.max": VIDEO_LINK_REFUSED, "any.required": "Video link is required.", "string.empty": "Video link is required." }),
      title: text("Video title", 120).required(),
    }),
    10,
    "video links"
  ),
});

class PropertyInfoValidator {
  public list(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ query: Joi.object<IListVersionsQuery>({ estateId: commonValidator.id("Estate").required() }) }, req, res, next);
  }

  public create(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ body: Joi.object<ICreateDraftInput>({ estateId: commonValidator.id("Estate").required() }) }, req, res, next);
  }

  public update(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IUpdateDraftInput>({ content: content.required().messages({ "any.required": "Content is required." }) });
    return commonValidator.validate({ body: schema, params: commonValidator.idParams("Version") }, req, res, next);
  }

  public versionId(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: commonValidator.idParams("Version") }, req, res, next);
  }
}

export const propertyInfoValidator = new PropertyInfoValidator();

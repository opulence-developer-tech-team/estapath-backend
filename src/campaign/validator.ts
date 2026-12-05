import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { CampaignPlatform, CampaignStatus, DestinationChannel } from "./enum";
import { CAMPAIGN_LIMITS, DETECT_TEXT_MAX, REF_CODE_REGEX, STAGE_1_CAPTURE_METHODS } from "./constants";
import { ICampaignInput, ICampaignStatusInput, IDetectInput, IListCampaignsQuery } from "./interface";

const params = commonValidator.idParams("Campaign");

const dateOnly = Joi.string()
  .pattern(/^\d{4}-\d{2}-\d{2}$/)
  .allow(null)
  .messages({ "string.pattern.base": "Please choose a valid date." });

const fields = {
  name: Joi.string().trim().min(2).max(CAMPAIGN_LIMITS.name).required().messages({
    "any.required": "Campaign name is required.",
    "string.empty": "Campaign name is required.",
    "string.min": "Campaign name must be at least 2 characters.",
    "string.max": `Campaign name must be at most ${CAMPAIGN_LIMITS.name} characters.`,
  }),
  platform: Joi.string()
    .valid(...Object.values(CampaignPlatform))
    .required()
    .messages({ "any.required": "Please choose the platform.", "any.only": "Please choose the platform." }),
  destinationChannel: Joi.string()
    .valid(...Object.values(DestinationChannel))
    .required()
    .messages({ "any.required": "Please choose where buyers are sent.", "any.only": "Please choose where buyers are sent." }),
  destinationPhone: Joi.string()
    .trim()
    .max(30)
    .pattern(/^[\d\s+().-]+$/)
    .allow("")
    .messages({ "string.pattern.base": "Please enter a valid phone number.", "string.max": "Please enter a valid phone number." }),
  destinationPageId: Joi.string()
    .trim()
    .max(CAMPAIGN_LIMITS.pageId)
    .pattern(/^@?[A-Za-z0-9._-]+$/)
    .allow("")
    .messages({ "string.pattern.base": "Enter the page or account name only, for example palmestates." }),
  destinationUrl: Joi.string()
    .trim()
    .max(CAMPAIGN_LIMITS.url)
    .uri({ scheme: ["https"] })
    .allow("")
    .messages({ "string.uri": "Please enter a web address starting with https://.", "string.uriCustomScheme": "Please enter a web address starting with https://." }),
  prefilledMessage: Joi.string().trim().max(CAMPAIGN_LIMITS.prefilledMessage).allow("").messages({
    "string.max": `The WhatsApp message must be at most ${CAMPAIGN_LIMITS.prefilledMessage} characters.`,
  }),
  leadCaptureMethod: Joi.string()
    .valid(...STAGE_1_CAPTURE_METHODS)
    .required()
    .messages({ "any.required": "Please choose how leads are captured.", "any.only": "Tracked links and QR codes are available now; lead forms come later." }),
  estateId: commonValidator.id("Estate").allow(null),
  assignedUserId: commonValidator.id("Team member").allow(null),
  adSpendMinor: Joi.number().integer().strict().min(0).max(CAMPAIGN_LIMITS.maxAdSpendMinor).allow(null).messages({
    "number.base": "Please enter the ad spend as an amount.",
    "number.integer": "Please enter the ad spend as an amount.",
    "number.min": "Please enter the ad spend as an amount.",
  }),
  startDate: dateOnly,
  endDate: dateOnly,
};

class CampaignValidator {
  public list(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IListCampaignsQuery>({ status: Joi.string().valid(...Object.values(CampaignStatus)) });
    return commonValidator.validate({ query: schema }, req, res, next);
  }

  public create(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<ICampaignInput>({
      ...fields,
      // Optional: one is made from the platform when left out.
      refCode: Joi.string().trim().uppercase().pattern(REF_CODE_REGEX).allow("").messages({
        "string.pattern.base": "A reference code is 3 to 12 letters, digits or hyphens, for example TK-07.",
      }),
    });
    return commonValidator.validate({ body: schema }, req, res, next);
  }

  // The reference code never changes: it may already be printed.
  public update(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ body: Joi.object<ICampaignInput>(fields), params }, req, res, next);
  }

  public status(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<ICampaignStatusInput>({
      status: Joi.string()
        .valid(...Object.values(CampaignStatus))
        .required()
        .messages({ "any.required": "Please choose a status.", "any.only": "Please choose a status." }),
    });
    return commonValidator.validate({ body: schema, params }, req, res, next);
  }

  public detect(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IDetectInput>({
      text: Joi.string().max(DETECT_TEXT_MAX).allow("").required().messages({
        "any.required": "Please paste the message.",
        "string.max": `A message can be at most ${DETECT_TEXT_MAX} characters.`,
      }),
    });
    return commonValidator.validate({ body: schema }, req, res, next);
  }

  public campaignId(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params }, req, res, next);
  }
}

export const campaignValidator = new CampaignValidator();

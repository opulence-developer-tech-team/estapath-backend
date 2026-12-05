import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { TrackedLinkStatus } from "./enum";
import { LINK_GONE_HTML, LINK_LIMITS, SLUG_REGEX } from "./constants";
import { IValidatedInput } from "../utils/interface";
import { ICampaignLinkParams, IRedirectParams, ITrackedLinkInput, ITrackedLinkStatusInput } from "./interface";

const campaignParams = commonValidator.idParams("Campaign");
const linkParams = Joi.object<ICampaignLinkParams>({ id: commonValidator.id("Campaign").required(), linkId: commonValidator.id("Link").required() });
const utmValue = Joi.string().trim().max(LINK_LIMITS.utmValue).allow("");

class TrackedLinkValidator {
  public campaignId(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: campaignParams }, req, res, next);
  }

  public linkParams(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: linkParams }, req, res, next);
  }

  public create(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<ITrackedLinkInput>({
      label: Joi.string().trim().min(1).max(LINK_LIMITS.label).required().messages({
        "any.required": "Please name the link, for example Lekki billboard.",
        "string.empty": "Please name the link, for example Lekki billboard.",
        "string.max": `A link name must be at most ${LINK_LIMITS.label} characters.`,
      }),
      adId: Joi.string().trim().max(LINK_LIMITS.adId).allow(""),
      utm: Joi.object({ source: utmValue, medium: utmValue, campaign: utmValue, content: utmValue, term: utmValue }),
    });
    return commonValidator.validate({ body: schema, params: campaignParams }, req, res, next);
  }

  public status(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<ITrackedLinkStatusInput>({
      status: Joi.string()
        .valid(...Object.values(TrackedLinkStatus))
        .required()
        .messages({ "any.required": "Please choose a status.", "any.only": "Please choose a status." }),
    });
    return commonValidator.validate({ body: schema, params: linkParams }, req, res, next);
  }

  // The public short link: a bad slug is the same plain "not found" page as
  // an unknown one (never a JSON error, never echoed). Only utm_* in the
  // address are read, by the controller, each cut to 100 characters.
  public redirect(req: Request, res: Response, next: NextFunction) {
    const slug = req.params.slug;
    if (typeof slug !== "string" || !SLUG_REGEX.test(slug)) {
      return res.status(404).type("html").set("Cache-Control", "no-store").set("X-Robots-Tag", "noindex").send(LINK_GONE_HTML);
    }
    res.locals.input = { params: { slug } as IRedirectParams, query: req.query } as unknown as IValidatedInput;
    return next();
  }
}

export const trackedLinkValidator = new TrackedLinkValidator();

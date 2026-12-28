import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { marketConfig } from "../config/market";
import { utils } from "../utils";
import { MessageResponse } from "../utils/enum";
import { ORGANIZATION_LIMITS } from "./constants";
import { IUpdateOrganizationInput, IUpdateOrganizationSettingsInput } from "./interface";

class OrganizationValidator {
  public updateOrganization(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IUpdateOrganizationInput>({
      name: Joi.string().trim().min(2).max(120).messages({
        "string.empty": "Company name is required.",
        "string.min": "Company name must be at least 2 characters.",
      }),
      currency: Joi.string()
        .trim()
        .uppercase()
        .custom((value, helpers) => (marketConfig.isCurrency(value) ? value : helpers.error("any.invalid")))
        .messages({ "any.invalid": "Please choose a valid currency." }),
      timezone: Joi.string()
        .trim()
        .custom((value, helpers) => (marketConfig.isTimezone(value) ? value : helpers.error("any.invalid")))
        .messages({ "any.invalid": "Please choose a valid time zone." }),
    })
      .min(1)
      .messages({ "object.min": "Nothing to update." });

    return commonValidator.validate({ body: schema }, req, res, next);
  }

  public updateSettings(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IUpdateOrganizationSettingsInput>({
      requireDifferentVerifier: Joi.boolean().strict().messages({
        "boolean.base": "Say whether a different person must verify payments.",
      }),
      // The company's WhatsApp number (estate pages' WhatsApp button, Q43).
      salesPhone: Joi.string().trim().max(30).allow("").messages({ "string.max": "Please enter a valid phone number." }),
      address: Joi.string().trim().max(ORGANIZATION_LIMITS.address).allow("").messages({ "string.max": `The address must be at most ${ORGANIZATION_LIMITS.address} characters.` }),
      registrationNumber: Joi.string().trim().max(ORGANIZATION_LIMITS.registrationNumber).allow("").messages({ "string.max": `The registration number must be at most ${ORGANIZATION_LIMITS.registrationNumber} characters.` }),
    })
      .or("requireDifferentVerifier", "salesPhone", "address", "registrationNumber")
      .messages({ "object.missing": "Say which setting to change." });
    return commonValidator.validate({ body: schema }, req, res, next);
  }

  // The body is the logo's bytes (express.raw on the route), not JSON.
  public uploadLogo(req: Request, res: Response, next: NextFunction) {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      return utils.customResponse({ status: 400, res, message: MessageResponse.Error, description: "Choose a picture of your logo.", data: null });
    }
    const bytes: Buffer = req.body;
    req.body = {};
    return commonValidator.validate({}, req, res, () => {
      req.body = bytes;
      next();
    });
  }
}

export const organizationValidator = new OrganizationValidator();

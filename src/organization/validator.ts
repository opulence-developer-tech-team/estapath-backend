import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { RequestSource } from "../utils/enum";
import { marketConfig } from "../config/market";
import { IUpdateOrganizationInput } from "./interface";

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

    return commonValidator.validate(schema, RequestSource.Body, req, res, next);
  }
}

export const organizationValidator = new OrganizationValidator();

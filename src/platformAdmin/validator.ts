import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { marketConfig } from "../config/market";
import { IAiAllowanceInput, IListOrganizationsQuery, IPlatformCreateOrganizationInput, IPlatformLoginInput, ISuspendOrganizationInput } from "./interface";

class PlatformAdminValidator {
  public login(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IPlatformLoginInput>({
      email: commonValidator.email().required(),
      password: Joi.string().max(128).required().messages({ "any.required": "Password is required." }),
    });
    return commonValidator.validate({ body: schema }, req, res, next);
  }

  public createOrganization(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IPlatformCreateOrganizationInput>({
      name: Joi.string().trim().min(2).max(120).required().messages({ "any.required": "Company name is required." }),
      country: Joi.string()
        .trim()
        .uppercase()
        .valid(...marketConfig.countries())
        .required()
        .messages({ "any.only": "No market file for this country yet." }),
      currency: Joi.string()
        .trim()
        .uppercase()
        .custom((value, helpers) => (marketConfig.isCurrency(value) ? value : helpers.error("any.invalid"))),
      timezone: Joi.string()
        .trim()
        .custom((value, helpers) => (marketConfig.isTimezone(value) ? value : helpers.error("any.invalid"))),
      ownerEmail: commonValidator.email().required(),
      ownerFirstName: commonValidator.personName("Owner's first name").allow(""),
    });
    return commonValidator.validate({ body: schema }, req, res, next);
  }

  public listOrganizations(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IListOrganizationsQuery>({
      page: Joi.number().integer().min(1).max(10_000),
      search: Joi.string().trim().max(120).allow(""),
    });
    return commonValidator.validate({ query: schema }, req, res, next);
  }

  public organizationId(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: commonValidator.idParams("Organisation") }, req, res, next);
  }

  public suspend(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<ISuspendOrganizationInput>({
      reason: Joi.string().trim().min(3).max(500).required().messages({ "any.required": "A reason is required." }),
    });
    return commonValidator.validate({ params: commonValidator.idParams("Organisation"), body: schema }, req, res, next);
  }

  public aiAllowance(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IAiAllowanceInput>({
      monthlyAllowanceUsd: Joi.number().strict().min(0).max(10_000).precision(2).required().messages({
        "any.required": "Enter the monthly allowance in US dollars.",
        "number.base": "Enter the monthly allowance in US dollars.",
        "number.min": "The allowance can't be negative.",
        "number.max": "The allowance can be at most USD 10,000 a month.",
        "number.precision": "Use at most two decimal places.",
      }),
    });
    return commonValidator.validate({ params: commonValidator.idParams("Organisation"), body: schema }, req, res, next);
  }
}

export const platformAdminValidator = new PlatformAdminValidator();

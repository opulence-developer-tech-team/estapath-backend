import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { RequestSource } from "../utils/enum";
import { IQueryId } from "../utils/interface";
import { marketConfig } from "../config/market";
import { IListOrganizationsQuery, IPlatformCreateOrganizationInput, IPlatformLoginInput, ISuspendOrganizationInput } from "./interface";

class PlatformAdminValidator {
  public login(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IPlatformLoginInput>({
      email: commonValidator.email().required(),
      password: Joi.string().max(128).required().messages({ "any.required": "Password is required." }),
    });
    return commonValidator.validate(schema, RequestSource.Body, req, res, next);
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
    return commonValidator.validate(schema, RequestSource.Body, req, res, next);
  }

  public listOrganizations(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IListOrganizationsQuery>({
      page: Joi.number().integer().min(1).max(10_000),
      search: Joi.string().trim().max(120).allow(""),
    });
    return commonValidator.validate(schema, RequestSource.Query, req, res, next);
  }

  public organizationId(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IQueryId>({ id: commonValidator.id("Organisation").required() });
    return commonValidator.validate(schema, RequestSource.Params, req, res, next);
  }

  public suspend(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<ISuspendOrganizationInput>({
      reason: Joi.string().trim().min(3).max(500).required().messages({ "any.required": "A reason is required." }),
    });
    return commonValidator.validate(schema, RequestSource.Body, req, res, next);
  }
}

export const platformAdminValidator = new PlatformAdminValidator();

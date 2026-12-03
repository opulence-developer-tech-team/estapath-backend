import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { RequestSource } from "../utils/enum";
import { IQueryId } from "../utils/interface";
import config from "../config";
import { ICreateSupportGrantInput } from "./interface";

class SupportAccessValidator {
  public createGrant(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<ICreateSupportGrantInput>({
      platformAdminId: commonValidator.id("Support staff member").required(),
      reason: Joi.string().trim().min(3).max(500).required().messages({
        "any.required": "Please say why support needs access.",
        "string.empty": "Please say why support needs access.",
      }),
      durationHours: Joi.number()
        .integer()
        .min(1)
        .max(config.auth.supportGrantMaxHours)
        .default(config.auth.supportGrantDefaultHours)
        .messages({ "number.max": "Support access can last at most 30 days." }),
    });
    return commonValidator.validate(schema, RequestSource.Body, req, res, next);
  }

  public grantId(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IQueryId>({ id: commonValidator.id("Grant").required() });
    return commonValidator.validate(schema, RequestSource.Params, req, res, next);
  }
}

export const supportAccessValidator = new SupportAccessValidator();

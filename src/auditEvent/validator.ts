import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { AuditEntity } from "./enum";
import { IListAuditEventsQuery } from "./interface";

class AuditEventValidator {
  public listQuery(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IListAuditEventsQuery>({
      entity: Joi.string().valid(...Object.values(AuditEntity)),
      limit: Joi.number().integer().min(1).max(100).default(25),
      cursor: Joi.string()
        .pattern(/^\d{1,15}_[a-f0-9]{24}$/)
        .messages({ "string.pattern.base": "Page cursor is not valid." }),
    });
    return commonValidator.validate({ query: schema }, req, res, next);
  }
}

export const auditEventValidator = new AuditEventValidator();

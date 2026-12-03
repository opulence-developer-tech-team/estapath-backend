import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { RequestSource } from "../utils/enum";
import { AuditEntity } from "./enum";
import { IListAuditEventsQuery } from "./interface";

class AuditEventValidator {
  public listQuery(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IListAuditEventsQuery>({
      entity: Joi.string().valid(...Object.values(AuditEntity)),
      limit: Joi.number().integer().min(1).max(200).default(50),
      before: Joi.date().iso(),
    });
    return commonValidator.validate(schema, RequestSource.Query, req, res, next);
  }
}

export const auditEventValidator = new AuditEventValidator();

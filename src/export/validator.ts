import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { BuyerStage } from "../buyer/enum";
import { BUYER_LIMITS } from "../buyer/constants";
import { IExportBuyersQuery } from "./interface";

class ExportValidator {
  // The buyers list's filters, so the file matches what is on screen.
  public buyers(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IExportBuyersQuery>({
      stage: Joi.string().valid(...Object.values(BuyerStage)),
      search: Joi.string().trim().max(BUYER_LIMITS.search).allow(""),
      assignedUserId: commonValidator.id("Team member"),
      unassigned: Joi.boolean(),
      enquiredFrom: Joi.date().iso().min("2000-01-01"),
    }).oxor("assignedUserId", "unassigned");
    return commonValidator.validate({ query: schema }, req, res, next);
  }
}

export const exportValidator = new ExportValidator();

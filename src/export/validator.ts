import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { BuyerStage } from "../buyer/enum";
import { BUYER_LIMITS } from "../buyer/constants";
import { IExportBuyersQuery, IExportPaymentsQuery } from "./interface";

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

  // An optional range of calendar dates, by the date the buyer paid.
  public payments(req: Request, res: Response, next: NextFunction) {
    const date = (label: string) => Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).messages({ "string.pattern.base": `${label} must be a date like 2026-01-15.` });
    const schema = Joi.object<IExportPaymentsQuery>({
      from: date("The first date"),
      to: date("The last date"),
    }).custom((value: IExportPaymentsQuery, helpers) => (value.from && value.to && value.from > value.to ? helpers.message({ custom: "The first date must be on or before the last date." }) : value));
    return commonValidator.validate({ query: schema }, req, res, next);
  }

  // No query keys: anything sent is refused.
  public sales(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ query: Joi.object({}) }, req, res, next);
  }
}

export const exportValidator = new ExportValidator();

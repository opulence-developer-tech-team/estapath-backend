import Joi from "joi";
import { NextFunction, Request, Response } from "express";
import { CALENDAR_DATE } from "../ledger/constants";
import { commonValidator } from "../utils/validator";
import { MetricKey } from "./enum";
import { NO_REP } from "./constants";
import { IPeriodQuery, IRowsQuery } from "./interface";
import { isRealDate } from "./period";

const date = (label: string) =>
  Joi.string()
    .pattern(CALENDAR_DATE)
    .custom((value: string, helpers) => (isRealDate(value) ? value : helpers.error("string.pattern.base")))
    .messages({ "string.pattern.base": `${label} must be a real date, like 2026-01-15.` });

const dates = {
  from: date("The first day"),
  to: date("The last day"),
};
const period = {
  ...dates,
  userId: Joi.alternatives().try(Joi.string().valid(NO_REP), commonValidator.id("Team member")),
};

class MetricsValidator {
  // For everyone's figures side by side: nobody is chosen.
  public dates(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ query: Joi.object<IPeriodQuery>(dates) }, req, res, next);
  }

  public period(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ query: Joi.object<IPeriodQuery>(period) }, req, res, next);
  }

  public rows(req: Request, res: Response, next: NextFunction) {
    const query = Joi.object<IRowsQuery>({
      ...period,
      metric: Joi.string()
        .valid(...Object.values(MetricKey))
        .required()
        .messages({ "any.required": "Please choose a figure.", "any.only": "Please choose a figure." }),
      page: Joi.number().integer().min(1).max(10_000).default(1),
    });
    return commonValidator.validate({ query }, req, res, next);
  }
}

export const metricsValidator = new MetricsValidator();

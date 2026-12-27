import Joi from "joi";
import { NextFunction, Request, Response } from "express";
import { commonValidator } from "../utils/validator";
import { BASELINE_MAX_COUNT, BASELINE_MAX_MINUTES, MONEY_FIELDS, MONTH } from "./constants";
import { BaselineField } from "./enum";
import { IBaselineParams, IBaselineQuery, ISaveBaselineInput } from "./interface";

// null, or left out: not known. Never read as 0.
const field = (name: BaselineField) => {
  if (MONEY_FIELDS.includes(name)) return commonValidator.minorUnits("The amount").allow(null);
  const max = name === BaselineField.AvgFirstContactMinutes ? BASELINE_MAX_MINUTES : BASELINE_MAX_COUNT;
  return Joi.number().strict().integer().min(0).max(max).allow(null).messages({
    "number.base": "Type a whole number, or leave it empty.",
    "number.integer": "Type a whole number, or leave it empty.",
    "number.min": "A figure can't be negative.",
    "number.max": "That figure is too large.",
  });
};

class MetricBaselineValidator {
  public list(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ query: Joi.object<IBaselineQuery>({ userId: commonValidator.id("Team member") }) }, req, res, next);
  }

  public save(req: Request, res: Response, next: NextFunction) {
    const params = Joi.object<IBaselineParams>({ month: Joi.string().pattern(MONTH).required().messages({ "string.pattern.base": "The month must look like 2026-05." }) });
    const body = Joi.object<ISaveBaselineInput>({
      userId: commonValidator.id("Team member").allow(null),
      version: Joi.number().strict().integer().min(0).required().messages({ "any.required": "Reload the page and try again." }),
      metrics: Joi.object(Object.fromEntries(Object.values(BaselineField).map((name) => [name, field(name)]))).required().messages({ "any.required": "Type the figures you know." }),
    });
    return commonValidator.validate({ params, body }, req, res, next);
  }
}

export const metricBaselineValidator = new MetricBaselineValidator();

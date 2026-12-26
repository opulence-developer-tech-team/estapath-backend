import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { dailyCursor } from "./rules";
import { IDailyListQuery } from "./interface";

class DailyListValidator {
  public list(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IDailyListQuery>({
      repId: commonValidator.id("Team member"),
      after: Joi.string().pattern(dailyCursor.pattern).messages({ "string.pattern.base": "Page cursor is not valid." }),
    });
    return commonValidator.validate({ query: schema }, req, res, next);
  }

  public open(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: commonValidator.idParams("Buyer") }, req, res, next);
  }
}

export const dailyListValidator = new DailyListValidator();

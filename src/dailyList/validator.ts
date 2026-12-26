import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { dailyCursor } from "./rules";
import { MessagePurpose } from "../timeline/enum";
import { MessageLanguage } from "../buyerMessage/enum";
import { IDailyListQuery, IOpenRowQuery } from "./interface";

class DailyListValidator {
  public list(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IDailyListQuery>({
      repId: commonValidator.id("Team member"),
      after: Joi.string().pattern(dailyCursor.pattern).messages({ "string.pattern.base": "Page cursor is not valid." }),
    });
    return commonValidator.validate({ query: schema }, req, res, next);
  }

  public open(req: Request, res: Response, next: NextFunction) {
    const query = Joi.object<IOpenRowQuery>({
      purpose: Joi.string().valid(...Object.values(MessagePurpose)),
      language: Joi.string().valid(...Object.values(MessageLanguage)),
    });
    return commonValidator.validate({ params: commonValidator.idParams("Buyer"), query }, req, res, next);
  }
}

export const dailyListValidator = new DailyListValidator();

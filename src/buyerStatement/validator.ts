import Joi from "joi";
import { NextFunction, Request, Response } from "express";
import { CALENDAR_DATE } from "../ledger/constants";
import { commonValidator } from "../utils/validator";
import { IStatementFileParams, IStatementQuery } from "./interface";

const day = Joi.object<IStatementQuery>({ asOf: Joi.string().pattern(CALENDAR_DATE).messages({ "string.pattern.base": "The date must look like 2026-01-15.", "string.empty": "Please choose a day." }) });

class BuyerStatementValidator {
  public read(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: commonValidator.idParams("Buyer"), query: day }, req, res, next);
  }

  public make(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: commonValidator.idParams("Buyer"), body: day }, req, res, next);
  }

  public file(req: Request, res: Response, next: NextFunction) {
    const params = Joi.object<IStatementFileParams>({ id: commonValidator.id("Buyer").required(), statementId: commonValidator.id("Statement").required() });
    return commonValidator.validate({ params }, req, res, next);
  }
}

export const buyerStatementValidator = new BuyerStatementValidator();

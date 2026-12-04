import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { ITestOutboxQuery } from "./interface";

class TestSupportValidator {
  public outbox(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<ITestOutboxQuery>({ email: commonValidator.email().required() });
    return commonValidator.validate({ query: schema }, req, res, next);
  }
}

export const testSupportValidator = new TestSupportValidator();

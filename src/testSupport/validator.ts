import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { IServerFault, IServerFaultsInput, ITestOutboxQuery } from "./interface";

class TestSupportValidator {
  public outbox(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<ITestOutboxQuery>({ email: commonValidator.email().required() });
    return commonValidator.validate({ query: schema }, req, res, next);
  }

  public serverFaults(req: Request, res: Response, next: NextFunction) {
    const fault = Joi.object<IServerFault>({
      path: Joi.string().pattern(/^\/[A-Za-z0-9/_*-]{1,200}$/).required(),
      status: Joi.number().integer().min(300).max(599),
      delayMs: Joi.number().integer().min(1).max(30_000),
      drop: Joi.boolean().valid(true),
      times: Joi.number().integer().min(1).max(100).required(),
    }).xor("status", "delayMs", "drop");
    const schema = Joi.object<IServerFaultsInput>({ faults: Joi.array().items(fault).max(20).required() });
    return commonValidator.validate({ body: schema }, req, res, next);
  }
}

export const testSupportValidator = new TestSupportValidator();

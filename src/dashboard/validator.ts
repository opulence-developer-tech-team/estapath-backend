import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";

class DashboardValidator {
  // No query keys: anything sent is refused.
  public summary(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ query: Joi.object({}) }, req, res, next);
  }
}

export const dashboardValidator = new DashboardValidator();

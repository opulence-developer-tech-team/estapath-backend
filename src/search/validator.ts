import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { SEARCH_QUERY } from "./constants";

class SearchValidator {
  // Only `q`, a plain string: arrays, objects (operators) and any other key
  // are refused.
  public search(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate(
      { query: Joi.object({ q: Joi.string().trim().min(SEARCH_QUERY.min).max(SEARCH_QUERY.max).required() }) },
      req,
      res,
      next
    );
  }
}

export const searchValidator = new SearchValidator();

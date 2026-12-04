import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { EstateStatus } from "./enum";
import { IEstateInput, IListEstatesQuery } from "./interface";

// The region is checked against the organisation's market in the controller
// (the validator doesn't know the market).
const estateBody = Joi.object<IEstateInput>({
  name: Joi.string().trim().min(2).max(120).required().messages({
    "any.required": "Estate name is required.",
    "string.empty": "Estate name is required.",
    "string.min": "Estate name must be at least 2 characters.",
    "string.max": "Estate name must be at most 120 characters.",
  }),
  location: Joi.object({
    region: Joi.string().trim().max(80).allow(""),
    city: Joi.string().trim().max(80).allow(""),
    area: Joi.string().trim().max(120).allow(""),
    address: Joi.string().trim().max(300).allow(""),
    // Links only: a javascript: or data: address is refused.
    mapUrl: Joi.string()
      .trim()
      .max(500)
      .uri({ scheme: ["https", "http"] })
      .allow("")
      .messages({ "string.uriCustomScheme": "The map link must start with https://.", "string.uri": "The map link must start with https://." }),
  }).default({}),
  description: Joi.string().trim().max(4000).allow(""),
});

class EstateValidator {
  public list(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IListEstatesQuery>({ status: Joi.string().valid(...Object.values(EstateStatus)) });
    return commonValidator.validate({ query: schema }, req, res, next);
  }

  public create(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ body: estateBody }, req, res, next);
  }

  public update(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ body: estateBody, params: commonValidator.idParams("Estate") }, req, res, next);
  }

  public estateId(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: commonValidator.idParams("Estate") }, req, res, next);
  }
}

export const estateValidator = new EstateValidator();

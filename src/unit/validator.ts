import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { UnitStatus, UnitType } from "./enum";
import { houseValidator } from "./house";
import { ICreateUnitInput, IListUnitsQuery, IUnitInput, IUnitStatusInput } from "./interface";

// The size unit is checked against the organisation's market in the controller.
const unitFields = {
  label: Joi.string().trim().min(1).max(40).required().messages({
    "any.required": "Plot or unit number is required.",
    "string.empty": "Plot or unit number is required.",
    "string.max": "Plot or unit number must be at most 40 characters.",
  }),
  type: Joi.string()
    .valid(...Object.values(UnitType))
    .required()
    .messages({ "any.only": "Please choose plot, house, apartment or other.", "any.required": "Please choose the type." }),
  size: Joi.object({
    value: Joi.number().greater(0).max(1_000_000_000).required().messages({
      "any.required": "Size is required.",
      "number.base": "Size must be a number.",
      "number.greater": "Size must be more than zero.",
    }),
    unit: Joi.string().trim().max(20).required().messages({ "any.required": "Please choose the size unit." }),
  })
    .required()
    .messages({ "any.required": "Size is required." }),
  priceMinor: commonValidator.minorUnits("Price").min(1).required().messages({ "number.min": "Price must be more than zero." }),
  house: houseValidator("type"),
};

class UnitValidator {
  public list(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IListUnitsQuery>({
      estateId: commonValidator.id("Estate").required(),
      status: Joi.string().valid(...Object.values(UnitStatus)),
    });
    return commonValidator.validate({ query: schema }, req, res, next);
  }

  public create(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<ICreateUnitInput>({ estateId: commonValidator.id("Estate").required(), ...unitFields });
    return commonValidator.validate({ body: schema }, req, res, next);
  }

  public update(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ body: Joi.object<IUnitInput>(unitFields), params: commonValidator.idParams("Unit") }, req, res, next);
  }

  // By hand only available ⇄ reserved; sold and allocated come from sales.
  public status(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IUnitStatusInput>({
      status: Joi.string()
        .valid(UnitStatus.Available, UnitStatus.Reserved)
        .required()
        .messages({ "any.only": "A unit can be set to available or reserved here; sold and allocated come from a sale." }),
    });
    return commonValidator.validate({ body: schema, params: commonValidator.idParams("Unit") }, req, res, next);
  }

  public unitId(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: commonValidator.idParams("Unit") }, req, res, next);
  }
}

export const unitValidator = new UnitValidator();

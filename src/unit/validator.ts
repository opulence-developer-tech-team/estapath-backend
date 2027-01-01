import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { UnitStatus, UnitType } from "./enum";
import { houseValidator } from "./house";
import { MANY_UNITS_MAX } from "./constants";
import { IChangePricesInput, ICreateManyUnitsInput, ICreateUnitInput, IListUnitsQuery, IUnitInput, IUnitSeen, IUnitStatusInput } from "./interface";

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

const TOO_MANY = `At most ${MANY_UNITS_MAX} plots or units can be saved at once.`;

class UnitValidator {
  // Doc 19 §A4. A number twice in the list, in any letter case, is refused
  // here: the database would refuse it too, without saying which.
  public createMany(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<ICreateManyUnitsInput>({
      estateId: commonValidator.id("Estate").required(),
      units: Joi.array()
        .items(Joi.object<IUnitInput>(unitFields))
        .min(1)
        .max(MANY_UNITS_MAX)
        .unique((a: IUnitInput, b: IUnitInput) => String(a.label).toLowerCase() === String(b.label).toLowerCase())
        .required()
        .messages({
          "any.required": "Please add at least one plot or unit.",
          "array.min": "Please add at least one plot or unit.",
          "array.max": TOO_MANY,
          "array.unique": "{{#value.label}} is in the list twice.",
        }),
    });
    return commonValidator.validate({ body: schema }, req, res, next);
  }

  public changePrices(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IChangePricesInput>({
      estateId: commonValidator.id("Estate").required(),
      priceMinor: unitFields.priceMinor,
      units: Joi.array()
        .items(Joi.object<IUnitSeen>({ id: commonValidator.id("Unit").required(), updatedAt: Joi.date().iso().required() }))
        .min(1)
        .max(MANY_UNITS_MAX)
        .unique("id")
        .required()
        .messages({
          "any.required": "Please choose at least one plot or unit.",
          "array.min": "Please choose at least one plot or unit.",
          "array.max": TOO_MANY,
          "array.unique": "The same plot or unit is in the list twice.",
        }),
    });
    return commonValidator.validate({ body: schema }, req, res, next);
  }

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

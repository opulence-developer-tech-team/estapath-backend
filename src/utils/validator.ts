import Joi from "joi";
import mongoose from "mongoose";
import { NextFunction, Request, Response } from "express";
import { utils } from ".";
import { MessageResponse, RequestSource } from "./enum";
import { IQueryId, IRequestSchemas, IValidatedInput } from "./interface";

// Shared by every module's validator class.
export const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/;

class CommonValidator {
  public objectId = (value: string, helpers: Joi.CustomHelpers) => {
    if (!mongoose.Types.ObjectId.isValid(value)) {
      return helpers.message({ custom: "Invalid ID format." });
    }
    return value;
  };

  public id = (label = "ID") =>
    Joi.string()
      .custom(this.objectId)
      .messages({ "any.required": `${label} is required.` });

  public email = () =>
    Joi.string().trim().lowercase().email().max(254).messages({
      "string.email": "Please enter a valid email address.",
      "string.empty": "Email is required.",
      "any.required": "Email is required.",
    });

  public password = (label = "Password") =>
    Joi.string()
      .min(8)
      .max(128)
      .regex(PASSWORD_REGEX)
      .messages({
        "any.required": `${label} is required.`,
        "string.empty": `${label} is required.`,
        "string.min": `${label} must be at least 8 characters long.`,
        "string.max": `${label} must be at most 128 characters long.`,
        "string.pattern.base": `${label} must contain at least one uppercase letter, one lowercase letter, and one number.`,
      });

  public confirmPassword = (ref: string) =>
    Joi.string()
      .valid(Joi.ref(ref))
      .messages({
        "any.required": "Confirm password is required.",
        "any.only": "Passwords do not match.",
      });

  public otp = () =>
    Joi.string()
      .trim()
      .length(6)
      .pattern(/^\d+$/)
      .messages({
        "any.required": "The code is required.",
        "string.empty": "The code is required.",
        "string.length": "The code must be 6 digits.",
        "string.pattern.base": "The code must contain only numbers.",
      });

  public personName = (label: string) =>
    Joi.string()
      .trim()
      .min(1)
      .max(60)
      .messages({
        "any.required": `${label} is required.`,
        "string.empty": `${label} is required.`,
        "string.max": `${label} must be at most 60 characters.`,
      });

  // Every validator method ends the same way (onaaga pattern): 400 with the
  // first message, or next(). The body, query and params are all checked at
  // once; a part the route doesn't declare must be empty, and unknown keys
  // are refused everywhere (Joi's default). An object where a string is
  // expected ({"$gt": ""}) fails here, so no operator reaches MongoDB.
  //
  // The validated values go to res.locals.input; the body also replaces
  // req.body. Express 5's req.query is read-only, so controllers read query
  // and params with utils.input(), never req.query or req.params.
  public validate(schemas: IRequestSchemas, req: Request, res: Response, next: NextFunction) {
    const input: Partial<IValidatedInput> = {};

    for (const source of Object.values(RequestSource)) {
      const schema = schemas[source] ?? EMPTY;
      const { error, value } = schema.validate(req[source] ?? {});
      if (error) {
        return utils.customResponse({
          status: 400,
          res,
          message: MessageResponse.Error,
          description: error.details[0].message,
          data: null,
        });
      }
      input[source] = value;
    }

    res.locals.input = input as IValidatedInput;
    req.body = input.body;
    return next();
  }

  // The body is the file's bytes (express.raw on the route), not JSON: the
  // other parts are checked, and the bytes are put back.
  public withBytes = (schemas: IRequestSchemas, empty: string) => (req: Request, res: Response, next: NextFunction) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      return utils.customResponse({ status: 400, res, message: MessageResponse.Error, description: empty, data: null });
    }
    const bytes: Buffer = req.body;
    req.body = {};
    return this.validate(schemas, req, res, () => {
      req.body = bytes;
      next();
    });
  };

  // For routes that take no input at all (cookies only).
  public none = (req: Request, res: Response, next: NextFunction) => this.validate({}, req, res, next);

  // An amount in minor units (kobo, cents): a whole JSON number, zero or
  // more. Strict, so "15000" as a string is refused, not converted.
  public minorUnits = (label: string) =>
    Joi.number()
      .strict()
      .integer()
      .min(0)
      .max(Number.MAX_SAFE_INTEGER)
      .messages({
        "any.required": `${label} is required.`,
        "number.base": `${label} must be a number.`,
        "number.integer": `${label} must be a whole number of minor units.`,
        "number.min": `${label} can't be negative.`,
        "number.max": `${label} is too large.`,
      });

  public idParams = (label: string) => Joi.object<IQueryId>({ id: this.id(label).required() });
}

// Nothing allowed: any key is "not allowed".
const EMPTY = Joi.object({});

export const commonValidator = new CommonValidator();

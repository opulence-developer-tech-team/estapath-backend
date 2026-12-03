import Joi from "joi";
import mongoose from "mongoose";
import { NextFunction, Request, Response } from "express";
import { utils } from ".";
import { MessageResponse, RequestSource } from "./enum";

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
  // first message, or next(). The validated value replaces the body so
  // trimming and lowercasing reach the controller; Express 5's req.query is
  // read-only, so query and params are checked but left as they are.
  public validate(schema: Joi.ObjectSchema, source: RequestSource, req: Request, res: Response, next: NextFunction) {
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

    if (source === RequestSource.Body) req.body = value;
    return next();
  }
}

export const commonValidator = new CommonValidator();

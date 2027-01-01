import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { marketConfig } from "../config/market";
import { IFirstStepsInput } from "../user/interface";
import { IEmailInput, IEmailVerifyInput, IFirstPasswordInput, ILoginInput, IResetPasswordInput, ISignUpInput } from "./interface";

// The company's own fields, the same by email and by Google.
export const companyFields = () => ({
  organizationName: Joi.string().trim().min(2).max(120).required().messages({
    "any.required": "Company name is required.",
    "string.empty": "Company name is required.",
    "string.min": "Company name must be at least 2 characters.",
    "string.max": "Company name must be at most 120 characters.",
  }),
  // Only countries with a market file can sign up (Q16).
  country: Joi.string()
    .trim()
    .uppercase()
    .valid(...marketConfig.countries())
    .required()
    .messages({
      "any.required": "Country is required.",
      "any.only": "Estapath is not yet available in this country.",
    }),
  currency: Joi.string()
    .trim()
    .uppercase()
    .custom((value, helpers) => (marketConfig.isCurrency(value) ? value : helpers.error("any.invalid")))
    .required()
    .messages({
      "any.required": "Currency is required.",
      "any.invalid": "Please choose a valid currency.",
    }),
  timezone: Joi.string()
    .trim()
    .custom((value, helpers) => (marketConfig.isTimezone(value) ? value : helpers.error("any.invalid")))
    .required()
    .messages({
      "any.required": "Time zone is required.",
      "any.invalid": "Please choose a valid time zone.",
    }),
});

class AuthValidator {
  public signUp(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<ISignUpInput>({
      ...companyFields(),
      firstName: commonValidator.personName("First name").required(),
      lastName: commonValidator.personName("Last name").required(),
      email: commonValidator.email().required(),
      password: commonValidator.password().required(),
      confirmPassword: commonValidator.confirmPassword("password").required(),
    });

    return commonValidator.validate({ body: schema }, req, res, next);
  }

  public verifyEmail(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IEmailVerifyInput>({
      email: commonValidator.email().required(),
      otp: commonValidator.otp().required(),
      password: Joi.string().max(128).messages({ "string.empty": "Password is required." }),
      newPassword: commonValidator.password("New password"),
      confirmPassword: commonValidator.confirmPassword("newPassword").when("newPassword", { is: Joi.exist(), then: Joi.required(), otherwise: Joi.forbidden() }),
    })
      .oxor("password", "newPassword")
      .messages({ "object.oxor": "Give the password you chose, or a new one, not both." });

    return commonValidator.validate({ body: schema }, req, res, next);
  }

  public email(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IEmailInput>({
      email: commonValidator.email().required(),
    });

    return commonValidator.validate({ body: schema }, req, res, next);
  }

  public login(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<ILoginInput>({
      email: commonValidator.email().required(),
      password: Joi.string().max(128).required().messages({
        "any.required": "Password is required.",
        "string.empty": "Password is required.",
      }),
    });

    return commonValidator.validate({ body: schema }, req, res, next);
  }

  public resetPassword(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IResetPasswordInput>({
      email: commonValidator.email().required(),
      otp: commonValidator.otp().required(),
      newPassword: commonValidator.password("New password").required(),
      confirmPassword: commonValidator.confirmPassword("newPassword").required(),
    });

    return commonValidator.validate({ body: schema }, req, res, next);
  }

  public firstPassword(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IFirstPasswordInput>({
      otp: commonValidator.otp().required(),
      newPassword: commonValidator.password("New password").required(),
      confirmPassword: commonValidator.confirmPassword("newPassword").required(),
    });

    return commonValidator.validate({ body: schema }, req, res, next);
  }

  public firstSteps(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IFirstStepsInput>({
      checklistHidden: Joi.boolean().strict().messages({ "boolean.base": "Say whether to hide the checklist." }),
      tourSeen: Joi.boolean().strict().valid(true).messages({ "boolean.base": "Say that the tour was seen.", "any.only": "Say that the tour was seen." }),
    })
      .or("checklistHidden", "tourSeen")
      .messages({ "object.missing": "Say what to change." });

    return commonValidator.validate({ body: schema }, req, res, next);
  }
}

export const authValidator = new AuthValidator();

import Joi from "joi";
import { NextFunction, Request, Response } from "express";
import { commonValidator } from "../utils/validator";
import { companyFields } from "../auth/validator";
import { IGoogleFinishInput, IGoogleReturnQuery, IGoogleStartInput, IPasswordInput } from "./interface";

const passwordSchema = () => Joi.object<IPasswordInput>({ password: Joi.string().max(128).required().messages({ "any.required": "Password is required.", "string.empty": "Password is required." }) });

class GoogleSignInValidator {
  // Any page may be asked for; one that isn't a path of our app is Home.
  public start(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IGoogleStartInput>({ redirectTo: Joi.string().allow("").max(2000) });
    return commonValidator.validate({ body: schema }, req, res, next);
  }

  // One or the other: the password once, or a company. The names only count
  // where Google gave none (finish.ts).
  public finish(req: Request, res: Response, next: NextFunction) {
    const company = Joi.object<IGoogleFinishInput>({ ...companyFields(), firstName: commonValidator.personName("First name"), lastName: commonValidator.personName("Last name") });
    return commonValidator.validate({ body: req.body?.password === undefined ? company : passwordSchema() }, req, res, next);
  }

  public password(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ body: passwordSchema() }, req, res, next);
  }

  // Google may add to its answer. Only these four are read; one that isn't a
  // single text of a usual length counts as missing.
  public return(req: Request, res: Response, next: NextFunction) {
    const one = (max: number) => Joi.any().custom((value: unknown) => (typeof value === "string" && value.length <= max ? value : undefined));
    const schema = Joi.object<IGoogleReturnQuery>({ code: one(2000), state: one(100), iss: one(200), error: one(200) }).unknown(true);
    return commonValidator.validate({ query: schema }, req, res, next);
  }
}

export const googleSignInValidator = new GoogleSignInValidator();

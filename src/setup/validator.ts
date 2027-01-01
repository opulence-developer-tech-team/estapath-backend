import Joi from "joi";
import { NextFunction, Request, Response } from "express";
import { commonValidator } from "../utils/validator";
import { SKIPPABLE_STEPS } from "./constants";
import { IChangeSetupInput } from "./interface";

class SetupValidator {
  // Either one step skipped (or asked again), or the whole list closed.
  public change(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IChangeSetupInput>({
      step: Joi.string()
        .valid(...SKIPPABLE_STEPS)
        .messages({ "any.only": "This step can't be skipped." }),
      skipped: Joi.boolean().strict().messages({ "boolean.base": "Say whether to skip this step." }),
      close: Joi.boolean().strict().valid(true).messages({ "any.only": "Say what to change." }),
    })
      .and("step", "skipped")
      .xor("step", "close")
      .messages({ "object.and": "Say whether to skip this step.", "object.missing": "Say what to change.", "object.xor": "Say what to change." });
    return commonValidator.validate({ body: schema }, req, res, next);
  }
}

export const setupValidator = new SetupValidator();

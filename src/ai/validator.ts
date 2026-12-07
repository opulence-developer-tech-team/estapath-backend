import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { AiImpactChange } from "./enum";
import { IAiImpactQuery, IEstateAiSwitchInput, IUsageQuery } from "./interface";
import { AiSuggestionStatus } from "../aiSuggestion/enum";
import { IAcceptSuggestionInput, IListSuggestionsQuery } from "../aiSuggestion/interface";

const estateParams = commonValidator.idParams("Estate");
const suggestionParams = commonValidator.idParams("Suggestion");

class AiValidator {
  public estateId(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: estateParams }, req, res, next);
  }

  public setEstateAi(req: Request, res: Response, next: NextFunction) {
    const body = Joi.object<IEstateAiSwitchInput>({
      enabled: Joi.boolean().strict().required().messages({ "any.required": "Say whether the AI is on or off.", "boolean.base": "Say whether the AI is on or off." }),
    });
    return commonValidator.validate({ body, params: estateParams }, req, res, next);
  }

  public impact(req: Request, res: Response, next: NextFunction) {
    const query = Joi.object<IAiImpactQuery>({
      change: Joi.string()
        .valid(...Object.values(AiImpactChange))
        .required(),
      targetId: commonValidator.id("Target").when("change", { is: AiImpactChange.ArchiveEstate, then: Joi.forbidden(), otherwise: Joi.required() }),
    });
    return commonValidator.validate({ query, params: estateParams }, req, res, next);
  }

  public listSuggestions(req: Request, res: Response, next: NextFunction) {
    const query = Joi.object<IListSuggestionsQuery>({
      estateId: commonValidator.id("Estate").required(),
      status: Joi.string().valid(...Object.values(AiSuggestionStatus)),
    });
    return commonValidator.validate({ query }, req, res, next);
  }

  public accept(req: Request, res: Response, next: NextFunction) {
    const body = Joi.object<IAcceptSuggestionInput>({
      question: Joi.string().trim().min(8).max(300).messages({
        "string.min": "The question must be at least 8 characters.",
        "string.max": "The question must be at most 300 characters.",
        "string.empty": "The question can't be empty.",
      }),
    });
    return commonValidator.validate({ body, params: suggestionParams }, req, res, next);
  }

  public suggestionId(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: suggestionParams }, req, res, next);
  }

  public usage(req: Request, res: Response, next: NextFunction) {
    const query = Joi.object<IUsageQuery>({
      month: Joi.string()
        .pattern(/^\d{4}-(0[1-9]|1[0-2])$/)
        .messages({ "string.pattern.base": "The month must look like 2026-12." }),
    });
    return commonValidator.validate({ query }, req, res, next);
  }
}

export const aiValidator = new AiValidator();

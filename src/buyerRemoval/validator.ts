import Joi from "joi";
import { NextFunction, Request, Response } from "express";
import { BUYER_LIMITS } from "../buyer/constants";
import { commonValidator } from "../utils/validator";
import { IQueryId } from "../utils/interface";
import { cursorUtil } from "../utils/cursor";
import { REMOVAL_LIMITS } from "./constants";
import { IListRemovalsQuery, IRemoveBuyerInput } from "./interface";

class BuyerRemovalValidator {
  private params = Joi.object<IQueryId>({ id: commonValidator.id("Buyer").required() });

  public buyerId = (req: Request, res: Response, next: NextFunction) => commonValidator.validate({ params: this.params }, req, res, next);

  public list = (req: Request, res: Response, next: NextFunction) =>
    commonValidator.validate(
      { query: Joi.object<IListRemovalsQuery>({ limit: Joi.number().integer().min(1).max(100).default(REMOVAL_LIMITS.page), cursor: cursorUtil.schema(), buyerId: commonValidator.id("Buyer") }) },
      req,
      res,
      next
    );

  // ?ids=a,b,c
  public gone = (req: Request, res: Response, next: NextFunction) =>
    commonValidator.validate({ query: Joi.object<{ ids: string }>({ ids: Joi.string().pattern(new RegExp(`^[a-f0-9]{24}(,[a-f0-9]{24}){0,${REMOVAL_LIMITS.gone - 1}}$`)).required() }) }, req, res, next);

  public open = (req: Request, res: Response, next: NextFunction) =>
    commonValidator.validate(
      {
        params: commonValidator.idParams("Record"),
        body: Joi.object<{ reason: string }>({ reason: Joi.string().trim().min(REMOVAL_LIMITS.reasonMin).max(REMOVAL_LIMITS.reason).required().messages({ "any.required": "Say why you need to open it.", "string.empty": "Say why you need to open it.", "string.min": "Say why in a few words." }) }),
      },
      req,
      res,
      next
    );

  public photo = (req: Request, res: Response, next: NextFunction) =>
    commonValidator.validate({ params: Joi.object<{ id: string; fileId: string }>({ id: commonValidator.id("Record").required(), fileId: commonValidator.id("Photo").required() }) }, req, res, next);

  public remove = (req: Request, res: Response, next: NextFunction) =>
    commonValidator.validate(
      {
        params: this.params,
        body: Joi.object<IRemoveBuyerInput>({
          name: Joi.string().trim().max(BUYER_LIMITS.name).required().messages({ "any.required": "Type the buyer's name to confirm.", "string.empty": "Type the buyer's name to confirm." }),
          version: Joi.date().iso().required().messages({ "any.required": "Open the buyer again before you remove their details." }),
        }),
      },
      req,
      res,
      next
    );
}

export const buyerRemovalValidator = new BuyerRemovalValidator();

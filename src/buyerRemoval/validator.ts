import Joi from "joi";
import { NextFunction, Request, Response } from "express";
import { BUYER_LIMITS } from "../buyer/constants";
import { commonValidator } from "../utils/validator";
import { IQueryId } from "../utils/interface";
import { IRemoveBuyerInput } from "./interface";

class BuyerRemovalValidator {
  private params = Joi.object<IQueryId>({ id: commonValidator.id("Buyer").required() });

  public buyerId = (req: Request, res: Response, next: NextFunction) => commonValidator.validate({ params: this.params }, req, res, next);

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

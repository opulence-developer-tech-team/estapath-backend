import Joi from "joi";
import { NextFunction, Request, Response } from "express";
import { commonValidator } from "../utils/validator";
import { ReceiptReason } from "./enum";
import { IMakeReceiptBody } from "./interface";

class IssuedReceiptValidator {
  public paymentId(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: commonValidator.idParams("Payment") }, req, res, next);
  }

  public make(req: Request, res: Response, next: NextFunction) {
    const body = Joi.object<IMakeReceiptBody>({ reason: Joi.string().valid(ReceiptReason.NamesPlot, ReceiptReason.NameCorrected) });
    return commonValidator.validate({ params: commonValidator.idParams("Payment"), body }, req, res, next);
  }

  public receiptId(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: commonValidator.idParams("Receipt") }, req, res, next);
  }
}

export const issuedReceiptValidator = new IssuedReceiptValidator();

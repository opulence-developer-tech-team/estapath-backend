import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { RECEIPT_LIMITS } from "./enum";
import { IReadReceiptBody } from "./interface";

class ReceiptValidator {
  // Exactly one thing to read: an uploaded receipt, or pasted alert text.
  public read(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IReadReceiptBody>({
      receiptFileId: commonValidator.id("Receipt"),
      text: Joi.string()
        .trim()
        .min(10)
        .max(RECEIPT_LIMITS.text)
        .messages({
          "string.empty": "Paste the bank alert first.",
          "string.min": "Paste the whole bank alert.",
          "string.max": `A bank alert can be at most ${RECEIPT_LIMITS.text} characters.`,
        }),
      buyerId: commonValidator.id("Buyer"),
    })
      .xor("receiptFileId", "text")
      .messages({ "object.missing": "Choose a receipt or paste a bank alert.", "object.xor": "Read a receipt or a bank alert, not both." });
    return commonValidator.validate({ body: schema }, req, res, next);
  }
}

export const receiptValidator = new ReceiptValidator();

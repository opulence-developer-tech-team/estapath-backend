import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { LEDGER_LIMITS } from "../ledger/constants";
import { PaymentList, PaymentMethod } from "./enum";
import { IListPaymentsQuery, IMatchBody, IRecordPaymentBody, IRefundBody, IReverseBody, IVerifyBody } from "./interface";

const params = commonValidator.idParams("Payment");

const calendarDate = (label: string) =>
  Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .required()
    .messages({ "any.required": `${label} is required.`, "string.empty": `${label} is required.`, "string.pattern.base": `${label} must be a date like 2026-01-15.` });

const amount = (label: string) =>
  commonValidator
    .minorUnits(label)
    .min(1)
    .required()
    .messages({ "number.min": `${label} must be more than zero.` });

const reason = (label: string) =>
  Joi.string()
    .trim()
    .min(3)
    .max(LEDGER_LIMITS.reason)
    .messages({ "any.required": label, "string.empty": label, "string.min": label, "string.max": `At most ${LEDGER_LIMITS.reason} characters.` });

const text = (label: string, max: number) =>
  Joi.string()
    .trim()
    .max(max)
    .allow("")
    .empty("")
    .messages({ "string.max": `${label} must be at most ${max} characters.` });

const method = Joi.string()
  .valid(...Object.values(PaymentMethod))
  .required()
  .messages({ "any.required": "Choose how it was paid.", "any.only": "Choose how it was paid." });

class PaymentValidator {
  public record(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IRecordPaymentBody>({
      amountMinor: amount("The amount"),
      paidAt: calendarDate("The payment date"),
      method,
      reference: text("The reference", LEDGER_LIMITS.reference),
      buyerId: commonValidator.id("Buyer"),
      saleId: commonValidator.id("Sale"),
      senderName: text("The sender's name", LEDGER_LIMITS.senderName),
      senderBank: text("The sender's bank", LEDGER_LIMITS.senderBank),
      senderAccountLast4: Joi.string()
        .pattern(/^\d{4}$/)
        .allow("")
        .empty("")
        .messages({ "string.pattern.base": "Enter the last 4 digits of the sender's account." }),
      receiptFileId: commonValidator.id("Receipt"),
      receiptSuggestionId: commonValidator.id("Receipt read"),
      confirmDuplicate: Joi.boolean(),
    });
    return commonValidator.validate({ body: schema }, req, res, next);
  }

  public list(req: Request, res: Response, next: NextFunction) {
    const query = Joi.object<IListPaymentsQuery>({
      // Optional: without it, the list the payments page opens on (doc 10 §8).
      list: Joi.string()
        .valid(...Object.values(PaymentList))
        .messages({ "any.only": "Choose a list." }),
    });
    return commonValidator.validate({ query }, req, res, next);
  }

  public paymentId(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params }, req, res, next);
  }

  public confirm(req: Request, res: Response, next: NextFunction) {
    // A correction names the outcome it replaces and says why.
    const schema = Joi.object<IVerifyBody>({
      supersedesEventId: commonValidator.id("The outcome being corrected"),
      reason: reason("Please say why.").when("supersedesEventId", { is: Joi.exist(), then: Joi.required() }),
    });
    return commonValidator.validate({ body: schema, params }, req, res, next);
  }

  public reject(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IVerifyBody>({
      supersedesEventId: commonValidator.id("The outcome being corrected"),
      reason: reason("Please say why the payment is rejected.").required(),
    });
    return commonValidator.validate({ body: schema, params }, req, res, next);
  }

  public match(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IMatchBody>({
      buyerId: commonValidator.id("Buyer").required(),
      saleId: commonValidator.id("Sale"),
      supersedesEventId: commonValidator.id("The match being changed"),
      reason: reason("Please say why the match is changing.").when("supersedesEventId", { is: Joi.exist(), then: Joi.required() }),
    });
    return commonValidator.validate({ body: schema, params }, req, res, next);
  }

  public reverse(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IReverseBody>({
      amountMinor: amount("The amount"),
      reason: reason("Please say why the payment is being reversed.").required(),
    });
    return commonValidator.validate({ body: schema, params }, req, res, next);
  }

  public refund(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IRefundBody>({
      amountMinor: amount("The amount"),
      method,
      payoutReference: Joi.string()
        .trim()
        .min(1)
        .max(LEDGER_LIMITS.payoutReference)
        .required()
        .messages({
          "any.required": "Please enter the payout reference.",
          "string.empty": "Please enter the payout reference.",
          "string.max": `The payout reference must be at most ${LEDGER_LIMITS.payoutReference} characters.`,
        }),
      paidOutAt: calendarDate("The payout date"),
      reason: reason("Please say why the money is being refunded.").required(),
      fromInstalments: Joi.boolean().strict().default(false),
    });
    return commonValidator.validate({ body: schema, params }, req, res, next);
  }
}

export const paymentValidator = new PaymentValidator();

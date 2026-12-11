import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { planFields } from "../paymentPlan/validator";
import { LostReason } from "../buyer/enum";
import { LEDGER_LIMITS } from "../ledger/constants";
import { CancelBuyerStage } from "./enum";
import { SALE_TEXT } from "./constants";
import { IApplyUnappliedInput } from "../ledger/interface";
import { ICancelSaleBody, ICreateSaleBody, IListSalesQuery, IPlanChangeBody, IReallocateBody, ISalePositionQuery, ITermsBody } from "./interface";
import { HistoryView } from "../ledger/enum";

const params = commonValidator.idParams("Sale");

const calendarDate = (label: string) =>
  Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .required()
    .messages({ "any.required": `${label} is required.`, "string.empty": `${label} is required.`, "string.pattern.base": `${label} must be a date like 2026-01-15.` });

// Custom terms: the payment plan's own rules, with a name of their own
// optional ("Custom terms").
export const terms = Joi.object<ITermsBody>({
  ...planFields,
  name: Joi.string().trim().min(2).max(80).default(SALE_TEXT.customTermsName).messages({
    "string.min": "The terms' name must be at least 2 characters.",
    "string.max": "The terms' name must be at most 80 characters.",
  }),
});

// A payment plan of the unit's estate, or custom terms: exactly one.
const termsFields = {
  paymentPlanId: commonValidator.id("Payment plan"),
  terms,
};
export const oneTerms = (schema: Joi.ObjectSchema) =>
  schema.xor("paymentPlanId", "terms").messages({
    "object.missing": "Choose a payment plan or enter custom terms.",
    "object.xor": "Choose a payment plan or enter custom terms, not both.",
  });

const price = (label: string) => commonValidator.minorUnits(label).min(1).messages({ "number.min": `${label} must be more than zero.` });

const reason = (label: string) =>
  Joi.string()
    .trim()
    .min(3)
    .max(LEDGER_LIMITS.reason)
    .required()
    .messages({ "any.required": label, "string.empty": label, "string.min": label, "string.max": `At most ${LEDGER_LIMITS.reason} characters.` });

const saleFields = {
  buyerId: commonValidator.id("Buyer").required(),
  unitId: commonValidator.id("Unit").required(),
  priceMinor: price("The price"),
  saleDate: calendarDate("The sale date"),
  firstDueDate: calendarDate("The first due date"),
  ...termsFields,
};

const planChangeFields = {
  priceMinor: price("The price").required(),
  firstDueDate: calendarDate("The first due date"),
  ...termsFields,
};

class SaleValidator {
  public list(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ query: Joi.object<IListSalesQuery>({ buyerId: commonValidator.id("Buyer").required() }) }, req, res, next);
  }

  public preview(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ body: oneTerms(Joi.object<ICreateSaleBody>(saleFields)) }, req, res, next);
  }

  public create(req: Request, res: Response, next: NextFunction) {
    const schema = oneTerms(Joi.object<ICreateSaleBody>({ ...saleFields, applyUnapplied: Joi.boolean().strict().default(false) }));
    return commonValidator.validate({ body: schema }, req, res, next);
  }

  public saleId(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params }, req, res, next);
  }

  public planChangePreview(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ body: oneTerms(Joi.object<IPlanChangeBody>(planChangeFields)), params }, req, res, next);
  }

  public planChange(req: Request, res: Response, next: NextFunction) {
    const schema = oneTerms(Joi.object<IPlanChangeBody>({ ...planChangeFields, reason: reason("Please say why the plan is changing.") }));
    return commonValidator.validate({ body: schema, params }, req, res, next);
  }

  public cancel(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<ICancelSaleBody>({
      reason: reason("Please say why the sale is cancelled."),
      buyerStage: Joi.string()
        .valid(...Object.values(CancelBuyerStage))
        .messages({ "any.only": "Choose Negotiation or Lost for the buyer." }),
      lostReason: Joi.string()
        .valid(...Object.values(LostReason))
        .when("buyerStage", { is: CancelBuyerStage.Lost, then: Joi.required(), otherwise: Joi.forbidden() })
        .messages({ "any.required": "Please choose why the buyer was lost.", "any.unknown": "Only a lost buyer has a reason.", "any.only": "Please choose why the buyer was lost." }),
    });
    return commonValidator.validate({ body: schema, params }, req, res, next);
  }

  public position(req: Request, res: Response, next: NextFunction) {
    const query = Joi.object<ISalePositionQuery>({
      asOf: calendarDate("The date"),
      view: Joi.string()
        .valid(...Object.values(HistoryView))
        .default(HistoryView.AsCorrected)
        .messages({ "any.only": "Choose as recorded or as corrected." }),
    });
    return commonValidator.validate({ query, params }, req, res, next);
  }

  public applyUnapplied(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<Omit<IApplyUnappliedInput, "saleId">>({
      expectedMinor: price("The amount").required(),
    });
    return commonValidator.validate({ body: schema, params }, req, res, next);
  }

  // Q28: Owner/Admin moves money between two instalments of the sale.
  public reallocate(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IReallocateBody>({
      fromInstalmentId: commonValidator.id("The instalment to move money from").required(),
      toInstalmentId: commonValidator.id("The instalment to move money to").required(),
      amountMinor: price("The amount").required(),
      reason: reason("Please say why the money is being moved."),
    });
    return commonValidator.validate({ body: schema, params }, req, res, next);
  }
}

export const saleValidator = new SaleValidator();

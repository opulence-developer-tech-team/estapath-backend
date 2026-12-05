import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { DepositType, InstalmentAmountRule, PlanFrequency } from "./enum";
import { ICreatePaymentPlanInput, IListPaymentPlansQuery, IPaymentPlanActiveInput, IPaymentPlanInput } from "./interface";

// Each choice brings its own amount, and only that one: a fixed deposit has
// depositMinor, a percentage deposit has depositBasisPoints; a fixed
// instalment has instalmentAmountMinor, an equal split has none.
export const planFields = {
  name: Joi.string().trim().min(2).max(80).required().messages({
    "any.required": "Plan name is required.",
    "string.empty": "Plan name is required.",
    "string.min": "Plan name must be at least 2 characters.",
    "string.max": "Plan name must be at most 80 characters.",
  }),
  depositType: Joi.string()
    .valid(...Object.values(DepositType))
    .required()
    .messages({ "any.only": "Please choose a fixed or percentage deposit.", "any.required": "Please choose the deposit type." }),
  depositMinor: Joi.when("depositType", {
    is: DepositType.Fixed,
    then: commonValidator.minorUnits("Deposit").required(),
    otherwise: Joi.forbidden(),
  }),
  depositBasisPoints: Joi.when("depositType", {
    is: DepositType.Percent,
    then: Joi.number().strict().integer().min(0).max(10_000).required().messages({
      "any.required": "Deposit percentage is required.",
      "number.base": "Deposit percentage must be a number.",
      "number.integer": "Deposit percentage can have at most two decimal places.",
      "number.min": "Deposit percentage can't be negative.",
      "number.max": "Deposit percentage can't be more than 100%.",
    }),
    otherwise: Joi.forbidden(),
  }),
  instalmentCount: Joi.number().strict().integer().min(0).max(240).required().messages({
    "any.required": "Number of instalments is required.",
    "number.base": "Number of instalments must be a number.",
    "number.integer": "Number of instalments must be a whole number.",
    "number.min": "Number of instalments can't be negative.",
    "number.max": "At most 240 instalments (20 years of monthly payments).",
  }),
  instalmentAmountRule: Joi.string()
    .valid(...Object.values(InstalmentAmountRule))
    .required()
    .messages({ "any.only": "Please choose how the instalments are worked out.", "any.required": "Please choose how the instalments are worked out." }),
  instalmentAmountMinor: Joi.when("instalmentAmountRule", {
    is: InstalmentAmountRule.FixedAmount,
    then: commonValidator.minorUnits("Instalment amount").min(1).required().messages({ "number.min": "Instalment amount must be more than zero." }),
    otherwise: Joi.forbidden(),
  }),
  frequency: Joi.string()
    .valid(...Object.values(PlanFrequency))
    .default(PlanFrequency.Monthly)
    .messages({ "any.only": "Instalments are monthly." }),
};

class PaymentPlanValidator {
  public list(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IListPaymentPlansQuery>({ estateId: commonValidator.id("Estate").required() });
    return commonValidator.validate({ query: schema }, req, res, next);
  }

  public create(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<ICreatePaymentPlanInput>({ estateId: commonValidator.id("Estate").required(), ...planFields });
    return commonValidator.validate({ body: schema }, req, res, next);
  }

  public update(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ body: Joi.object<IPaymentPlanInput>(planFields), params: commonValidator.idParams("Payment plan") }, req, res, next);
  }

  public active(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IPaymentPlanActiveInput>({
      isActive: Joi.boolean().strict().required().messages({ "any.required": "Please say whether the plan is offered." }),
    });
    return commonValidator.validate({ body: schema, params: commonValidator.idParams("Payment plan") }, req, res, next);
  }

  public planId(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: commonValidator.idParams("Payment plan") }, req, res, next);
  }
}

export const paymentPlanValidator = new PaymentPlanValidator();

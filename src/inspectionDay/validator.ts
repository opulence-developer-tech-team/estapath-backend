import Joi from "joi";
import { NextFunction, Request, Response } from "express";
import { INSPECTION_LIMITS } from "../inspection/constants";
import { commonValidator } from "../utils/validator";
import { INSPECTION_DAY } from "./constants";
import { EarlierVisit } from "./enum";
import { IAddBuyer, IAddBuyersInput, ICancelDayInput, IChangeDayInput, IDayBuyerParams, IGuestsInput, IListDaysQuery, IMakeDayInput, ITakeOffInput } from "./interface";

const params = commonValidator.idParams("Group day");
const buyerParams = Joi.object<IDayBuyerParams>({ id: commonValidator.id("Group day").required(), buyerId: commonValidator.id("Buyer").required() });

const guests = Joi.number()
  .strict()
  .integer()
  .min(0)
  .max(INSPECTION_LIMITS.guests)
  .messages({ "any.required": "How many come with them?", "number.base": "How many come with them?", "number.integer": "How many come with them?", "number.min": "How many come with them?", "number.max": `At most ${INSPECTION_LIMITS.guests} can come with one buyer.` });

const dayFields = {
  startsAt: Joi.date().iso().required().messages({ "any.required": "Please choose the date and time.", "date.base": "Please choose a valid date and time.", "date.format": "Please choose a valid date and time." }),
  meetingPoint: Joi.string().trim().min(1).max(INSPECTION_DAY.meetingPoint).required().messages({
    "any.required": "Please say where buyers should meet.",
    "string.empty": "Please say where buyers should meet.",
    "string.max": `The meeting point must be at most ${INSPECTION_DAY.meetingPoint} characters.`,
  }),
  inChargeUserId: commonValidator.id("Team member").required().messages({ "any.required": "Please choose who is in charge." }),
  seats: Joi.number()
    .strict()
    .integer()
    .min(1)
    .max(INSPECTION_DAY.maxSeats)
    .allow(null)
    .messages({ "number.base": "Seats must be a whole number.", "number.integer": "Seats must be a whole number.", "number.min": "There must be at least 1 seat.", "number.max": `At most ${INSPECTION_DAY.maxSeats} seats.` }),
  note: Joi.string().trim().max(INSPECTION_DAY.note).allow("").messages({ "string.max": `The note must be at most ${INSPECTION_DAY.note} characters.` }),
};

const reason = Joi.string().trim().max(INSPECTION_DAY.reason).messages({ "any.required": "Please say why the day is cancelled.", "string.empty": "Please say why the day is cancelled.", "string.max": `The reason must be at most ${INSPECTION_DAY.reason} characters.` });

class InspectionDayValidator {
  public list(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ query: Joi.object<IListDaysQuery>({ estateId: commonValidator.id("Estate") }) }, req, res, next);
  }

  public dayId(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params }, req, res, next);
  }

  public make(req: Request, res: Response, next: NextFunction) {
    const body = Joi.object<IMakeDayInput>({ estateId: commonValidator.id("Estate").required().messages({ "any.required": "Please choose the estate." }), ...dayFields });
    return commonValidator.validate({ body }, req, res, next);
  }

  public change(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params, body: Joi.object<IChangeDayInput>({ ...dayFields, version: Joi.number().integer().min(1).required() }) }, req, res, next);
  }

  public cancel(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params, body: Joi.object<ICancelDayInput>({ reason: reason.min(1).required() }) }, req, res, next);
  }

  public add(req: Request, res: Response, next: NextFunction) {
    const body = Joi.object<IAddBuyersInput>({
      buyers: Joi.array()
        .items(Joi.object<IAddBuyer>({ buyerId: commonValidator.id("Buyer").required(), guests: guests.default(0), earlierVisit: Joi.string().valid(...Object.values(EarlierVisit)) }))
        .min(1)
        .max(INSPECTION_DAY.addAtOnce)
        .unique("buyerId")
        .required()
        .messages({ "any.required": "Please choose the buyers to add.", "array.min": "Please choose the buyers to add.", "array.max": `Add at most ${INSPECTION_DAY.addAtOnce} buyers at a time.`, "array.unique": "The same buyer is on this list twice." }),
    });
    return commonValidator.validate({ params, body }, req, res, next);
  }

  public guests(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: buyerParams, body: Joi.object<IGuestsInput>({ guests: guests.required() }) }, req, res, next);
  }

  public takeOff(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: buyerParams, body: Joi.object<ITakeOffInput>({ reason: reason.allow("") }) }, req, res, next);
  }
}

export const inspectionDayValidator = new InspectionDayValidator();

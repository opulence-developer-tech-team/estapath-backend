import Joi from "joi";
import { NextFunction, Request, Response } from "express";
import { BUYER_LIMITS, MANUAL_SOURCES } from "../buyer/constants";
import { INSPECTION_LIMITS } from "../inspection/constants";
import { InspectionStatus } from "../inspection/enum";
import { commonValidator } from "../utils/validator";
import { INSPECTION_DAY } from "./constants";
import { DayMark, EarlierVisit } from "./enum";
import { IAddBuyer, IAddBuyersInput, IArriveInput, ICancelDayInput, IChangeDayInput, ICloseDayInput, IDayBuyerParams, IFindArrivalInput, IGateInput, IGuestsInput, IListDaysQuery, IMakeDayInput, IMarkInput, ITakeOffInput, IToldInput, IUndoInput } from "./interface";

const params = commonValidator.idParams("Group day");
const buyerParams = Joi.object<IDayBuyerParams>({ id: commonValidator.id("Group day").required(), buyerId: commonValidator.id("Buyer").required() });

const guests = Joi.number()
  .strict()
  .integer()
  .min(0)
  .max(INSPECTION_LIMITS.guests)
  .messages({ "any.required": "How many come with them?", "number.base": "How many come with them?", "number.integer": "How many come with them?", "number.min": "How many come with them?", "number.max": `At most ${INSPECTION_LIMITS.guests} can come with one buyer.` });

const seen = Joi.string().valid(...Object.values(InspectionStatus)).required();
const BAD_PHONE = "Please enter a valid phone number.";
const phone = Joi.string().trim().min(1).max(30).pattern(/^[\d\s+().-]+$/).messages({ "any.required": "Please enter a phone number.", "string.empty": "Please enter a phone number.", "string.max": BAD_PHONE, "string.pattern.base": BAD_PHONE });
const NEW_BUYER = { is: Joi.exist(), then: Joi.forbidden(), otherwise: Joi.required() };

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

  public buyer(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: buyerParams }, req, res, next);
  }

  public told(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: buyerParams, body: Joi.object<IToldInput>({ version: Joi.number().strict().integer().min(1).required() }) }, req, res, next);
  }

  public mark(req: Request, res: Response, next: NextFunction) {
    const body = Joi.object<IMarkInput>({
      buyerId: commonValidator.id("Buyer").required(),
      mark: Joi.string().valid(...Object.values(DayMark)).required(),
      seen,
      // Never negative: a tap can't be in the future. A year at most, so it
      // stays a date; what is too old is refused with the reason.
      tappedAgoMs: Joi.number().strict().integer().min(0).max(INSPECTION_LIMITS.aheadMs).required(),
    });
    return commonValidator.validate({ params, body }, req, res, next);
  }

  public undo(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: buyerParams, body: Joi.object<IUndoInput>({ seen }) }, req, res, next);
  }

  public findArrival(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params, body: Joi.object<IFindArrivalInput>({ phone: phone.required() }) }, req, res, next);
  }

  public arrive(req: Request, res: Response, next: NextFunction) {
    const body = Joi.object<IArriveInput>({
      guests: guests.default(0),
      buyerId: commonValidator.id("Buyer"),
      phone: phone.when("buyerId", NEW_BUYER),
      name: Joi.string().trim().min(1).max(BUYER_LIMITS.name).when("buyerId", NEW_BUYER).messages({ "any.required": "Please enter their name.", "string.empty": "Please enter their name.", "string.max": `Name must be at most ${BUYER_LIMITS.name} characters.` }),
      source: Joi.string().valid(...MANUAL_SOURCES).when("buyerId", NEW_BUYER).messages({ "any.required": "Please choose how they heard about you.", "any.only": "Please choose how they heard about you." }),
      assignedUserId: commonValidator.id("Team member").allow(null),
    });
    return commonValidator.validate({ params, body }, req, res, next);
  }

  public close(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params, body: Joi.object<ICloseDayInput>({ markRest: Joi.boolean().strict().required() }) }, req, res, next);
  }

  public gate(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params, body: Joi.object<IGateInput>({ userId: commonValidator.id("Team member").allow(null).required() }) }, req, res, next);
  }
}

export const inspectionDayValidator = new InspectionDayValidator();

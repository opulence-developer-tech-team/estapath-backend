import Joi from "joi";
import { ClientSession } from "mongoose";
import { AppError } from "../utils/error";
import { MessageResponse } from "../utils/enum";
import { zonedTime } from "../utils/zonedTime";
import { BUYER_LIMITS } from "./constants";
import { BuyerStage, FollowUpChoice } from "./enum";
import { IBuyer, IFollowUpInput, ISeenFollowUp } from "./interface";
import { setNextAction } from "./nextAction";

const CHANGED = "This buyer's next follow-up was changed a moment ago. Check it and try again.";

type FollowUp = Pick<IBuyer, "nextAction" | "nextActionAt">;

/**
 * An overdue follow-up, everywhere it is shown or counted: its calendar day,
 * in the organisation's time zone, is before today. One due at 9 this
 * morning is still due today at 11. A lost buyer has none.
 */
export const isOverdueFollowUp = (buyer: Pick<IBuyer, "nextActionAt" | "stage">, now: Date, timeZone: string) =>
  Boolean(buyer.nextActionAt && buyer.stage !== BuyerStage.Lost && zonedTime.calendarDate(buyer.nextActionAt, timeZone) < zonedTime.calendarDate(now, timeZone));

/** The same rule as a query on buyers. */
export const overdueFollowUpQuery = (now: Date, timeZone: string) => ({ nextActionAt: { $lt: zonedTime.startOfDay(now, timeZone) }, stage: { $ne: BuyerStage.Lost } });

/** A follow-up already set for a later day (15 §4.2, correction 3.4). */
export const isLaterFollowUp = (buyer: FollowUp, now: Date, timeZone: string) =>
  Boolean(buyer.nextActionAt && zonedTime.calendarDate(buyer.nextActionAt, timeZone) > zonedTime.calendarDate(now, timeZone));

const sameAsSeen = (buyer: FollowUp, seen: ISeenFollowUp) =>
  (buyer.nextAction ?? null) === (seen.nextAction || null) && (buyer.nextActionAt?.getTime() ?? null) === (seen.nextActionAt?.getTime() ?? null);

// 409 with the follow-up as it is now, when it isn't the one the person saw (15 §4.5).
export const checkSeen = (buyer: FollowUp, seen: ISeenFollowUp) => {
  if (sameAsSeen(buyer, seen)) return;
  throw new AppError(409, CHANGED, MessageResponse.FollowUpChanged, { nextAction: buyer.nextAction ?? null, nextActionAt: buyer.nextActionAt ?? null });
};

/**
 * The next follow-up chosen after a contact or a visit (15 §4.2). "Keep"
 * changes nothing. Anything else replaces what is there: one set for a later
 * day only when the request names it, and never one the person didn't see.
 */
export const applyFollowUp = async (buyer: IBuyer, input: IFollowUpInput, context: { now: Date; timeZone: string; afterContact: boolean }, session: ClientSession) => {
  if (input.choice === FollowUpChoice.Keep) return false;
  if (input.seen) checkSeen(buyer, input.seen);
  else if (isLaterFollowUp(buyer, context.now, context.timeZone)) checkSeen(buyer, { nextAction: null, nextActionAt: null });
  const next = input.choice === FollowUpChoice.Set ? { nextAction: input.nextAction, nextActionAt: input.nextActionAt } : {};
  return setNextAction(buyer, next, session, {}, { afterContact: context.afterContact });
};

export const seenSchema = Joi.object<ISeenFollowUp>({
  nextAction: Joi.string().trim().max(BUYER_LIMITS.nextAction * 2).allow("", null).required(),
  nextActionAt: Joi.date().iso().allow(null).required(),
});

const onlyWhenSet = <T extends Joi.Schema>(schema: T) => Joi.when("choice", { is: FollowUpChoice.Set, then: schema, otherwise: Joi.forbidden() });

export const followUpSchema = Joi.object<IFollowUpInput>({
  choice: Joi.string()
    .valid(...Object.values(FollowUpChoice))
    .required()
    .messages({ "any.required": "Please choose the next follow-up.", "any.only": "Please choose the next follow-up." }),
  nextAction: onlyWhenSet(
    Joi.string().trim().min(1).max(BUYER_LIMITS.nextAction).required().messages({
      "any.required": "Please write the next action.",
      "string.empty": "Please write the next action.",
      "string.max": `The next action must be at most ${BUYER_LIMITS.nextAction} characters.`,
    })
  ),
  nextActionAt: onlyWhenSet(
    Joi.date().iso().min("2000-01-01").max("2100-01-01").required().messages({ "any.required": "Please choose when.", "date.base": "Please choose a valid date.", "date.format": "Please choose a valid date." })
  ),
  seen: seenSchema,
});

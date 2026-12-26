import Joi from "joi";
import { NextFunction, Request, Response } from "express";
import { followUpSchema } from "../buyer/followUp";
import { DraftSource, MessageChannel, MessagePurpose } from "../timeline/enum";
import { commonValidator } from "../utils/validator";
import { MESSAGE_LIMITS } from "./constants";
import { MessageAnswer, MessageLanguage } from "./enum";
import { IAnswerInput, IDraftInput, INotSentParams, IOpenedInput } from "./interface";

const DAY_MS = 86_400_000;
const key = Joi.string().guid({ version: "uuidv4", separator: "-" }).lowercase().required().messages({ "any.required": "The message's key is missing.", "string.guid": "The message's key is not valid." });
const message = {
  purpose: Joi.string().valid(...Object.values(MessagePurpose)).required(),
  channel: Joi.string().valid(...Object.values(MessageChannel)).required(),
  words: Joi.string().trim().min(1).max(MESSAGE_LIMITS.text).required().messages({
    "any.required": "Please write the message.",
    "string.empty": "Please write the message.",
    "string.max": `The message must be at most ${MESSAGE_LIMITS.text} characters.`,
  }),
  source: Joi.string().valid(...Object.values(DraftSource)).required(),
  edited: Joi.boolean().strict().required(),
  draftId: commonValidator.id("Draft"),
};
const openedAt = Joi.date()
  .iso()
  .required()
  .custom((value: Date, helpers) => {
    const now = Date.now();
    return value.getTime() > now + MESSAGE_LIMITS.clockSlackMs || value.getTime() < now - MESSAGE_LIMITS.questionDays * DAY_MS ? helpers.error("date.range") : value;
  })
  .messages({ "date.range": "This message was opened too long ago to log." });

class BuyerMessageValidator {
  public opened(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IOpenedInput>({ key, ...message });
    return commonValidator.validate({ body: schema, params: commonValidator.idParams("Buyer") }, req, res, next);
  }

  public draft(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IDraftInput>({ purpose: Joi.string().valid(...Object.values(MessagePurpose)), language: Joi.string().valid(...Object.values(MessageLanguage)) });
    return commonValidator.validate({ body: schema, params: commonValidator.idParams("Buyer") }, req, res, next);
  }

  public answer(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IAnswerInput>({
      key,
      answer: Joi.string().valid(...Object.values(MessageAnswer)).required().messages({ "any.required": "Please say whether you sent it.", "any.only": "Please say whether you sent it." }),
      followUp: Joi.when("answer", { is: MessageAnswer.Sent, then: followUpSchema.required().messages({ "any.required": "Please choose the next follow-up." }), otherwise: Joi.forbidden() }),
      message: Joi.object({ ...message, openedAt }),
    });
    return commonValidator.validate({ body: schema, params: commonValidator.idParams("Buyer") }, req, res, next);
  }

  public notSent(req: Request, res: Response, next: NextFunction) {
    const params = Joi.object<INotSentParams>({ id: commonValidator.id("Buyer").required(), eventId: commonValidator.id("Message").required() });
    return commonValidator.validate({ params }, req, res, next);
  }
}

export const buyerMessageValidator = new BuyerMessageValidator();

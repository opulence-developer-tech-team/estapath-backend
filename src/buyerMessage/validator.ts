import Joi from "joi";
import { NextFunction, Request, Response } from "express";
import { followUpSchema } from "../buyer/followUp";
import { DayPurpose, DraftSource, MessageChannel, MessagePurpose, PaperPurpose } from "../timeline/enum";
import { commonValidator } from "../utils/validator";
import { MESSAGE_LIMITS } from "./constants";
import { MessageAnswer, MessageLanguage } from "./enum";
import { IAnswerInput, IDraftInput, INotSentParams, IOpenedInput } from "./interface";

const DAY_MS = 86_400_000;
const key = Joi.string().guid({ version: "uuidv4", separator: "-" }).lowercase().required().messages({ "any.required": "The message's key is missing.", "string.guid": "The message's key is not valid." });
// Only a message that carries a paper may name one (17 §A6), and only a file
// goes through the share sheet.
const PAPERS = Object.values(PaperPurpose);
const RECEIPTS = [PaperPurpose.PaymentReceipt, PaperPurpose.ReceiptNotValid];
// And only one about a group day names the day (17 §B6).
const DAYS = Object.values(DayPurpose);
const forDay = (schema: Joi.Schema) => Joi.when("purpose", { is: Joi.valid(...DAYS), then: schema.required(), otherwise: Joi.forbidden() });
const forPaper = <T extends Joi.Schema>(schema: T) => Joi.when("purpose", { is: Joi.valid(...PAPERS), then: schema, otherwise: Joi.forbidden() });
const words = (longest: number) =>
  Joi.string().trim().min(1).max(longest).required().messages({
    "any.required": "Please write the message.",
    "string.empty": "Please write the message.",
    "string.max": `The message must be at most ${longest} characters.`,
  });
const message = {
  purpose: Joi.string().valid(...Object.values(MessagePurpose), ...PAPERS, ...DAYS).required(),
  channel: Joi.string()
    .valid(...Object.values(MessageChannel))
    .when("purpose", { is: Joi.valid(PaperPurpose.PaymentReceipt, PaperPurpose.BuyerStatement), otherwise: Joi.invalid(MessageChannel.Shared) })
    .required(),
  issuedReceiptId: Joi.when("purpose", { is: Joi.valid(...RECEIPTS), then: commonValidator.id("Receipt").required(), otherwise: Joi.forbidden() }),
  statementId: Joi.when("purpose", { is: PaperPurpose.BuyerStatement, then: commonValidator.id("Statement").required(), otherwise: Joi.forbidden() }),
  inspectionDayId: forDay(commonValidator.id("Group day")),
  dayVersion: forDay(Joi.number().strict().integer().min(1)),
  buyerAsked: forPaper(Joi.boolean().strict()),
  words: Joi.when("purpose", { is: Joi.valid(...PAPERS), then: words(MESSAGE_LIMITS.paperText), otherwise: words(MESSAGE_LIMITS.text) }),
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

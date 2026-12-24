import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { cursorUtil } from "../utils/cursor";
import { DateOrder } from "../importBatch/enum";
import { ChatSenderRole } from "./enum";
import { CHAT_LIMITS } from "./constants";
import { IChatDecisionInput, IConfirmChatInput, IImportedMessagesQuery, IPasteChatInput, IRemoveChatInput, ISuggestionParams, IUploadChatQuery } from "./interface";
import { BuyerStage, LostReason } from "../buyer/enum";
import { BUYER_LIMITS } from "../buyer/constants";

const params = commonValidator.idParams("Chat import");
const buyerParams = commonValidator.idParams("Buyer");
const suggestionParams = Joi.object<ISuggestionParams>({ id: commonValidator.id("Chat import").required(), sid: commonValidator.id("Suggestion").required() });

class ChatImportValidator {
  // The file's bytes are the body; the buyer and the file's name are in the query.
  public upload = commonValidator.withBytes(
    {
      query: Joi.object<IUploadChatQuery>({
        buyerId: commonValidator.id("Buyer").required(),
        name: Joi.string().trim().max(200).allow(""),
      }),
    },
    "Choose the chat file to upload."
  );

  public paste(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IPasteChatInput>({
      buyerId: commonValidator.id("Buyer").required(),
      text: Joi.string()
        .min(1)
        .max(CHAT_LIMITS.pastedChars)
        .required()
        .messages({
          "any.required": "Paste the chat first.",
          "string.empty": "Paste the chat first.",
          "string.max": `Pasted text can be at most ${CHAT_LIMITS.pastedChars.toLocaleString("en")} characters. Export the chat as a file instead.`,
        }),
    });
    return commonValidator.validate({ body: schema }, req, res, next);
  }

  public confirm(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IConfirmChatInput>({
      roles: Joi.array()
        .items(
          Joi.object({
            index: Joi.number().integer().min(0).max(CHAT_LIMITS.senders - 1).required(),
            role: Joi.string()
              .valid(...Object.values(ChatSenderRole))
              .required(),
          })
        )
        .min(1)
        .max(CHAT_LIMITS.senders)
        .required()
        .messages({ "any.required": "Choose who each person in the chat is." }),
      dateOrder: Joi.string().valid(...Object.values(DateOrder)),
      timezone: Joi.string().max(64),
    });
    return commonValidator.validate({ body: schema, params }, req, res, next);
  }

  public remove(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IRemoveChatInput>({
      reason: Joi.string()
        .trim()
        .min(3)
        .max(CHAT_LIMITS.removeReason)
        .required()
        .messages({ "any.required": "Say why you are removing it.", "string.empty": "Say why you are removing it.", "string.min": "Say why you are removing it." }),
    });
    return commonValidator.validate({ body: schema, params }, req, res, next);
  }

  // Accept, with what the person changed first (13 §6). Which keys a kind
  // takes, and each value, is checked by the decision service.
  public accept(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IChatDecisionInput>({
      text: Joi.string().trim().min(1).max(CHAT_LIMITS.summaryChars).messages({
        "string.empty": "Please write the summary.",
        "string.max": `The summary must be at most ${CHAT_LIMITS.summaryChars} characters.`,
      }),
      stage: Joi.string().valid(...Object.values(BuyerStage)),
      lostReason: Joi.string().valid(...Object.values(LostReason)),
      lostNote: Joi.string().trim().max(BUYER_LIMITS.lostNote).allow(""),
      nextAction: Joi.string().trim().min(1).max(BUYER_LIMITS.nextAction).messages({
        "string.empty": "Please write the next action.",
        "string.max": `The next action must be at most ${BUYER_LIMITS.nextAction} characters.`,
      }),
      nextActionAt: Joi.date().iso().min("2000-01-01").max("2100-01-01").allow(null).messages({ "date.base": "Please choose a real date.", "date.format": "Please choose a real date." }),
      value: Joi.alternatives().try(
        Joi.string().trim().max(BUYER_LIMITS.interestNotes),
        Joi.object({ budgetMinMinor: Joi.number().integer().min(0).allow(null), budgetMaxMinor: Joi.number().integer().min(0).allow(null) })
      ),
    });
    return commonValidator.validate({ body: schema, params: suggestionParams }, req, res, next);
  }

  public reject(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: suggestionParams }, req, res, next);
  }

  public importId(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params }, req, res, next);
  }

  public buyerId(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: buyerParams }, req, res, next);
  }

  public messages(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IImportedMessagesQuery>({
      limit: Joi.number().integer().min(1).max(100).default(CHAT_LIMITS.pageSize),
      cursor: cursorUtil.schema(),
    });
    return commonValidator.validate({ query: schema, params: buyerParams }, req, res, next);
  }
}

export const chatImportValidator = new ChatImportValidator();

import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { cursorUtil } from "../utils/cursor";
import { DateOrder } from "../importBatch/enum";
import { ChatSenderRole } from "./enum";
import { CHAT_LIMITS } from "./constants";
import { IConfirmChatInput, IImportedMessagesQuery, IPasteChatInput, IRemoveChatInput, IUploadChatQuery } from "./interface";

const params = commonValidator.idParams("Chat import");
const buyerParams = commonValidator.idParams("Buyer");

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

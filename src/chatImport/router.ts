import { NextFunction, Request, Response, Router } from "express";
import config from "../config";
import { fileBody } from "../middleware/file_body";
import { requestContext } from "../utils/requestContext";
import { utils } from "../utils";
import { MessageResponse } from "../utils/enum";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { idempotencyKey } from "../middleware/idempotency";
import { chatImportController } from "./controller";
import { chatImportValidator } from "./validator";
import { CHAT_LIMITS } from "./constants";

export const ChatImportRouter = Router();

const handle = (fn: Function) => utils.wrapAsync(fn.bind(chatImportController));

// A chat export (.txt or .zip) up to 20 MB; too large is 413 in words (13 §3.3).
const rawFile = (req: Request, res: Response, next: NextFunction) =>
  fileBody(CHAT_LIMITS.uploadBytes)(req, res, (error?: { type?: string }) => {
    if (error?.type === "entity.too.large") {
      const megabytes = Math.round(CHAT_LIMITS.uploadBytes / (1024 * 1024));
      return utils.customResponse({ status: 413, res, message: MessageResponse.Error, description: `A chat file can be at most ${megabytes} MB.`, data: null });
    }
    // The clock for saving starts once the file is here, as for imports.
    if (!error) requestContext.setDeadline(Date.now() + config.http.writeDeadlineMs);
    next(error);
  });

// Every person in the organisation may import a chat for a buyer they can
// see; the service checks the buyer's scope (a rep: only their own).
ChatImportRouter.use(isAuth, isVerified);

/**
 * @route POST /api/v1/chat-imports?buyerId=&name=
 * @desc Upload a WhatsApp export (.txt or .zip); it is read, and nothing is saved to the buyer until who is who is confirmed
 * @access Owner/Admin; sales reps (their assigned buyers)
 */
ChatImportRouter.post("/", [rawFile, chatImportValidator.upload, idempotencyKey], handle(chatImportController.upload));

/**
 * @route POST /api/v1/chat-imports/paste
 * @desc Paste a chat's text instead of a file
 * @access Owner/Admin; sales reps (their assigned buyers)
 */
ChatImportRouter.post("/paste", [chatImportValidator.paste, idempotencyKey], handle(chatImportController.paste));

/**
 * @route GET /api/v1/chat-imports/:id
 * @desc One import: who is who, counts, progress, what was read, accepted suggestions
 * @access Owner/Admin; sales reps (their assigned buyers)
 */
ChatImportRouter.get("/:id", [chatImportValidator.importId], handle(chatImportController.get));

/**
 * @route POST /api/v1/chat-imports/:id/confirm
 * @desc Confirm who is who; the messages are then saved to the buyer
 * @access Owner/Admin; sales reps (their assigned buyers)
 */
ChatImportRouter.post("/:id/confirm", [chatImportValidator.confirm, idempotencyKey], handle(chatImportController.confirm));

/**
 * @route POST /api/v1/chat-imports/:id/discard
 * @desc Discard an import before it is confirmed; its file is deleted at once
 * @access Owner/Admin; sales reps (their assigned buyers)
 */
ChatImportRouter.post("/:id/discard", [chatImportValidator.importId, idempotencyKey], handle(chatImportController.discard));

/**
 * @route POST /api/v1/chat-imports/:id/remove
 * @desc Remove a saved import, with a reason: its messages stop showing and are never read again
 * @access Owner/Admin; the rep who made it while the buyer is theirs
 */
ChatImportRouter.post("/:id/remove", [chatImportValidator.remove, idempotencyKey], handle(chatImportController.remove));

/**
 * @route POST /api/v1/chat-imports/:id/suggestions/:sid/accept
 * @desc Accept one AI suggestion, changed first or as it is; the change goes through the service that owns the field
 * @access Owner/Admin; sales reps (their assigned buyers)
 */
ChatImportRouter.post("/:id/suggestions/:sid/accept", [chatImportValidator.accept, idempotencyKey], handle(chatImportController.accept));

/**
 * @route POST /api/v1/chat-imports/:id/suggestions/:sid/reject
 * @desc Reject one AI suggestion; nothing changes
 * @access Owner/Admin; sales reps (their assigned buyers)
 */
ChatImportRouter.post("/:id/suggestions/:sid/reject", [chatImportValidator.reject, idempotencyKey], handle(chatImportController.reject));

/**
 * @route POST /api/v1/chat-imports/:id/done
 * @desc Finish the review; the original file is deleted 30 days later
 * @access Owner/Admin; sales reps (their assigned buyers)
 */
ChatImportRouter.post("/:id/done", [chatImportValidator.importId, idempotencyKey], handle(chatImportController.done));

/**
 * @route POST /api/v1/chat-imports/:id/read-again
 * @desc Have Estapath AI read the chat again, after it was unavailable or over the limit
 * @access Owner/Admin; sales reps (their assigned buyers)
 */
ChatImportRouter.post("/:id/read-again", [chatImportValidator.importId, idempotencyKey], handle(chatImportController.readAgain));

import { Router } from "express";
import { utils } from "../utils";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { requireRole } from "../middleware/require_role";
import { Role } from "../user/enum";
import { buyerController } from "./controller";
import { buyerValidator } from "./validator";
import { idempotencyKey, idempotencyKeyOnly } from "../middleware/idempotency";
import { buyerMessageController } from "../buyerMessage/controller";
import { buyerMessageValidator } from "../buyerMessage/validator";
import { chatImportController } from "../chatImport/controller";
import { chatImportValidator } from "../chatImport/validator";
import { buyerRemovalController } from "../buyerRemoval/controller";
import { buyerRemovalValidator } from "../buyerRemoval/validator";

export const BuyerRouter = Router();

const owner = requireRole(Role.OwnerAdmin);

BuyerRouter.use(isAuth, isVerified);

/**
 * @route GET /api/v1/buyers?stage=&search=&assignedUserId=&unassigned=&imported=&limit=&cursor=
 * @desc Buyers, recently changed first, with the count per stage
 * @access Owner/Admin (all buyers); sales reps (their assigned buyers)
 */
BuyerRouter.get("/", [buyerValidator.list], utils.wrapAsync(buyerController.list.bind(buyerController)));

/**
 * @route POST /api/v1/buyers
 * @desc Add a buyer by hand; a phone number already used stops it (Q34)
 * @access Signed-in users (a sales rep's new buyer is assigned to them)
 */
BuyerRouter.post("/", [buyerValidator.create, idempotencyKey], utils.wrapAsync(buyerController.create.bind(buyerController)));

/**
 * @route GET /api/v1/buyers/:id
 * @desc One buyer
 * @access Owner/Admin; the assigned sales rep
 */
BuyerRouter.get("/:id", [buyerValidator.buyerId], utils.wrapAsync(buyerController.get.bind(buyerController)));

/**
 * @route GET /api/v1/buyers/:id/timeline?limit=&cursor=
 * @desc The buyer's timeline, newest first
 * @access Owner/Admin; the assigned sales rep
 */
BuyerRouter.get("/:id/timeline", [buyerValidator.timeline], utils.wrapAsync(buyerController.timeline.bind(buyerController)));

/**
 * @route GET /api/v1/buyers/:id/chat-imports
 * @desc The buyer's chat imports, newest first
 * @access Owner/Admin; sales reps (their assigned buyers)
 */
BuyerRouter.get("/:id/chat-imports", [chatImportValidator.buyerId], utils.wrapAsync(chatImportController.listForBuyer.bind(chatImportController)));

/**
 * @route GET /api/v1/buyers/:id/imported-messages?limit=&cursor=
 * @desc The buyer's imported WhatsApp messages, newest first (not removed imports)
 * @access Owner/Admin; sales reps (their assigned buyers)
 */
BuyerRouter.get("/:id/imported-messages", [chatImportValidator.messages], utils.wrapAsync(chatImportController.messages.bind(chatImportController)));

/**
 * @route PATCH /api/v1/buyers/:id
 * @desc Change a buyer's details
 * @access Owner/Admin; the assigned sales rep
 */
BuyerRouter.patch("/:id", [buyerValidator.update], utils.wrapAsync(buyerController.update.bind(buyerController)));

/**
 * @route PATCH /api/v1/buyers/:id/stage
 * @desc Move a buyer between Enquiry and Negotiation, or to Lost with a reason
 * @access Owner/Admin; the assigned sales rep
 */
BuyerRouter.patch("/:id/stage", [buyerValidator.stage], utils.wrapAsync(buyerController.setStage.bind(buyerController)));

/**
 * @route PATCH /api/v1/buyers/:id/assignment
 * @desc Assign the buyer to a team member, or to nobody
 * @access Owner/Admin
 */
BuyerRouter.patch("/:id/assignment", [owner, buyerValidator.assign], utils.wrapAsync(buyerController.assign.bind(buyerController)));

/**
 * @route PATCH /api/v1/buyers/:id/next-action
 * @desc Set or clear the next action and its date
 * @access Owner/Admin; the assigned sales rep
 */
BuyerRouter.patch("/:id/next-action", [buyerValidator.nextAction], utils.wrapAsync(buyerController.setNextAction.bind(buyerController)));

/**
 * @route POST /api/v1/buyers/:id/opt-out/undo
 * @desc Undo "asked not to be contacted", with a reason (13 §6.6)
 * @access Owner/Admin; the assigned sales rep
 */
BuyerRouter.post("/:id/opt-out/undo", [buyerValidator.undoOptOut, idempotencyKey], utils.wrapAsync(buyerController.undoOptOut.bind(buyerController)));

/**
 * @route PATCH /api/v1/buyers/:id/switches
 * @desc Turn sales automation or payment reminders on or off, or pause reminders until a day (reminders need a sale)
 * @access Owner/Admin; the assigned sales rep
 */
BuyerRouter.patch("/:id/switches", [buyerValidator.switches], utils.wrapAsync(buyerController.setSwitches.bind(buyerController)));

/**
 * @route POST /api/v1/buyers/:id/notes
 * @desc Add a staff-only note to the buyer's timeline
 * @access Owner/Admin; the assigned sales rep
 */
BuyerRouter.post("/:id/notes", [buyerValidator.note, idempotencyKey], utils.wrapAsync(buyerController.addNote.bind(buyerController)));

/**
 * @route POST /api/v1/buyers/:id/notes/:noteId/hide
 * @desc Hide a note from the timeline (the note is kept; a "hidden" event is added)
 * @access The note's author, while they can see the buyer
 */
BuyerRouter.post("/:id/notes/:noteId/hide", [buyerValidator.hideNote], utils.wrapAsync(buyerController.hideNote.bind(buyerController)));

/**
 * @route POST /api/v1/buyers/:id/calls
 * @desc Log a call made or taken outside Estapath
 * @access Owner/Admin; the assigned sales rep
 */
BuyerRouter.post("/:id/calls", [buyerValidator.call, idempotencyKey], utils.wrapAsync(buyerController.logCall.bind(buyerController)));

/**
 * @route POST /api/v1/buyers/:id/message-drafts
 * @desc Estapath AI's wording for a message, made once for the same facts; no draft when the plain message stands (15 §6, §10)
 * @access Owner/Admin; the assigned sales rep
 */
BuyerRouter.post("/:id/message-drafts", [buyerMessageValidator.draft, idempotencyKeyOnly], utils.wrapAsync(buyerMessageController.draft.bind(buyerMessageController)));

/**
 * @route POST /api/v1/buyers/:id/messages/opened
 * @desc A message was opened in WhatsApp or SMS: checks again that the buyer may be contacted, and keeps the question "Did you send it?" (15 §7.3, §8.2)
 * @access Owner/Admin; the assigned sales rep
 */
BuyerRouter.post("/:id/messages/opened", [buyerMessageValidator.opened, idempotencyKey], utils.wrapAsync(buyerMessageController.opened.bind(buyerMessageController)));

/**
 * @route POST /api/v1/buyers/:id/messages/answer
 * @desc "Yes, I sent it" logs the message and sets the next follow-up; "Not sent" logs nothing (15 §8.1)
 * @access Owner/Admin; the assigned sales rep
 */
BuyerRouter.post("/:id/messages/answer", [buyerMessageValidator.answer, idempotencyKey], utils.wrapAsync(buyerMessageController.answer.bind(buyerMessageController)));

/**
 * @route POST /api/v1/buyers/:id/messages/:eventId/not-sent
 * @desc Correct a message logged by mistake: it stays, marked as not sent (15 §8.3)
 * @access Owner/Admin; the person who logged it, while they can see the buyer
 */
BuyerRouter.post("/:id/messages/:eventId/not-sent", [buyerMessageValidator.notSent, idempotencyKey], utils.wrapAsync(buyerMessageController.markNotSent.bind(buyerMessageController)));

/**
 * @route PATCH /api/v1/buyers/:id/campaign
 * @desc Link the buyer to a campaign found in their message, or chosen
 * @access Owner/Admin; the assigned sales rep
 */
BuyerRouter.patch("/:id/campaign", [buyerValidator.campaign], utils.wrapAsync(buyerController.linkCampaign.bind(buyerController)));

/**
 * @route DELETE /api/v1/buyers/:id
 * @desc Remove a buyer (soft delete)
 * @access Owner/Admin
 */
BuyerRouter.delete("/:id", [owner, buyerValidator.buyerId], utils.wrapAsync(buyerController.remove.bind(buyerController)));

/**
 * @route GET /api/v1/buyers/:id/removal
 * @desc What removing this buyer's personal details would do, and what stands in the way
 * @access Owner/Admin
 */
BuyerRouter.get("/:id/removal", [owner, buyerRemovalValidator.buyerId], utils.wrapAsync(buyerRemovalController.preview.bind(buyerRemovalController)));

/**
 * @route POST /api/v1/buyers/:id/removal
 * @desc Remove their personal details for good; their name is typed to confirm (Idempotency-Key header)
 * @access Owner/Admin
 */
BuyerRouter.post("/:id/removal", [owner, buyerRemovalValidator.remove, idempotencyKey], utils.wrapAsync(buyerRemovalController.remove.bind(buyerRemovalController)));

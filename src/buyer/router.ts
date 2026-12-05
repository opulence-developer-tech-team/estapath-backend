import { Router } from "express";
import { utils } from "../utils";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { requireRole } from "../middleware/require_role";
import { Role } from "../user/enum";
import { buyerController } from "./controller";
import { buyerValidator } from "./validator";

export const BuyerRouter = Router();

const owner = requireRole(Role.OwnerAdmin);

BuyerRouter.use(isAuth, isVerified);

/**
 * @route GET /api/v1/buyers?stage=&search=&assignedUserId=&unassigned=&limit=&cursor=
 * @desc Buyers, recently changed first, with the count per stage
 * @access Owner/Admin (all buyers); sales reps (their assigned buyers)
 */
BuyerRouter.get("/", [buyerValidator.list], utils.wrapAsync(buyerController.list.bind(buyerController)));

/**
 * @route POST /api/v1/buyers
 * @desc Add a buyer by hand; a phone number already used stops it (Q34)
 * @access Signed-in users (a sales rep's new buyer is assigned to them)
 */
BuyerRouter.post("/", [buyerValidator.create], utils.wrapAsync(buyerController.create.bind(buyerController)));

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
 * @route PATCH /api/v1/buyers/:id/switches
 * @desc Turn sales automation or payment reminders on or off (reminders need a sale)
 * @access Owner/Admin; the assigned sales rep
 */
BuyerRouter.patch("/:id/switches", [buyerValidator.switches], utils.wrapAsync(buyerController.setSwitches.bind(buyerController)));

/**
 * @route DELETE /api/v1/buyers/:id
 * @desc Remove a buyer (soft delete)
 * @access Owner/Admin
 */
BuyerRouter.delete("/:id", [owner, buyerValidator.buyerId], utils.wrapAsync(buyerController.remove.bind(buyerController)));

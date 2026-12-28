import { Router } from "express";
import { utils } from "../utils";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { idempotencyKey } from "../middleware/idempotency";
import { inspectionDayController } from "./controller";
import { inspectionDayValidator } from "./validator";

// Group inspection days (17 Part B).
export const InspectionDayRouter = Router();

InspectionDayRouter.use(isAuth, isVerified);

const handle = (fn: Function) => utils.wrapAsync(fn.bind(inspectionDayController));

/**
 * @route GET /api/v1/inspection-days?estateId=
 * @desc Open days, the soonest first, then the latest that ended
 * @access Everyone on the team
 */
InspectionDayRouter.get("/", [inspectionDayValidator.list], handle(inspectionDayController.list));

/**
 * @route POST /api/v1/inspection-days
 * @desc Plan a group day (Idempotency-Key header)
 * @access Owner/Admin
 */
InspectionDayRouter.post("/", [inspectionDayValidator.make, idempotencyKey], handle(inspectionDayController.make));

/**
 * @route GET /api/v1/inspection-days/:id
 * @desc The day and the buyers this person may see on it
 * @access Everyone on the team; a rep sees their own buyers
 */
InspectionDayRouter.get("/:id", [inspectionDayValidator.dayId], handle(inspectionDayController.get));

/**
 * @route PATCH /api/v1/inspection-days/:id
 * @desc Change the time, meeting point, person in charge, seats or note; every visit moves with it
 * @access Owner/Admin
 */
InspectionDayRouter.patch("/:id", [inspectionDayValidator.change], handle(inspectionDayController.change));

/**
 * @route POST /api/v1/inspection-days/:id/cancel
 * @desc Call the day off, with the reason (Idempotency-Key header)
 * @access Owner/Admin
 */
InspectionDayRouter.post("/:id/cancel", [inspectionDayValidator.cancel, idempotencyKey], handle(inspectionDayController.cancel));

/**
 * @route POST /api/v1/inspection-days/:id/buyers
 * @desc Put 1 to 50 buyers on the day; each gets its own answer (Idempotency-Key header)
 * @access Owner/Admin; a sales rep, for their own buyers
 */
InspectionDayRouter.post("/:id/buyers", [inspectionDayValidator.add, idempotencyKey], handle(inspectionDayController.add));

/**
 * @route PATCH /api/v1/inspection-days/:id/buyers/:buyerId
 * @desc How many come with this buyer
 * @access Owner/Admin; the buyer's sales rep
 */
InspectionDayRouter.patch("/:id/buyers/:buyerId", [inspectionDayValidator.guests], handle(inspectionDayController.guests));

/**
 * @route POST /api/v1/inspection-days/:id/buyers/:buyerId/take-off
 * @desc They aren't coming: the visit is cancelled and their seats are free (Idempotency-Key header)
 * @access Owner/Admin; the buyer's sales rep
 */
InspectionDayRouter.post("/:id/buyers/:buyerId/take-off", [inspectionDayValidator.takeOff, idempotencyKey], handle(inspectionDayController.takeOff));

/**
 * @route GET /api/v1/inspection-days/:id/buyers/:buyerId/message
 * @desc What to say to this buyer now: an invitation, that the day changed, or that it is off
 * @access Owner/Admin; the buyer's sales rep
 */
InspectionDayRouter.get("/:id/buyers/:buyerId/message", [inspectionDayValidator.buyer], handle(inspectionDayController.message));

/**
 * @route POST /api/v1/inspection-days/:id/buyers/:buyerId/told
 * @desc "I've told them" about the change, some other way (Idempotency-Key header)
 * @access Owner/Admin; the buyer's sales rep
 */
InspectionDayRouter.post("/:id/buyers/:buyerId/told", [inspectionDayValidator.told, idempotencyKey], handle(inspectionDayController.told));

/**
 * @route POST /api/v1/inspection-days/:id/marks
 * @desc Came or Didn't come, for one buyer; one kept on a phone may arrive late (Idempotency-Key header)
 * @access Owner/Admin; the buyer's sales rep; whoever has the gate list
 */
InspectionDayRouter.post("/:id/marks", [inspectionDayValidator.mark, idempotencyKey], handle(inspectionDayController.mark));

/**
 * @route POST /api/v1/inspection-days/:id/buyers/:buyerId/undo
 * @desc A mark made by mistake; someone who arrived without a booking leaves the day (Idempotency-Key header)
 * @access Owner/Admin; the buyer's sales rep; whoever has the gate list
 */
InspectionDayRouter.post("/:id/buyers/:buyerId/undo", [inspectionDayValidator.undo, idempotencyKey], handle(inspectionDayController.undo));

/**
 * @route POST /api/v1/inspection-days/:id/arrivals/find
 * @desc Whose number somebody at the gate gave; saves nothing (a POST keeps the number out of the address)
 * @access Everyone on the team
 */
InspectionDayRouter.post("/:id/arrivals/find", [inspectionDayValidator.findArrival], handle(inspectionDayController.findArrival));

/**
 * @route POST /api/v1/inspection-days/:id/arrivals
 * @desc Someone else came: on the list and Came, with the buyer when they are new (Idempotency-Key header)
 * @access Everyone on the team, for buyers they may mark
 */
InspectionDayRouter.post("/:id/arrivals", [inspectionDayValidator.arrive, idempotencyKey], handle(inspectionDayController.arrive));

/**
 * @route POST /api/v1/inspection-days/:id/close
 * @desc Close the day; those not marked become Didn't come, or are left to their reps (Idempotency-Key header)
 * @access Owner/Admin; the person in charge
 */
InspectionDayRouter.post("/:id/close", [inspectionDayValidator.close, idempotencyKey], handle(inspectionDayController.close));

/**
 * @route POST /api/v1/inspection-days/:id/reopen
 * @desc Open a closed day again (Idempotency-Key header)
 * @access Owner/Admin
 */
InspectionDayRouter.post("/:id/reopen", [inspectionDayValidator.dayId, idempotencyKey], handle(inspectionDayController.reopen));

/**
 * @route PATCH /api/v1/inspection-days/:id/gate
 * @desc Who can mark everyone on this day; nobody turns it off
 * @access Owner/Admin
 */
InspectionDayRouter.patch("/:id/gate", [inspectionDayValidator.gate], handle(inspectionDayController.gate));

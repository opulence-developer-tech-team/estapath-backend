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

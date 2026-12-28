import { Router } from "express";
import { utils } from "../utils";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { inspectionController } from "./controller";
import { inspectionValidator } from "./validator";
import { idempotencyKey } from "../middleware/idempotency";

export const InspectionRouter = Router();

InspectionRouter.use(isAuth, isVerified);

/**
 * @route GET /api/v1/inspections?buyerId=&status=&from=&to=&limit=
 * @desc Inspections: upcoming soonest first, or one buyer's newest first
 * @access Owner/Admin (all); sales reps (their assigned buyers')
 */
InspectionRouter.get("/", [inspectionValidator.list], utils.wrapAsync(inspectionController.list.bind(inspectionController)));

/**
 * @route POST /api/v1/inspections
 * @desc Book a site visit or video tour; the buyer moves to Inspection scheduled
 * @access Owner/Admin; the buyer's assigned sales rep
 */
InspectionRouter.post("/", [inspectionValidator.schedule, idempotencyKey], utils.wrapAsync(inspectionController.schedule.bind(inspectionController)));

/**
 * @route GET /api/v1/inspections/:id
 * @desc One inspection
 * @access Owner/Admin; the buyer's assigned sales rep
 */
InspectionRouter.get("/:id", [inspectionValidator.inspectionId], utils.wrapAsync(inspectionController.get.bind(inspectionController)));

/**
 * @route PATCH /api/v1/inspections/:id
 * @desc Change the time, estate, unit, type or who handles it (while still scheduled)
 * @access Owner/Admin; the buyer's assigned sales rep
 */
InspectionRouter.patch("/:id", [inspectionValidator.reschedule], utils.wrapAsync(inspectionController.reschedule.bind(inspectionController)));

/**
 * @route PATCH /api/v1/inspections/:id/status
 * @desc Completed (with the outcome), no-show or cancelled (with the reason)
 * @access Owner/Admin; the buyer's assigned sales rep
 */
InspectionRouter.patch("/:id/status", [inspectionValidator.status], utils.wrapAsync(inspectionController.setStatus.bind(inspectionController)));

/**
 * @route PATCH /api/v1/inspections/:id/outcome
 * @desc 7b (17 §B4): how it went, for a completed inspection that has no
 * outcome yet; once
 * @access Owner/Admin; the buyer's assigned sales rep
 */
InspectionRouter.patch("/:id/outcome", [inspectionValidator.addOutcome], utils.wrapAsync(inspectionController.addOutcome.bind(inspectionController)));

/**
 * @route POST /api/v1/inspections/:id/outcome-draft
 * @desc 5d (13 §8): Estapath AI fills in the outcome form from the rep's
 * note (masked first). Changes nothing: the rep checks it and saves it with
 * PATCH /:id/status, or /:id/outcome once it is completed.
 * @access Owner/Admin; the buyer's assigned sales rep
 */
InspectionRouter.post(
  "/:id/outcome-draft",
  [inspectionValidator.outcomeDraft, idempotencyKey],
  utils.wrapAsync(inspectionController.outcomeDraft.bind(inspectionController))
);

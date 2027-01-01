import { Router } from "express";
import { utils } from "../utils";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { requireRole } from "../middleware/require_role";
import { Role } from "../user/enum";
import { unitController } from "./controller";
import { unitValidator } from "./validator";
import { idempotencyKey } from "../middleware/idempotency";

export const UnitRouter = Router();

const owner = requireRole(Role.OwnerAdmin);

UnitRouter.use(isAuth, isVerified);

/**
 * @route GET /api/v1/units?estateId=&status=
 * @desc An estate's plots and units, in natural label order
 * @access Signed-in users (sales reps read only)
 */
UnitRouter.get("/", [unitValidator.list], utils.wrapAsync(unitController.list.bind(unitController)));

/**
 * @route POST /api/v1/units
 * @desc Add a plot or unit to an active estate
 * @access Owner/Admin
 */
UnitRouter.post("/", [owner, unitValidator.create, idempotencyKey], utils.wrapAsync(unitController.create.bind(unitController)));

/**
 * @route POST /api/v1/units/many
 * @desc Add up to 500 plots or units to an active estate, all or none
 * @access Owner/Admin
 */
UnitRouter.post("/many", [owner, unitValidator.createMany, idempotencyKey], utils.wrapAsync(unitController.createMany.bind(unitController)));

/**
 * @route PATCH /api/v1/units/prices
 * @desc One new price for up to 500 plots or units, all or none (not sold, allocated or changed ones)
 * @access Owner/Admin
 */
UnitRouter.patch("/prices", [owner, unitValidator.changePrices, idempotencyKey], utils.wrapAsync(unitController.changePrices.bind(unitController)));

/**
 * @route PATCH /api/v1/units/:id
 * @desc Change a unit's number, type, size or price (not sold or allocated units)
 * @access Owner/Admin
 */
UnitRouter.patch("/:id", [owner, unitValidator.update], utils.wrapAsync(unitController.update.bind(unitController)));

/**
 * @route PATCH /api/v1/units/:id/status
 * @desc Mark a unit available or reserved
 * @access Owner/Admin
 */
UnitRouter.patch("/:id/status", [owner, unitValidator.status], utils.wrapAsync(unitController.setStatus.bind(unitController)));

/**
 * @route DELETE /api/v1/units/:id
 * @desc Remove a unit (soft delete; not sold or allocated units)
 * @access Owner/Admin
 */
UnitRouter.delete("/:id", [owner, unitValidator.unitId], utils.wrapAsync(unitController.remove.bind(unitController)));

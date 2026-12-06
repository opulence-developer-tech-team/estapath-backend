import { Router } from "express";
import { utils } from "../utils";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { requireRole } from "../middleware/require_role";
import { idempotency } from "../middleware/idempotency";
import { Role } from "../user/enum";
import { saleController } from "./controller";
import { saleValidator } from "./validator";

export const SaleRouter = Router();

const owner = requireRole(Role.OwnerAdmin);
const handle = (fn: Function) => utils.wrapAsync(fn.bind(saleController));

SaleRouter.use(isAuth, isVerified);

/**
 * @route GET /api/v1/sales?buyerId=
 * @desc A buyer's sales with their figures, the buyer's unapplied money and the payments holding it
 * @access Signed-in users (sales reps: their buyers only)
 */
SaleRouter.get("/", [saleValidator.list], handle(saleController.list));

/**
 * @route POST /api/v1/sales/preview
 * @desc The schedule a sale would get; nothing is saved
 * @access Owner/Admin
 */
SaleRouter.post("/preview", [owner, saleValidator.preview], handle(saleController.preview));

/**
 * @route POST /api/v1/sales
 * @desc Record a sale (Idempotency-Key header)
 * @access Owner/Admin
 */
SaleRouter.post("/", [owner, saleValidator.create, idempotency], handle(saleController.create));

/**
 * @route GET /api/v1/sales/:id
 * @desc A sale: schedule, figures, and the buyer's unapplied money
 * @access Signed-in users (sales reps: their buyers' sales only)
 */
SaleRouter.get("/:id", [saleValidator.saleId], handle(saleController.detail));

/**
 * @route GET /api/v1/sales/:id/payments
 * @desc Every payment that has touched the sale, each with its status
 * @access Signed-in users (sales reps: their buyers' sales only)
 */
SaleRouter.get("/:id/payments", [saleValidator.saleId], handle(saleController.payments));

/**
 * @route GET /api/v1/sales/:id/position?asOf=&view=as_corrected|as_recorded
 * @desc Where the sale stood at the end of a past day
 * @access Signed-in users (sales reps: their buyers' sales only)
 */
SaleRouter.get("/:id/position", [saleValidator.position], handle(saleController.position));

/**
 * @route POST /api/v1/sales/:id/plan-change/preview
 * @desc The schedule a plan change would give; nothing is saved
 * @access Owner/Admin
 */
SaleRouter.post("/:id/plan-change/preview", [owner, saleValidator.planChangePreview], handle(saleController.planChangePreview));

/**
 * @route POST /api/v1/sales/:id/plan-change
 * @desc Change the price and terms, with a reason (Idempotency-Key header)
 * @access Owner/Admin
 */
SaleRouter.post("/:id/plan-change", [owner, saleValidator.planChange, idempotency], handle(saleController.planChange));

/**
 * @route POST /api/v1/sales/:id/cancel
 * @desc Cancel a sale, with a reason (Idempotency-Key header)
 * @access Owner/Admin
 */
SaleRouter.post("/:id/cancel", [owner, saleValidator.cancel, idempotency], handle(saleController.cancel));

/**
 * @route POST /api/v1/sales/:id/apply-unapplied
 * @desc Apply the buyer's unapplied money to this sale (Idempotency-Key header)
 * @access Owner/Admin
 */
SaleRouter.post("/:id/apply-unapplied", [owner, saleValidator.applyUnapplied, idempotency], handle(saleController.applyUnapplied));

/**
 * @route POST /api/v1/sales/:id/reallocate
 * @desc Move money paid from one instalment to another, with a reason (Q28; Idempotency-Key header)
 * @access Owner/Admin
 */
SaleRouter.post("/:id/reallocate", [owner, saleValidator.reallocate, idempotency], handle(saleController.reallocate));

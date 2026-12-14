import { Router } from "express";
import { utils } from "../utils";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { requireRole } from "../middleware/require_role";
import { Role } from "../user/enum";
import { paymentPlanController } from "./controller";
import { paymentPlanValidator } from "./validator";
import { idempotencyKey } from "../middleware/idempotency";

export const PaymentPlanRouter = Router();

const owner = requireRole(Role.OwnerAdmin);

PaymentPlanRouter.use(isAuth, isVerified);

/**
 * @route GET /api/v1/payment-plans?estateId=
 * @desc An estate's payment plans, offered ones first
 * @access Signed-in users (sales reps read only)
 */
PaymentPlanRouter.get("/", [paymentPlanValidator.list], utils.wrapAsync(paymentPlanController.list.bind(paymentPlanController)));

/**
 * @route POST /api/v1/payment-plans
 * @desc Add a payment plan to an active estate
 * @access Owner/Admin
 */
PaymentPlanRouter.post("/", [owner, paymentPlanValidator.create, idempotencyKey], utils.wrapAsync(paymentPlanController.create.bind(paymentPlanController)));

/**
 * @route PATCH /api/v1/payment-plans/:id
 * @desc Change a plan (existing sales keep their own copy)
 * @access Owner/Admin
 */
PaymentPlanRouter.patch("/:id", [owner, paymentPlanValidator.update], utils.wrapAsync(paymentPlanController.update.bind(paymentPlanController)));

/**
 * @route PATCH /api/v1/payment-plans/:id/active
 * @desc Stop or start offering a plan
 * @access Owner/Admin
 */
PaymentPlanRouter.patch(
  "/:id/active",
  [owner, paymentPlanValidator.active],
  utils.wrapAsync(paymentPlanController.setActive.bind(paymentPlanController))
);

/**
 * @route DELETE /api/v1/payment-plans/:id
 * @desc Remove a plan (soft delete)
 * @access Owner/Admin
 */
PaymentPlanRouter.delete("/:id", [owner, paymentPlanValidator.planId], utils.wrapAsync(paymentPlanController.remove.bind(paymentPlanController)));

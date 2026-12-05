import { Router } from "express";
import { utils } from "../utils";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { requireRole } from "../middleware/require_role";
import { requirePermission } from "../middleware/require_permission";
import { idempotency } from "../middleware/idempotency";
import { Permission, Role } from "../user/enum";
import { paymentController } from "./controller";
import { paymentValidator } from "./validator";

export const PaymentRouter = Router();

const owner = requireRole(Role.OwnerAdmin);
const records = requirePermission(Permission.RecordPayments);
const verifies = requirePermission(Permission.VerifyPayments);
const handle = (fn: Function) => utils.wrapAsync(fn.bind(paymentController));

PaymentRouter.use(isAuth, isVerified);

/**
 * @route POST /api/v1/payments
 * @desc Record a payment: pending verification (Idempotency-Key header)
 * @access record_payments (sales reps: for their buyers, or unmatched)
 */
PaymentRouter.post("/", [records, paymentValidator.record, idempotency], handle(paymentController.record));

/**
 * @route GET /api/v1/payments?list=verification|unmatched
 * @desc The verification queue, or the unmatched queue
 * @access verify_payments (verification), record_payments (unmatched)
 */
PaymentRouter.get("/", [paymentValidator.list], handle(paymentController.list));

/**
 * @route GET /api/v1/payments/:id
 * @desc A payment: figures, sender, receipt, possible duplicates, history
 * @access Signed-in users (sales reps: their buyers' payments, and unmatched ones they recorded)
 */
PaymentRouter.get("/:id", [paymentValidator.paymentId], handle(paymentController.detail));

/**
 * @route POST /api/v1/payments/:id/confirm
 * @desc Confirm, or correct a rejection to confirmed (supersedesEventId + reason) (Idempotency-Key header)
 * @access verify_payments; Q22 may require someone other than the recorder
 */
PaymentRouter.post("/:id/confirm", [verifies, paymentValidator.confirm, idempotency], handle(paymentController.confirm));

/**
 * @route POST /api/v1/payments/:id/reject
 * @desc Reject with a reason, or correct a confirmation to rejected (Idempotency-Key header)
 * @access verify_payments; Q22 may require someone other than the recorder
 */
PaymentRouter.post("/:id/reject", [verifies, paymentValidator.reject, idempotency], handle(paymentController.reject));

/**
 * @route POST /api/v1/payments/:id/match
 * @desc Match to a buyer (and sale); re-match with supersedesEventId + reason (Idempotency-Key header)
 * @access record_payments; re-matching: Owner/Admin
 */
PaymentRouter.post("/:id/match", [records, paymentValidator.match, idempotency], handle(paymentController.match));

/**
 * @route POST /api/v1/payments/:id/reverse
 * @desc Reverse: the money never really came (bounced, fake), with a reason (Idempotency-Key header)
 * @access Owner/Admin
 */
PaymentRouter.post("/:id/reverse", [owner, paymentValidator.reverse, idempotency], handle(paymentController.reverse));

/**
 * @route POST /api/v1/payments/:id/refund
 * @desc Refund: money paid back out, from unapplied money and credit, then instalments by choice (Idempotency-Key header)
 * @access Owner/Admin
 */
PaymentRouter.post("/:id/refund", [owner, paymentValidator.refund, idempotency], handle(paymentController.refund));

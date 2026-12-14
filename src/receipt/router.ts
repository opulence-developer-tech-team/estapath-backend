import { Router } from "express";
import { utils } from "../utils";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { requirePermission } from "../middleware/require_permission";
import { idempotencyKey } from "../middleware/idempotency";
import { Permission } from "../user/enum";
import { receiptController } from "./controller";
import { receiptValidator } from "./validator";

export const ReceiptRouter = Router();

const handle = (fn: Function) => utils.wrapAsync(fn.bind(receiptController));

ReceiptRouter.use(isAuth, isVerified);

/**
 * @route POST /api/v1/receipts/read
 * @desc Read a receipt (receiptFileId) or a pasted bank alert (text): six fields, matches, duplicates. Records nothing. (Idempotency-Key header)
 * @access record_payments (sales reps: matches among their buyers only)
 */
ReceiptRouter.post("/read", [requirePermission(Permission.RecordPayments), receiptValidator.read, idempotencyKey], handle(receiptController.read));

import { Router } from "express";
import { utils } from "../utils";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { idempotencyKey } from "../middleware/idempotency";
import { issuedReceiptController } from "./controller";
import { issuedReceiptValidator } from "./validator";

// Receipts we give a buyer (17). What a buyer sends us is src/receipt.
export const PaymentReceiptsRouter = Router();
export const IssuedReceiptRouter = Router();

const handle = (fn: Function) => utils.wrapAsync(fn.bind(issuedReceiptController));

/**
 * @route GET /api/v1/payments/:id/issued-receipts
 * @desc This payment's receipts for the buyer, newest first, and whether one can be made
 * @access Owner/Admin; the sales rep whose buyer it is today
 */
PaymentReceiptsRouter.get("/:id/issued-receipts", [isAuth, isVerified, issuedReceiptValidator.paymentId], handle(issuedReceiptController.forPayment));

/**
 * @route POST /api/v1/payments/:id/issued-receipts
 * @desc Make the receipt; the one there is, if it is still true (Idempotency-Key header)
 * @access Owner/Admin; the sales rep whose buyer it is today
 */
PaymentReceiptsRouter.post("/:id/issued-receipts", [isAuth, isVerified, issuedReceiptValidator.make, idempotencyKey], handle(issuedReceiptController.make));

/**
 * @route GET /api/v1/issued-receipts/:id
 * @desc One receipt, in words
 * @access Owner/Admin; the rep of the buyer it was made for
 */
IssuedReceiptRouter.get("/:id", [isAuth, isVerified, issuedReceiptValidator.receiptId], handle(issuedReceiptController.get));

/**
 * @route GET /api/v1/issued-receipts/:id/file
 * @desc The same receipt as a PDF, made again from its record
 * @access Owner/Admin; the rep of the buyer it was made for
 */
IssuedReceiptRouter.get("/:id/file", [isAuth, isVerified, issuedReceiptValidator.receiptId], handle(issuedReceiptController.file));

/**
 * @route POST /api/v1/issued-receipts/:id/told
 * @desc The buyer has been told this one is no longer true (Idempotency-Key header)
 * @access Owner/Admin; the rep of the buyer it was made for
 */
IssuedReceiptRouter.post("/:id/told", [isAuth, isVerified, issuedReceiptValidator.receiptId, idempotencyKey], handle(issuedReceiptController.told));

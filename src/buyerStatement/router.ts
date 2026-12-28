import { Router } from "express";
import { idempotencyKey } from "../middleware/idempotency";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { utils } from "../utils";
import { buyerStatementController } from "./controller";
import { buyerStatementValidator } from "./validator";

// A buyer's statement as at a day (17 §A5).
export const BuyerStatementRouter = Router();

const handle = (fn: Function) => utils.wrapAsync(fn.bind(buyerStatementController));

/**
 * @route GET /api/v1/buyers/:id/statement?asOf=
 * @desc The buyer's statement as at a day (today when none is given), in words
 * @access Owner/Admin; the sales rep whose buyer it is today
 */
BuyerStatementRouter.get("/:id/statement", [isAuth, isVerified, buyerStatementValidator.read], handle(buyerStatementController.read));

/**
 * @route POST /api/v1/buyers/:id/statements
 * @desc Make the statement, to give to the buyer (Idempotency-Key header)
 * @access Owner/Admin; the sales rep whose buyer it is today
 */
BuyerStatementRouter.post("/:id/statements", [isAuth, isVerified, buyerStatementValidator.make, idempotencyKey], handle(buyerStatementController.make));

/**
 * @route GET /api/v1/buyers/:id/statements/:statementId/file
 * @desc That statement as a PDF; 409 if the account has changed since
 * @access Owner/Admin; the sales rep whose buyer it is today
 */
BuyerStatementRouter.get("/:id/statements/:statementId/file", [isAuth, isVerified, buyerStatementValidator.file], handle(buyerStatementController.file));

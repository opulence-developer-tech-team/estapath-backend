import { NextFunction, Request, Response, Router } from "express";
import config from "../config";
import { fileBody } from "../middleware/file_body";
import { requestContext } from "../utils/requestContext";
import { utils } from "../utils";
import { MessageResponse } from "../utils/enum";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { requirePermission } from "../middleware/require_permission";
import { Permission } from "../user/enum";
import { storedFileController } from "./controller";
import { storedFileValidator } from "./validator";
import { idempotencyKey } from "../middleware/idempotency";

export const StoredFileRouter = Router();

const handle = (fn: Function) => utils.wrapAsync(fn.bind(storedFileController));

// The raw bytes of any content type, up to the cap; too large is 413 in
// words, in every mode.
const rawReceipt = (req: Request, res: Response, next: NextFunction) =>
  fileBody(config.storage.receiptMaxBytes)(req, res, (error?: { type?: string }) => {
    if (error?.type === "entity.too.large") {
      const megabytes = Math.round(config.storage.receiptMaxBytes / (1024 * 1024));
      return utils.customResponse({ status: 413, res, message: MessageResponse.Error, description: `A receipt can be at most ${megabytes} MB.`, data: null });
    }
    // A slow upload must not use up the write's time: the clock for
    // saving starts once the file is here (A1, 14 December 2026).
    if (!error) requestContext.setDeadline(Date.now() + config.http.writeDeadlineMs);
    next(error);
  });

StoredFileRouter.use(isAuth, isVerified);

/**
 * @route POST /api/v1/files/receipts?name=
 * @desc Upload a receipt image (the body is the file); says which payments already carry it
 * @access record_payments
 */
StoredFileRouter.post("/receipts", [requirePermission(Permission.RecordPayments), rawReceipt, storedFileValidator.uploadReceipt, idempotencyKey], handle(storedFileController.uploadReceipt));

/**
 * @route GET /api/v1/files/receipts/:id
 * @desc A receipt's image
 * @access Owner/Admin; the uploader; the rep whose buyer's payment carries it
 */
StoredFileRouter.get("/receipts/:id", [storedFileValidator.fileId], handle(storedFileController.receipt));

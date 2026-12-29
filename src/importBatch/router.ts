import { NextFunction, Request, Response, Router } from "express";
import config from "../config";
import { fileBody } from "../middleware/file_body";
import { requestContext } from "../utils/requestContext";
import { utils } from "../utils";
import { MessageResponse } from "../utils/enum";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { requireRole } from "../middleware/require_role";
import { idempotency, idempotencyKey } from "../middleware/idempotency";
import { Role } from "../user/enum";
import { importBatchController } from "./controller";
import { importBatchValidator } from "./validator";

export const ImportRouter = Router();

const handle = (fn: Function) => utils.wrapAsync(fn.bind(importBatchController));

// The file's bytes up to the larger cap (a ledger photo); a sheet's own cap
// is checked by the parser. Too large is 413 in words.
const MAX_BYTES = Math.max(config.import.sheetMaxBytes, config.storage.photoMaxBytes);
const rawFile = (req: Request, res: Response, next: NextFunction) =>
  fileBody(MAX_BYTES)(req, res, (error?: { type?: string }) => {
    if (error?.type === "entity.too.large") {
      const megabytes = Math.round(MAX_BYTES / (1024 * 1024));
      return utils.customResponse({ status: 413, res, message: MessageResponse.Error, description: `A file can be at most ${megabytes} MB.`, data: null });
    }
    // A slow upload must not use up the write's time: the clock for
    // saving starts once the file is here (A1, 14 December 2026).
    if (!error) requestContext.setDeadline(Date.now() + config.http.writeDeadlineMs);
    next(error);
  });
const sheetSize = (req: Request, res: Response, next: NextFunction) => {
  if (req.query.kind === "sheet" && Buffer.isBuffer(req.body) && req.body.length > config.import.sheetMaxBytes) {
    const megabytes = Math.round(config.import.sheetMaxBytes / (1024 * 1024));
    return utils.customResponse({ status: 413, res, message: MessageResponse.Error, description: `A sheet can be at most ${megabytes} MB.`, data: null });
  }
  next();
};

// D10: importing is for Owner/Admins only, like every money operation.
ImportRouter.use(isAuth, isVerified, requireRole(Role.OwnerAdmin));

/**
 * @route POST /api/v1/imports?estateId=&kind=sheet|photo&name=&sheet=
 * @desc Upload a sheet (CSV or Excel) or the first photo of a ledger; nothing but the import itself is saved
 * @access Owner/Admin
 */
ImportRouter.post("/", [rawFile, sheetSize, importBatchValidator.upload, idempotencyKey], handle(importBatchController.upload));

/**
 * @route GET /api/v1/imports
 * @desc The organisation's latest imports
 * @access Owner/Admin
 */
ImportRouter.get("/", [importBatchValidator.list], handle(importBatchController.list));

/**
 * @route GET /api/v1/imports/:id
 * @desc One import: status, progress, mapping, counts, dry-run totals, result
 * @access Owner/Admin
 */
ImportRouter.get("/:id", [importBatchValidator.id], handle(importBatchController.get));

/**
 * @route GET /api/v1/imports/:id/rows?confidence=&offset=&limit=
 * @desc An import's rows, by confidence
 * @access Owner/Admin
 */
ImportRouter.get("/:id/rows", [importBatchValidator.rows], handle(importBatchController.rows));

/**
 * @route GET /api/v1/imports/:id/errors
 * @desc The rows that can't be imported, as CSV with the reason
 * @access Owner/Admin
 */
ImportRouter.get("/:id/errors", [importBatchValidator.id], handle(importBatchController.errors));

/**
 * @route GET /api/v1/imports/:id/pages/:page
 * @desc A photographed ledger page
 * @access Owner/Admin
 */
ImportRouter.get("/:id/pages/:page", [importBatchValidator.page], handle(importBatchController.page));

/**
 * @route GET /api/v1/imports/:id/rows/:rowId/crop
 * @desc The line of the page a photo row was read from
 * @access Owner/Admin
 */
ImportRouter.get("/:id/rows/:rowId/crop", [importBatchValidator.row], handle(importBatchController.crop));

/**
 * @route POST /api/v1/imports/:id/pages?name=
 * @desc Add a photographed page before the photos are read
 * @access Owner/Admin
 */
ImportRouter.post("/:id/pages", [rawFile, importBatchValidator.addPage, idempotencyKey], handle(importBatchController.addPage));

/**
 * @route POST /api/v1/imports/:id/read
 * @desc Read the photographed pages with Estapath AI (asks first if it may pass the allowance)
 * @access Owner/Admin
 */
ImportRouter.post("/:id/read", [importBatchValidator.read], handle(importBatchController.read));

/**
 * @route PUT /api/v1/imports/:id/sheet
 * @desc Read another sheet of the same Excel file
 * @access Owner/Admin
 */
ImportRouter.put("/:id/sheet", [importBatchValidator.sheet], handle(importBatchController.sheet));

/**
 * @route PUT /api/v1/imports/:id/mapping
 * @desc Save which column is which field and how dates are written; the rows are read again
 * @access Owner/Admin
 */
ImportRouter.put("/:id/mapping", [importBatchValidator.mapping], handle(importBatchController.mapping));

/**
 * @route PUT /api/v1/imports/:id/plans
 * @desc Answer a plan name the estate doesn't have: one of its plans, or terms
 * @access Owner/Admin
 */
ImportRouter.put("/:id/plans", [importBatchValidator.plan], handle(importBatchController.plan));

/**
 * @route PATCH /api/v1/imports/:id/rows/:rowId
 * @desc Correct a row's values, import or skip it, or mark its payment verified
 * @access Owner/Admin
 */
ImportRouter.patch("/:id/rows/:rowId", [importBatchValidator.editRow], handle(importBatchController.editRow));

/**
 * @route POST /api/v1/imports/:id/rows/bulk
 * @desc Accept all High rows, skip every row with an issue, or mark all payments verified
 * @access Owner/Admin
 */
ImportRouter.post("/:id/rows/bulk", [importBatchValidator.bulk], handle(importBatchController.bulk));

/**
 * @route POST /api/v1/imports/:id/dry-run
 * @desc Run the import for real and roll it back: the exact totals, saved nowhere
 * @access Owner/Admin
 */
ImportRouter.post("/:id/dry-run", [importBatchValidator.id], handle(importBatchController.dryRun));

/**
 * @route POST /api/v1/imports/:id/confirm
 * @desc Import exactly what the dry run showed (Idempotency-Key)
 * @access Owner/Admin
 */
ImportRouter.post("/:id/confirm", [importBatchValidator.confirm, idempotency], handle(importBatchController.confirm));

/**
 * @route GET /api/v1/imports/:id/undo
 * @desc Whether the import can still be undone, and what stops it
 * @access Owner/Admin
 */
ImportRouter.get("/:id/undo", [importBatchValidator.id], handle(importBatchController.undoCheck));

/**
 * @route POST /api/v1/imports/:id/undo
 * @desc Undo the whole import: payments reversed, sales cancelled (within 30 days)
 * @access Owner/Admin
 */
ImportRouter.post("/:id/undo", [importBatchValidator.undo, idempotency], handle(importBatchController.undo));

/**
 * @route POST /api/v1/imports/:id/abandon
 * @desc Abandon an import before it is confirmed
 * @access Owner/Admin
 */
ImportRouter.post("/:id/abandon", [importBatchValidator.id, idempotencyKey], handle(importBatchController.abandon));

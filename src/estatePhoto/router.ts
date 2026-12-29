import { NextFunction, Request, Response, Router } from "express";
import config from "../config";
import { fileBody } from "../middleware/file_body";
import { requestContext } from "../utils/requestContext";
import { utils } from "../utils";
import { MessageResponse } from "../utils/enum";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { requireRole } from "../middleware/require_role";
import { Role } from "../user/enum";
import { estatePhotoController } from "./controller";
import { estatePhotoValidator } from "./validator";
import { idempotencyKey } from "../middleware/idempotency";

export const EstatePhotoRouter = Router();

const handle = (fn: Function) => utils.wrapAsync(fn.bind(estatePhotoController));

// The raw bytes of any content type, up to the cap; too large is 413 in words.
const rawPhoto = (req: Request, res: Response, next: NextFunction) =>
  fileBody(config.storage.photoMaxBytes)(req, res, (error?: { type?: string }) => {
    if (error?.type === "entity.too.large") {
      const megabytes = Math.round(config.storage.photoMaxBytes / (1024 * 1024));
      return utils.customResponse({ status: 413, res, message: MessageResponse.Error, description: `A photo can be at most ${megabytes} MB.`, data: null });
    }
    // A slow upload must not use up the write's time: the clock for
    // saving starts once the file is here (A1, 14 December 2026).
    if (!error) requestContext.setDeadline(Date.now() + config.http.writeDeadlineMs);
    next(error);
  });

EstatePhotoRouter.use(isAuth, isVerified);

/**
 * @route POST /api/v1/estate-photos?estateId=
 * @desc Upload an estate photo (the body is the file): type sniffed, metadata removed, phone/full/share sizes made
 * @access Owner/Admin
 */
EstatePhotoRouter.post("/", [requireRole(Role.OwnerAdmin), rawPhoto, estatePhotoValidator.upload, idempotencyKey], handle(estatePhotoController.upload));

/**
 * @route GET /api/v1/estate-photos/:id/:size
 * @desc One size of an estate photo
 * @access Owner/Admin; sales reps for photos in an approved version
 */
EstatePhotoRouter.get("/:id/:size", [estatePhotoValidator.read], handle(estatePhotoController.read));

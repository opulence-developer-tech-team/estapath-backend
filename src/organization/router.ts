import { NextFunction, Request, Response, Router } from "express";
import config from "../config";
import { fileBody } from "../middleware/file_body";
import { AppError } from "../utils/error";
import { requestContext } from "../utils/requestContext";
import { idempotencyKey } from "../middleware/idempotency";
import { utils } from "../utils";
import { commonValidator } from "../utils/validator";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { requireRole } from "../middleware/require_role";
import { Role } from "../user/enum";
import { organizationController } from "./controller";
import { organizationValidator } from "./validator";

export const OrganizationRouter = Router();

OrganizationRouter.use(isAuth, isVerified);

/**
 * @route GET /api/v1/organizations/current
 * @desc The signed-in user's organisation
 * @access Private
 */
OrganizationRouter.get("/current", [commonValidator.none], utils.wrapAsync(organizationController.getCurrent.bind(organizationController)));

/**
 * @route GET /api/v1/organizations/current/market
 * @desc The organisation's market settings: regions, size units, title documents, payment methods
 * @access Private
 */
OrganizationRouter.get(
  "/current/market",
  [commonValidator.none],
  utils.wrapAsync(organizationController.getMarket.bind(organizationController))
);

/**
 * @route PATCH /api/v1/organizations/current
 * @desc Change name, time zone, or currency (until the first sale)
 * @access Owner/Admin
 */
OrganizationRouter.patch(
  "/current",
  [requireRole(Role.OwnerAdmin), organizationValidator.updateOrganization],
  utils.wrapAsync(organizationController.updateCurrent.bind(organizationController))
);

/**
 * @route PATCH /api/v1/organizations/current/settings
 * @desc Change a setting: requireDifferentVerifier (Q22)
 * @access Owner/Admin
 */
OrganizationRouter.patch(
  "/current/settings",
  [requireRole(Role.OwnerAdmin), organizationValidator.updateSettings],
  utils.wrapAsync(organizationController.updateSettings.bind(organizationController))
);

// The raw bytes of any content type, up to the cap; too large is 413 in words.
const rawLogo = (req: Request, res: Response, next: NextFunction) =>
  fileBody(config.storage.receiptMaxBytes)(req, res, (error?: { type?: string }) => {
    if (error?.type === "entity.too.large") return next(new AppError(413, `A logo can be at most ${Math.round(config.storage.receiptMaxBytes / (1024 * 1024))} MB.`));
    // The clock for saving starts once the file is here (A1, 14 December 2026).
    if (!error) requestContext.setDeadline(Date.now() + config.http.writeDeadlineMs);
    next(error);
  });

/**
 * @route POST /api/v1/organizations/current/logo
 * @desc The company's logo, for receipts and statements (the body is the file; Idempotency-Key header)
 * @access Owner/Admin
 */
OrganizationRouter.post("/current/logo", [requireRole(Role.OwnerAdmin), rawLogo, organizationValidator.uploadLogo, idempotencyKey], utils.wrapAsync(organizationController.uploadLogo.bind(organizationController)));

/**
 * @route GET /api/v1/organizations/current/logo
 * @desc The logo as it is printed
 * @access Owner/Admin
 */
OrganizationRouter.get("/current/logo", [requireRole(Role.OwnerAdmin), commonValidator.none], utils.wrapAsync(organizationController.logo.bind(organizationController)));

/**
 * @route DELETE /api/v1/organizations/current/logo
 * @desc Take the logo off new receipts; old ones keep theirs
 * @access Owner/Admin
 */
OrganizationRouter.delete("/current/logo", [requireRole(Role.OwnerAdmin), commonValidator.none], utils.wrapAsync(organizationController.removeLogo.bind(organizationController)));

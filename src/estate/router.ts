import { Router } from "express";
import { utils } from "../utils";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { requireRole } from "../middleware/require_role";
import { Role } from "../user/enum";
import { estateController } from "./controller";
import { estateValidator } from "./validator";
import { estatePageController } from "../estatePage/controller";
import { estatePageValidator } from "../estatePage/validator";
import { idempotencyKey } from "../middleware/idempotency";

export const EstateRouter = Router();

const owner = requireRole(Role.OwnerAdmin);

EstateRouter.use(isAuth, isVerified);

/**
 * @route GET /api/v1/estates
 * @desc The organisation's estates with unit, plan and property information counts
 * @access Signed-in users (sales reps read only)
 */
EstateRouter.get("/", [estateValidator.list], utils.wrapAsync(estateController.list.bind(estateController)));

/**
 * @route POST /api/v1/estates/shares
 * @desc Make share links for up to 10 published estates (visits then name who shared)
 * @access Signed-in users
 */
EstateRouter.post("/shares", [estatePageValidator.share, idempotencyKey], utils.wrapAsync(estatePageController.share.bind(estatePageController)));

/**
 * @route POST /api/v1/estates
 * @desc Add an estate
 * @access Owner/Admin
 */
EstateRouter.post("/", [owner, estateValidator.create, idempotencyKey], utils.wrapAsync(estateController.create.bind(estateController)));

/**
 * @route GET /api/v1/estates/:id
 * @desc One estate with its counts
 * @access Signed-in users
 */
EstateRouter.get("/:id", [estateValidator.estateId], utils.wrapAsync(estateController.get.bind(estateController)));

/**
 * @route PATCH /api/v1/estates/:id
 * @desc Change an estate's name, location or description
 * @access Owner/Admin
 */
EstateRouter.patch("/:id", [owner, estateValidator.update], utils.wrapAsync(estateController.update.bind(estateController)));

/**
 * @route PATCH /api/v1/estates/:id/archive
 * @desc Archive an estate (kept with its units and history)
 * @access Owner/Admin
 */
EstateRouter.patch("/:id/archive", [owner, estateValidator.estateId], utils.wrapAsync(estateController.archive.bind(estateController)));

/**
 * @route PATCH /api/v1/estates/:id/restore
 * @desc Make an archived estate active again
 * @access Owner/Admin
 */
EstateRouter.patch("/:id/restore", [owner, estateValidator.estateId], utils.wrapAsync(estateController.restore.bind(estateController)));

/**
 * @route PATCH /api/v1/estates/:id/page
 * @desc Publish or unpublish the estate's public page; let search engines list it or not
 * @access Owner/Admin
 */
EstateRouter.patch("/:id/page", [owner, estatePageValidator.setPage], utils.wrapAsync(estatePageController.setPage.bind(estatePageController)));

/**
 * @route GET /api/v1/estates/:id/page-stats?days=
 * @desc Page visits and WhatsApp taps by campaign, by who shared, and direct
 * @access Owner/Admin
 */
EstateRouter.get("/:id/page-stats", [owner, estatePageValidator.stats], utils.wrapAsync(estatePageController.stats.bind(estatePageController)));

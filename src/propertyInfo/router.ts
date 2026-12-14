import { Router } from "express";
import { utils } from "../utils";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { requireRole } from "../middleware/require_role";
import { Role } from "../user/enum";
import { propertyInfoController } from "./controller";
import { propertyInfoValidator } from "./validator";
import { idempotencyKey } from "../middleware/idempotency";

export const PropertyInfoRouter = Router();

const owner = requireRole(Role.OwnerAdmin);

PropertyInfoRouter.use(isAuth, isVerified);

/**
 * @route GET /api/v1/property-info?estateId=
 * @desc An estate's property information versions, newest first (sales reps: approved only)
 * @access Signed-in users
 */
PropertyInfoRouter.get("/", [propertyInfoValidator.list], utils.wrapAsync(propertyInfoController.list.bind(propertyInfoController)));

/**
 * @route POST /api/v1/property-info
 * @desc Start a draft from the latest approved version (one open draft per estate)
 * @access Owner/Admin
 */
PropertyInfoRouter.post("/", [owner, propertyInfoValidator.create, idempotencyKey], utils.wrapAsync(propertyInfoController.createDraft.bind(propertyInfoController)));

/**
 * @route GET /api/v1/property-info/:id
 * @desc One version with its content (sales reps: approved only)
 * @access Signed-in users
 */
PropertyInfoRouter.get("/:id", [propertyInfoValidator.versionId], utils.wrapAsync(propertyInfoController.get.bind(propertyInfoController)));

/**
 * @route PATCH /api/v1/property-info/:id
 * @desc Save a draft's content (drafts only; approved versions never change)
 * @access Owner/Admin
 */
PropertyInfoRouter.patch("/:id", [owner, propertyInfoValidator.update], utils.wrapAsync(propertyInfoController.updateDraft.bind(propertyInfoController)));

/**
 * @route PATCH /api/v1/property-info/:id/approve
 * @desc Approve a draft: from now on the AI uses it
 * @access Owner/Admin
 */
PropertyInfoRouter.patch("/:id/approve", [owner, propertyInfoValidator.versionId], utils.wrapAsync(propertyInfoController.approve.bind(propertyInfoController)));

/**
 * @route PATCH /api/v1/property-info/:id/discard
 * @desc Discard a draft (kept on record)
 * @access Owner/Admin
 */
PropertyInfoRouter.patch("/:id/discard", [owner, propertyInfoValidator.versionId], utils.wrapAsync(propertyInfoController.discard.bind(propertyInfoController)));

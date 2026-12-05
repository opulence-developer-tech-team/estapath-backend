import { Router } from "express";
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

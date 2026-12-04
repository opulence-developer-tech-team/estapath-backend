import { Router } from "express";
import { utils } from "../utils";
import { commonValidator } from "../utils/validator";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { requireRole } from "../middleware/require_role";
import { Role } from "../user/enum";
import { supportAccessController } from "./controller";
import { supportAccessValidator } from "./validator";

export const SupportAccessRouter = Router();

SupportAccessRouter.use(isAuth, isVerified, requireRole(Role.OwnerAdmin));

/**
 * @route GET /api/v1/support-access/staff
 * @desc Platform staff who can be granted access
 * @access Owner/Admin
 */
SupportAccessRouter.get("/staff", [commonValidator.none], utils.wrapAsync(supportAccessController.listStaff.bind(supportAccessController)));

/**
 * @route GET /api/v1/support-access/grants
 * @desc This organisation's support grants
 * @access Owner/Admin
 */
SupportAccessRouter.get("/grants", [commonValidator.none], utils.wrapAsync(supportAccessController.listGrants.bind(supportAccessController)));

/**
 * @route POST /api/v1/support-access/grants
 * @desc Let one named platform admin read this organisation's data (default 72 h, max 30 days)
 * @access Owner/Admin
 */
SupportAccessRouter.post(
  "/grants",
  [supportAccessValidator.createGrant],
  utils.wrapAsync(supportAccessController.createGrant.bind(supportAccessController))
);

/**
 * @route PATCH /api/v1/support-access/grants/:id/revoke
 * @desc End a grant now
 * @access Owner/Admin
 */
SupportAccessRouter.patch(
  "/grants/:id/revoke",
  [supportAccessValidator.grantId],
  utils.wrapAsync(supportAccessController.revokeGrant.bind(supportAccessController))
);

/**
 * @route GET /api/v1/support-access/activity
 * @desc Audit trail of grants and every support request
 * @access Owner/Admin
 */
SupportAccessRouter.get("/activity", [commonValidator.none], utils.wrapAsync(supportAccessController.listActivity.bind(supportAccessController)));

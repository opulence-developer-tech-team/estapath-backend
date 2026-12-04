import { Router } from "express";
import { utils } from "../utils";
import { commonValidator } from "../utils/validator";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { requireRole } from "../middleware/require_role";
import { Role } from "./enum";
import { userController } from "./controller";
import { userValidator } from "./validator";

export const UserRouter = Router();

UserRouter.use(isAuth, isVerified, requireRole(Role.OwnerAdmin));

/**
 * @route GET /api/v1/users
 * @desc The organisation's team
 * @access Owner/Admin
 */
UserRouter.get("/", [commonValidator.none], utils.wrapAsync(userController.listTeam.bind(userController)));

/**
 * @route PATCH /api/v1/users/:id/role
 * @desc Change a member's role (the last active Owner/Admin is protected)
 * @access Owner/Admin
 */
UserRouter.patch(
  "/:id/role",
  [userValidator.changeRole],
  utils.wrapAsync(userController.changeRole.bind(userController))
);

/**
 * @route PATCH /api/v1/users/:id/permissions
 * @desc Set a sales rep's extra permissions
 * @access Owner/Admin
 */
UserRouter.patch(
  "/:id/permissions",
  [userValidator.changePermissions],
  utils.wrapAsync(userController.changePermissions.bind(userController))
);

/**
 * @route PATCH /api/v1/users/:id/deactivate
 * @desc Deactivate a member and end all their sessions
 * @access Owner/Admin
 */
UserRouter.patch("/:id/deactivate", [userValidator.userId], utils.wrapAsync(userController.deactivate.bind(userController)));

/**
 * @route PATCH /api/v1/users/:id/reactivate
 * @desc Let a deactivated member sign in again
 * @access Owner/Admin
 */
UserRouter.patch("/:id/reactivate", [userValidator.userId], utils.wrapAsync(userController.reactivate.bind(userController)));

import { Router } from "express";
import { utils } from "../utils";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { requireRole } from "../middleware/require_role";
import { Role } from "../user/enum";
import { commonValidator } from "../utils/validator";
import { setupController } from "./controller";
import { setupValidator } from "./validator";

export const SetupRouter = Router();

SetupRouter.use(isAuth, isVerified, requireRole(Role.OwnerAdmin));

/**
 * @route GET /api/v1/setup
 * @desc What a new company still has to do, from its records; null for a company made before Part 8.2
 * @access Owner/Admin
 */
SetupRouter.get("/", [commonValidator.none], utils.wrapAsync(setupController.read.bind(setupController)));

/**
 * @route PATCH /api/v1/setup
 * @desc Skip a recommended step, ask for it again, or close the finished list
 * @access Owner/Admin
 */
SetupRouter.patch("/", [setupValidator.change], utils.wrapAsync(setupController.change.bind(setupController)));

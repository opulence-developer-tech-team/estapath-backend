import { Router } from "express";
import { utils } from "../utils";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { requirePermission } from "../middleware/require_permission";
import { Permission } from "../user/enum";
import { exportController } from "./controller";
import { exportValidator } from "./validator";

export const ExportRouter = Router();

ExportRouter.use(isAuth, isVerified, requirePermission(Permission.ExportData));

/**
 * @route GET /api/v1/exports/buyers?stage=&search=&assignedUserId=&unassigned=
 * @desc The buyers this person sees, with the list's filters, as a CSV file
 * @access Owner/Admin (all buyers); sales reps with Export data (their assigned buyers)
 */
ExportRouter.get("/buyers", [exportValidator.buyers], utils.wrapAsync(exportController.buyers.bind(exportController)));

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

/**
 * @route GET /api/v1/exports/payments?from=&to=
 * @desc Payments by the date paid, as a CSV file (sender details removed on request stay removed)
 * @access Owner/Admin (all payments); sales reps with Export data (their assigned buyers' payments)
 */
ExportRouter.get("/payments", [exportValidator.payments], utils.wrapAsync(exportController.payments.bind(exportController)));

/**
 * @route GET /api/v1/exports/sales
 * @desc Sales with their balances on today's date, as a CSV file
 * @access Owner/Admin (all sales); sales reps with Export data (their assigned buyers' sales)
 */
ExportRouter.get("/sales", [exportValidator.sales], utils.wrapAsync(exportController.sales.bind(exportController)));

import { Router } from "express";
import { utils } from "../utils";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { dashboardController } from "./controller";
import { dashboardValidator } from "./validator";

export const DashboardRouter = Router();

DashboardRouter.use(isAuth, isVerified);

/**
 * @route GET /api/v1/dashboard
 * @desc The home page's figures: buyers this month, inspections this week, buyers by stage, what needs attention, recent buyers
 * @access Owner/Admin (the whole organisation); sales reps (their assigned buyers and their inspections)
 */
DashboardRouter.get("/", [dashboardValidator.summary], utils.wrapAsync(dashboardController.summary.bind(dashboardController)));

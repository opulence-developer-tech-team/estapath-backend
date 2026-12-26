import { Router } from "express";
import { utils } from "../utils";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { dailyListController } from "./controller";
import { dailyListValidator } from "./validator";

export const DailyListRouter = Router();

DailyListRouter.use(isAuth, isVerified);

/**
 * @route GET /api/v1/daily-list
 * @desc Who needs something today, most urgent first, with the reason in one line; the buyers with no next step; for an Owner/Admin also the team and the buyers with no rep
 * @access Sales reps (their buyers); Owner/Admin (their own list, or a team member's with repId)
 */
DailyListRouter.get("/", [dailyListValidator.list], utils.wrapAsync(dailyListController.list.bind(dailyListController)));

/**
 * @route GET /api/v1/daily-list/buyers/:id
 * @desc One buyer read again as their row opens: the reason now, or what happened; the brief; the next follow-up already chosen
 * @access The buyer's rep; Owner/Admin
 */
DailyListRouter.get("/buyers/:id", [dailyListValidator.open], utils.wrapAsync(dailyListController.open.bind(dailyListController)));

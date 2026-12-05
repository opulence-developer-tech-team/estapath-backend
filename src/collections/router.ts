import { Router } from "express";
import { utils } from "../utils";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { collectionsController } from "./controller";
import { collectionsValidator } from "./validator";

export const CollectionsRouter = Router();

CollectionsRouter.use(isAuth, isVerified);

/**
 * @route GET /api/v1/collections
 * @desc Collected this month (confirmed and pending), overdue (less what pending payments cover), due in the next 7 and 30 days, and the overdue sales, most overdue first
 * @access Owner/Admin (every sale); sales reps (their assigned buyers' sales)
 */
CollectionsRouter.get("/", [collectionsValidator.summary], utils.wrapAsync(collectionsController.summary.bind(collectionsController)));

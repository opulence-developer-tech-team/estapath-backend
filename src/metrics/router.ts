import { Router } from "express";
import { utils } from "../utils";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { metricsController } from "./controller";
import { metricsValidator } from "./validator";

export const MetricsRouter = Router();

MetricsRouter.use(isAuth, isVerified);

/**
 * @route GET /api/v1/metrics/sales
 * @desc Enquiries to purchases for any dates, first contact, overdue follow-ups now, each beside the earlier period (16 §2)
 * @access Owner/Admin (everyone, one person with userId, or "none"); sales reps (their own only)
 */
MetricsRouter.get("/sales", [metricsValidator.period], utils.wrapAsync(metricsController.sales.bind(metricsController)));

/**
 * @route GET /api/v1/metrics/rows
 * @desc The records behind one figure, in pages: as many as the figure says (16 §11.3)
 * @access Owner/Admin; sales reps (their own only, and nothing about a buyer now with someone else)
 */
MetricsRouter.get("/rows", [metricsValidator.rows], utils.wrapAsync(metricsController.rows.bind(metricsController)));

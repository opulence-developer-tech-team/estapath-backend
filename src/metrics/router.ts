import { Router } from "express";
import { utils } from "../utils";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { requireRole } from "../middleware/require_role";
import { Role } from "../user/enum";
import { idempotencyKey } from "../middleware/idempotency";
import { metricBaselineController } from "../metricBaseline/controller";
import { metricBaselineValidator } from "../metricBaseline/validator";
import { metricsController } from "./controller";
import { metricsValidator } from "./validator";

export const MetricsRouter = Router();

MetricsRouter.use(isAuth, isVerified);
const owner = requireRole(Role.OwnerAdmin);

/**
 * @route GET /api/v1/metrics/sales
 * @desc Enquiries to purchases for any dates, first contact, overdue follow-ups now, each beside the earlier period (16 §2)
 * @access Owner/Admin (everyone, one person with userId, or "none"); sales reps (their own only)
 */
MetricsRouter.get("/sales", [metricsValidator.period], utils.wrapAsync(metricsController.sales.bind(metricsController)));

/**
 * @route GET /api/v1/metrics/collections
 * @desc Collected and refunded in the dates; outstanding and overdue on the last of them; overdue buyers who paid after a reminder; waiting to be verified now (16 §6)
 * @access Owner/Admin (everyone, one person with userId, or "none"); sales reps (their buyers now, and reminders they sent)
 */
MetricsRouter.get("/collections", [metricsValidator.period], utils.wrapAsync(metricsController.collections.bind(metricsController)));

/**
 * @route GET /api/v1/metrics/reps
 * @desc One row of figures per person, by name, everyone's first; "no rep" apart (16 §8)
 * @access Owner/Admin
 */
MetricsRouter.get("/reps", [owner, metricsValidator.dates], utils.wrapAsync(metricsController.reps.bind(metricsController)));

/**
 * @route GET /api/v1/metrics/sources
 * @desc What each source and campaign brought in the dates; what each campaign cost since it began (16 §7.1, §7.2)
 * @access Owner/Admin
 */
MetricsRouter.get("/sources", [owner, metricsValidator.dates], utils.wrapAsync(metricsController.sources.bind(metricsController)));

/**
 * @route GET /api/v1/metrics/ai
 * @desc What became of the AI's suggestions made in the dates, by kind and by who decided them (16 §10)
 * @access Owner/Admin
 */
MetricsRouter.get("/ai", [owner, metricsValidator.dates], utils.wrapAsync(metricsController.ai.bind(metricsController)));

/**
 * @route GET /api/v1/metrics/baselines
 * @desc The figures typed for months before Estapath, for everyone or for one person (16 §9)
 * @access Owner/Admin
 */
MetricsRouter.get("/baselines", [owner, metricBaselineValidator.list], utils.wrapAsync(metricBaselineController.list.bind(metricBaselineController)));

/**
 * @route PUT /api/v1/metrics/baselines/:month
 * @desc Save one month's figures; an empty one is "not known", never 0. Refused for a month Estapath measured, and when someone else saved first
 * @access Owner/Admin
 */
MetricsRouter.put("/baselines/:month", [owner, metricBaselineValidator.save, idempotencyKey], utils.wrapAsync(metricBaselineController.save.bind(metricBaselineController)));

/**
 * @route GET /api/v1/metrics/rows
 * @desc The records behind one figure, in pages: as many as the figure says (16 §11.3)
 * @access Owner/Admin; sales reps (their own only, and nothing about a buyer now with someone else)
 */
MetricsRouter.get("/rows", [metricsValidator.rows], utils.wrapAsync(metricsController.rows.bind(metricsController)));

import { Router } from "express";
import { utils } from "../utils";
import { healthController } from "./controller";

export const HealthRouter = Router();

/**
 * @route GET /api/v1/health
 * @desc Database and Redis status (Docker HEALTHCHECK, uptime monitors)
 * @access Public
 */
HealthRouter.get("/", utils.wrapAsync(healthController.check.bind(healthController)));

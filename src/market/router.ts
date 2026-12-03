import { Router } from "express";
import { utils } from "../utils";
import { marketController } from "./controller";

export const MarketRouter = Router();

/**
 * @route GET /api/v1/markets
 * @desc Countries available at sign-up, with their default currency, time zone and locale
 * @access Public
 */
MarketRouter.get("/", utils.wrapAsync(marketController.listMarkets.bind(marketController)));

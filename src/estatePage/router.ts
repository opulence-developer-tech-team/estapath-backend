import { Router } from "express";
import { utils } from "../utils";
import { estatePageController } from "./controller";
import { estatePageValidator } from "./validator";

// The public estate page's API (Part 1, 10 December). No sign-in: anyone
// with the address may read what the developer approved and published.
export const PublicEstatePageRouter = Router();

const handle = (fn: Function) => utils.wrapAsync(fn.bind(estatePageController));

/**
 * @route GET /api/v1/public/estate-pages/:slug
 * @desc A published estate's page: approved information only
 * @access Public
 */
PublicEstatePageRouter.get("/:slug", [estatePageValidator.page], handle(estatePageController.page));

/**
 * @route POST /api/v1/public/estate-pages/:slug/visits
 * @desc Record a visit (hashed IP and browser) with the campaign link or share that brought it
 * @access Public
 */
PublicEstatePageRouter.post("/:slug/visits", [estatePageValidator.visit], handle(estatePageController.visit));

/**
 * @route GET /api/v1/public/estate-pages/:slug/whatsapp?l=&s=
 * @desc Record a WhatsApp tap, then redirect to the company's WhatsApp chat
 * @access Public
 */
PublicEstatePageRouter.get("/:slug/whatsapp", [estatePageValidator.whatsapp], handle(estatePageController.whatsapp));

/**
 * @route GET /api/v1/public/estate-pages/:slug/photos/:photoId/:size
 * @desc A photo of the approved version
 * @access Public
 */
PublicEstatePageRouter.get("/:slug/photos/:photoId/:size", [estatePageValidator.photo], handle(estatePageController.photo));

import { Router } from "express";
import { utils } from "../utils";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { requireRole } from "../middleware/require_role";
import { Role } from "../user/enum";
import { campaignController } from "./controller";
import { campaignValidator } from "./validator";
import { trackedLinkController } from "../trackedLink/controller";
import { trackedLinkValidator } from "../trackedLink/validator";
import { idempotencyKey } from "../middleware/idempotency";

export const CampaignRouter = Router();

const owner = requireRole(Role.OwnerAdmin);

CampaignRouter.use(isAuth, isVerified);

/**
 * @route GET /api/v1/campaigns?status=
 * @desc Campaigns with their links, clicks and buyers counted
 * @access Signed-in users (sales reps read, to pick a buyer's campaign)
 */
CampaignRouter.get("/", [campaignValidator.list], utils.wrapAsync(campaignController.list.bind(campaignController)));

/**
 * @route POST /api/v1/campaigns
 * @desc Add a campaign; the reference code is made from the platform unless typed
 * @access Owner/Admin
 */
CampaignRouter.post("/", [owner, campaignValidator.create, idempotencyKey], utils.wrapAsync(campaignController.create.bind(campaignController)));

/**
 * @route POST /api/v1/campaigns/detect
 * @desc Find the campaigns whose reference codes a pasted message mentions
 * @access Signed-in users
 */
CampaignRouter.post("/detect", [campaignValidator.detect], utils.wrapAsync(campaignController.detect.bind(campaignController)));

/**
 * @route GET /api/v1/campaigns/:id
 * @desc One campaign
 * @access Signed-in users
 */
CampaignRouter.get("/:id", [campaignValidator.campaignId], utils.wrapAsync(campaignController.get.bind(campaignController)));

/**
 * @route PATCH /api/v1/campaigns/:id
 * @desc Change a campaign (never its reference code)
 * @access Owner/Admin
 */
CampaignRouter.patch("/:id", [owner, campaignValidator.update], utils.wrapAsync(campaignController.update.bind(campaignController)));

/**
 * @route PATCH /api/v1/campaigns/:id/status
 * @desc Active, paused or ended
 * @access Owner/Admin
 */
CampaignRouter.patch("/:id/status", [owner, campaignValidator.status], utils.wrapAsync(campaignController.setStatus.bind(campaignController)));

/**
 * @route DELETE /api/v1/campaigns/:id
 * @desc Remove a campaign (soft delete; its code stays taken)
 * @access Owner/Admin
 */
CampaignRouter.delete("/:id", [owner, campaignValidator.campaignId], utils.wrapAsync(campaignController.remove.bind(campaignController)));

/**
 * @route GET /api/v1/campaigns/:id/links
 * @desc The campaign's tracked links, with their short addresses and clicks
 * @access Owner/Admin
 */
CampaignRouter.get("/:id/links", [owner, trackedLinkValidator.campaignId], utils.wrapAsync(trackedLinkController.list.bind(trackedLinkController)));

/**
 * @route POST /api/v1/campaigns/:id/links
 * @desc Add a tracked link (also its QR code)
 * @access Owner/Admin
 */
CampaignRouter.post("/:id/links", [owner, trackedLinkValidator.create, idempotencyKey], utils.wrapAsync(trackedLinkController.create.bind(trackedLinkController)));

/**
 * @route PATCH /api/v1/campaigns/:id/links/:linkId/status
 * @desc Turn a tracked link off or on
 * @access Owner/Admin
 */
CampaignRouter.patch(
  "/:id/links/:linkId/status",
  [owner, trackedLinkValidator.status],
  utils.wrapAsync(trackedLinkController.setStatus.bind(trackedLinkController))
);

/**
 * @route GET /api/v1/campaigns/:id/links/:linkId/qr.svg
 * @desc The link's QR code as SVG, made on request
 * @access Owner/Admin
 */
CampaignRouter.get("/:id/links/:linkId/qr.svg", [owner, trackedLinkValidator.linkParams], utils.wrapAsync(trackedLinkController.qr.bind(trackedLinkController)));

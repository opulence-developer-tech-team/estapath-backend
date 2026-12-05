import { Router } from "express";
import { utils } from "../utils";
import { trackedLinkController } from "./controller";
import { trackedLinkValidator } from "./validator";

// The public short links (Q3: go.<domain>/<slug>; /l/<slug> on the API in
// development). No sign-in: anyone who scans or taps may follow one.
export const RedirectRouter = Router();

/**
 * @route GET <SHORT_LINK_URL>/:slug
 * @desc Record the click (hashed IP and browser), then redirect to the campaign's destination
 * @access Public
 */
RedirectRouter.get("/:slug", [trackedLinkValidator.redirect], utils.wrapAsync(trackedLinkController.redirect.bind(trackedLinkController)));

import { Router } from "express";
import GeneralMiddleware from "../middleware/general";
import { utils } from "../utils";
import { commonValidator } from "../utils/validator";
import { googleSignInController } from "./controller";
import { googleSignInValidator } from "./validator";

export const GoogleSignInRouter = Router();

/**
 * @route GET /api/v1/auth/google
 * @desc Whether "Sign in with Google" is offered here
 * @access Public
 */
GoogleSignInRouter.get("/", [commonValidator.none], utils.wrapAsync(googleSignInController.offered.bind(googleSignInController)));

/**
 * @route POST /api/v1/auth/google/start
 * @desc Start at Google: keeps this browser's handle and answers with Google's address
 * @access Public (saves nothing of a company, so no Idempotency-Key, like signing in)
 */
GoogleSignInRouter.post("/start", [GeneralMiddleware.AuthRateLimiting, googleSignInValidator.start], utils.wrapAsync(googleSignInController.start.bind(googleSignInController)));

/**
 * @route GET /api/v1/auth/google/return
 * @desc Google sends the browser back here; always answers with a move to our own app
 * @access Public (the start's cookie)
 */
GoogleSignInRouter.get("/return", [GeneralMiddleware.AuthRateLimiting, googleSignInValidator.return], utils.wrapAsync(googleSignInController.return.bind(googleSignInController)));

/**
 * @route GET /api/v1/auth/google/pending
 * @desc What the finishing page must show
 * @access Public (the finishing cookie)
 */
GoogleSignInRouter.get("/pending", [GeneralMiddleware.AuthRateLimiting, commonValidator.none], utils.wrapAsync(googleSignInController.pending.bind(googleSignInController)));

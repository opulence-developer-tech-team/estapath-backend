import { Router } from "express";

import { authController } from "./controller";
import { utils } from "../utils";
import { commonValidator } from "../utils/validator";
import { authValidator } from "./validator";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import GeneralMiddleware from "../middleware/general";
import { publicIdempotency } from "../middleware/idempotency";
import { leastAnswerTime } from "../middleware/leastAnswerTime";
import { signUpBrowser } from "./signUpBrowser";
import config from "../config";

export const AuthRouter = Router();

// 19 §D9: these answer the same whatever the email has, and as slowly.
const codeAnswerTime = leastAnswerTime(() => config.auth.codeAnswerMs);

/**
 * @route POST /api/v1/auth/sign-up
 * @desc Create an organisation (country, currency, time zone) and its first Owner/Admin; emails a code.
 *       The same answer when the email has an account: only its inbox learns so
 * @access Public
 */
AuthRouter.post(
  "/sign-up",
  [GeneralMiddleware.AuthRateLimiting, authValidator.signUp, leastAnswerTime(() => config.auth.signUpAnswerMs), signUpBrowser.remember, publicIdempotency((req) => String(req.body.email).toLowerCase())],
  utils.wrapAsync(authController.signUp.bind(authController))
);

/**
 * @route POST /api/v1/auth/verify-email
 * @desc Check the emailed code; signs the user in, with the password or from the browser that signed up
 * @access Public
 */
AuthRouter.post(
  "/verify-email",
  [GeneralMiddleware.AuthRateLimiting, authValidator.verifyEmail, codeAnswerTime],
  utils.wrapAsync(authController.verifyEmail.bind(authController))
);

/**
 * @route POST /api/v1/auth/resend-otp
 * @desc Send a new verification code (30-second cooldown)
 * @access Public
 */
AuthRouter.post(
  "/resend-otp",
  [GeneralMiddleware.AuthRateLimiting, authValidator.email, codeAnswerTime],
  utils.wrapAsync(authController.resendVerificationOtp.bind(authController))
);

/**
 * @route POST /api/v1/auth/login
 * @desc Email + password; sets the session cookies, or asks for the email code
 * @access Public
 */
AuthRouter.post(
  "/login",
  [GeneralMiddleware.AuthRateLimiting, authValidator.login],
  utils.wrapAsync(authController.login.bind(authController))
);

/**
 * @route POST /api/v1/auth/refresh
 * @desc Rotate the refresh cookie and issue a new access cookie
 * @access Public (refresh cookie)
 */
AuthRouter.post("/refresh", [commonValidator.none], utils.wrapAsync(authController.refresh.bind(authController)));

/**
 * @route POST /api/v1/auth/logout
 * @desc End this device's session
 * @access Public (cookies)
 */
AuthRouter.post("/logout", [commonValidator.none], utils.wrapAsync(authController.logout.bind(authController)));

/**
 * @route POST /api/v1/auth/request-password-reset
 * @desc Email a reset code if the account exists (same answer either way)
 * @access Public
 */
AuthRouter.post(
  "/request-password-reset",
  [GeneralMiddleware.AuthRateLimiting, authValidator.email, codeAnswerTime],
  utils.wrapAsync(authController.requestPasswordReset.bind(authController))
);

/**
 * @route POST /api/v1/auth/reset-password
 * @desc Check the reset code and set a new password; signs out every device
 * @access Public
 */
AuthRouter.post(
  "/reset-password",
  [GeneralMiddleware.AuthRateLimiting, authValidator.resetPassword, codeAnswerTime],
  utils.wrapAsync(authController.resetPassword.bind(authController))
);

/**
 * @route GET /api/v1/auth/me
 * @desc The signed-in user and their organisation
 * @access Private
 */
AuthRouter.get("/me", [isAuth, isVerified, commonValidator.none], utils.wrapAsync(authController.me.bind(authController)));

/**
 * @route GET /api/v1/auth/me/ways-in
 * @desc How the signed-in person can get in: a password, a Google account
 * @access Private (yourself only)
 */
AuthRouter.get("/me/ways-in", [isAuth, isVerified, commonValidator.none], utils.wrapAsync(authController.waysIn.bind(authController)));

/**
 * @route POST /api/v1/auth/password
 * @desc The first password of somebody who came by Google, with the emailed code
 * @access Private (yourself only)
 */
AuthRouter.post("/password", [GeneralMiddleware.AuthRateLimiting, isAuth, isVerified, authValidator.firstPassword], utils.wrapAsync(authController.firstPassword.bind(authController)));

/**
 * @route PATCH /api/v1/auth/me/first-steps
 * @desc Hide the setup checklist on your own Home, or show it again; say that the tour was seen
 * @access Private (yourself only)
 */
AuthRouter.patch("/me/first-steps", [isAuth, isVerified, authValidator.firstSteps], utils.wrapAsync(authController.firstSteps.bind(authController)));

/**
 * @route POST /api/v1/auth/logout-everywhere
 * @desc End every session of the signed-in user
 * @access Private
 */
AuthRouter.post(
  "/logout-everywhere",
  [isAuth, isVerified, commonValidator.none],
  utils.wrapAsync(authController.logoutEverywhere.bind(authController))
);

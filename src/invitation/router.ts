import { Router } from "express";
import { utils } from "../utils";
import { commonValidator } from "../utils/validator";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { requireRole } from "../middleware/require_role";
import GeneralMiddleware from "../middleware/general";
import { Role } from "../user/enum";
import { invitationController } from "./controller";
import { invitationValidator } from "./validator";
import { idempotencyKey } from "../middleware/idempotency";

export const InvitationRouter = Router();

// ── Public: the person opening the emailed link ──

/**
 * @route GET /api/v1/invitations/accept/:token
 * @desc Organisation, email and role for the accept screen
 * @access Public (invitation link)
 */
InvitationRouter.get(
  "/accept/:token",
  [GeneralMiddleware.AuthRateLimiting, invitationValidator.tokenParam],
  utils.wrapAsync(invitationController.previewInvitation.bind(invitationController))
);

/**
 * @route POST /api/v1/invitations/accept
 * @desc Set a password, join the organisation and sign in
 * @access Public (invitation link)
 */
InvitationRouter.post(
  "/accept",
  [GeneralMiddleware.AuthRateLimiting, invitationValidator.acceptInvitation],
  utils.wrapAsync(invitationController.acceptInvitation.bind(invitationController))
);

// ── Owner/Admin ──

InvitationRouter.use(isAuth, isVerified, requireRole(Role.OwnerAdmin));

/**
 * @route POST /api/v1/invitations
 * @desc Invite a sales rep (or another Owner/Admin) by email
 * @access Owner/Admin
 */
InvitationRouter.post(
  "/",
  [invitationValidator.createInvitation, idempotencyKey],
  utils.wrapAsync(invitationController.createInvitation.bind(invitationController))
);

/**
 * @route GET /api/v1/invitations
 * @desc Pending invitations
 * @access Owner/Admin
 */
InvitationRouter.get("/", [commonValidator.none], utils.wrapAsync(invitationController.listPending.bind(invitationController)));

/**
 * @route POST /api/v1/invitations/:id/resend
 * @desc New link (the old one stops working), new 7-day expiry
 * @access Owner/Admin
 */
InvitationRouter.post(
  "/:id/resend",
  [invitationValidator.invitationId],
  utils.wrapAsync(invitationController.resendInvitation.bind(invitationController))
);

/**
 * @route PATCH /api/v1/invitations/:id/revoke
 * @desc Cancel a pending invitation
 * @access Owner/Admin
 */
InvitationRouter.patch(
  "/:id/revoke",
  [invitationValidator.invitationId],
  utils.wrapAsync(invitationController.revokeInvitation.bind(invitationController))
);

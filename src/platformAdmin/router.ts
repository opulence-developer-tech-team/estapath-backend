import { Router } from "express";
import { utils } from "../utils";
import { auditEventValidator } from "../auditEvent/validator";
import { commonValidator } from "../utils/validator";
import GeneralMiddleware from "../middleware/general";
import { isPlatformAdminAuth } from "../middleware/is_platform_admin_auth";
import { changesNeedSuperAdmin } from "../middleware/require_super_admin";
import { platformAdminController } from "./controller";
import { platformAdminValidator } from "./validator";

export const PlatformAdminRouter = Router();

/**
 * @route POST /api/v1/platform-admin/auth/login
 * @desc Platform staff sign-in (separate from organisation users)
 * @access Public
 */
PlatformAdminRouter.post(
  "/auth/login",
  [GeneralMiddleware.AuthRateLimiting, platformAdminValidator.login],
  utils.wrapAsync(platformAdminController.login.bind(platformAdminController)),
);

/**
 * @route POST /api/v1/platform-admin/auth/refresh
 * @access Public (platform refresh cookie)
 */
PlatformAdminRouter.post(
  "/auth/refresh",
  [commonValidator.none],
  utils.wrapAsync(
    platformAdminController.refresh.bind(platformAdminController),
  ),
);

/**
 * @route POST /api/v1/platform-admin/auth/logout
 * @access Public (cookies)
 */
PlatformAdminRouter.post(
  "/auth/logout",
  [commonValidator.none],
  utils.wrapAsync(platformAdminController.logout.bind(platformAdminController)),
);

PlatformAdminRouter.use(isPlatformAdminAuth, changesNeedSuperAdmin);

/**
 * @route GET /api/v1/platform-admin/auth/me
 * @access Platform admin
 */
PlatformAdminRouter.get(
  "/auth/me",
  [commonValidator.none],
  utils.wrapAsync(platformAdminController.me.bind(platformAdminController)),
);

/**
 * @route GET /api/v1/platform-admin/organizations?page=
 * @desc Every organisation with its user count
 * @access Platform admin
 */
PlatformAdminRouter.get(
  "/organizations",
  [platformAdminValidator.listOrganizations],
  utils.wrapAsync(
    platformAdminController.listOrganizations.bind(platformAdminController),
  ),
);

/**
 * @route POST /api/v1/platform-admin/organizations
 * @desc Create an organisation and invite its owner
 * @access Super admin
 */
PlatformAdminRouter.post(
  "/organizations",
  [platformAdminValidator.createOrganization],
  utils.wrapAsync(
    platformAdminController.createOrganization.bind(platformAdminController),
  ),
);

/**
 * @route GET /api/v1/platform-admin/organizations/:id/first-hour
 * @desc When a new company's first estate, plot, plan and payment were added: times only
 * @access Platform admin
 */
PlatformAdminRouter.get(
  "/organizations/:id/first-hour",
  [platformAdminValidator.organizationId],
  utils.wrapAsync(
    platformAdminController.firstHour.bind(platformAdminController),
  ),
);

/**
 * @route PATCH /api/v1/platform-admin/organizations/:id/suspend
 * @access Super admin
 */
PlatformAdminRouter.patch(
  "/organizations/:id/suspend",
  [platformAdminValidator.suspend],
  utils.wrapAsync(
    platformAdminController.suspendOrganization.bind(platformAdminController),
  ),
);

/**
 * @route PATCH /api/v1/platform-admin/organizations/:id/ai-allowance
 * @desc One organisation's monthly Estapath AI allowance, in US dollars
 * @access Super admin
 */
PlatformAdminRouter.patch(
  "/organizations/:id/ai-allowance",
  [platformAdminValidator.aiAllowance],
  utils.wrapAsync(
    platformAdminController.setAiAllowance.bind(platformAdminController),
  ),
);

/**
 * @route PATCH /api/v1/platform-admin/organizations/:id/reactivate
 * @access Super admin
 */
PlatformAdminRouter.patch(
  "/organizations/:id/reactivate",
  [platformAdminValidator.organizationId],
  utils.wrapAsync(
    platformAdminController.reactivateOrganization.bind(
      platformAdminController,
    ),
  ),
);

/**
 * @route GET /api/v1/platform-admin/health
 * @desc Database, Redis and uptime
 * @access Platform admin
 */
PlatformAdminRouter.get(
  "/health",
  [commonValidator.none],
  utils.wrapAsync(
    platformAdminController.systemHealth.bind(platformAdminController),
  ),
);

/**
 * @route GET /api/v1/platform-admin/audit-events
 * @desc Platform-level audit events
 * @access Platform admin
 */
PlatformAdminRouter.get(
  "/audit-events",
  [auditEventValidator.listQuery],
  utils.wrapAsync(
    platformAdminController.platformAuditEvents.bind(platformAdminController),
  ),
);

/**
 * @route GET /api/v1/platform-admin/support/grants
 * @desc Active support grants naming the signed-in admin
 * @access Platform admin
 */
PlatformAdminRouter.get(
  "/support/grants",
  [commonValidator.none],
  utils.wrapAsync(
    platformAdminController.listMyGrants.bind(platformAdminController),
  ),
);

/**
 * @route GET /api/v1/platform-admin/support/organizations/:id/team
 * @desc Read an organisation's team under an active grant (audited, read-only)
 * @access Platform admin with a grant
 */
PlatformAdminRouter.get(
  "/support/organizations/:id/team",
  [platformAdminValidator.organizationId],
  utils.wrapAsync(
    platformAdminController.supportViewTeam.bind(platformAdminController),
  ),
);

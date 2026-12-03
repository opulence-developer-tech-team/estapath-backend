import { Router } from "express";
import { utils } from "../utils";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { requireRole } from "../middleware/require_role";
import { Role } from "../user/enum";
import { auditEventController } from "./controller";
import { auditEventValidator } from "./validator";

export const AuditEventRouter = Router();

/**
 * @route GET /api/v1/audit-events
 * @desc The organisation's audit log, newest first
 * @access Owner/Admin
 */
AuditEventRouter.get(
  "/",
  [isAuth, isVerified, requireRole(Role.OwnerAdmin), auditEventValidator.listQuery],
  utils.wrapAsync(auditEventController.list.bind(auditEventController))
);

import { Response, NextFunction } from "express";
import { CustomRequest } from "../utils/interface";
import { MessageResponse } from "../utils/enum";
import { utils } from "../utils";
import { PlatformAdminRole } from "../platformAdmin/enum";

const READING = new Set(["GET", "HEAD", "OPTIONS"]);

// The changing routes support staff may use too, as "PATCH /path". None so
// far: a route added later refuses them until it is written here.
const SUPPORT_MAY_CHANGE = new Set<string>();

/**
 * After isPlatformAdminAuth, before every platform-admin route: support
 * staff look, only a super admin changes. Refused by the method, so nobody
 * has to remember it on a new route.
 */
export const changesNeedSuperAdmin = (req: CustomRequest, res: Response, next: NextFunction) => {
  if (READING.has(req.method) || req.platformAdmin?.role === PlatformAdminRole.SuperAdmin || SUPPORT_MAY_CHANGE.has(`${req.method} ${req.path}`)) return next();
  return utils.customResponse({
    status: 403,
    res,
    message: MessageResponse.Error,
    description: "Support staff can look but not change anything. Ask a super admin.",
    data: null,
  });
};

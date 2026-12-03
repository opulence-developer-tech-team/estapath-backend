import { Response, NextFunction } from "express";
import { CustomRequest } from "../utils/interface";
import { CookieName, MessageResponse } from "../utils/enum";
import { utils } from "../utils";
import { authUtil } from "../utils/auth";
import { requestContext } from "../utils/requestContext";
import { SessionPrincipalType } from "../session/enum";
import { sessionService } from "../session/service";
import { platformAdminService } from "../platformAdmin/service";
import { PlatformAdminStatus } from "../platformAdmin/enum";

const notAuthenticated = (res: Response) =>
  utils.customResponse({
    status: 401,
    res,
    message: MessageResponse.Error,
    description: "Not authenticated",
    data: null,
  });

// Platform staff: their own cookie, JWT secret and session type (as onaaga's
// isAdminAuth). The request runs in the platform context: no organisation.
export const isPlatformAdminAuth = async (req: CustomRequest, res: Response, next: NextFunction) => {
  const token = req.cookies?.[CookieName.PlatformAccessToken];
  if (!token) return notAuthenticated(res);

  const payload = authUtil.verifyAccessToken(token, SessionPrincipalType.PlatformAdmin);
  if (!payload) return notAuthenticated(res);

  const session = await sessionService.findActiveById(payload.sid, SessionPrincipalType.PlatformAdmin);
  if (!session || String(session.principalId) !== payload.sub) return notAuthenticated(res);

  const admin = await platformAdminService.findById(payload.sub);
  if (!admin || admin.status !== PlatformAdminStatus.Active) return notAuthenticated(res);

  req.platformAdminId = admin._id;
  req.platformAdmin = admin;
  req.sessionId = session._id;
  requestContext.setPlatformActor(admin._id);
  next();
};

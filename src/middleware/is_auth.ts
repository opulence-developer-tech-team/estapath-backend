import { Response, NextFunction } from "express";
import { CustomRequest } from "../utils/interface";
import { ActorType, CookieName, MessageResponse } from "../utils/enum";
import { utils } from "../utils";
import { authUtil } from "../utils/auth";
import { requestContext } from "../utils/requestContext";
import { SessionPrincipalType } from "../session/enum";
import { sessionService } from "../session/service";
import { userService } from "../user/service";

const notAuthenticated = (res: Response) =>
  utils.customResponse({
    status: 401,
    res,
    message: MessageResponse.Error,
    description: "Not authenticated",
    data: null,
  });

// Reads the access cookie, checks the session is still live (so logout and
// deactivation take effect at once, not when the token expires) and puts the
// user's organisation into the request context.
export const isAuth = async (req: CustomRequest, res: Response, next: NextFunction) => {
  const token = req.cookies?.[CookieName.AccessToken];
  if (!token) return notAuthenticated(res);

  const payload = authUtil.verifyAccessToken(token, SessionPrincipalType.User);
  if (!payload) return notAuthenticated(res);

  const session = await sessionService.findActiveById(payload.sid, SessionPrincipalType.User);
  if (!session || String(session.principalId) !== payload.sub) return notAuthenticated(res);

  const user = await userService.findSessionPrincipal(payload.sub);
  if (!user) return notAuthenticated(res);

  req.userId = user._id;
  req.organizationId = user.organizationId;
  req.sessionId = session._id;
  req.user = user;
  requestContext.setOrganization(user.organizationId, ActorType.User, user._id);
  next();
};

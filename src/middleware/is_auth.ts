import { Response, NextFunction } from "express";
import { Types } from "mongoose";
import { CustomRequest } from "../utils/interface";
import { ActorType, CookieName, MessageResponse } from "../utils/enum";
import { utils } from "../utils";
import { authUtil } from "../utils/auth";
import { requestContext } from "../utils/requestContext";
import { SessionPrincipalType } from "../session/enum";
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
// user's organisation into the request context. The session, the user and
// the organisation come back in one round trip (P2-FIX); isVerified uses
// the organisation loaded here.
export const isAuth = async (req: CustomRequest, res: Response, next: NextFunction) => {
  const token = req.cookies?.[CookieName.AccessToken];
  if (!token) return notAuthenticated(res);

  const payload = authUtil.verifyAccessToken(token, SessionPrincipalType.User);
  if (!payload) return notAuthenticated(res);

  const principal = await userService.loadSessionPrincipal(payload.sub, payload.sid);
  if (!principal?.sessionLive) return notAuthenticated(res);

  const { user, organization } = principal;
  req.userId = user._id;
  req.organizationId = user.organizationId;
  req.sessionId = new Types.ObjectId(payload.sid);
  req.user = user;
  req.organization = organization ?? undefined;
  requestContext.setOrganization(user.organizationId, ActorType.User, user._id);
  if (organization) requestContext.rememberOrganization(organization);
  next();
};

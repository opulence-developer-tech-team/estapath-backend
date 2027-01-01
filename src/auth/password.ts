import { Response } from "express";
import { authThrottleService } from "../authThrottle/service";
import { AuthThrottleAction } from "../authThrottle/enum";
import { utils } from "../utils";
import { authUtil } from "../utils/auth";
import { MessageResponse } from "../utils/enum";

// A password asked for again, by somebody we already know (joining Google,
// taking it off, finishing with Google). Counted with sign-in's own tries, so
// ten wrong ones lock it wherever they are made. False: answered already.
export const passwordConfirmed = async (res: Response, email: string, password: string, passwordHash: string | undefined): Promise<boolean> => {
  const throttle = await authThrottleService.state(AuthThrottleAction.SignIn, email);
  if (throttle.lockedSeconds) {
    authThrottleService.lockedResponse(res, AuthThrottleAction.SignIn, throttle.lockedSeconds);
    return false;
  }
  if (await authUtil.comparePassword(password, passwordHash)) {
    if (throttle.hasRecord) await authThrottleService.clear(AuthThrottleAction.SignIn, email);
    return true;
  }
  const nowLocked = await authThrottleService.record(AuthThrottleAction.SignIn, email);
  if (nowLocked) authThrottleService.lockedResponse(res, AuthThrottleAction.SignIn, nowLocked);
  // 403, not 401: the web app reads 401 as "your session ended".
  else utils.customResponse({ status: 403, res, message: MessageResponse.Error, description: "That password is incorrect.", data: null });
  return false;
};

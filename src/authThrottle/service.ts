import { Response } from "express";
import { AuthThrottle } from "./entity";
import { AuthThrottleAction } from "./enum";
import { IAuthThrottleState } from "./interface";
import { authUtil } from "../utils/auth";
import { utils } from "../utils";
import { MessageResponse } from "../utils/enum";
import config from "../config";

const LOCKED_MESSAGES: Record<AuthThrottleAction, string> = {
  [AuthThrottleAction.SignIn]: "Too many sign-in attempts for this email.",
  [AuthThrottleAction.PlatformSignIn]: "Too many sign-in attempts for this email.",
  [AuthThrottleAction.CodeRequest]: "Too many code requests for this email.",
  [AuthThrottleAction.PasswordReset]: "Too many password reset requests for this email.",
  [AuthThrottleAction.WrongCode]: "Too many wrong codes for this email.",
};

const limitsOf = (action: AuthThrottleAction) => (action === AuthThrottleAction.WrongCode ? config.authThrottle.wrongCodes : config.authThrottle);

const inWords = (seconds: number) => {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  const [count, unit] = minutes > 90 ? [Math.ceil(minutes / 60), "hour"] : [minutes, "minute"];
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
};

/**
 * Per-email limits (P1-SEC), on top of the per-IP limit. Offices and mobile
 * networks share IP addresses, so the IP limit is loose; this one stops
 * guessing one account's password from many addresses. It counts by email
 * whether or not an account exists, so a lockout reveals nothing.
 */
class AuthThrottleService {
  // Seconds left on this email's lockout for the action (0 when free).
  public async lockedFor(action: AuthThrottleAction, email: string): Promise<number> {
    return (await this.state(action, email)).lockedSeconds;
  }

  public async state(action: AuthThrottleAction, email: string): Promise<IAuthThrottleState> {
    const record = await AuthThrottle.findOne({ action, emailHash: this.key(email) }).lean();
    return { lockedSeconds: this.secondsLeft(record?.lockedUntil), hasRecord: Boolean(record) };
  }

  /**
   * Counts one attempt in the current window, atomically, and starts the
   * lockout when the count reaches the limit. Returns the seconds locked
   * after this attempt (0 when still free).
   */
  public async record(action: AuthThrottleAction, email: string): Promise<number> {
    const { maxAttempts, windowMinutes, lockMinutes } = limitsOf(action);
    const now = new Date();
    const inWindow = { $gt: ["$windowEndsAt", now] };
    const lockEnd = utils.addMinutes(now, lockMinutes);

    const record = await AuthThrottle.findOneAndUpdate(
      { action, emailHash: this.key(email) },
      [
        {
          $set: {
            count: { $cond: [inWindow, { $add: ["$count", 1] }, 1] },
            windowEndsAt: { $cond: [inWindow, "$windowEndsAt", utils.addMinutes(now, windowMinutes)] },
          },
        },
        {
          $set: {
            lockedUntil: {
              $cond: [
                { $and: [{ $gte: ["$count", maxAttempts] }, { $not: [{ $gt: ["$lockedUntil", now] }] }] },
                lockEnd,
                "$lockedUntil",
              ],
            },
            expiresAt: utils.addMinutes(now, windowMinutes + lockMinutes),
          },
        },
      ],
      { upsert: true, returnDocument: "after", updatePipeline: true }
    ).lean();

    return this.secondsLeft(record?.lockedUntil);
  }

  // For requests counted every time (codes, resets): seconds locked, or
  // counts this request and returns 0. The limit-th request is still served.
  public async consume(action: AuthThrottleAction, email: string): Promise<number> {
    const locked = await this.lockedFor(action, email);
    if (locked) return locked;
    await this.record(action, email);
    return 0;
  }

  // A successful sign-in starts the count again.
  public async clear(action: AuthThrottleAction, email: string) {
    await AuthThrottle.deleteOne({ action, emailHash: this.key(email) });
  }

  // 429 with a clear message and when to try again.
  public lockedResponse(res: Response, action: AuthThrottleAction, seconds: number) {
    res.setHeader("Retry-After", String(seconds));
    return utils.customResponse({
      status: 429,
      res,
      message: MessageResponse.Locked,
      description: `${LOCKED_MESSAGES[action]} Please try again in ${inWords(seconds)}.`,
      data: { retryAfterSeconds: seconds },
    });
  }

  private key(email: string) {
    return authUtil.keyedHash(email.trim().toLowerCase());
  }

  private secondsLeft(until: Date | null | undefined) {
    return until ? utils.secondsUntil(until, 0) : 0;
  }
}

export const authThrottleService = new AuthThrottleService();

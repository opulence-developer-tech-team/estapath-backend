import { Document } from "mongoose";
import { AuthThrottleAction } from "./enum";

export interface IAuthThrottle extends Document {
  action: AuthThrottleAction;
  // keyedHash of the lower-cased email: the address itself is never stored.
  emailHash: string;
  count: number;
  windowEndsAt: Date;
  lockedUntil?: Date | null;
  expiresAt: Date;
}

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

// An email's state for one action: seconds locked (0 when free) and whether
// any attempts are on record (so a successful sign-in only clears when there
// is something to clear).
export interface IAuthThrottleState {
  lockedSeconds: number;
  hasRecord: boolean;
}

import { NextFunction, Request, Response } from "express";
import { IDEMPOTENCY } from "../idempotency/constants";
import { authUtil } from "../utils/auth";
import { CookieName } from "../utils/enum";

// The browser that signed up (19 §D9, correction 2): a value only it has, in
// a cookie no script can read. The database keeps its fingerprint alone. With
// the emailed code it stands for the password that browser chose.

// Made from the sign-up's own Idempotency-Key, not drawn by chance: a sign-up
// sent again because its answer was lost gives the browser the same value.
const valueFor = (email: string, key: string) => authUtil.keyedHash(`sign-up browser\n${email}\n${key}`);

const fingerprint = (value: string) => authUtil.sha256(value);

export const signUpBrowser = {
  // Before the idempotency middleware, which answers a repeat by itself.
  remember: (req: Request, res: Response, next: NextFunction) => {
    const key = req.get(IDEMPOTENCY.header);
    if (key && IDEMPOTENCY.keyPattern.test(key)) authUtil.setSignUpCookie(res, valueFor(req.body.email, key));
    next();
  },

  hashFor: (req: Request, email: string) => fingerprint(valueFor(email, req.get(IDEMPOTENCY.header)!)),

  // Another browser that gave the right password: its own value.
  trust: (res: Response) => {
    const value = authUtil.randomToken();
    authUtil.setSignUpCookie(res, value);
    return fingerprint(value);
  },

  is: (req: Request, hash: string | undefined) => {
    const value = req.cookies?.[CookieName.SignUp];
    return typeof value === "string" && Boolean(hash) && authUtil.safeEqual(fingerprint(value), hash!);
  },
};

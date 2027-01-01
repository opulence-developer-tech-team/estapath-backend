import bcrypt from "bcrypt";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { CookieOptions, Response } from "express";
import config from "../config";
import { GOOGLE_PATHS } from "../googleSignIn/constants";
import { CookieName } from "./enum";
import { IAccessTokenPayload, ISessionCookieNames, ISessionTokens } from "./interface";
import { SessionPrincipalType } from "../session/enum";

// A bcrypt hash of a random string, compared against when no account exists,
// so an unknown email takes as long as a wrong password. Same cost as real
// hashes, or the timing would reveal which emails have accounts.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(crypto.randomUUID(), config.auth.bcryptRounds);

// "$2b$12$" and 22 characters: where a bcrypt hash keeps its cost and salt.
const BCRYPT_SALT_LENGTH = 29;

const ACCESS_COOKIE_MAX_AGE_MS = 15 * 60 * 1000;

class AuthUtil {
  // `like`: with the salt of a hash we have, so one slow hash tells whether a
  // password is this one or that one (matchingPassword).
  public hashPassword(password: string, like?: string): Promise<string> {
    return bcrypt.hash(password, like ? like.slice(0, BCRYPT_SALT_LENGTH) : config.auth.bcryptRounds);
  }

  // Exposed for the test that checks its cost.
  public readonly dummyPasswordHash = DUMMY_PASSWORD_HASH;

  public comparePassword(password: string, hashed: string | undefined | null): Promise<boolean> {
    return bcrypt.compare(password, hashed ?? DUMMY_PASSWORD_HASH);
  }

  // Which of two hashes, made with the same salt, this password has. One slow
  // hash, whatever there is to compare with.
  public async matchingPassword(password: string, { chosen, again }: { chosen?: string; again?: string }) {
    const hash = await this.hashPassword(password, chosen ?? again ?? DUMMY_PASSWORD_HASH);
    return { chosen: Boolean(chosen) && this.safeEqual(hash, chosen!), again: Boolean(again) && this.safeEqual(hash, again!) };
  }

  // Refresh and invitation tokens (32 random bytes) are stored as SHA-256
  // hashes: looked up directly, useless if the database leaks (D3, D4).
  public sha256(value: string): string {
    return crypto.createHash("sha256").update(value).digest("hex");
  }

  // Keyed hash (HMAC with HASH_SECRET) for short or guessable values we only
  // compare: emailed codes and IP addresses. A leaked database alone cannot
  // reverse a 6-digit code.
  public keyedHash(value: string): string {
    return crypto.createHmac("sha256", config.auth.hashSecret).update(value).digest("hex");
  }

  public randomToken(bytes = 32): string {
    return crypto.randomBytes(bytes).toString("base64url");
  }

  public safeEqual(a: string, b: string): boolean {
    const left = Buffer.from(a);
    const right = Buffer.from(b);
    return left.length === right.length && crypto.timingSafeEqual(left, right);
  }

  private secretFor(principalType: SessionPrincipalType) {
    return principalType === SessionPrincipalType.PlatformAdmin ? config.jwt.platformAdminSecret : config.jwt.secret;
  }

  public generateAccessToken(payload: IAccessTokenPayload): string {
    return jwt.sign(payload, this.secretFor(payload.typ), {
      expiresIn: config.jwt.accessExpiresIn as jwt.SignOptions["expiresIn"],
    });
  }

  public verifyAccessToken(token: string, principalType: SessionPrincipalType): IAccessTokenPayload | null {
    try {
      const decoded = jwt.verify(token, this.secretFor(principalType)) as IAccessTokenPayload;
      return decoded.typ === principalType ? decoded : null;
    } catch {
      return null;
    }
  }

  private baseCookie(): CookieOptions {
    return {
      httpOnly: true,
      secure: config.cookies.secure,
      sameSite: "lax",
      domain: config.cookies.domain,
    };
  }

  // Organisation users and platform admins use different cookie names and
  // refresh paths, so the two kinds of session never mix in one browser.
  public cookieNames(principalType: SessionPrincipalType): ISessionCookieNames {
    return principalType === SessionPrincipalType.User
      ? {
          access: CookieName.AccessToken,
          refresh: CookieName.RefreshToken,
          hint: CookieName.SessionHint,
          refreshPath: "/api/v1/auth",
        }
      : {
          access: CookieName.PlatformAccessToken,
          refresh: CookieName.PlatformRefreshToken,
          hint: CookieName.PlatformSessionHint,
          refreshPath: "/api/v1/platform-admin/auth",
        };
  }

  public setSessionCookies(res: Response, principalType: SessionPrincipalType, tokens: ISessionTokens) {
    const names = this.cookieNames(principalType);
    const refreshMaxAge = config.auth.refreshTtlDays * 24 * 60 * 60 * 1000;

    res.cookie(names.access, tokens.accessToken, { ...this.baseCookie(), path: "/", maxAge: ACCESS_COOKIE_MAX_AGE_MS });
    res.cookie(names.refresh, tokens.refreshToken, {
      ...this.baseCookie(),
      path: names.refreshPath,
      maxAge: refreshMaxAge,
    });
    res.cookie(names.hint, "1", { ...this.baseCookie(), httpOnly: false, path: "/", maxAge: refreshMaxAge });
  }

  // The handle of one trip to Google: sent to those routes only (19 §D2).
  // Lax, so it comes along when Google sends the browser back.
  public setGoogleCookie(res: Response, name: CookieName.GoogleStart | CookieName.GoogleFinish, handle: string, maxAge: number) {
    res.cookie(name, handle, { ...this.baseCookie(), path: GOOGLE_PATHS.cookies, maxAge });
  }

  public clearGoogleCookie(res: Response, name: CookieName.GoogleStart | CookieName.GoogleFinish) {
    res.clearCookie(name, { ...this.baseCookie(), path: GOOGLE_PATHS.cookies });
  }

  // Kept as long as an unfinished sign-up is.
  public setSignUpCookie(res: Response, value: string) {
    res.cookie(CookieName.SignUp, value, { ...this.baseCookie(), path: "/api/v1/auth", maxAge: config.auth.unverifiedRetentionDays * 24 * 60 * 60 * 1000 });
  }

  public clearSessionCookies(res: Response, principalType: SessionPrincipalType) {
    const names = this.cookieNames(principalType);
    const base = this.baseCookie();
    res.clearCookie(names.access, { ...base, path: "/" });
    res.clearCookie(names.refresh, { ...base, path: names.refreshPath });
    res.clearCookie(names.hint, { ...base, httpOnly: false, path: "/" });
  }
}

export const authUtil = new AuthUtil();

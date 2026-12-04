import { describe, expect, it, vi } from "vitest";
import config from "../../src/config";
import { AuthThrottle } from "../../src/authThrottle/entity";
import { AuthThrottleAction } from "../../src/authThrottle/enum";
import { MessageResponse } from "../../src/utils/enum";
import { PASSWORD, login, newAgent, signUpVerified, signedInPlatformAdmin, uniqueEmail } from "../helpers/api";

// P1-SEC brute force: a loose per-IP limit plus a strict per-email one.

const WRONG = "Wr0ng!Password";
const LIMIT = config.authThrottle.maxAttempts;

// Ends the window and any lockout, as if 15 minutes had passed.
const timePasses = () => AuthThrottle.updateMany({}, { windowEndsAt: new Date(0), lockedUntil: new Date(0) });

describe("per-email sign-in limit", () => {
  it("locks an email for 15 minutes after 10 wrong passwords, even for the right one", async () => {
    const owner = await signUpVerified();
    const agent = newAgent();

    for (let attempt = 1; attempt < LIMIT; attempt++) {
      expect((await login(agent, owner.email, WRONG)).status).toBe(401);
    }
    const tenth = await login(agent, owner.email, WRONG);
    expect(tenth.status).toBe(429);
    expect(tenth.body.message).toBe(MessageResponse.Locked);
    expect(tenth.body.description).toBe("Too many sign-in attempts for this email. Please try again in 15 minutes.");
    expect(Number(tenth.headers["retry-after"])).toBeGreaterThan(14 * 60);

    // Locked: even the right password is refused, from any device.
    const right = await login(newAgent(), owner.email, PASSWORD);
    expect(right.status).toBe(429);
    expect(right.headers["set-cookie"]).toBeUndefined();

    // Other accounts are unaffected.
    const other = await signUpVerified();
    expect((await login(newAgent(), other.email)).status).toBe(200);

    // After the lockout, the right password works and the count starts again.
    await timePasses();
    expect((await login(newAgent(), owner.email)).status).toBe(200);
    expect(await AuthThrottle.countDocuments({ action: AuthThrottleAction.SignIn })).toBe(0);
  });

  it("a successful sign-in clears the failures", async () => {
    const owner = await signUpVerified();
    for (let attempt = 1; attempt < LIMIT; attempt++) await login(newAgent(), owner.email, WRONG);
    expect((await login(newAgent(), owner.email)).status).toBe(200);
    expect((await login(newAgent(), owner.email, WRONG)).status).toBe(401);
  });

  it("locks an email with no account the same way, so a lockout reveals nothing", async () => {
    const email = uniqueEmail("nobody");
    for (let attempt = 1; attempt < LIMIT; attempt++) {
      expect((await login(newAgent(), email, WRONG)).status).toBe(401);
    }
    expect((await login(newAgent(), email, WRONG)).status).toBe(429);
  });

  it("stores only a keyed hash of the email", async () => {
    const email = uniqueEmail("hashed");
    await login(newAgent(), email, WRONG);
    const stored = JSON.stringify(await AuthThrottle.find().lean());
    expect(stored).not.toContain(email);
  });

  it("platform sign-in has the same limit", async () => {
    const { email } = await signedInPlatformAdmin();
    const agent = newAgent();
    const attempt = (password: string) => agent.post("/api/v1/platform-admin/auth/login").send({ email, password });
    for (let i = 1; i < LIMIT; i++) expect((await attempt(WRONG)).status).toBe(401);
    expect((await attempt(WRONG)).status).toBe(429);
    expect((await attempt(PASSWORD)).status).toBe(429);
    await timePasses();
    expect((await attempt(PASSWORD)).status).toBe(200);
  });
});

describe("per-email code and reset request limits", () => {
  it("serves 10 code requests for an email in 15 minutes, then locks it", async () => {
    const email = uniqueEmail("codes");
    const resend = () => newAgent().post("/api/v1/auth/resend-otp").send({ email });
    for (let i = 0; i < LIMIT; i++) expect((await resend()).status).toBe(200);
    const locked = await resend();
    expect(locked.status).toBe(429);
    expect(locked.body.description).toBe("Too many code requests for this email. Please try again in 15 minutes.");
    await timePasses();
    expect((await resend()).status).toBe(200);
  });

  it("sign-up counts as a code request", async () => {
    const email = uniqueEmail("signup");
    for (let i = 0; i < LIMIT; i++) await newAgent().post("/api/v1/auth/resend-otp").send({ email });
    const res = await newAgent()
      .post("/api/v1/auth/sign-up")
      .send({
        organizationName: "Locked Co",
        country: "NG",
        currency: "NGN",
        timezone: "Africa/Lagos",
        firstName: "Ada",
        lastName: "Obi",
        email,
        password: PASSWORD,
        confirmPassword: PASSWORD,
      });
    expect(res.status).toBe(429);
  });

  it("serves 10 password reset requests for an email in 15 minutes, then locks it", async () => {
    const owner = await signUpVerified();
    const request = () => newAgent().post("/api/v1/auth/request-password-reset").send({ email: owner.email });
    for (let i = 0; i < LIMIT; i++) expect((await request()).status).toBe(200);
    const locked = await request();
    expect(locked.status).toBe(429);
    expect(locked.body.description).toBe("Too many password reset requests for this email. Please try again in 15 minutes.");
  });
});

describe("per-IP limit", () => {
  it("defaults to 100 auth requests per 15 minutes", async () => {
    vi.stubEnv("AUTH_RATE_LIMIT_PER_15_MINUTES", "");
    vi.resetModules();
    const fresh = (await import("../../src/config")).default;
    expect(fresh.rateLimit.authPer15Minutes).toBe(100);
    vi.unstubAllEnvs();
  });

  it("is applied to the auth routes", async () => {
    const res = await newAgent().post("/api/v1/auth/login").send({ email: uniqueEmail("ip"), password: WRONG });
    expect(res.headers["ratelimit-limit"]).toBe(String(config.rateLimit.authPer15Minutes));
  });
});

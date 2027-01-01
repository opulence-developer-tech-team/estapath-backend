import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import { Session } from "../../src/session/entity";
import { User } from "../../src/user/entity";
import { CookieName, MessageResponse, UnscopedReason } from "../../src/utils/enum";
import { Role, UserStatus } from "../../src/user/enum";
import { authUtil } from "../../src/utils/auth";
import { emailOutbox } from "../../src/utils/email";
import { cookieFrom, latestEmail, login, newAgent, PASSWORD, signUp, signUpVerified, uniqueEmail } from "../helpers/api";
import { asOrganization } from "../helpers/context";

// P1-S2 sign-up, P1-S3 login/logout, P1-S6 password reset.

describe("sign-up and email verification", () => {
  it("creates the organisation and its Owner/Admin, emails a code, and signs in on verify", async () => {
    const agent = newAgent();
    const email = uniqueEmail();
    const res = await signUp(agent, { email, organizationName: "Palm Grove Homes" });
    expect(res.status).toBe(201);
    expect(res.body.message).toBe(MessageResponse.VerifyEmail);
    expect(cookieFrom(res, CookieName.AccessToken)).toBeUndefined();

    const mail = await latestEmail(email);
    expect(mail?.code).toMatch(/^\d{6}$/);

    const verified = await agent.post("/api/v1/auth/verify-email").send({ email, otp: mail!.code });
    expect(verified.status).toBe(200);
    expect(verified.body.data.user).toMatchObject({ email, role: Role.OwnerAdmin, status: UserStatus.Active, emailVerified: true });
    // UI-M B4: phone fields' e.g. placeholder, from the market file.
    expect(verified.body.data.organization).toMatchObject({ name: "Palm Grove Homes", country: "NG", currency: "NGN", timezone: "Africa/Lagos", phoneExample: "0803 555 0100" });
    expect(cookieFrom(verified, CookieName.AccessToken)).toBeTruthy();

    const me = await agent.get("/api/v1/auth/me");
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe(email);
  });

  it("never stores the password or the code in the clear", async () => {
    const { email } = await signUpVerified();
    const stored = await User.findOne({ email }, "+passwordHash", { unscoped: UnscopedReason.LoginByEmail }).lean();
    expect(stored?.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(JSON.stringify(stored)).not.toContain(PASSWORD);
  });

  // 19 §D9 (1 January 2027): the answer no longer says that there is one.
  it("makes no second account for an email that has one, and doesn't say so", async () => {
    const { email, organization } = await signUpVerified();
    const res = await signUp(newAgent(), { email: email.toUpperCase(), organizationName: "Second Company" });
    expect(res.status).toBe(201);
    const accounts = await User.find({ email }).setOptions({ unscoped: UnscopedReason.EmailUniquenessCheck }).lean();
    expect(accounts.map(({ organizationId }) => String(organizationId))).toEqual([organization.id]);
  });

  it("validates the form: weak password, mismatch, unknown country and currency", async () => {
    const agent = newAgent();
    expect((await signUp(agent, { password: "short", confirmPassword: "short" })).status).toBe(400);
    expect((await signUp(agent, { confirmPassword: "Different!Pass1" })).status).toBe(400);
    expect((await signUp(agent, { country: "ZZ" })).status).toBe(400);
    expect((await signUp(agent, { currency: "XYZ" })).status).toBe(400);
    expect((await signUp(agent, { timezone: "Mars/Olympus" })).status).toBe(400);
  });

  it("accepts any ISO currency and time zone for a market (nothing hard-coded to Nigeria)", async () => {
    const res = await signUp(newAgent(), { currency: "USD", timezone: "Europe/London" });
    expect(res.status).toBe(201);
  });

  it("rejects a wrong code and locks the code after five wrong attempts", async () => {
    const agent = newAgent();
    const email = uniqueEmail();
    await signUp(agent, { email });
    const { code } = (await latestEmail(email))!;
    const wrong = code === "000000" ? "111111" : "000000";

    for (let i = 0; i < 5; i++) {
      expect((await agent.post("/api/v1/auth/verify-email").send({ email, otp: wrong })).status).toBe(400);
    }
    expect((await agent.post("/api/v1/auth/verify-email").send({ email, otp: code })).status).toBe(400);
  });

  it("limits code resends to one every 30 seconds", async () => {
    const agent = newAgent();
    const email = uniqueEmail();
    await signUp(agent, { email });
    const { code } = (await latestEmail(email))!;
    const res = await agent.post("/api/v1/auth/resend-otp").send({ email });
    // Asked too soon, nothing is sent; the answer doesn't say so (19 §D9).
    expect(res.status).toBe(200);
    expect(emailOutbox.forRecipient(email)).toHaveLength(1);
    expect((await agent.post("/api/v1/auth/verify-email").send({ email, otp: code })).status).toBe(200);
  });
});

describe("login and logout", () => {
  it("logs in with the right password and sets the three cookies", async () => {
    const { email } = await signUpVerified();
    const agent = newAgent();
    const res = await login(agent, email);
    expect(res.status).toBe(200);
    for (const name of [CookieName.AccessToken, CookieName.RefreshToken, CookieName.SessionHint]) {
      expect(cookieFrom(res, name)).toBeTruthy();
    }
    const setCookie = (res.headers["set-cookie"] as unknown as string[]).join("\n");
    expect(setCookie).toMatch(/estapath_at=[^;]+;.*HttpOnly/);
    expect(setCookie).toMatch(/estapath_rt=[^;]+;.*Path=\/api\/v1\/auth/);
    expect(setCookie).toMatch(/SameSite=Lax/);
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const { email } = await signUpVerified();
    const wrongPassword = await login(newAgent(), email, "Wrong!Passw0rd");
    const unknown = await login(newAgent(), uniqueEmail(), PASSWORD);
    expect(wrongPassword.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrongPassword.body.description).toBe(unknown.body.description);
  });

  it("asks an unverified user for the emailed code instead of signing in", async () => {
    const agent = newAgent();
    const email = uniqueEmail();
    await signUp(agent, { email });
    const res = await login(agent, email);
    expect(res.status).toBe(200);
    expect(res.body.message).toBe(MessageResponse.VerifyEmail);
    expect(cookieFrom(res, CookieName.AccessToken)).toBeUndefined();
  });

  it("refuses requests without a session", async () => {
    expect((await newAgent().get("/api/v1/auth/me")).status).toBe(401);
  });

  it("logout ends this device's session at once", async () => {
    const { agent } = await signUpVerified();
    const res = await agent.post("/api/v1/auth/logout");
    expect(res.status).toBe(200);
    expect(cookieFrom(res, CookieName.AccessToken)).toBe("");
    expect((await agent.get("/api/v1/auth/me")).status).toBe(401);
  });

  it("an access token stops working when its session is revoked, before it expires", async () => {
    const { agent, email } = await signUpVerified();
    const accessCookie = cookieFrom(await login(agent, email), CookieName.AccessToken)!;
    await agent.post("/api/v1/auth/logout");
    const replay = await newAgent().get("/api/v1/auth/me").set("Cookie", `${CookieName.AccessToken}=${accessCookie}`);
    expect(replay.status).toBe(401);
  });

  it("logout everywhere ends every session of the user", async () => {
    const { agent, email } = await signUpVerified();
    const laptop = newAgent();
    await login(laptop, email);

    const res = await agent.post("/api/v1/auth/logout-everywhere");
    expect(res.status).toBe(200);
    expect(res.body.data.sessionsRevoked).toBe(2);
    expect((await laptop.get("/api/v1/auth/me")).status).toBe(401);
    expect((await laptop.post("/api/v1/auth/refresh")).status).toBe(401);
  });

  it("refuses writes from another site's origin", async () => {
    const { email } = await signUpVerified();
    const res = await newAgent().post("/api/v1/auth/login").set("Origin", "https://evil.example").send({ email, password: PASSWORD });
    expect(res.status).toBe(403);
  });
});

describe("refresh token rotation", () => {
  it("rotates the refresh token and issues a new access token", async () => {
    const { agent, email } = await signUpVerified();
    const first = cookieFrom(await login(agent, email), CookieName.RefreshToken);
    const res = await agent.post("/api/v1/auth/refresh");
    expect(res.status).toBe(200);
    const second = cookieFrom(res, CookieName.RefreshToken);
    expect(second).toBeTruthy();
    expect(second).not.toBe(first);
    expect((await agent.get("/api/v1/auth/me")).status).toBe(200);
  });

  it("a second tab refreshing with the old token inside 30 seconds gets 409, not a sign-out", async () => {
    const { agent, email } = await signUpVerified();
    const old = cookieFrom(await login(agent, email), CookieName.RefreshToken)!;
    await agent.post("/api/v1/auth/refresh");

    const otherTab = await newAgent().post("/api/v1/auth/refresh").set("Cookie", `${CookieName.RefreshToken}=${old}`);
    expect(otherTab.status).toBe(409);
    expect((await agent.get("/api/v1/auth/me")).status).toBe(200);
  });

  it("an old token replayed after the grace window revokes the session (theft)", async () => {
    const { agent, email } = await signUpVerified();
    const old = cookieFrom(await login(agent, email), CookieName.RefreshToken)!;
    await agent.post("/api/v1/auth/refresh");
    await Session.updateMany({}, { $set: { rotatedAt: new Date(Date.now() - 60_000) } });

    const thief = await newAgent().post("/api/v1/auth/refresh").set("Cookie", `${CookieName.RefreshToken}=${old}`);
    expect(thief.status).toBe(401);
    expect((await agent.post("/api/v1/auth/refresh")).status).toBe(401);
  });

  it("an unknown refresh token is refused", async () => {
    const res = await newAgent().post("/api/v1/auth/refresh").set("Cookie", `${CookieName.RefreshToken}=nonsense`);
    expect(res.status).toBe(401);
  });
});

// The verification code went out moments ago; move it back past the
// 30-second resend cooldown so a reset code can be sent.
const skipResendCooldown = (organizationId: string, email: string) =>
  asOrganization(new Types.ObjectId(organizationId), () =>
    User.updateOne({ email }, { $set: { lastOtpSentAt: new Date(Date.now() - 60_000) } }),
  );

describe("password reset", () => {
  it("answers the same whether or not the account exists", async () => {
    const { email } = await signUpVerified();
    const known = await newAgent().post("/api/v1/auth/request-password-reset").send({ email });
    const unknown = await newAgent().post("/api/v1/auth/request-password-reset").send({ email: uniqueEmail() });
    expect(known.status).toBe(200);
    expect(unknown.status).toBe(200);
    expect(known.body.description).toBe(unknown.body.description);
  });

  it("sets a new password with the emailed code and signs out every device", async () => {
    const { agent, email, organization } = await signUpVerified();
    await skipResendCooldown(organization.id, email);

    await newAgent().post("/api/v1/auth/request-password-reset").send({ email });
    const { code } = (await latestEmail(email))!;
    const newPassword = "N3w!Passw0rd!";

    const res = await newAgent().post("/api/v1/auth/reset-password").send({ email, otp: code, newPassword, confirmPassword: newPassword });
    expect(res.status).toBe(200);
    expect((await agent.get("/api/v1/auth/me")).status).toBe(401);
    expect((await login(newAgent(), email)).status).toBe(401);
    expect((await login(newAgent(), email, newPassword)).status).toBe(200);
  });

  it("refuses a wrong code", async () => {
    const { email, organization } = await signUpVerified();
    await skipResendCooldown(organization.id, email);
    await newAgent().post("/api/v1/auth/request-password-reset").send({ email });
    const { code } = (await latestEmail(email))!;
    const wrong = code === "000000" ? "111111" : "000000";
    const res = await newAgent().post("/api/v1/auth/reset-password").send({ email, otp: wrong, newPassword: "N3w!Passw0rd!", confirmPassword: "N3w!Passw0rd!" });
    expect(res.status).toBe(400);
  });
});

// Fix 2: the attempt limit holds under concurrent guesses. Fix 3: codes are
// stored as keyed hashes.
// One sentence, whatever the reason (19 §D9): how many were evaluated is read
// from the count kept with the account.
const INVALID = "That code didn't work. A code lasts 10 minutes and allows 5 tries. Use the newest email, or ask for a new code.";
const wrongCodeFor = (code: string) => (code === "000000" ? "111111" : "000000");

const loadOtpState = (organizationId: string, email: string) =>
  asOrganization(new Types.ObjectId(organizationId), () =>
    User.findOne({ email })
      .select("+emailVerificationOtpHash +emailVerificationAttempts +passwordResetOtpHash +passwordResetAttempts")
      .lean(),
  );

describe("emailed code limits", () => {
  it("20 concurrent wrong verification codes: at most 5 are evaluated, then even the right code is refused until a new one is sent", async () => {
    const agent = newAgent();
    const email = uniqueEmail();
    const signUpRes = await signUp(agent, { email });
    expect(signUpRes.status).toBe(201);
    const { code } = (await latestEmail(email))!;

    const results = await Promise.all(
      Array.from({ length: 20 }, () => newAgent().post("/api/v1/auth/verify-email").send({ email, otp: wrongCodeFor(code!) })),
    );
    expect(results.every((r) => r.status === 400)).toBe(true);
    expect(results.every((r) => r.body.description === INVALID)).toBe(true);

    const stored = await User.findOne({ email }, "+emailVerificationAttempts organizationId", { unscoped: UnscopedReason.EmailVerificationLookup }).lean();
    expect(stored?.emailVerificationAttempts).toBe(5);
    expect((await agent.post("/api/v1/auth/verify-email").send({ email, otp: code })).status).toBe(400);

    // A new code resets the tries.
    await skipResendCooldown(String(stored!.organizationId), email);
    expect((await agent.post("/api/v1/auth/resend-otp").send({ email })).status).toBe(200);
    const fresh = (await latestEmail(email))!.code;
    expect((await agent.post("/api/v1/auth/verify-email").send({ email, otp: fresh })).status).toBe(200);
  });

  it("20 concurrent wrong reset codes: at most 5 are evaluated, then the right code is refused until a new one is sent", async () => {
    const { email, organization } = await signUpVerified();
    await skipResendCooldown(organization.id, email);
    await newAgent().post("/api/v1/auth/request-password-reset").send({ email });
    const { code } = (await latestEmail(email))!;
    const body = (otp: string) => ({ email, otp, newPassword: "N3w!Passw0rd!", confirmPassword: "N3w!Passw0rd!" });

    const results = await Promise.all(
      Array.from({ length: 20 }, () => newAgent().post("/api/v1/auth/reset-password").send(body(wrongCodeFor(code!)))),
    );
    expect(results.every((r) => r.status === 400)).toBe(true);
    expect(results.every((r) => r.body.description === INVALID)).toBe(true);
    expect((await loadOtpState(organization.id, email))?.passwordResetAttempts).toBe(5);
    expect((await newAgent().post("/api/v1/auth/reset-password").send(body(code!))).status).toBe(400);

    await skipResendCooldown(organization.id, email);
    await newAgent().post("/api/v1/auth/request-password-reset").send({ email });
    const fresh = (await latestEmail(email))!.code!;
    expect((await newAgent().post("/api/v1/auth/reset-password").send(body(fresh))).status).toBe(200);
  });

  it("stores codes as HMAC keyed hashes, not plain SHA-256", async () => {
    const { email, organization } = await signUpVerified();
    await skipResendCooldown(organization.id, email);
    await newAgent().post("/api/v1/auth/request-password-reset").send({ email });
    const { code } = (await latestEmail(email))!;
    const stored = await loadOtpState(organization.id, email);
    expect(stored?.passwordResetOtpHash).toBe(authUtil.keyedHash(code!));
    expect(stored?.passwordResetOtpHash).not.toBe(authUtil.sha256(code!));
  });
});

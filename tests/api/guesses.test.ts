import TestAgent from "supertest/lib/agent";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Session } from "../../src/session/entity";
import { User } from "../../src/user/entity";
import { userService } from "../../src/user/service";
import { emailOutbox } from "../../src/utils/email";
import { CookieName, MessageResponse, UnscopedReason } from "../../src/utils/enum";
import Logging from "../../src/utils/loggin";
import { asOrganization } from "../helpers/context";
import { cookieFrom, inviteSalesRep, latestEmail, login, newAgent, PASSWORD, signUp, signUpVerified, uniqueEmail } from "../helpers/api";

// What the security review of Part 8.2 found (19 §D9, "After the review").

const STRANGERS = "Str4nger!Passw0rd";
const strangerSignsUp = (email: string, agent = newAgent()) => signUp(agent, { email, password: STRANGERS, confirmPassword: STRANGERS });
const users = () => User.collection;
const find = async (email: string) => (await User.findOne({ email }).setOptions({ unscoped: UnscopedReason.EmailUniquenessCheck }).lean())!;
// As if half a minute had passed since the last email, over and over.
const waited = (email: string) => users().updateOne({ email }, { $set: { lastOtpSentAt: new Date(0), accountNoticeSentAt: new Date(0) } });
const newestCode = async (email: string) => (await latestEmail(email))!.code!;
const notThis = (code: string) => (code === "000000" ? "111111" : "000000");
const verify = (email: string, otp: string, agent: TestAgent = newAgent()) => agent.post("/api/v1/auth/verify-email").send({ email, otp });
const askReset = (email: string) => newAgent().post("/api/v1/auth/request-password-reset").send({ email });
const reset = (email: string, otp: string) => newAgent().post("/api/v1/auth/reset-password").send({ email, otp, newPassword: PASSWORD, confirmPassword: PASSWORD });
const said = ({ status, body }: { status: number; body: { message: string; description: string } }) => `${status} ${body.message} ${body.description}`;

const TOO_MANY = "429 locked Too many wrong codes for this email. Please try again in 24 hours.";

afterEach(() => vi.restoreAllMocks());

describe("a sign-up nobody finished, 7 days later", () => {
  it("answers as an email that has an account does, before the clean-up has run", async () => {
    const free = uniqueEmail("free");
    const { email: taken } = await signUpVerified();
    const old = new Date(Date.now() - 7 * 86_400_000 - 1000);
    const answers: string[] = [];
    for (const email of [free, taken]) {
      await strangerSignsUp(email);
      expect((await login(newAgent(), email, STRANGERS)).body.message).toBe(MessageResponse.VerifyEmail);
      await users().updateOne({ email }, { $set: email === free ? { createdAt: old } : { "signUpAgain.at": old } });
      answers.push(said(await login(newAgent(), email, STRANGERS)));
    }
    expect(answers).toEqual(["401 error Email or password is incorrect.", "401 error Email or password is incorrect."]);
  });
});

describe("signing in with the password of a sign-up, again and again", () => {
  it("sends at most ten emails in 15 minutes, whatever the email has, and answers the same", async () => {
    for (const email of [uniqueEmail("free"), (await signUpVerified()).email]) {
      const before = emailOutbox.forRecipient(email).length;
      await strangerSignsUp(email);
      for (let i = 0; i < 14; i += 1) {
        await waited(email);
        const res = await login(newAgent(), email, STRANGERS);
        expect([res.status, res.body.message]).toEqual([200, MessageResponse.VerifyEmail]);
      }
      expect.soft(emailOutbox.forRecipient(email).length - before).toBeLessThanOrEqual(10);
    }
  });
});

describe("wrong codes, however many new codes are asked for", () => {
  it("30 in a day lock the email's codes: the right sign-up code then does nothing", async () => {
    const email = uniqueEmail("guessed");
    const agent = newAgent();
    await strangerSignsUp(email, agent);
    const answers: string[] = [];
    for (let i = 0; i < 30; i += 1) {
      if (i % 5 === 0) {
        await waited(email);
        await login(agent, email, STRANGERS);
      }
      answers.push(said(await verify(email, notThis(await newestCode(email)), agent)));
    }
    expect(new Set(answers.slice(0, 29)).size).toBe(1);
    expect(answers[29]).toBe(TOO_MANY);
    await waited(email);
    await login(agent, email, STRANGERS);
    const right = await verify(email, await newestCode(email), agent);
    expect(said(right)).toBe(TOO_MANY);
    expect(cookieFrom(right, CookieName.AccessToken)).toBeUndefined();
    expect((await find(email)).emailVerified).toBe(false);
  });

  it("the same for a reset code: the password stays", async () => {
    const { email } = await signUpVerified();
    for (let i = 0; i < 30; i += 1) {
      if (i % 5 === 0) {
        await waited(email);
        await askReset(email);
      }
      await reset(email, notThis(await newestCode(email)));
    }
    await waited(email);
    await askReset(email);
    const res = await newAgent().post("/api/v1/auth/reset-password").send({ email, otp: await newestCode(email), newPassword: STRANGERS, confirmPassword: STRANGERS });
    expect(said(res)).toBe(TOO_MANY);
    // Signing in with a password isn't touched by it.
    expect((await login(newAgent(), email)).status).toBe(200);
  });

  it("the same for the first password of somebody who came by Google", async () => {
    const { email, agent } = await signUpVerified();
    await users().updateOne({ email }, { $unset: { passwordHash: "" } });
    const first = (otp: string) => agent.post("/api/v1/auth/password").send({ otp, newPassword: PASSWORD, confirmPassword: PASSWORD });
    for (let i = 0; i < 30; i += 1) {
      if (i % 5 === 0) {
        await waited(email);
        await askReset(email);
      }
      await first(notThis(await newestCode(email)));
    }
    await waited(email);
    await askReset(email);
    expect(said(await first(await newestCode(email)))).toBe(TOO_MANY);
  });

  it("an email with no account locks at the same try, with the same words", async () => {
    const answers: string[][] = [];
    for (const email of [uniqueEmail("nobody"), (await signUpVerified()).email]) {
      const own: string[] = [];
      for (let i = 0; i < 31; i += 1) own.push(said(i % 2 ? await verify(email, "000000") : await reset(email, "000000")));
      answers.push(own);
    }
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[0].slice(29)).toEqual([TOO_MANY, TOO_MANY]);
    expect(answers[0][28]).toMatch(/^400 /);
  });
});

describe("what stays behind", () => {
  const google = { googleSub: "sub-review", googleEmail: "review@example.com", googleJoinedAt: new Date() };

  it("taking Google off signs the other devices out, and keeps this one", async () => {
    const { email, agent } = await signUpVerified();
    await users().updateOne({ email }, { $set: google });
    const other = newAgent();
    await login(other, email);
    expect((await agent.post("/api/v1/auth/google/take-off").send({ password: PASSWORD })).status).toBe(200);
    expect((await other.get("/api/v1/auth/me")).status).toBe(401);
    expect((await agent.get("/api/v1/auth/me")).status).toBe(200);
    const { _id, organizationId } = await find(email);
    expect(await asOrganization(organizationId, () => Session.countDocuments({ principalId: _id, revokedAt: { $exists: false } }))).toBe(1);
  });

  it("the page of an unfinished Google sign-in goes when somebody comes in another way, or signs out everywhere", async () => {
    const cleared = (res: { headers: Record<string, unknown> }) => String(res.headers["set-cookie"]).includes(`${CookieName.GoogleFinish}=;`);
    const email = uniqueEmail("shared");
    const agent = newAgent();
    await signUp(agent, { email });
    expect.soft(cleared(await verify(email, await newestCode(email), agent)), "verify-email").toBe(true);
    expect.soft(cleared(await agent.post("/api/v1/auth/logout-everywhere")), "logout-everywhere").toBe(true);

    const { agent: owner } = await signUpVerified();
    const accept = vi.spyOn(await import("../../src/utils/auth").then(({ authUtil }) => authUtil), "clearGoogleCookie");
    await inviteSalesRep(owner);
    expect.soft(accept.mock.calls.map(([, name]) => name), "accept-invitation").toContain(CookieName.GoogleFinish);
  });

  it("a duplicate in the database is logged by its field, never by its value", async () => {
    const error = Object.assign(new Error('E11000 duplicate key error collection: estapath.users index: googleSub_1 dup key: { googleSub: "sub-private" }'), { code: 11000, keyPattern: { googleSub: 1 } });
    vi.spyOn(userService, "findForLogin").mockRejectedValue(error);
    const lines = vi.spyOn(Logging, "error").mockImplementation(() => undefined);
    expect((await login(newAgent(), uniqueEmail("dup"))).status).toBe(409);
    const logged = JSON.stringify(lines.mock.calls);
    expect(logged).toContain("googleSub");
    expect(logged).not.toContain("sub-private");
  });
});

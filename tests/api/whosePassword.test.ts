import crypto from "crypto";
import { Types } from "mongoose";
import { Response } from "supertest";
import TestAgent from "supertest/lib/agent";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import config from "../../src/config";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction } from "../../src/auditEvent/enum";
import { Organization } from "../../src/organization/entity";
import { unverifiedAccountService } from "../../src/unverifiedAccount/service";
import { User } from "../../src/user/entity";
import { UserStatus } from "../../src/user/enum";
import { CookieName, MessageResponse, UnscopedReason } from "../../src/utils/enum";
import { emailOutbox } from "../../src/utils/email";
import { asOrganization, asPlatform } from "../helpers/context";
import { cookieFrom, latestEmail, login, newAgent, PASSWORD, signUp, signUpVerified, uniqueEmail } from "../helpers/api";

// 19 §D9, correction 2: in every order of events, whoever owns the inbox ends
// with a password they chose, and nobody else with a way in.

const MINE = "M1ne!Passw0rd";
const STRANGERS = "Str4nger!Passw0rd";
const WRONG = "N0t!ThePassw0rd";
const ACCOUNT = "+passwordHash +signUpBrowserHash +signUpAgain +emailVerificationAttempts +emailVerificationOtpHash";

const signUpAs = (agent: TestAgent, email: string, password: string, organizationName = "Sunrise Estates") => signUp(agent, { email, password, confirmPassword: password, organizationName });
const codeFor = async (email: string) => (await latestEmail(email))!.code!;
const verify = (agent: TestAgent, email: string, otp: string, more: object = {}) => agent.post("/api/v1/auth/verify-email").send({ email, otp, ...more });
const account = async (email: string) => (await User.findOne({ email }).select(ACCOUNT).setOptions({ unscoped: UnscopedReason.EmailUniquenessCheck }).lean())!;
const edit = async (email: string, update: object) => {
  const user = await account(email);
  await asOrganization(user.organizationId, () => User.updateOne({ _id: user._id }, update));
};
const aMinuteAgo = () => new Date(Date.now() - 60_000);
const isIn = (res: Response) => {
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  expect(cookieFrom(res, CookieName.AccessToken)).toBeTruthy();
};
const isAskedForPassword = (res: Response, companyName = "Sunrise Estates") => {
  expect(res.status).toBe(200);
  expect(res.body).toMatchObject({ message: MessageResponse.PasswordNeeded, data: { companyName } });
  expect(cookieFrom(res, CookieName.AccessToken)).toBeUndefined();
};
const mailsTo = (email: string) => emailOutbox.forRecipient(email).map(({ subject }) => subject);
const CODE = "Your Estapath verification code";
const HAS_ACCOUNT = "You already have an Estapath account";

describe("a stranger signs up with your email", () => {
  it("your code alone opens nothing; your new password opens it, and theirs never does", async () => {
    const email = uniqueEmail("mine");
    const stranger = newAgent();
    await signUpAs(stranger, email, STRANGERS, "Their Company");
    const code = await codeFor(email);

    const me = newAgent();
    isAskedForPassword(await verify(me, email, code), "Their Company");
    expect((await account(email)).emailVerified).toBe(false);
    isIn(await verify(me, email, code, { newPassword: MINE, confirmPassword: MINE }));

    expect((await login(newAgent(), email, STRANGERS)).status).toBe(401);
    isIn(await login(newAgent(), email, MINE));
    // Their browser signed up, and even knows the code: no longer enough.
    isAskedForPassword(await verify(stranger, email, code), "Their Company");
  });

  it("after you signed up yourself: you still end with your own password", async () => {
    const email = uniqueEmail("mine");
    const me = newAgent();
    await signUpAs(me, email, MINE);
    const code = await codeFor(email);
    await signUpAs(newAgent(), email, STRANGERS, "Their Company");
    // No second email in 30 seconds: the code you have still works, for the
    // newest sign-up, which isn't your browser's.
    expect(mailsTo(email)).toEqual([CODE]);
    isAskedForPassword(await verify(me, email, code), "Their Company");
    isIn(await verify(me, email, code, { newPassword: MINE, confirmPassword: MINE }));
    expect((await login(newAgent(), email, STRANGERS)).status).toBe(401);
  });

  it("before you sign up yourself: yours takes its place, and your browser needs only the code", async () => {
    const email = uniqueEmail("mine");
    await signUpAs(newAgent(), email, STRANGERS, "Their Company");
    const theirs = await account(email);
    const me = newAgent();
    await signUpAs(me, email, MINE, "My Company");
    expect(await Organization.findById(theirs.organizationId)).toBeNull();
    isIn(await verify(me, email, await codeFor(email)));
    expect((await login(newAgent(), email, STRANGERS)).status).toBe(401);
  });

  it("choosing a new password by email ends theirs too, and their browser's cookie", async () => {
    const email = uniqueEmail("mine");
    await signUpAs(newAgent(), email, STRANGERS);
    await edit(email, { $set: { lastOtpSentAt: aMinuteAgo() } });
    await newAgent().post("/api/v1/auth/request-password-reset").send({ email });
    const res = await newAgent().post("/api/v1/auth/reset-password").send({ email, otp: await codeFor(email), newPassword: MINE, confirmPassword: MINE });
    expect(res.status).toBe(200);
    expect((await account(email)).signUpBrowserHash).toBeUndefined();
    expect((await login(newAgent(), email, STRANGERS)).status).toBe(401);
    isIn(await login(newAgent(), email, MINE));
  });
});

describe("the real person", () => {
  it("signs up on a phone, types the code on a laptop, gives their own password, and is in", async () => {
    const email = uniqueEmail("phone");
    await signUpAs(newAgent(), email, MINE);
    const laptop = newAgent();
    const code = await codeFor(email);
    isAskedForPassword(await verify(laptop, email, code));
    isIn(await verify(laptop, email, code, { password: MINE }));
    expect((await laptop.get("/api/v1/auth/me")).status).toBe(200);
  });

  it("on the same browser needs the code alone", async () => {
    const email = uniqueEmail("same");
    const agent = newAgent();
    const res = await signUpAs(agent, email, MINE);
    expect((res.headers["set-cookie"] as unknown as string[]).join()).toMatch(/estapath_sign_up=[0-9a-f]{64}; Max-Age=604800; Path=\/api\/v1\/auth; Expires=[^;]+; HttpOnly; SameSite=Lax/);
    isIn(await verify(agent, email, await codeFor(email)));
  });

  it("whose sign-up was sent again after a lost answer has the same proof", async () => {
    const email = uniqueEmail("lost");
    const key = crypto.randomUUID();
    const body = { organizationName: "Lost Answer", country: "NG", currency: "NGN", timezone: "Africa/Lagos", firstName: "Ada", lastName: "Obi", email, password: MINE, confirmPassword: MINE };
    // The first answer never reached this browser, nor its cookie.
    const first = await newAgent().post("/api/v1/auth/sign-up").set("Idempotency-Key", key).send(body);
    const agent = newAgent();
    const again = await agent.post("/api/v1/auth/sign-up").set("Idempotency-Key", key).send(body);
    expect(again.headers["idempotent-replayed"]).toBe("true");
    expect(again.body).toEqual(first.body);
    isIn(await verify(agent, email, await codeFor(email)));
  });

  it("who signs in with the right password in another browser needs the code alone there", async () => {
    const email = uniqueEmail("signin");
    const phone = newAgent();
    await signUpAs(phone, email, MINE);
    const laptop = newAgent();
    expect((await login(laptop, email, MINE)).body.message).toBe(MessageResponse.VerifyEmail);
    isIn(await verify(laptop, email, await codeFor(email)));
  });

  it("whose answer to the code was lost is let in again by the same browser or the password, never by the code alone", async () => {
    const email = uniqueEmail("repeat");
    const agent = newAgent();
    await signUpAs(agent, email, MINE);
    const code = await codeFor(email);
    isIn(await verify(agent, email, code));
    isIn(await verify(agent, email, code));
    isAskedForPassword(await verify(newAgent(), email, code));
    isIn(await verify(newAgent(), email, code, { password: MINE }));
    // And it changes no password any more.
    expect((await verify(newAgent(), email, code, { newPassword: STRANGERS, confirmPassword: STRANGERS })).status).toBe(403);
    isIn(await login(newAgent(), email, MINE));
  });

  it("whose answer to a new password was lost sends the same again and is in", async () => {
    const email = uniqueEmail("repeat");
    await signUpAs(newAgent(), email, STRANGERS);
    const code = await codeFor(email);
    isIn(await verify(newAgent(), email, code, { newPassword: MINE, confirmPassword: MINE }));
    isIn(await verify(newAgent(), email, code, { newPassword: MINE, confirmPassword: MINE }));
  });
});

describe("the page that asks for the password", () => {
  it("doesn't use up the code: asked ten times, it still works", async () => {
    const email = uniqueEmail("tries");
    await signUpAs(newAgent(), email, MINE);
    const code = await codeFor(email);
    for (let i = 0; i < 10; i += 1) isAskedForPassword(await verify(newAgent(), email, code));
    expect((await account(email)).emailVerificationAttempts).toBe(0);
    isIn(await verify(newAgent(), email, code, { password: MINE }));
  });

  it("counts a wrong password with sign-in's own, and locks both", async () => {
    const email = uniqueEmail("lock");
    await signUpAs(newAgent(), email, MINE);
    const code = await codeFor(email);
    for (let i = 0; i < 5; i += 1) expect((await login(newAgent(), email, WRONG)).status).toBe(401);
    for (let i = 0; i < 4; i += 1) {
      const res = await verify(newAgent(), email, code, { password: WRONG });
      expect(res.status).toBe(403);
      expect(res.body.description).toBe("That password is incorrect.");
    }
    expect((await verify(newAgent(), email, code, { password: WRONG })).status).toBe(429);
    expect((await verify(newAgent(), email, code, { password: MINE })).status).toBe(429);
    expect((await login(newAgent(), email, MINE)).status).toBe(429);
  });

  it("says nothing about a password when the code is wrong", async () => {
    const email = uniqueEmail("wrong");
    await signUpAs(newAgent(), email, MINE);
    const wrong = (await codeFor(email)) === "000000" ? "111111" : "000000";
    const right = await verify(newAgent(), email, wrong, { password: MINE });
    const bad = await verify(newAgent(), email, wrong, { password: WRONG });
    expect(right.status).toBe(400);
    expect(bad.body).toEqual(right.body);
  });

  it("refuses both at once, a weak new one, and one typed differently twice", async () => {
    const send = (more: object) => verify(newAgent(), uniqueEmail(), "123456", more);
    expect((await send({ password: MINE, newPassword: MINE, confirmPassword: MINE })).status).toBe(400);
    expect((await send({ newPassword: "short", confirmPassword: "short" })).body.description).toMatch(/New password/);
    expect((await send({ newPassword: MINE, confirmPassword: STRANGERS })).body.description).toBe("Passwords do not match.");
    expect((await send({ newPassword: MINE })).body.description).toBe("Confirm password is required.");
  });

  it("the same code twice at once: in both times, verified once", async () => {
    const email = uniqueEmail("twice");
    const agent = newAgent();
    await signUpAs(agent, email, MINE);
    const code = await codeFor(email);
    for (const res of await Promise.all([verify(agent, email, code), verify(agent, email, code)])) isIn(res);
    const { _id, organizationId } = await account(email);
    const verified = await asOrganization(organizationId, () => AuditEvent.countDocuments({ action: AuditAction.UserEmailVerified, entityId: _id }));
    expect(verified).toBe(1);
  });
});

describe("signing up with an email whose sign-up is unfinished", () => {
  it("the newest counts at once; 30 seconds later it gets a code of its own", async () => {
    const email = uniqueEmail("again");
    await signUpAs(newAgent(), email, WRONG, "First Try");
    const first = await codeFor(email);
    await edit(email, { $set: { lastOtpSentAt: aMinuteAgo() } });
    const agent = newAgent();
    expect((await signUpAs(agent, email, MINE, "Second Try")).status).toBe(201);
    expect(mailsTo(email)).toEqual([CODE, CODE]);
    const second = await codeFor(email);
    if (second !== first) expect((await verify(agent, email, first)).status).toBe(400);
    const res = await verify(agent, email, second);
    isIn(res);
    expect(res.body.data.organization.name).toBe("Second Try");
  });

  it("the tries already used on a code still count after it is carried over", async () => {
    const email = uniqueEmail("carried");
    await signUpAs(newAgent(), email, STRANGERS);
    const code = await codeFor(email);
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i += 1) await verify(newAgent(), email, wrong);
    const agent = newAgent();
    await signUpAs(agent, email, STRANGERS);
    expect((await verify(agent, email, code)).status).toBe(400);
  });

  // Ten times over: with three tries for five sign-ups, about half the rounds
  // gave one of them another answer (503), and one round alone often passed.
  it.each(Array.from({ length: 10 }, (_, round) => round + 1))("five at once, round %i: every answer the same, one company, and whoever owns the inbox gets in", async (round) => {
    const email = uniqueEmail("race");
    const answers = await Promise.all(Array.from({ length: 5 }, (_, i) => signUpAs(newAgent(), email, STRANGERS, `Round ${round} Company ${i}`)));
    expect(answers.map(({ status }) => status)).toEqual([201, 201, 201, 201, 201]);
    expect(new Set(answers.map(({ body }) => JSON.stringify(body))).size).toBe(1);
    expect(await User.countDocuments({ email }).setOptions({ unscoped: UnscopedReason.EmailUniquenessCheck })).toBe(1);
    expect(await Organization.countDocuments({ name: new RegExp(`^Round ${round} Company`) })).toBe(1);
    isIn(await verify(newAgent(), email, await codeFor(email), { newPassword: MINE, confirmPassword: MINE }));
  });
});

describe("signing up with an email that has an account", () => {
  const taken = async () => {
    const { email } = await signUpVerified();
    await signUpAs(newAgent(), email, STRANGERS, "Their Company");
    return email;
  };

  it("keeps the account as it was, makes no company, and the new password opens nothing", async () => {
    const { email, organization } = await signUpVerified();
    const before = await account(email);
    await signUpAs(newAgent(), email, STRANGERS, "Never Made Homes");
    const { signUpAgain, accountNoticeSentAt: _sentAt, updatedAt: _after, ...after } = await account(email);
    const { updatedAt: _before, ...was } = before;
    expect(after).toEqual(was);
    expect(await Organization.countDocuments({ name: "Never Made Homes" })).toBe(0);
    expect(JSON.stringify(signUpAgain)).not.toContain(STRANGERS);

    const res = await login(newAgent(), email, STRANGERS);
    expect(res.body.message).toBe(MessageResponse.VerifyEmail);
    expect(cookieFrom(res, CookieName.AccessToken)).toBeUndefined();
    const own = await login(newAgent(), email);
    isIn(own);
    expect(own.body.data.organization.id).toBe(organization.id);
  });

  it("the password kept counts for 7 days, then the daily clean-up removes it", async () => {
    const email = await taken();
    await edit(email, { $set: { "signUpAgain.at": new Date(Date.now() - 7 * 86_400_000 - 1000) } });
    expect((await login(newAgent(), email, STRANGERS)).status).toBe(401);
    await asPlatform(() => unverifiedAccountService.sweep());
    expect((await account(email)).signUpAgain).toBeUndefined();
  });

  it("goes when the owner changes their password", async () => {
    const email = await taken();
    await edit(email, { $set: { lastOtpSentAt: aMinuteAgo() } });
    await newAgent().post("/api/v1/auth/request-password-reset").send({ email });
    await newAgent().post("/api/v1/auth/reset-password").send({ email, otp: await codeFor(email), newPassword: MINE, confirmPassword: MINE });
    expect((await account(email)).signUpAgain).toBeUndefined();
    expect((await login(newAgent(), email, STRANGERS)).status).toBe(401);
  });

  it("gives nobody more guesses at the owner's password: it never starts the count again", async () => {
    const email = await taken();
    const statuses = [];
    for (let i = 0; i < 9; i += 1) statuses.push((await login(newAgent(), email, WRONG)).status);
    statuses.push((await login(newAgent(), email, STRANGERS)).status);
    statuses.push((await login(newAgent(), email, WRONG)).status);
    statuses.push((await login(newAgent(), email, WRONG)).status);
    expect(statuses).toEqual([401, 401, 401, 401, 401, 401, 401, 401, 401, 200, 429, 429]);
  });

  it("tells the inbox once in 30 seconds, and a person who was turned off why", async () => {
    const email = await taken();
    const agent = newAgent();
    await signUpAs(agent, email, STRANGERS);
    await agent.post("/api/v1/auth/resend-otp").send({ email });
    await login(agent, email, STRANGERS);
    expect(mailsTo(email)).toEqual([CODE, HAS_ACCOUNT]);

    await edit(email, { $set: { accountNoticeSentAt: aMinuteAgo(), status: UserStatus.Deactivated } });
    await agent.post("/api/v1/auth/resend-otp").send({ email });
    expect(mailsTo(email)).toEqual([CODE, HAS_ACCOUNT, "Your Estapath account is turned off"]);
  });

  it("nobody gets an email because a stranger asks for a code without signing up", async () => {
    const { email } = await signUpVerified();
    await newAgent().post("/api/v1/auth/resend-otp").send({ email });
    expect(mailsTo(email)).toEqual([CODE]);
  });

  it("the email has both ways in, and no name of the other company", async () => {
    const email = await taken();
    const { emailTemplate } = emailOutbox.forRecipient(email).at(-1)!;
    expect(emailTemplate).toContain(`${config.app.appUrl}/sign-in`);
    expect(emailTemplate).toContain(`${config.app.appUrl}/forgot-password`);
    expect(emailTemplate).not.toContain("Their Company");
  });

  it("ten requests in 15 minutes for one email, then the same refusal whatever it has", async () => {
    const answers = [];
    for (const email of [uniqueEmail("limit"), (await signUpVerified()).email]) {
      const used = emailOutbox.forRecipient(email).length;
      let last;
      for (let i = used; i <= 10; i += 1) last = await signUpAs(newAgent(), email, STRANGERS);
      answers.push({ status: last!.status, description: last!.body.description });
    }
    expect(answers[0]).toEqual({ status: 429, description: "Too many code requests for this email. Please try again in 15 minutes." });
    expect(answers[1]).toEqual(answers[0]);
  });
});

describe("how long an answer takes", () => {
  const { signUpAnswerMs, codeAnswerMs } = config.auth;
  beforeEach(() => Object.assign(config.auth, { signUpAnswerMs: 400, codeAnswerMs: 200 }));
  afterEach(() => Object.assign(config.auth, { signUpAnswerMs, codeAnswerMs }));

  it("never less than the smallest, whatever the email has", async () => {
    const took = async (send: () => Promise<unknown>) => {
      const from = performance.now();
      await send();
      return performance.now() - from;
    };
    const unfinished = uniqueEmail("slow");
    await signUpAs(newAgent(), unfinished, MINE);
    for (const email of [uniqueEmail("slow"), unfinished, (await signUpVerified()).email]) {
      const agent = newAgent();
      // A timer may end up to a millisecond early.
      expect(await took(async () => signUpAs(agent, email, STRANGERS))).toBeGreaterThan(398);
      expect(await took(async () => login(agent, email, STRANGERS))).toBeGreaterThan(198);
      expect(await took(async () => verify(agent, email, "000000"))).toBeGreaterThan(198);
      expect(await took(async () => agent.post("/api/v1/auth/resend-otp").send({ email }))).toBeGreaterThan(198);
      expect(await took(async () => agent.post("/api/v1/auth/request-password-reset").send({ email }))).toBeGreaterThan(198);
      expect(await took(async () => agent.post("/api/v1/auth/reset-password").send({ email, otp: "000000", newPassword: MINE, confirmPassword: MINE }))).toBeGreaterThan(198);
    }
  });
});

it("nothing of this reaches a browser", async () => {
  const email = uniqueEmail("private");
  const agent = newAgent();
  await signUpAs(agent, email, PASSWORD);
  await signUpAs(newAgent(), email, PASSWORD);
  const res = await verify(agent, email, await codeFor(email), { password: PASSWORD });
  isIn(res);
  const me = await agent.get("/api/v1/auth/me");
  for (const { body } of [res, me]) expect(JSON.stringify(body)).not.toMatch(/signUp|accountNotice|Hash/);
  expect(new Types.ObjectId(String(me.body.data.user.id))).toBeTruthy();
});

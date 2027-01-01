import { Types } from "mongoose";
import TestAgent from "supertest/lib/agent";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction } from "../../src/auditEvent/enum";
import { googleClient } from "../../src/googleSignIn/client";
import { GoogleSignIn } from "../../src/googleSignIn/entity";
import { GooglePage } from "../../src/googleSignIn/enum";
import { googleSignInService } from "../../src/googleSignIn/service";
import { Organization } from "../../src/organization/entity";
import { OrganizationStatus } from "../../src/organization/enum";
import { Session } from "../../src/session/entity";
import { SetupStep } from "../../src/setup/enum";
import { User } from "../../src/user/entity";
import { UserStatus } from "../../src/user/enum";
import { UnscopedReason } from "../../src/utils/enum";
import { emailOutbox } from "../../src/utils/email";
import Logging from "../../src/utils/loggin";
import { acceptInvitation, invitationTokenFor, inviteSalesRep, latestEmail, login, newAgent, PASSWORD, signUp, signUpVerified, uniqueEmail } from "../helpers/api";
import { asOrganization, asPlatform } from "../helpers/context";
import { clearDatabase } from "../helpers/db";
import { ok } from "../helpers/fullBuyer";
import { comeBack, pendingPage, throughGoogle, withoutGoogle, withTestGoogle } from "../helpers/google";
import { GoogleTestService, ITestPerson } from "../helpers/googleTestService";

// Doc 19 §D: finishing on our page after Google, joining and taking it off in
// Settings, and a first password. Through the test Google service; named
// after the rows of D4.

let google: GoogleTestService;
let lines: string[];
beforeAll(async () => {
  google = await withTestGoogle();
});
afterAll(() => withoutGoogle(google));
beforeEach(() => {
  lines = [];
  for (const level of ["info", "warn", "debug", "error"] as const)
    vi.spyOn(Logging, level).mockImplementation((message: unknown) => {
      lines.push(typeof message === "string" ? message : JSON.stringify(message));
    });
});
afterEach(async () => {
  vi.restoreAllMocks();
  googleClient.forget();
  await clearDatabase();
});

const APP = "http://localhost:3000";
const COMPANY = { organizationName: "Ada Homes", country: "NG", currency: "NGN", timezone: "Africa/Lagos" };
const SECURITY = `${APP}/settings/security`;
const person = (email: string, more: Partial<ITestPerson> = {}): ITestPerson => ({ email, sub: `sub-${email}`, firstName: "Ada", lastName: "Obi", ...more });
const finish = (agent: TestAgent, body: object) => agent.post("/api/v1/auth/google/finish").send(body);
const me = async (agent: TestAgent) => (await agent.get("/api/v1/auth/me")).body.data?.user?.email ?? null;
const userOf = (email: string) => User.findOne({ email }).select("+googleSub +passwordHash").setOptions({ unscoped: UnscopedReason.LoginByEmail }).lean();
const inOrg = <T>(id: string | Types.ObjectId, work: () => Promise<T>) => asOrganization(new Types.ObjectId(String(id)), work);
const actions = async (id: string | Types.ObjectId) => (await inOrg(id, () => AuditEvent.find().sort({ _id: 1 }).lean())).map(({ action }) => action);
const subjects = (email: string) => emailOutbox.forRecipient(email).map(({ subject }) => subject);
// There and back: on the finishing page, as this person.
const arrived = async (one: ITestPerson) => {
  const agent = newAgent();
  await throughGoogle(agent, google, one);
  return agent;
};
const newByGoogle = async (email = uniqueEmail("google")) => {
  const agent = await arrived(person(email));
  return { agent, email, ...(ok(await finish(agent, COMPANY)) as { user: { id: string }; organization: { id: string } }) };
};
// A company's second Owner verifies; here only their state matters.
const verifyNow = async (email: string) => {
  const user = (await userOf(email))!;
  await inOrg(user.organizationId, () => User.updateOne({ _id: user._id }, { $set: { emailVerified: true, status: UserStatus.Active } }));
};

describe("a new company (row 1)", () => {
  it("D4-1: a company's name and country, no code by email, and they are in", async () => {
    const { agent, email, organization } = await newByGoogle();
    expect(organization).toMatchObject({ name: "Ada Homes", country: "NG", currency: "NGN", timezone: "Africa/Lagos", settingUp: true });
    expect(await me(agent)).toBe(email);
    const user = (await userOf(email))!;
    expect(user).toMatchObject({ firstName: "Ada", lastName: "Obi", role: "owner_admin", status: UserStatus.Active, emailVerified: true, googleSub: `sub-${email}`, googleEmail: email });
    expect(user.passwordHash).toBeUndefined();
    expect(emailOutbox.forRecipient(email)).toEqual([]);
    expect(await actions(organization.id)).toEqual(expect.arrayContaining([AuditAction.OrganizationCreated, AuditAction.UserSignedUp, AuditAction.UserEmailVerified, AuditAction.UserGoogleJoined, AuditAction.UserLoggedIn]));

    // No password yet: the same answer as for anybody's wrong one.
    const wrong = await login(newAgent(), email);
    expect([wrong.status, wrong.body.description]).toEqual([401, "Email or password is incorrect."]);
    // And from now on Google opens it (row 3).
    const other = newAgent();
    expect((await throughGoogle(other, google, person(email))).headers.location).toBe(`${APP}/dashboard`);
    expect(await me(other)).toBe(email);
  });

  it.each([
    ["no name at all", {}, { firstName: "Ngozi", lastName: "Eze" }, ["Ngozi", "Eze"]],
    ["one name", { firstName: "Ngozi" }, { lastName: "Eze" }, ["Ngozi", "Eze"]],
    ["a very long one", { firstName: "N".repeat(61), lastName: "Obi" }, { firstName: "Ngozi" }, ["Ngozi", "Obi"]],
    // What Google gave stays what Google gave.
    ["both, and others sent", { firstName: "Ada", lastName: "Obi" }, { firstName: "Mallory", lastName: "Else" }, ["Ada", "Obi"]],
  ])("names (correction 4): with %s", async (_, given: { firstName?: string; lastName?: string }, typed, saved) => {
    const email = uniqueEmail("names");
    const agent = await arrived({ email, ...given });
    if (!given.firstName || given.firstName.length > 60 || !("lastName" in given)) {
      const refused = await finish(agent, COMPANY);
      expect([refused.status, refused.body.description]).toEqual([400, expect.stringMatching(/name is required\.$/)]);
      expect(await userOf(email)).toBeNull();
    }
    ok(await finish(agent, { ...COMPANY, ...typed }));
    const user = (await userOf(email))!;
    expect([user.firstName, user.lastName]).toEqual(saved);
  });

  it("who they are is never taken from what is sent, and nothing is finished without the cookie", async () => {
    const agent = await arrived(person(uniqueEmail("x")));
    for (const extra of [{ email: "other@example.com" }, { sub: "another" }, { password: PASSWORD }]) expect((await finish(agent, { ...COMPANY, ...extra })).status).toBe(400);
    const res = await finish(newAgent(), COMPANY);
    expect([res.status, res.body.description]).toEqual([409, "Start again from this browser."]);
    expect(await asPlatform(() => Organization.countDocuments())).toBe(0);
  });

  it("sent twice at once, or again after a lost answer: one company, and in both times; not after signing out", async () => {
    const email = uniqueEmail("twice");
    const agent = await arrived(person(email));
    const both = await Promise.all([finish(agent, COMPANY), finish(agent, COMPANY)]);
    expect(both.map(({ status }) => status)).toEqual([200, 200]);
    ok(await finish(agent, COMPANY));
    expect(await asPlatform(() => Organization.countDocuments())).toBe(1);
    expect(await me(agent)).toBe(email);

    const cookie = (agent as unknown as { jar: { getCookie: (name: string, at: object) => { value: string } } }).jar.getCookie("estapath_google_finish", { path: "/api/v1/auth/google", domain: "127.0.0.1", secure: false, script: false }).value;
    ok(await agent.post("/api/v1/auth/logout-everywhere"));
    const kept = await newAgent().post("/api/v1/auth/google/finish").set("Cookie", `estapath_google_finish=${cookie}`).send(COMPANY);
    expect(kept.status).toBe(409);
    expect(kept.headers["set-cookie"]).toBeUndefined();
    // Signing out takes the page's cookie with it.
    const out = await (await arrived(person(email))).post("/api/v1/auth/logout");
    expect(String(out.headers["set-cookie"])).toContain("estapath_google_finish=;");
  });

  it("the same person in two browsers at once: one company; the second is simply in", async () => {
    const email = uniqueEmail("two-browsers");
    const [one, two] = [await arrived(person(email)), await arrived(person(email))];
    const results = await Promise.all([finish(one, COMPANY), finish(two, { ...COMPANY, organizationName: "Other Name" })]);
    expect(results.map(({ status }) => status)).toEqual([200, 200]);
    expect(await asPlatform(() => Organization.countDocuments())).toBe(1);
    expect([await me(one), await me(two)]).toEqual([email, email]);
  });
});

describe("an Owner with a password (row 2)", () => {
  it("D4-2: joined after the right password; a wrong one joins nothing and counts", async () => {
    const { email, organization } = await signUpVerified();
    const agent = await arrived(person(email));
    const wrong = await finish(agent, { password: "Wrong!Passw0rd" });
    expect([wrong.status, wrong.body.description]).toEqual([403, "That password is incorrect."]);
    expect(await me(agent)).toBeNull();
    expect((await userOf(email))!.googleSub).toBeUndefined();

    expect(ok(await finish(agent, { password: PASSWORD }))).toMatchObject({ user: { email }, organization: { id: organization.id } });
    expect(await me(agent)).toBe(email);
    expect((await userOf(email))!).toMatchObject({ googleSub: `sub-${email}`, googleEmail: email });
    expect((await actions(organization.id)).filter((action) => action === AuditAction.UserGoogleJoined)).toHaveLength(1);
    expect(subjects(email).at(-1)).toBe("Google was joined to your Estapath account");
    // Their password still works too.
    expect((await login(newAgent(), email)).status).toBe(200);
  });

  it("ten wrong ones lock the password everywhere, and Google itself still works", async () => {
    const { email } = await signUpVerified();
    const joined = await signUpVerified();
    ok(await finish(await arrived(person(joined.email)), { password: PASSWORD }));
    for (const one of [email, joined.email]) {
      const agent = await arrived(person(email));
      for (let n = 1; n <= 10; n++) {
        const res = one === email ? await finish(agent, { password: "Wrong!Passw0rd" }) : await login(newAgent(), one, "Wrong!Passw0rd");
        expect(res.status, `${n}`).toBe(n < 10 ? (one === email ? 403 : 401) : 429);
      }
    }
    expect((await finish(await arrived(person(email)), { password: PASSWORD })).status).toBe(429);
    expect((await login(newAgent(), email)).status).toBe(429);
    expect((await throughGoogle(newAgent(), google, person(joined.email))).headers.location).toBe(`${APP}/dashboard`);
  });

  it("a company can't be made over it, and the page for a company doesn't take a password", async () => {
    const { email } = await signUpVerified();
    expect((await finish(await arrived(person(email)), COMPANY)).status).toBe(409);
    const fresh = uniqueEmail("fresh");
    expect((await finish(await arrived(person(fresh)), { password: PASSWORD })).status).toBe(409);
    expect([(await userOf(email))!.googleSub, await userOf(fresh)]).toEqual([undefined, null]);
  });
});

describe("what changed between the return and the finish (correction 3)", () => {
  const after = async (agent: TestAgent, body: object) => {
    const res = await finish(agent, body);
    expect(res.status).toBe(409);
    expect(await me(agent)).toBeNull();
    return (await pendingPage(agent)).page;
  };

  it("deactivated, suspended, a rep now, or joined to another Google account: the page says so", async () => {
    const cases: [Parameters<typeof User.updateOne>[1] | null, GooglePage][] = [
      [{ $set: { status: UserStatus.Deactivated } }, GooglePage.Deactivated],
      [{ $set: { role: "sales_rep" } }, GooglePage.NotForReps],
      [{ $set: { googleSub: "somebody-elses" } }, GooglePage.OtherGoogleAccount],
      [null, GooglePage.Suspended],
    ];
    for (const [change, page] of cases) {
      const { email, organization } = await signUpVerified();
      const agent = await arrived(person(email));
      await inOrg(organization.id, async () => {
        if (change) await User.updateOne({ email }, change);
        else await Organization.updateOne({ _id: organization.id }, { $set: { status: OrganizationStatus.Suspended } });
      });
      expect(await after(agent, { password: PASSWORD }), page).toBe(page);
    }
  });

  it("the password changed in the moment between checking it and joining: not joined", async () => {
    const { email, organization } = await signUpVerified();
    const agent = await arrived(person(email));
    const original = googleSignInService.alreadyFinished.bind(googleSignInService);
    vi.spyOn(googleSignInService, "alreadyFinished").mockImplementationOnce(async (...args) => {
      await inOrg(organization.id, () => User.updateOne({ email }, { $set: { passwordHash: "another" } }));
      return original(...args);
    });
    expect(await after(agent, { password: PASSWORD })).toBe(GooglePage.Password);
    expect((await userOf(email))!.googleSub).toBeUndefined();
  });

  it("invited meanwhile: their own company is still their choice; an account meanwhile: the password once", async () => {
    const { agent: owner } = await signUpVerified({ organizationName: "Palm Grove Homes" });
    const invited = uniqueEmail("invited-later");
    const one = await arrived(person(invited));
    ok(await owner.post("/api/v1/invitations").send({ email: invited, role: "sales_rep" }));
    ok(await finish(one, COMPANY));

    const email = uniqueEmail("account-later");
    const two = await arrived(person(email));
    await signUpVerified({ email });
    expect(await after(two, COMPANY)).toBe(GooglePage.Password);
    ok(await finish(two, { password: PASSWORD }));
  });
});

describe("a stranger's unfinished sign-up (row 9)", () => {
  const STRANGER = "Str4nger!Passw0rd";
  const strangersSignUp = async () => {
    const email = uniqueEmail("mine");
    ok(await signUp(newAgent(), { email, organizationName: "Stranger Ltd", password: STRANGER, confirmPassword: STRANGER }));
    return { email, code: (await latestEmail(email))!.code!, old: (await userOf(email))! };
  };

  it("D4-9: it is removed, and the stranger's password and code open nothing", async () => {
    const { email, code, old } = await strangersSignUp();
    const agent = await arrived(person(email));
    expect(JSON.stringify(await pendingPage(agent))).not.toContain("Stranger");
    ok(await finish(agent, COMPANY));
    expect((await asPlatform(() => Organization.find().lean())).map(({ name }) => name)).toEqual(["Ada Homes"]);
    expect(String((await userOf(email))!._id)).not.toBe(String(old._id));
    expect((await login(newAgent(), email, STRANGER)).body.description).toBe("Email or password is incorrect.");
    expect((await newAgent().post("/api/v1/auth/verify-email").send({ email, otp: code })).status).toBe(400);
  });

  it("D4-9, the race: verified in the moment before the removal, it stays, and is row 2", async () => {
    const { email, old } = await strangersSignUp();
    const agent = await arrived(person(email));
    const decide = googleSignInService.decide.bind(googleSignInService);
    const spy = vi.spyOn(googleSignInService, "decide").mockImplementationOnce(async (...args) => {
      const decision = await decide(...args);
      expect(decision.unfinished).toBeDefined();
      await verifyNow(email);
      return decision;
    });
    expect((await finish(agent, COMPANY)).status).toBe(409);
    expect(spy.mock.calls.length).toBeGreaterThan(1);
    expect((await pendingPage(agent)).page).toBe(GooglePage.Password);
    expect(String((await userOf(email))!._id)).toBe(String(old._id));
    expect(await asPlatform(() => Organization.countDocuments())).toBe(1);
  });

  it("the daily clean-up has the same care: one verified a moment ago stays", async () => {
    const { email, old } = await strangersSignUp();
    await verifyNow(email);
    const { unverifiedAccountService } = await import("../../src/unverifiedAccount/service");
    const { transactionUtil } = await import("../../src/utils/transaction");
    const { UnverifiedRemovalReason } = await import("../../src/unverifiedAccount/enum");
    expect(await transactionUtil.run((session) => unverifiedAccountService.remove(old, UnverifiedRemovalReason.Expired, session))).toBe(false);
    expect(await userOf(email)).not.toBeNull();
    expect(await asPlatform(() => Organization.countDocuments())).toBe(1);
  });
});

describe("invited, not accepted yet (row 8)", () => {
  const SENTENCE = "This email already has its own Estapath account, so the invitation can't be used. Ask Palm Grove Homes to invite another email.";

  it("D4-8: their own company instead; the invitation's link then says why it can't be used", async () => {
    const { agent: owner } = await signUpVerified({ organizationName: "Palm Grove Homes" });
    const email = uniqueEmail("invited");
    ok(await owner.post("/api/v1/invitations").send({ email, role: "sales_rep" }));
    const token = await invitationTokenFor(email);
    const agent = await arrived(person(email));
    expect(await pendingPage(agent)).toMatchObject({ page: GooglePage.Invited, companyName: "Palm Grove Homes" });
    ok(await finish(agent, COMPANY));

    for (const res of [await newAgent().get(`/api/v1/invitations/accept/${token}`), await acceptInvitation(newAgent(), token)]) expect([res.status, res.body.description]).toEqual([409, SENTENCE]);
  });

  it("D4-8: or the invitation's link, as always", async () => {
    const { agent: owner } = await signUpVerified();
    const email = uniqueEmail("invited");
    ok(await owner.post("/api/v1/invitations").send({ email, role: "owner_admin" }));
    await arrived(person(email));
    expect((await acceptInvitation(newAgent(), await invitationTokenFor(email))).status).toBe(201);
    const agent = await arrived(person(email));
    ok(await finish(agent, { password: PASSWORD }));
  });
});

describe("Settings: joining and taking off", () => {
  const join = (agent: TestAgent, password = PASSWORD) => agent.post("/api/v1/auth/google/join").send({ password });
  const waysIn = async (agent: TestAgent) => ok(await agent.get("/api/v1/auth/me/ways-in"));

  it("joins after the password, shows which account, and takes it off after the password", async () => {
    const { agent, email, organization } = await signUpVerified();
    expect(await waysIn(agent)).toEqual({ hasPassword: true, google: null, googleOffered: true });
    expect((await join(agent, "Wrong!Passw0rd")).status).toBe(403);
    const googleEmail = uniqueEmail("gmail");
    const back = await comeBack(agent, google.approve(ok(await join(agent)).url, person(googleEmail)));
    expect(back.headers.location).toBe(SECURITY);
    expect(await waysIn(agent)).toMatchObject({ google: { email: googleEmail } });
    expect((await userOf(email))!.email).toBe(email);
    expect((await join(agent)).status).toBe(409);

    expect((await agent.post("/api/v1/auth/google/take-off").send({ password: "Wrong!Passw0rd" })).status).toBe(403);
    ok(await agent.post("/api/v1/auth/google/take-off").send({ password: PASSWORD }));
    expect((await waysIn(agent)).google).toBeNull();
    expect((await agent.post("/api/v1/auth/google/take-off").send({ password: PASSWORD })).status).toBe(409);
    const own = (await actions(organization.id)).filter((action) => action.startsWith("user.google"));
    expect(own).toEqual([AuditAction.UserGoogleJoined, AuditAction.UserGoogleTakenOff]);
    expect(subjects(email).slice(-2)).toEqual(["Google was joined to your Estapath account", "Google was taken off your Estapath account"]);
    // To the account's own address, and no word of Google's id or the other email.
    expect(emailOutbox.forRecipient(googleEmail)).toEqual([]);
    expect(JSON.stringify(emailOutbox.forRecipient(email))).not.toMatch(new RegExp(`sub-|${googleEmail}`));
  });

  it("D4-10a: the Google email shown follows Google; ours doesn't", async () => {
    const { agent, email } = await newByGoogle();
    const renamed = uniqueEmail("renamed");
    await throughGoogle(newAgent(), google, person(renamed, { sub: `sub-${email}` }));
    expect((await waysIn(agent)).google.email).toBe(renamed);
    expect(await me(agent)).toBe(email);
  });

  it("D4-10b: a Google account that opens another Estapath account is refused, also for two at once", async () => {
    const taken = await newByGoogle();
    const { agent, email } = await signUpVerified();
    const res = await comeBack(agent, google.approve(ok(await join(agent)).url, person(taken.email)));
    expect(res.headers.location).toBe(`${APP}/google`);
    expect(await pendingPage(agent)).toEqual({ page: GooglePage.TakenByAnother, returnTo: "/settings/security", joining: true });
    expect((await userOf(email))!.googleSub).toBeUndefined();

    const [one, two] = [await signUpVerified(), await signUpVerified()];
    const shared = person(uniqueEmail("shared"));
    const backs = await Promise.all([one, two].map(async (each) => google.approve(ok(await join(each.agent)).url, shared)));
    const landed = await Promise.all([comeBack(one.agent, backs[0]), comeBack(two.agent, backs[1])]);
    expect(landed.map((each) => each.headers.location).sort()).toEqual([`${APP}/google`, SECURITY].sort());
    expect(await User.countDocuments({ googleSub: shared.sub }).setOptions({ unscoped: UnscopedReason.GoogleSignIn })).toBe(1);
  });

  it("signed out, deactivated or made a rep while away: nothing is joined", async () => {
    for (const change of ["signed out", "deactivated", "rep"]) {
      const { agent, email, organization } = await signUpVerified();
      const back = google.approve(ok(await join(agent)).url, person(email));
      if (change === "signed out") await asPlatform(() => Session.updateMany({}, { $set: { revokedAt: new Date() } }));
      else await inOrg(organization.id, () => User.updateOne({ email }, { $set: change === "rep" ? { role: "sales_rep" } : { status: UserStatus.Deactivated } }));
      expect((await comeBack(agent, back)).headers.location, change).toBe(`${APP}/google`);
      expect((await pendingPage(agent)).page, change).toBe(GooglePage.StartAgain);
      expect((await userOf(email))!.googleSub, change).toBeUndefined();
    }
  });

  it("a sales rep can't join, and nobody can signed out", async () => {
    const { agent } = await signUpVerified();
    const rep = await inviteSalesRep(agent);
    for (const path of ["join", "take-off"]) {
      expect((await rep.agent.post(`/api/v1/auth/google/${path}`).send({ password: PASSWORD })).status).toBe(403);
      expect((await newAgent().post(`/api/v1/auth/google/${path}`).send({ password: PASSWORD })).status).toBe(401);
    }
    expect(await waysIn(rep.agent)).toEqual({ hasPassword: true, google: null, googleOffered: false });
    expect((await newAgent().get("/api/v1/auth/me/ways-in")).status).toBe(401);
  });

  it("losing the Owner role takes Google off, and the person is told by email", async () => {
    const { agent: owner } = await signUpVerified();
    const email = uniqueEmail("second");
    ok(await owner.post("/api/v1/invitations").send({ email, role: "owner_admin" }));
    const { user } = ok(await acceptInvitation(newAgent(), await invitationTokenFor(email)));
    ok(await finish(await arrived(person(email)), { password: PASSWORD }));
    ok(await owner.patch(`/api/v1/users/${user.id}/role`).send({ role: "sales_rep" }));
    expect(subjects(email).at(-1)).toBe("Google was taken off your Estapath account");
  });
});

describe("the first password of somebody who came by Google (19 §D6)", () => {
  const NEW = "My0wn!Passw0rd";
  const body = (otp: string) => ({ otp, newPassword: NEW, confirmPassword: NEW });
  const codeFor = async (agent: TestAgent, email: string) => {
    ok(await agent.post("/api/v1/auth/request-password-reset").send({ email }));
    return (await latestEmail(email))!.code!;
  };

  it("with the emailed code: it works, this device stays in, and they are told", async () => {
    const { agent, email, organization } = await newByGoogle();
    expect((await agent.post("/api/v1/auth/google/take-off").send({ password: PASSWORD })).body.description).toBe("Set a password first, so you can still get in without Google.");
    const steps = async () => (ok(await agent.get("/api/v1/setup")).setup.steps as { step: string }[]).map(({ step }) => step);
    expect((await steps()).slice(-2)).toEqual([SetupStep.Password, SetupStep.Import]);

    const code = await codeFor(agent, email);
    expect((await agent.post("/api/v1/auth/password").send(body(code === "111111" ? "222222" : "111111"))).status).toBe(400);
    ok(await agent.post("/api/v1/auth/password").send(body(code)));
    expect(await me(agent)).toBe(email);
    expect((await login(newAgent(), email, NEW)).status).toBe(200);
    expect(subjects(email).at(-1)).toBe("Your Estapath account has a password now");
    expect(await actions(organization.id)).toContain(AuditAction.UserPasswordSet);
    expect(await steps()).not.toContain(SetupStep.Password);
    // Only the first one is set this way.
    const again = await agent.post("/api/v1/auth/password").send(body("123456"));
    expect([again.status, again.body.description]).toEqual([409, expect.stringContaining("You already have a password.")]);
    ok(await agent.post("/api/v1/auth/google/take-off").send({ password: NEW }));
  });

  it('"Forgot password?" works for them too, and says the same by email', async () => {
    const { agent, email } = await newByGoogle();
    const code = await codeFor(newAgent(), email);
    ok(await newAgent().post("/api/v1/auth/reset-password").send({ email, ...body(code) }));
    expect((await login(newAgent(), email, NEW)).status).toBe(200);
    expect(subjects(email).at(-1)).toBe("Your Estapath account has a password now");
    expect(await me(agent)).toBeNull();
  });

  it("nobody else has the step, and nobody can set one signed out", async () => {
    const { agent } = await signUpVerified();
    expect(JSON.stringify(ok(await agent.get("/api/v1/setup")).setup.steps)).not.toContain(SetupStep.Password);
    expect((await newAgent().post("/api/v1/auth/password").send(body("123456"))).status).toBe(401);
  });
});

it("no Google id, code or email reaches a log, an answer or an email, whatever row it was", async () => {
  const one = await newByGoogle();
  const two = await signUpVerified();
  const agent = await arrived(person(two.email));
  const texts = [await finish(agent, { password: "Wrong!Passw0rd" }), await finish(agent, { password: PASSWORD }), await agent.get("/api/v1/auth/me/ways-in"), await one.agent.get("/api/v1/auth/me"), await one.agent.get("/api/v1/users"), await one.agent.get("/api/v1/audit-events")].map(({ text }) => text);
  const all = [...texts, ...lines, JSON.stringify([...emailOutbox.forRecipient(one.email), ...emailOutbox.forRecipient(two.email)])].join("\n");
  expect(all).not.toContain("sub-");
  const records = await GoogleSignIn.find().lean();
  for (const { handleHash, state, nonce } of records) for (const secret of [handleHash, state, nonce]) if (secret) expect(all).not.toContain(secret);
  expect(lines.join("\n")).not.toContain(one.email);
});

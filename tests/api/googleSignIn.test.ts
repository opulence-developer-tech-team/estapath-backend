import { Types } from "mongoose";
import request, { Response } from "supertest";
import TestAgent from "supertest/lib/agent";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../../src/app";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction } from "../../src/auditEvent/enum";
import config from "../../src/config";
import { googleClient } from "../../src/googleSignIn/client";
import { GoogleSignIn } from "../../src/googleSignIn/entity";
import { GooglePage } from "../../src/googleSignIn/enum";
import { Invitation } from "../../src/invitation/entity";
import { Organization } from "../../src/organization/entity";
import { OrganizationStatus } from "../../src/organization/enum";
import { Session } from "../../src/session/entity";
import { User } from "../../src/user/entity";
import { UserStatus } from "../../src/user/enum";
import { UnscopedReason } from "../../src/utils/enum";
import Logging from "../../src/utils/loggin";
import { acceptInvitation, invitationTokenFor, inviteSalesRep, login, newAgent, signedInPlatformAdmin, signUp, signUpVerified, uniqueEmail } from "../helpers/api";
import { asOrganization, asPlatform } from "../helpers/context";
import { clearDatabase } from "../helpers/db";
import { ok } from "../helpers/fullBuyer";
import { comeBack, pendingPage, startGoogle, throughGoogle, withoutGoogle, withTestGoogle } from "../helpers/google";
import { GoogleFault, GoogleTestService, ITestPerson } from "../helpers/googleTestService";

// Doc 19 §D: signing in with Google, through the test Google service. The
// tests are named after the rows of D4. "Landed" is where the browser was
// sent; the reason is only ever in the finishing page's own answer.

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
  google.fault = undefined;
  config.google.timeoutMs = 10_000;
  googleClient.forget();
  await clearDatabase();
});

const APP = "http://localhost:3000";
const FINISHING = `${APP}/google`;
const HOME = `${APP}/dashboard`;
const cookies = (res: Response) => ((res.headers["set-cookie"] as unknown as string[] | undefined) ?? []).join("\n");
const signedIn = async (agent: TestAgent) => (await agent.get("/api/v1/auth/me")).status === 200;
const nothingNew = async () => asPlatform(async () => ({ organizations: await Organization.countDocuments(), users: await User.countDocuments().setOptions({ unscoped: UnscopedReason.SessionPrincipalLoad }), sessions: await Session.countDocuments() }));
const unscopedUser = (email: string) => User.findOne({ email }).select("+googleSub").setOptions({ unscoped: UnscopedReason.LoginByEmail });
const join = async (email: string, organizationId: string, sub: string) =>
  asOrganization(new Types.ObjectId(organizationId), () => User.updateOne({ email }, { $set: { googleSub: sub, googleEmail: email, googleJoinedAt: new Date() } }));

const person = (email: string, more: Partial<ITestPerson> = {}): ITestPerson => ({ email, sub: `sub-${email}`, firstName: "Ada", lastName: "Obi", ...more });
const joinedOwner = async () => {
  const account = await signUpVerified();
  await join(account.email, account.organization.id, `sub-${account.email}`);
  return account;
};
// Somebody comes back from Google, isn't signed in, and sees this page.
const sees = async (agent: TestAgent, res: Response) => {
  expect(res.status).toBe(303);
  expect(res.headers.location).toBe(FINISHING);
  expect(cookies(res)).not.toContain("estapath_at=");
  expect(await signedIn(agent)).toBe(false);
  return pendingPage(agent);
};

describe("the start", () => {
  it("sends the browser to Google with fresh values, and keeps only the handle's fingerprint", async () => {
    const agent = newAgent();
    const res = await agent.post("/api/v1/auth/google/start").send({});
    expect(res.status).toBe(200);
    const asked = new URL(res.body.data.url).searchParams;
    expect(Object.fromEntries(asked)).toMatchObject({ response_type: "code", scope: "openid email profile", code_challenge_method: "S256", prompt: "select_account", redirect_uri: "http://localhost:4000/api/v1/auth/google/return" });
    expect(asked.has("access_type")).toBe(false);
    for (const name of ["state", "nonce", "code_challenge"]) expect(asked.get(name)!.length).toBeGreaterThanOrEqual(43);

    const cookie = cookies(res);
    expect(cookie).toMatch(/^estapath_google=[\w-]{43}; Max-Age=600; Path=\/api\/v1\/auth\/google; Expires=[^;]+; HttpOnly; SameSite=Lax$/);
    const handle = /estapath_google=([\w-]+)/.exec(cookie)![1];
    const [record] = await GoogleSignIn.find().lean();
    expect(JSON.stringify(record)).not.toContain(handle);
    expect(new URL(await startGoogle(newAgent())).searchParams.get("state")).not.toBe(asked.get("state"));
  });

  it("another site can't start one, and without the two settings there is nothing to start", async () => {
    expect((await request(app).post("/api/v1/auth/google/start").set("Origin", "https://evil.example").send({})).status).toBe(403);
    expect(ok(await newAgent().get("/api/v1/auth/google"))).toEqual({ offered: true });
    const { clientId } = config.google;
    config.google.clientId = "";
    expect(ok(await newAgent().get("/api/v1/auth/google"))).toEqual({ offered: false });
    expect((await newAgent().post("/api/v1/auth/google/start").send({})).status).toBe(404);
    config.google.clientId = clientId;
  });
});

describe("who comes back (19 §D4)", () => {
  it("D4-2: an Owner with a password isn't signed in before giving it", async () => {
    const { email } = await signUpVerified();
    const before = await nothingNew();
    const agent = newAgent();
    expect(await sees(agent, await throughGoogle(agent, google, person(email)))).toEqual({ page: GooglePage.Password, email });
    expect(await nothingNew()).toEqual(before);
    expect((await unscopedUser(email))!.googleSub).toBeUndefined();
  });

  it("D4-3: an Owner already joined is in: the page they asked for, or Home", async () => {
    const { email, organization } = await joinedOwner();
    const agent = newAgent();
    const res = await throughGoogle(agent, google, person(email), "/buyers?stage=lost");
    expect([res.status, res.headers.location]).toEqual([303, `${APP}/buyers?stage=lost`]);
    expect(ok(await agent.get("/api/v1/auth/me"))).toMatchObject({ user: { email }, organization: { id: organization.id } });
    expect(res.headers["referrer-policy"]).toBe("no-referrer");

    const other = newAgent();
    expect((await throughGoogle(other, google, person(email))).headers.location).toBe(HOME);
    const signIns = await asOrganization(new Types.ObjectId(organization.id), () => AuditEvent.countDocuments({ action: AuditAction.UserLoggedIn }));
    expect(signIns).toBeGreaterThanOrEqual(2);
  });

  it("D4-4: an email Google hasn't confirmed gets the same answer, account or not", async () => {
    const { email } = await joinedOwner();
    const answers = [];
    for (const one of [email, uniqueEmail("nobody")]) {
      const agent = newAgent();
      answers.push(await sees(agent, await throughGoogle(agent, google, person(one, { claims: { email_verified: false } }))));
    }
    expect(answers).toEqual([{ page: GooglePage.NotConfirmed }, { page: GooglePage.NotConfirmed }]);
  });

  it("D4-5: a sales rep is told Google is for Owners and Admins", async () => {
    const { agent: owner } = await signUpVerified();
    const rep = await inviteSalesRep(owner);
    const agent = newAgent();
    expect(await sees(agent, await throughGoogle(agent, google, person(rep.email)))).toEqual({ page: GooglePage.NotForReps, email: rep.email });
  });

  it("D4-6: losing the Owner role takes Google off, and getting it back doesn't bring it back", async () => {
    const { agent: owner, organization } = await signUpVerified();
    const email = uniqueEmail("second");
    ok(await owner.post("/api/v1/invitations").send({ email, role: "owner_admin" }));
    const { user: second } = ok(await acceptInvitation(newAgent(), await invitationTokenFor(email)));
    await join(email, organization.id, `sub-${email}`);

    // 6a
    ok(await owner.patch(`/api/v1/users/${second.id}/role`).send({ role: "sales_rep" }));
    const after = await unscopedUser(email);
    expect([after!.googleSub, after!.googleEmail, after!.googleJoinedAt]).toEqual([undefined, undefined, undefined]);
    const agent = newAgent();
    expect((await sees(agent, await throughGoogle(agent, google, person(email)))).page).toBe(GooglePage.NotForReps);
    expect((await login(newAgent(), email)).status).toBe(200);
    const events = await asOrganization(new Types.ObjectId(organization.id), () => AuditEvent.find({ action: AuditAction.UserGoogleTakenOff }).lean());
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events)).not.toContain(`sub-${email}`);

    // 6b
    ok(await owner.patch(`/api/v1/users/${second.id}/role`).send({ role: "owner_admin" }));
    const again = newAgent();
    expect((await sees(again, await throughGoogle(again, google, person(email)))).page).toBe(GooglePage.Password);
  });

  it("D4-7a: a deactivated person, joined or not, is told so", async () => {
    const { email, organization } = await joinedOwner();
    await asOrganization(new Types.ObjectId(organization.id), () => User.updateOne({ email }, { $set: { status: UserStatus.Deactivated } }));
    for (const sub of [`sub-${email}`, "another-google-account"]) {
      const agent = newAgent();
      expect(await sees(agent, await throughGoogle(agent, google, person(email, { sub })))).toEqual({ page: GooglePage.Deactivated });
    }
  });

  it("D4-7b: a suspended company is told so", async () => {
    const { email, organization } = await joinedOwner();
    await asPlatform(() => Organization.updateOne({ _id: organization.id }, { $set: { status: OrganizationStatus.Suspended } }));
    const agent = newAgent();
    expect(await sees(agent, await throughGoogle(agent, google, person(email)))).toEqual({ page: GooglePage.Suspended });
  });

  it("D4-10a: the Google account decides, even when its email has changed", async () => {
    const { email } = await joinedOwner();
    const agent = newAgent();
    expect((await throughGoogle(agent, google, person(uniqueEmail("renamed"), { sub: `sub-${email}` }))).headers.location).toBe(HOME);
    expect(ok(await agent.get("/api/v1/auth/me")).user.email).toBe(email);
  });

  it("D4-10c: an account joined to another Google account isn't opened by this one", async () => {
    const { email } = await joinedOwner();
    const agent = newAgent();
    expect(await sees(agent, await throughGoogle(agent, google, person(email, { sub: "a-different-one" })))).toEqual({ page: GooglePage.OtherGoogleAccount, email });
  });

  it("a platform admin's email opens nothing in the console", async () => {
    const staff = await signedInPlatformAdmin();
    const agent = newAgent();
    expect((await sees(agent, await throughGoogle(agent, google, person(staff.email)))).page).toBe(GooglePage.NewCompany);
    expect((await agent.get("/api/v1/platform-admin/auth/me")).status).toBe(401);
  });

  it("rows 1, 8 and 9 go to a page and save nothing yet: a new person, an invited one, an unfinished sign-up", async () => {
    const { agent: owner, organization } = await signUpVerified({ organizationName: "Palm Grove Homes" });
    const invited = uniqueEmail("invited");
    ok(await owner.post("/api/v1/invitations").send({ email: invited, role: "sales_rep" }));
    const unfinished = uniqueEmail("unfinished");
    ok(await signUp(newAgent(), { email: unfinished }));
    const before = await nothingNew();

    const fresh = uniqueEmail("fresh");
    for (const [email, page] of [
      [fresh, { page: GooglePage.NewCompany, email: fresh, askFirstName: false, askLastName: false }],
      [unfinished, { page: GooglePage.NewCompany, email: unfinished, askFirstName: false, askLastName: false }],
      [invited, { page: GooglePage.Invited, email: invited, companyName: "Palm Grove Homes", askFirstName: false, askLastName: false }],
    ] as const) {
      const agent = newAgent();
      expect(await sees(agent, await throughGoogle(agent, google, person(email)))).toEqual(page);
    }
    expect(await nothingNew()).toEqual(before);

    // An invitation that ran out, or was taken back, isn't mentioned.
    await asOrganization(new Types.ObjectId(organization.id), () => Invitation.updateOne({ email: invited }, { $set: { expiresAt: new Date(0) } }));
    const late = newAgent();
    expect((await sees(late, await throughGoogle(late, google, person(invited)))).page).toBe(GooglePage.NewCompany);
  });

  it.each([
    ["no name at all", {}, [true, true]],
    ["one name", { firstName: "Ngozi" }, [false, true]],
    ["a very long one", { firstName: "N".repeat(61), lastName: "Obi" }, [true, false]],
    ["spaces only", { firstName: "  ", lastName: "Obi" }, [true, false]],
  ])("D4-1, names: with %s, only what is missing or too long is asked", async (_, names, [askFirstName, askLastName]) => {
    const agent = newAgent();
    const page = await sees(agent, await throughGoogle(agent, google, { email: uniqueEmail("names"), ...names }));
    expect(page).toMatchObject({ askFirstName, askLastName });
  });
});

describe("when it doesn't go through (row 11)", () => {
  it("D4-11a: they said no", async () => {
    const agent = newAgent();
    expect(await sees(agent, await comeBack(agent, google.decline(await startGoogle(agent))))).toEqual({ page: GooglePage.Declined });
  });

  it.each([GoogleFault.Down, GoogleFault.Hangs, GoogleFault.NotReadable, GoogleFault.NoToken])("D4-11b: Google is %s", async (fault) => {
    config.google.timeoutMs = 500;
    const { email } = await joinedOwner();
    const agent = newAgent();
    expect(await sees(agent, await throughGoogle(agent, google, person(email, { fault })))).toEqual({ page: GooglePage.NoAnswer });
  });

  it("D4-11b: down before the start, the button says so; a slow answer within the limit still works", async () => {
    google.fault = GoogleFault.Down;
    const res = await newAgent().post("/api/v1/auth/google/start").send({});
    expect([res.status, res.body.description]).toEqual([503, "Google isn't answering. Use your email and password, or try again."]);
    expect(await GoogleSignIn.countDocuments()).toBe(0);
    google.fault = undefined;
    const { email } = await joinedOwner();
    expect((await throughGoogle(newAgent(), google, person(email, { fault: GoogleFault.Slow }))).headers.location).toBe(HOME);
  });

  it("D4-11c: the return used twice: Home when signed in, else 'already used'; and of two at once, one", async () => {
    const { email } = await joinedOwner();
    const agent = newAgent();
    const back = google.approve(await startGoogle(agent), person(email));
    const handle = `estapath_google=${(agent.jar.getCookie("estapath_google", { path: "/api/v1/auth/google", domain: "127.0.0.1", secure: false, script: false }) as { value: string }).value}`;
    const path = back.slice("http://localhost:4000".length);
    // The same browser, before its first answer reached it.
    const both = await Promise.all([request(app).get(path).set("Cookie", handle), request(app).get(path).set("Cookie", handle)]);
    expect(both.map((res) => res.headers.location).sort()).toEqual([HOME, FINISHING].sort());
    expect(await asPlatform(() => Session.countDocuments())).toBe(2);

    // Back, once signed in.
    const again = await request(app).get(path).set("Cookie", `${handle}; estapath_session=1`);
    expect(again.headers.location).toBe(HOME);
    // Not signed in.
    const plain = await request(app).get(path).set("Cookie", handle);
    const finish = /estapath_google_finish=[\w-]+/.exec(cookies(plain))![0];
    expect((await request(app).get("/api/v1/auth/google/pending").set("Cookie", finish)).body.data).toEqual({ page: GooglePage.AlreadyUsed });
  });

  it("D4-11d: another browser, another start's state, or too late: start again from this browser", async () => {
    const { email } = await joinedOwner();
    const first = newAgent();
    const back = google.approve(await startGoogle(first), person(email));
    const stranger = newAgent();
    expect(await sees(stranger, await comeBack(stranger, back))).toEqual({ page: GooglePage.StartAgain });
    // A stranger's own start doesn't open this one, nor is this one used up by it.
    await startGoogle(stranger);
    expect(await sees(stranger, await comeBack(stranger, back))).toEqual({ page: GooglePage.StartAgain });
    expect((await comeBack(first, back)).headers.location).toBe(HOME);

    const late = newAgent();
    const old = google.approve(await startGoogle(late), person(email));
    await GoogleSignIn.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1) } });
    expect(await sees(late, await comeBack(late, old))).toEqual({ page: GooglePage.StartAgain });
  });

  it("the finishing handle is a new one with 30 minutes of its own, and the old one opens nothing", async () => {
    const { email } = await signUpVerified();
    const agent = newAgent();
    const start = await agent.post("/api/v1/auth/google/start").send({});
    const old = /estapath_google=([\w-]+)/.exec(cookies(start))![1];
    const res = await comeBack(agent, google.approve(start.body.data.url, person(email)));
    expect(cookies(res)).toMatch(/estapath_google=; Path=\/api\/v1\/auth\/google; Expires=Thu, 01 Jan 1970/);
    expect(cookies(res)).toMatch(/estapath_google_finish=[\w-]{43}; Max-Age=1800; Path=\/api\/v1\/auth\/google; Expires=[^;]+; HttpOnly; SameSite=Lax/);
    expect((await request(app).get("/api/v1/auth/google/pending").set("Cookie", `estapath_google_finish=${old}`)).body.data).toEqual({ page: GooglePage.StartAgain });
    await GoogleSignIn.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1) } });
    expect(await pendingPage(agent)).toEqual({ page: GooglePage.StartAgain });
  });
});

describe("every check on the token (19 §D3)", () => {
  const seconds = () => Math.floor(Date.now() / 1000);
  it.each<[string, Partial<ITestPerson> | (() => Partial<ITestPerson>)]>([
    ["a signature by another key", { fault: GoogleFault.BadSignature }],
    ["a key Google doesn't have", { fault: GoogleFault.UnknownKey }],
    ["no signature", { fault: GoogleFault.NotSigned }],
    ["a shared secret in place of Google's key", { fault: GoogleFault.SharedSecret }],
    ["another issuer", { claims: { iss: "https://accounts.evil.example" } }],
    ["another app's token", { claims: { aud: "another-app" } }],
    ["a token for two apps", { claims: { aud: ["test-client.apps.example", "another-app"] } }],
    ["another app it was made for", { claims: { azp: "another-app" } }],
    ["another start's nonce", { claims: { nonce: "another" } }],
    ["no nonce", { claims: { nonce: undefined } }],
    ["a token that ended", () => ({ claims: { exp: seconds() - 120 } })],
    ["no end", { claims: { exp: undefined } }],
    ["one made more than ten minutes ago", () => ({ claims: { iat: seconds() - 12 * 60 } })],
    ["one from the future", () => ({ claims: { iat: seconds() + 300 } })],
    ["no id", { claims: { sub: undefined } }],
    ["an id that is too long", { claims: { sub: "1".repeat(256) } }],
    ["an id that isn't text", { claims: { sub: 12345 } }],
    ["no email", { claims: { email: undefined } }],
  ])("refuses %s", async (_, more) => {
    const { email } = await joinedOwner();
    const agent = newAgent();
    expect(await sees(agent, await throughGoogle(agent, google, person(email, typeof more === "function" ? more() : more)))).toEqual({ page: GooglePage.BadAnswer });
  });

  it.each(["false", "TRUE", "1", 1, 0, null, undefined, ["true"], {}])("email_verified %j isn't a confirmed email (correction 4)", async (value) => {
    const { email } = await joinedOwner();
    const agent = newAgent();
    expect(await sees(agent, await throughGoogle(agent, google, person(email, { claims: { email_verified: value } })))).toEqual({ page: GooglePage.NotConfirmed });
  });

  it.each([true, "true"])("email_verified %j is, and so are Google's two names and a clock a little off", async (value) => {
    const { email } = await joinedOwner();
    const res = await throughGoogle(newAgent(), google, person(email, { claims: { email_verified: value, iss: "accounts.google.com", iat: seconds() + 30, azp: undefined } }));
    expect(res.headers.location).toBe(HOME);
  });

  it("the return's own issuer is checked too, and a code is no use without this browser's secret", async () => {
    const { email } = await joinedOwner();
    const agent = newAgent();
    const wrong = google.approve(await startGoogle(agent), person(email)).replace(encodeURIComponent("https://accounts.google.com"), encodeURIComponent("https://evil.example"));
    expect((await sees(agent, await comeBack(agent, wrong))).page).toBe(GooglePage.BadAnswer);

    // A code approved for another start, put into this one: PKCE refuses it.
    const stolen = new URL(google.approve(await startGoogle(newAgent()), person(email))).searchParams.get("code")!;
    const own = new URL(google.approve(await startGoogle(agent), person(email)));
    own.searchParams.set("code", stolen);
    expect((await sees(agent, await comeBack(agent, own.toString()))).page).toBe(GooglePage.NoAnswer);
  });

  it("new keys at Google: fetched again once, at most once a minute (correction 4)", async () => {
    const { email } = await joinedOwner();
    const go = async (more: Partial<ITestPerson> = {}) => (await throughGoogle(newAgent(), google, person(email, more))).headers.location;
    expect(await go()).toBe(HOME);
    const before = google.asked["/keys"];
    expect(await go()).toBe(HOME);
    expect(google.asked["/keys"]).toBe(before);

    google.changeKeys();
    // Two people in the same moment: one question to Google, both are in.
    expect(await Promise.all([go(), go()])).toEqual([HOME, HOME]);
    expect(google.asked["/keys"]).toBe(before + 1);

    for (let n = 0; n < 5; n++) expect(await go({ fault: GoogleFault.UnknownKey })).toBe(FINISHING);
    expect(google.asked["/keys"]).toBe(before + 1);
  });
});

describe("nobody chooses where the person lands (19 §D2)", () => {
  const TRICKS = ["/\\evil.com", "//evil.com", "/%5Cevil.com", "/%5cevil.com", "https://evil.com", "/\t/evil.com", "/\nevil.com", "/\u007fevil.com", "/%09/evil.com", "/%E0%A4%A", "javascript:alert(1)", "settings/team", "", "/..//evil.com", "/settings/../..//evil.com", "/%2e%2e//evil.com"];

  it("every trick address at the start ends on Home", async () => {
    const { email } = await joinedOwner();
    for (const trick of TRICKS) expect((await throughGoogle(newAgent(), google, person(email), trick)).headers.location, trick).toBe(HOME);
  });

  it("nothing put in the return's address moves it", async () => {
    const { email } = await joinedOwner();
    for (const extra of ["redirectTo=https://evil.com", "returnTo=//evil.com", "redirect_uri=https://evil.com", "state[$ne]=1", "code=second"]) {
      const agent = newAgent();
      const res = await comeBack(agent, `${google.approve(await startGoogle(agent), person(email))}&${extra}`);
      expect([HOME, FINISHING], extra).toContain(res.headers.location);
    }
  });
});

it("the return is a page: its refusals are moves to our app, never JSON", async () => {
  const limit = vi.spyOn(GoogleSignIn, "findOneAndUpdate").mockImplementationOnce(() => {
    throw new Error("the database went away");
  });
  const agent = newAgent();
  const res = await comeBack(agent, google.approve(await startGoogle(agent), person(uniqueEmail("x"))));
  expect([res.status, res.headers.location]).toEqual([303, FINISHING]);
  expect(res.text).not.toContain("{");
  limit.mockRestore();
});

it("no code, token, state, nonce, id, email or secret of it reaches a log, an address or an answer", async () => {
  const { email } = await joinedOwner();
  const other = (await signUpVerified()).email;
  const seen: string[] = [];
  const secrets = new Set<string>();
  const tell = async (who: string, more: Partial<ITestPerson> = {}) => {
    const agent = newAgent();
    const url = await startGoogle(agent);
    const back = google.approve(url, person(who, more));
    for (const name of ["state", "nonce", "code_challenge"]) secrets.add(new URL(url).searchParams.get(name)!);
    secrets.add(new URL(back).searchParams.get("code")!);
    const res = await comeBack(agent, back);
    seen.push(res.headers.location, res.text, JSON.stringify(await pendingPage(agent)));
  };
  await tell(email);
  await tell(other);
  for (const fault of [GoogleFault.BadSignature, GoogleFault.NotReadable, GoogleFault.Down]) await tell(email, { fault });
  await tell(email, { claims: { email_verified: false } });
  for (const text of [`sub-${email}`, `sub-${other}`, config.google.clientSecret, "test-only-never-kept", "eyJ"]) secrets.add(text);
  const all = [...seen, ...lines].join("\n");
  for (const secret of secrets) expect(all, secret.slice(0, 6)).not.toContain(secret);
  // The email goes only to the finishing page of the person who proved it.
  expect([...lines, ...seen.filter((text) => text.startsWith("http"))].join("\n")).not.toContain(other);
});

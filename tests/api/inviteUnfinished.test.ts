import { AsyncLocalStorage } from "async_hooks";
import { afterEach, describe, expect, it, vi } from "vitest";
import TestAgent from "supertest/lib/agent";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction, AuditScope } from "../../src/auditEvent/enum";
import { Organization } from "../../src/organization/entity";
import { UnverifiedRemovalReason } from "../../src/unverifiedAccount/enum";
import { unverifiedAccountService } from "../../src/unverifiedAccount/service";
import { User } from "../../src/user/entity";
import { Role, UserStatus } from "../../src/user/enum";
import { UnscopedReason } from "../../src/utils/enum";
import { asOrganization, asPlatform } from "../helpers/context";
import { acceptInvitation, invitationTokenFor, latestEmail, login, newAgent, PASSWORD, signedInPlatformAdmin, signUp, signUpVerified, uniqueEmail } from "../helpers/api";

// 19 §D9: an unfinished sign-up is no account, so it can't stand between a
// person and their invitation. Whoever opens the inbox wins.

const THEIRS = "Str4nger!Passw0rd";
const TAKEN = "This email already has an Estapath account.";
const CANT_BE_USED = "This email already has its own Estapath account, so the invitation can't be used. Ask Palm Grove Homes to invite another email.";

const person = async (email: string) => User.findOne({ email }).setOptions({ unscoped: UnscopedReason.EmailUniquenessCheck }).lean();
const inviting = async () => (await signUpVerified({ organizationName: "Palm Grove Homes" })).agent;
const invite = (owner: TestAgent, email: string) => owner.post("/api/v1/invitations").send({ email, role: Role.SalesRep });
const preview = (token: string) => newAgent().get(`/api/v1/invitations/accept/${token}`);
const verify = (email: string, otp: string, more: object = {}) => newAgent().post("/api/v1/auth/verify-email").send({ email, otp, ...more });
const answer = (res: { status: number; body: { description?: string } }) => [res.status, res.body.description];

// Signed up, and the code never typed.
const unfinished = async (email: string) => {
  expect((await signUp(newAgent(), { email, organizationName: "By Mistake Ltd", password: THEIRS, confirmPassword: THEIRS })).status).toBe(201);
  return { old: (await person(email))!, code: (await latestEmail(email))!.code! };
};

// In the inviting company, and nothing of the sign-up opens anything.
const isIn = async (email: string, rep: TestAgent, { old, code }: Awaited<ReturnType<typeof unfinished>>, role = Role.SalesRep) => {
  expect((await rep.get("/api/v1/auth/me")).body.data.user).toMatchObject({ email, role });
  expect(String((await person(email))!._id)).not.toBe(String(old._id));
  expect(await Organization.findById(old.organizationId)).toBeNull();

  expect(answer(await login(newAgent(), email, THEIRS))).toEqual([401, "Email or password is incorrect."]);
  for (const more of [{}, { password: THEIRS }, { newPassword: THEIRS, confirmPassword: THEIRS }]) expect((await verify(email, code, more)).status).toBe(400);
  expect((await login(newAgent(), email, PASSWORD)).status).toBe(200);

  const [removed, ...more] = await asPlatform(() => AuditEvent.find({ scope: AuditScope.Platform, action: AuditAction.UnverifiedAccountRemoved, entityId: old._id }).lean());
  expect(more).toEqual([]);
  expect(removed.organizationId).toBeUndefined();
  expect(removed.details).toMatchObject({ reason: UnverifiedRemovalReason.TakenOver, organizationId: String(old.organizationId), organizationRemoved: true });
};

afterEach(() => vi.restoreAllMocks());

describe("an invited email with an unfinished sign-up", () => {
  it("invited first, then signed up by mistake: the link opens and they are in", async () => {
    const owner = await inviting();
    const email = uniqueEmail("rep");
    expect((await invite(owner, email)).status).toBe(201);
    const token = await invitationTokenFor(email);
    const signedUp = await unfinished(email);

    const page = await preview(token);
    expect(answer(page)).toEqual([200, "Invitation found."]);
    expect(page.body.data.invitation).toMatchObject({ email, organizationName: "Palm Grove Homes" });
    // Looking at the page removes nothing.
    expect(String((await person(email))!._id)).toBe(String(signedUp.old._id));

    const rep = newAgent();
    expect(answer(await acceptInvitation(rep, token))).toEqual([201, "Welcome to Palm Grove Homes!"]);
    await isIn(email, rep, signedUp);
  });

  it("signed up first: an Owner can invite them, which removes nothing, and the link lets them in", async () => {
    const owner = await inviting();
    const email = uniqueEmail("rep");
    const signedUp = await unfinished(email);

    expect(answer(await invite(owner, email))).toEqual([201, `Invitation sent to ${email}.`]);
    expect(String((await person(email))!._id)).toBe(String(signedUp.old._id));
    expect(await Organization.findById(signedUp.old.organizationId)).not.toBeNull();

    const rep = newAgent();
    expect((await acceptInvitation(rep, await invitationTokenFor(email))).status).toBe(201);
    await isIn(email, rep, signedUp);
  });

  it("our staff can make a company for them, and the link makes them its Owner", async () => {
    const { agent: staff } = await signedInPlatformAdmin();
    const email = uniqueEmail("owner");
    const signedUp = await unfinished(email);

    const made = await staff.post("/api/v1/platform-admin/organizations").send({ name: "Palm Grove Homes", country: "NG", ownerEmail: email });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(String((await person(email))!._id)).toBe(String(signedUp.old._id));

    const owner = newAgent();
    expect((await acceptInvitation(owner, await invitationTokenFor(email))).status).toBe(201);
    await isIn(email, owner, signedUp, Role.OwnerAdmin);
  });
});

describe("the same moment", () => {
  const both = async () => {
    const owner = await inviting();
    const email = uniqueEmail("rep");
    await invite(owner, email);
    const token = await invitationTokenFor(email);
    return { email, token, ...(await unfinished(email)) };
  };

  // What happens meanwhile is another request: outside this one's transaction.
  const meanwhile = AsyncLocalStorage.snapshot();

  it("verified just before the removal: it stays, and the answer says why", async () => {
    const { email, token, old, code } = await both();
    const remove = unverifiedAccountService.remove.bind(unverifiedAccountService);
    const spy = vi.spyOn(unverifiedAccountService, "remove").mockImplementationOnce(async (...args) => {
      expect((await meanwhile(async () => verify(email, code, { password: THEIRS }))).status).toBe(200);
      return remove(...args);
    });

    expect(answer(await acceptInvitation(newAgent(), token))).toEqual([409, CANT_BE_USED]);
    expect(spy).toHaveBeenCalled();
    expect(await person(email)).toMatchObject({ _id: old._id, emailVerified: true, status: UserStatus.Active });
    expect(await Organization.findById(old.organizationId)).not.toBeNull();
    expect((await login(newAgent(), email, THEIRS)).status).toBe(200);
    expect((await login(newAgent(), email, PASSWORD)).status).toBe(401);
    expect(answer(await preview(token))).toEqual([409, CANT_BE_USED]);
  });

  it.each([1, 2, 3, 4, 5])("the code and the link together: one of them wins, whole (round %i)", async () => {
    const { email, token, old, code } = await both();
    const [accepted, verified] = await Promise.all([acceptInvitation(newAgent(), token), verify(email, code, { password: THEIRS })]);
    const linkWon = accepted.status === 201;
    expect([accepted.status, verified.status]).toEqual(linkWon ? [201, 400] : [409, 200]);
    expect(String((await person(email))!._id) === String(old._id)).toBe(!linkWon);
    expect((await login(newAgent(), email, linkWon ? PASSWORD : THEIRS)).status).toBe(200);
    expect((await login(newAgent(), email, linkWon ? THEIRS : PASSWORD)).status).toBe(401);
  });

  it("signed up again while the link is being accepted: the link still wins", async () => {
    const { email, token } = await both();
    let again: Awaited<ReturnType<typeof unfinished>> | undefined;
    vi.spyOn(unverifiedAccountService, "remove").mockImplementationOnce(async (user, reason, session) => {
      again = await meanwhile(() => unfinished(email));
      vi.mocked(unverifiedAccountService.remove).mockRestore();
      return unverifiedAccountService.remove(user, reason, session);
    });

    expect((await acceptInvitation(newAgent(), token)).status).toBe(201);
    expect(again).toBeDefined();
    expect(await person(email)).toMatchObject({ role: Role.SalesRep, emailVerified: true });
    expect(await Organization.findById(again!.old.organizationId)).toBeNull();
  });
});

describe("a finished account of any kind", () => {
  it.each([UserStatus.Active, UserStatus.Deactivated])("%s: neither an Owner nor our staff can invite it", async (status) => {
    const owner = await inviting();
    const { agent: staff } = await signedInPlatformAdmin();
    const { email } = await signUpVerified();
    const user = (await person(email))!;
    await asOrganization(user.organizationId, () => User.updateOne({ _id: user._id }, { $set: { status } }));

    expect(answer(await invite(owner, email))).toEqual([409, TAKEN]);
    expect(answer(await staff.post("/api/v1/platform-admin/organizations").send({ name: "Never Made", country: "NG", ownerEmail: email }))).toEqual([409, TAKEN]);
  });

  it("made after the invitation: the link's page and accepting it both say why", async () => {
    const owner = await inviting();
    const email = uniqueEmail("rep");
    await invite(owner, email);
    const token = await invitationTokenFor(email);
    await signUpVerified({ email });
    for (const res of [await preview(token), await acceptInvitation(newAgent(), token)]) expect(answer(res)).toEqual([409, CANT_BE_USED]);
  });
});

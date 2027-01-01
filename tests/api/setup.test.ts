import { Types } from "mongoose";
import TestAgent from "supertest/lib/agent";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AuditEvent } from "../../src/auditEvent/entity";
import { ImportBatch } from "../../src/importBatch/entity";
import { ImportBatchStatus } from "../../src/importBatch/enum";
import { Organization } from "../../src/organization/entity";
import { SKIPPABLE_STEPS } from "../../src/setup/constants";
import { SetupStep, SetupStepState } from "../../src/setup/enum";
import { ISetup } from "../../src/setup/interface";
import { User } from "../../src/user/entity";
import { zonedTime } from "../../src/utils/zonedTime";
import { approveContent, readyContent, switchAi } from "../helpers/ai";
import { acceptInvitation, invitationTokenFor, inviteSalesRep, newAgent, signedInPlatformAdmin, signUp, signUpVerified, latestEmail, uniqueEmail, login } from "../helpers/api";
import { asOrganization, asPlatform } from "../helpers/context";
import { clearDatabase } from "../helpers/db";
import { importSheet, makeEstate } from "../helpers/imports";
import { ok } from "../helpers/fullBuyer";

// Doc 19 §A3, §B and corrections 9 and 10: what a new company still has to do
// is worked out from its records, and reading it never writes.

afterEach(clearDatabase);

const SHEET = "Buyer,Phone,Plot,Price,Plan,Sale date,Payment date,Amount,Reference\nAda Obi,08031110001,C-1,5000000,Outright,2026-08-01,2026-08-01,5000000,RCT-1\n";
const SIZE = { value: 500, unit: "sqm" };
const MILLION = 1_000_000_00;
let owner: TestAgent;
let orgId: string;

beforeEach(async () => {
  const account = await signUpVerified();
  owner = account.agent;
  orgId = account.organization.id;
});

const setup = async (agent = owner) => ok(await agent.get("/api/v1/setup")).setup as ISetup;
const states = (read: ISetup) => Object.fromEntries(read.steps.map(({ step, state }) => [step, state])) as Record<SetupStep, SetupStepState>;
const estate = async (name = "Palm Grove") => ok(await owner.post("/api/v1/estates").send({ name })).estate.id as string;
const plot = async (estateId: string, label = "A-1") => ok(await owner.post("/api/v1/units").send({ estateId, label, type: "plot", size: SIZE, priceMinor: 15 * MILLION })).unit.id as string;
const plan = async (estateId: string) =>
  ok(await owner.post("/api/v1/payment-plans").send({ estateId, name: "12 months", depositType: "percent", depositBasisPoints: 3000, instalmentCount: 12, instalmentAmountRule: "equal_split" })).paymentPlan.id as string;
const buyer = async (name = "Ngozi Obi", phone = "08031234567") => ok(await owner.post("/api/v1/buyers").send({ name, phone, source: "referral" })).buyer.id as string;
const today = () => zonedTime.calendarDate(new Date(), "Africa/Lagos");
const sale = async (buyerId: string, unitId: string) =>
  ok(await owner.post("/api/v1/sales").send({ buyerId, unitId, saleDate: today(), firstDueDate: zonedTime.addCalendarDays(today(), 30), terms: { depositType: "percent", depositBasisPoints: 3000, instalmentCount: 12, instalmentAmountRule: "equal_split" } })).sale.id as string;
const payment = async (buyerId: string, saleId: string) => ok(await owner.post("/api/v1/payments").send({ buyerId, saleId, amountMinor: MILLION, paidAt: today(), method: "bank_transfer", senderName: "Payer" }));
const startedDaysAgo = (days: number) => asPlatform(() => Organization.updateOne({ _id: orgId }, { $set: { "setup.startedAt": new Date(Date.now() - days * 86_400_000) } }));
const stored = () => asPlatform(() => Organization.findById(orgId).lean());

describe("the four required steps", () => {
  it("each mix of estate, plots and plan shows the first one that is missing", async () => {
    const first = await setup();
    expect(first).toMatchObject({ finished: false, next: SetupStep.Estate, estate: null, allSet: false });
    expect(states(first)[SetupStep.Company]).toBe(SetupStepState.Done);

    const estateId = await estate();
    expect(await setup()).toMatchObject({ next: SetupStep.Units, estate: { id: estateId, name: "Palm Grove", examplePriceMinor: null } });

    // The plan before the plots: still the plots.
    const planId = await plan(estateId);
    expect(states(await setup())).toMatchObject({ [SetupStep.Plan]: SetupStepState.Done, [SetupStep.Units]: SetupStepState.Open });
    const unitId = await plot(estateId);
    expect(await setup()).toMatchObject({ next: SetupStep.FirstPayment, estate: { id: estateId, examplePriceMinor: 15 * MILLION } });

    // Undone again: the step is open again, because that is the truth.
    ok(await owner.patch(`/api/v1/payment-plans/${planId}/active`).send({ isActive: false }));
    expect((await setup()).next).toBe(SetupStep.Plan);
    ok(await owner.delete(`/api/v1/units/${unitId}`));
    expect((await setup()).next).toBe(SetupStep.Units);
    ok(await owner.patch(`/api/v1/estates/${estateId}/archive`));
    expect(await setup()).toMatchObject({ next: SetupStep.Estate, estate: null });
  });

  it("with two estates it goes on with the older one, and with one that is complete when there is one", async () => {
    const older = await estate("Older");
    const newer = await estate("Newer");
    expect((await setup()).estate).toMatchObject({ id: older });
    await plot(newer);
    expect((await setup()).estate).toMatchObject({ id: newer });
    await plan(newer);
    expect(await setup()).toMatchObject({ next: SetupStep.FirstPayment, estate: { id: newer } });
  });

  it("two Owners at once: one estate name, and both are then at the same step", async () => {
    const email = uniqueEmail("second");
    ok(await owner.post("/api/v1/invitations").send({ email, role: "owner_admin", permissions: [] }));
    const second = newAgent();
    ok(await acceptInvitation(second, await invitationTokenFor(email)));
    const saves = await Promise.all([owner, second].map((agent) => agent.post("/api/v1/estates").send({ name: "Same Name" })));
    expect(saves.map((res) => res.status).sort()).toEqual([201, 409]);
    const [mine, theirs] = [await setup(), await setup(second)];
    expect(mine.estate).toEqual(theirs.estate);
    expect([mine.next, theirs.next]).toEqual([SetupStep.Units, SetupStep.Units]);
  });
});

describe("the first payment's button follows the records (correction 9)", () => {
  it("no buyer, a buyer without a sale, a sale without a payment, a payment", async () => {
    const estateId = await estate();
    const unitId = await plot(estateId);
    await plan(estateId);
    expect((await setup()).firstPayment).toEqual({ buyer: null, sale: null });

    const buyerId = await buyer();
    expect((await setup()).firstPayment).toEqual({ buyer: { id: buyerId, name: "Ngozi Obi" }, sale: null });

    const saleId = await sale(buyerId, unitId);
    expect((await setup()).firstPayment).toMatchObject({ sale: { id: saleId, buyerId } });

    await payment(buyerId, saleId);
    const paid = await setup();
    expect(paid.firstPayment).toBeNull();
    expect(states(paid)[SetupStep.FirstPayment]).toBe(SetupStepState.Done);
    expect(paid.next).toBe(SetupStep.Team);
  });

  it("an imported payment counts, and so does the import", async () => {
    await importSheet(owner, await makeEstate(owner), SHEET);
    const read = await setup();
    expect(states(read)).toMatchObject({ [SetupStep.FirstPayment]: SetupStepState.Done, [SetupStep.Import]: SetupStepState.Done });
    expect(read.firstPayment).toBeNull();
  });
});

describe("the recommended steps", () => {
  it("each is done when its record exists; the AI waits for its information, the campaign for the AI", async () => {
    const estateId = await estate();
    await plot(estateId);
    const planId = await plan(estateId);
    expect(states(await setup())).toMatchObject({ [SetupStep.SalesAi]: SetupStepState.Later, [SetupStep.Campaign]: SetupStepState.Later });

    // Approved, but something is missing: not done, and the AI still waits.
    const { faqs: _faqs, ...incomplete } = readyContent(planId);
    await approveContent(owner, estateId, incomplete);
    expect(states(await setup())).toMatchObject({ [SetupStep.PropertyInfo]: SetupStepState.Open, [SetupStep.SalesAi]: SetupStepState.Later });
    await approveContent(owner, estateId, readyContent(planId));
    expect(states(await setup())).toMatchObject({ [SetupStep.PropertyInfo]: SetupStepState.Done, [SetupStep.SalesAi]: SetupStepState.Open, [SetupStep.Campaign]: SetupStepState.Later });
    ok(await switchAi(owner, estateId, true));
    expect(states(await setup())).toMatchObject({ [SetupStep.SalesAi]: SetupStepState.Done, [SetupStep.Campaign]: SetupStepState.Open });

    // An invitation waiting counts, and so does a colleague.
    const email = uniqueEmail("rep");
    ok(await owner.post("/api/v1/invitations").send({ email, role: "sales_rep", permissions: [] }));
    expect(states(await setup())[SetupStep.Team]).toBe(SetupStepState.Done);
    ok(await acceptInvitation(newAgent(), await invitationTokenFor(email)));
    expect(states(await setup())[SetupStep.Team]).toBe(SetupStepState.Done);

    ok(await owner.patch("/api/v1/organizations/current/settings").send({ address: "1 Marina, Lagos" }));
    expect(states(await setup())[SetupStep.ReceiptDetails]).toBe(SetupStepState.Open);
    ok(await owner.patch("/api/v1/organizations/current/settings").send({ registrationNumber: "RC 1" }));
    expect(states(await setup())[SetupStep.ReceiptDetails]).toBe(SetupStepState.Done);
  });

  it("an import still being reviewed isn't a saved one", async () => {
    await importSheet(owner, await makeEstate(owner), SHEET);
    await asOrganization(new Types.ObjectId(orgId), () => ImportBatch.updateMany({}, { $set: { status: ImportBatchStatus.Review } }));
    expect(states(await setup())[SetupStep.Import]).toBe(SetupStepState.Open);
  });

  it("skipping is the company's: never next again, both waiting steps go with the information, and it can be asked again", async () => {
    const estateId = await estate();
    await plot(estateId);
    await plan(estateId);
    const skip = (step: SetupStep, skipped = true) => owner.patch("/api/v1/setup").send({ step, skipped });
    ok(await skip(SetupStep.FirstPayment));
    expect((await setup()).next).toBe(SetupStep.Team);
    ok(await skip(SetupStep.Team));
    ok(await skip(SetupStep.PropertyInfo));
    expect(states(await setup())).toMatchObject({ [SetupStep.PropertyInfo]: SetupStepState.Skipped, [SetupStep.SalesAi]: SetupStepState.Skipped, [SetupStep.Campaign]: SetupStepState.Open });
    ok(await skip(SetupStep.SalesAi, false));
    expect(states(await setup())).toMatchObject({ [SetupStep.PropertyInfo]: SetupStepState.Open, [SetupStep.SalesAi]: SetupStepState.Later });

    for (const step of SKIPPABLE_STEPS) ok(await skip(step));
    expect(await setup()).toMatchObject({ next: null, allSet: true, finished: false });
    // Skipped twice is skipped once.
    expect((await stored())!.setup!.skipped).toHaveLength(SKIPPABLE_STEPS.length);
  });

  it("a required step can't be skipped, and nonsense is refused in plain words", async () => {
    for (const [body, words] of [
      [{ step: SetupStep.Estate, skipped: true }, "This step can't be skipped."],
      [{ step: SetupStep.Company, skipped: true }, "This step can't be skipped."],
      [{ step: "everything", skipped: true }, "This step can't be skipped."],
      [{ step: SetupStep.Team }, "Say whether to skip this step."],
      [{}, "Say what to change."],
      [{ close: false }, "Say what to change."],
      [{ close: true, step: SetupStep.Team, skipped: true }, "Say what to change."],
    ] as const) {
      const res = await owner.patch("/api/v1/setup").send(body);
      expect([res.status, res.body.description], JSON.stringify(body)).toEqual([400, words]);
    }
  });
});

describe("when it ends (correction 10)", () => {
  it("reading never writes; Close does, once, and the company is never asked again", async () => {
    const before = await stored();
    const events = await asOrganization(new Types.ObjectId(orgId), () => AuditEvent.countDocuments());
    await setup();
    await setup();
    expect(await stored()).toEqual(before);
    expect(await asOrganization(new Types.ObjectId(orgId), () => AuditEvent.countDocuments())).toBe(events);

    expect(ok(await owner.get("/api/v1/auth/me")).organization.settingUp).toBe(true);
    const closes = await Promise.all([1, 2].map(() => owner.patch("/api/v1/setup").send({ close: true })));
    expect(closes.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(await setup()).toMatchObject({ finished: true, next: null });
    expect(ok(await owner.get("/api/v1/auth/me")).organization.settingUp).toBe(false);
  });

  it("after 30 days it is over when an estate, a plot and a plan have each existed, even if all are gone", async () => {
    const estateId = await estate();
    const unitId = await plot(estateId);
    await startedDaysAgo(31);
    // No plan ever: the company still can't sell, so it stays.
    expect(await setup()).toMatchObject({ finished: false, next: SetupStep.Plan });
    const planId = await plan(estateId);
    expect((await setup()).finished).toBe(true);
    ok(await owner.delete(`/api/v1/payment-plans/${planId}`));
    ok(await owner.delete(`/api/v1/units/${unitId}`));
    ok(await owner.patch(`/api/v1/estates/${estateId}/archive`));
    expect((await setup()).finished).toBe(true);
    // Worked out, not saved.
    expect((await stored())!.setup!.finishedAt).toBeUndefined();
    await startedDaysAgo(29);
    expect(await setup()).toMatchObject({ finished: false, next: SetupStep.Estate });
  });

  it("nothing at all after 30 days: the first step is still the estate", async () => {
    await startedDaysAgo(400);
    expect(await setup()).toMatchObject({ finished: false, next: SetupStep.Estate });
  });
});

describe("who has it", () => {
  it("a company made before Part 8.2 has none, and nothing gives it one", async () => {
    await asPlatform(() => Organization.updateOne({ _id: orgId }, { $unset: { setup: 1 } }));
    expect(await setup()).toBeNull();
    expect(ok(await owner.get("/api/v1/auth/me")).organization.settingUp).toBe(false);
    expect((await owner.patch("/api/v1/setup").send({ step: SetupStep.Team, skipped: true })).status).toBe(409);
    expect((await owner.patch("/api/v1/setup").send({ close: true })).status).toBe(409);
    ok(await owner.patch("/api/v1/organizations/current").send({ name: "Renamed Estates" }));
    expect((await stored())!.setup).toBeUndefined();
  });

  it("a company made in the platform console has it", async () => {
    const staff = await signedInPlatformAdmin();
    const ownerEmail = uniqueEmail("console");
    ok(await staff.agent.post("/api/v1/platform-admin/organizations").send({ name: "Console Homes", country: "NG", ownerEmail, ownerFirstName: "Bola" }));
    const invited = newAgent();
    const accepted = ok(await acceptInvitation(invited, await invitationTokenFor(ownerEmail)));
    expect(accepted.organization.settingUp).toBe(true);
    expect((await setup(invited)).next).toBe(SetupStep.Estate);
  });

  it("only for a signed-in, verified Owner/Admin, and never another company's", async () => {
    const rep = await inviteSalesRep(owner);
    const unverified = newAgent();
    const email = uniqueEmail("unverified");
    ok(await signUp(unverified, { email }));
    await latestEmail(email);
    await login(unverified, email);
    for (const [agent, status] of [[rep.agent, 403], [newAgent(), 401], [unverified, 401]] as const) {
      expect((await agent.get("/api/v1/setup")).status).toBe(status);
      expect((await agent.patch("/api/v1/setup").send({ close: true })).status).toBe(status);
    }

    const estateId = await estate();
    await plot(estateId);
    await plan(estateId);
    const other = (await signUpVerified()).agent;
    expect(await setup(other)).toMatchObject({ next: SetupStep.Estate, estate: null, firstPayment: { buyer: null, sale: null } });
    ok(await other.patch("/api/v1/setup").send({ close: true }));
    expect((await setup()).finished).toBe(false);
  });
});

describe("hiding the checklist", () => {
  const hide = (agent: TestAgent, checklistHidden: unknown = true) => agent.patch("/api/v1/auth/me/first-steps").send({ checklistHidden } as object);
  const hidden = async (agent: TestAgent) => ok(await agent.get("/api/v1/auth/me")).user.checklistHidden;

  it("is one person's: the other Owner keeps theirs, and the company's setup stays as it was", async () => {
    const email = uniqueEmail("second");
    ok(await owner.post("/api/v1/invitations").send({ email, role: "owner_admin" }));
    const second = newAgent();
    ok(await acceptInvitation(second, await invitationTokenFor(email)));
    expect(await hidden(owner)).toBe(false);

    const before = await stored();
    expect(ok(await hide(owner)).user).toMatchObject({ checklistHidden: true });
    expect([await hidden(owner), await hidden(second)]).toEqual([true, false]);
    expect((await stored())!.setup).toEqual(before!.setup);
    expect((await setup()).next).toBe(SetupStep.Estate);

    ok(await hide(owner, false));
    expect(await hidden(owner)).toBe(false);
  });

  it("only for a signed-in person, one known switch, and the answer holds no secret", async () => {
    expect((await hide(newAgent())).status).toBe(401);
    for (const body of [{}, { checklistHidden: "yes" }, { checklistHidden: true, role: "owner_admin" }, { checklistHidden: true, userId: String(new Types.ObjectId()) }])
      expect((await owner.patch("/api/v1/auth/me/first-steps").send(body)).status).toBe(400);
    expect(JSON.stringify((await hide(owner)).body)).not.toMatch(/hash|otp/i);
  });
});

describe("the tour of an invited sales rep (19 §C)", () => {
  const waiting = async (agent: TestAgent) => ok(await agent.get("/api/v1/auth/me")).user.tourWaiting;
  const seen = (agent: TestAgent, body: object = { tourSeen: true }) => agent.patch("/api/v1/auth/me/first-steps").send(body);

  it("waits after the invitation is accepted, on any device, until it is seen on one", async () => {
    const { agent, email } = await inviteSalesRep(owner);
    const other = (await inviteSalesRep(owner)).agent;
    const laptop = newAgent();
    expect(ok(await login(laptop, email)).user.tourWaiting).toBe(true);
    expect(await waiting(agent)).toBe(true);

    expect(ok(await seen(laptop)).user).toMatchObject({ tourWaiting: false, checklistHidden: false });
    // Twice at once, from two devices, is the same as once.
    for (const res of await Promise.all([seen(agent), seen(laptop)])) expect(res.status).toBe(200);
    expect([await waiting(agent), await waiting(laptop)]).toEqual([false, false]);
    expect(await waiting(other)).toBe(true);
    // And it never comes back by itself.
    for (const body of [{ tourSeen: false }, { tourWaiting: true }, { tourSeen: "yes" }]) expect((await seen(agent, body)).status).toBe(400);
  });

  it("is never an Owner's: not one who signed up, was invited, or used to be a rep", async () => {
    const email = uniqueEmail("second");
    ok(await owner.post("/api/v1/invitations").send({ email, role: "owner_admin" }));
    const second = newAgent();
    ok(await acceptInvitation(second, await invitationTokenFor(email)));
    const rep = await inviteSalesRep(owner);
    ok(await owner.patch(`/api/v1/users/${rep.user.id}/role`).send({ role: "owner_admin" }));
    expect([await waiting(owner), await waiting(second), await waiting(rep.agent)]).toEqual([false, false, false]);
  });

  it("isn't for a rep who was there before the release", async () => {
    const { agent, user } = await inviteSalesRep(owner);
    await asOrganization(new Types.ObjectId(orgId), () => User.updateOne({ _id: user.id }, { $unset: { tourWaiting: 1 } }));
    expect(await waiting(agent)).toBe(false);
  });
});

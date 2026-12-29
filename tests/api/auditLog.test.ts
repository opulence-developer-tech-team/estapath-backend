import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import { AuditEvent } from "../../src/auditEvent/entity";
import { asOrganization } from "../helpers/context";
import { AuditAction, AuditEntity, AuditScope } from "../../src/auditEvent/enum";
import { ActorType } from "../../src/utils/enum";
import { inviteSalesRep, newAgent, signedInPlatformAdmin, signUpVerified, uniqueEmail } from "../helpers/api";
import { PlatformAdminRole } from "../../src/platformAdmin/enum";
import { IPublicAuditEvent } from "../../src/auditEvent/interface";

// P1-QA2: the Owner/Admin activity log and the platform log, paged and
// filtered, with names; platform actions in both logs.

type Agent = ReturnType<typeof newAgent>;

// Every page of a log, following the cursor.
const allPages = async (agent: Agent, url: string, limit: number) => {
  const events: IPublicAuditEvent[] = [];
  let cursor: string | null = null;
  for (let pages = 0; pages < 50; pages++) {
    const res = await agent.get(url).query({ limit, ...(cursor && { cursor }) });
    expect(res.status).toBe(200);
    events.push(...res.body.data.events);
    expect(res.body.data.events.length).toBeLessThanOrEqual(limit);
    cursor = res.body.data.nextCursor;
    if (!cursor) return events;
  }
  throw new Error("too many pages");
};

describe("activity log (Owner/Admin)", () => {
  it("pages through every event once, newest first, with the actor's name", async () => {
    const owner = await signUpVerified({ firstName: "Ngozi", lastName: "Eze" });
    await inviteSalesRep(owner.agent);
    await inviteSalesRep(owner.agent);

    const everything = (await owner.agent.get("/api/v1/audit-events").query({ limit: 100 })).body.data.events as IPublicAuditEvent[];
    const paged = await allPages(owner.agent, "/api/v1/audit-events", 2);
    expect(paged.map((event) => event.id)).toEqual(everything.map((event) => event.id));
    expect(new Set(paged.map((event) => event.id)).size).toBe(paged.length);

    const times = paged.map((event) => new Date(event.createdAt).getTime());
    expect([...times].sort((a, b) => b - a)).toEqual(times);

    const signedUp = paged.find((event) => event.action === AuditAction.UserSignedUp)!;
    expect(signedUp).toMatchObject({ actorType: ActorType.User, actorName: "Ngozi Eze" });
  });

  it("names who each change was about", async () => {
    const owner = await signUpVerified();
    const rep = await inviteSalesRep(owner.agent);
    await owner.agent.patch(`/api/v1/users/${rep.user.id}/deactivate`);
    const events = (await owner.agent.get("/api/v1/audit-events").query({ limit: 100 })).body.data.events as IPublicAuditEvent[];
    expect(events.find((event) => event.action === AuditAction.UserDeactivated)).toMatchObject({ subjectName: "Tunde Bello" });
    expect(events.find((event) => event.action === AuditAction.InvitationCreated)).toMatchObject({ subjectName: rep.email });
  });

  // Phase 8.1 (18 Part G): "Confirmed a payment", of how much?
  it("says how much a confirmed, rejected or corrected payment was, read from the payment; the entry itself isn't changed", async () => {
    const owner = await signUpVerified();
    const buyerId = (await owner.agent.post("/api/v1/buyers").send({ name: "Audit Payer", phone: "08031112222", source: "referral" })).body.data.buyer.id;
    const record = async (amountMinor: number) => (await owner.agent.post("/api/v1/payments").send({ method: "cash", buyerId, amountMinor, paidAt: new Date().toISOString().slice(0, 10) })).body.data.payment.id as string;
    const [first, second] = [await record(200_000_00), await record(350_000_50)];
    expect((await owner.agent.post(`/api/v1/payments/${first}/confirm`).send({})).status).toBe(200);
    expect((await owner.agent.post(`/api/v1/payments/${second}/reject`).send({ reason: "Not in the bank" })).status).toBe(200);
    const rejection = (await owner.agent.get(`/api/v1/payments/${second}`)).body.data.events.find((event: { type: string }) => event.type === "verification_rejected").id;
    expect((await owner.agent.post(`/api/v1/payments/${second}/confirm`).send({ supersedesEventId: rejection, reason: "It came late" })).status).toBe(200);

    const events = (await owner.agent.get("/api/v1/audit-events").query({ entity: AuditEntity.Payment, limit: 100 })).body.data.events as IPublicAuditEvent[];
    const said = (action: AuditAction) => events.find((event) => event.action === action)?.payment;
    expect(said(AuditAction.PaymentConfirmed)).toEqual({ amountMinor: 200_000_00, currency: "NGN" });
    expect(said(AuditAction.PaymentRejected)).toEqual({ amountMinor: 350_000_50, currency: "NGN" });
    expect(said(AuditAction.PaymentVerificationCorrected)).toEqual({ amountMinor: 350_000_50, currency: "NGN" });
    const kept = await asOrganization(new Types.ObjectId(owner.organization.id), () => AuditEvent.find({ action: AuditAction.PaymentConfirmed }).lean());
    expect(kept).toHaveLength(1);
    expect(kept[0].details).not.toHaveProperty("amountMinor");
  });

  it("filters by type", async () => {
    const owner = await signUpVerified();
    await inviteSalesRep(owner.agent);
    const res = await owner.agent.get("/api/v1/audit-events").query({ entity: AuditEntity.Invitation });
    const events = res.body.data.events as IPublicAuditEvent[];
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((event) => event.entity === AuditEntity.Invitation)).toBe(true);
  });

  it("refuses a made-up cursor, an unknown type, and Sales reps", async () => {
    const owner = await signUpVerified();
    expect((await owner.agent.get("/api/v1/audit-events").query({ cursor: "abc" })).status).toBe(400);
    expect((await owner.agent.get("/api/v1/audit-events").query({ entity: "payments" })).status).toBe(400);
    expect((await owner.agent.get("/api/v1/audit-events").query({ limit: 101 })).status).toBe(400);
    const rep = await inviteSalesRep(owner.agent);
    expect((await rep.agent.get("/api/v1/audit-events")).status).toBe(403);
  });
});

describe("platform log", () => {
  it("create, suspend and reactivate are written to the organisation's log and the platform log", async () => {
    const admin = await signedInPlatformAdmin();
    const name = `Twin Log Homes ${Date.now()}`;
    const created = await admin.agent
      .post("/api/v1/platform-admin/organizations")
      .send({ name, country: "NG", ownerEmail: uniqueEmail("owner") });
    expect(created.status).toBe(201);
    const id = created.body.data.organization.id as string;
    await admin.agent.patch(`/api/v1/platform-admin/organizations/${id}/suspend`).send({ reason: "Unpaid invoice" });
    await admin.agent.patch(`/api/v1/platform-admin/organizations/${id}/reactivate`);

    const platform = await allPages(admin.agent, "/api/v1/platform-admin/audit-events", 100);
    const mine = platform.filter((event) => event.details?.organizationId === id);
    expect(mine.map((event) => event.action)).toEqual([
      AuditAction.OrganizationReactivated,
      AuditAction.OrganizationSuspended,
      AuditAction.OrganizationCreated,
    ]);
    for (const event of mine) {
      expect(event).toMatchObject({ scope: AuditScope.Platform, actorType: ActorType.PlatformAdmin, actorName: "Sam Support" });
      expect(event.details?.organizationName).toBe(name);
    }
    expect(mine[1].details?.reason).toBe("Unpaid invoice");

    // The organisation's own log has the same three.
    const orgEvents = await asOrganization(new Types.ObjectId(id), () => AuditEvent.find().lean());
    expect(orgEvents.map((event) => event.action)).toEqual(
      expect.arrayContaining([AuditAction.OrganizationCreated, AuditAction.OrganizationSuspended, AuditAction.OrganizationReactivated])
    );
  });

  it("support views are recorded in both logs", async () => {
    const owner = await signUpVerified();
    const support = await signedInPlatformAdmin(PlatformAdminRole.Support);
    await owner.agent.post("/api/v1/support-access/grants").send({ platformAdminId: support.id, reason: "Help with import" });

    const grants = (await support.agent.get("/api/v1/platform-admin/support/grants")).body.data.grants;
    expect(grants).toEqual([expect.objectContaining({ organizationId: owner.organization.id, organizationName: "Sunrise Estates" })]);
    expect((await support.agent.get(`/api/v1/platform-admin/support/organizations/${owner.organization.id}/team`)).status).toBe(200);

    const orgLog = (await owner.agent.get("/api/v1/audit-events").query({ entity: AuditEntity.SupportAccess })).body.data.events as IPublicAuditEvent[];
    const view = orgLog.find((event) => event.action === AuditAction.SupportAccessRequest)!;
    expect(view).toMatchObject({ actorType: ActorType.PlatformAdmin, actorName: "Sam Support" });
    const granted = orgLog.find((event) => event.action === AuditAction.SupportAccessGranted)!;
    expect(granted).toMatchObject({ actorType: ActorType.User, subjectName: "Sam Support" });

    const platform = (await support.agent.get("/api/v1/platform-admin/audit-events").query({ entity: AuditEntity.Organization })).body.data
      .events as IPublicAuditEvent[];
    expect(
      platform.some((event) => event.action === AuditAction.SupportAccessRequest && event.details?.organizationId === owner.organization.id)
    ).toBe(true);
  });

  it("is paged and validated", async () => {
    const admin = await signedInPlatformAdmin();
    const res = await admin.agent.get("/api/v1/platform-admin/audit-events").query({ limit: 1 });
    expect(res.status).toBe(200);
    expect(res.body.data.events).toHaveLength(1);
    expect(res.body.data.nextCursor).toMatch(/^\d+_[a-f0-9]{24}$/);
    expect((await admin.agent.get("/api/v1/platform-admin/audit-events").query({ cursor: "1_x" })).status).toBe(400);
    expect((await admin.agent.get("/api/v1/platform-admin/audit-events").query({ "limit[$gt]": 1 })).status).toBe(400);
  });
});

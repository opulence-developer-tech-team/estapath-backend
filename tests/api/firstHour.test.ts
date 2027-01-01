import mongoose, { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction } from "../../src/auditEvent/enum";
import { FirstHourMoment, PlatformAdminRole } from "../../src/platformAdmin/enum";
import { IFirstHour } from "../../src/platformAdmin/interface";
import { acceptInvitation, invitationTokenFor, inviteSalesRep, newAgent, signedInPlatformAdmin, signUpVerified, uniqueEmail } from "../helpers/api";
import { makeEstate } from "../helpers/imports";

// 19 §F2: how long a new company's first hour took, read from its activity log.
const MINUTE = 60_000;
const DAY = 86_400_000;
const path = (id: string) => `/api/v1/platform-admin/organizations/${id}/first-hour`;
const at = (hour: IFirstHour, moment: FirstHourMoment) => hour.moments.find((row) => row.moment === moment)!.at;

// Lines written by hand, each at a known time after the company was made.
const made = async (organizationId: string, lines: [AuditAction, number, object?][]) => {
  const { createdAt } = (await mongoose.connection.db!.collection("organizations").findOne({ _id: new Types.ObjectId(organizationId) }))!;
  const from = (createdAt as Date).getTime();
  await AuditEvent.collection.insertMany(
    lines.map(([action, minutes, details]) => ({
      scope: "organization",
      organizationId: new Types.ObjectId(organizationId),
      actorType: "user",
      entity: "estate",
      entityId: new Types.ObjectId(),
      action,
      details: details ?? { name: "A name that must not be sent" },
      createdAt: new Date(from + minutes * MINUTE),
    }))
  );
  return (minutes: number) => new Date(from + minutes * MINUTE).toISOString();
};

describe("a new company's first hour, in the platform console", () => {
  it("gives the first time of each step, and nothing else", async () => {
    const owner = await signUpVerified({ organizationName: "Timed Homes" });
    const other = await signUpVerified();
    const after = await made(owner.organization.id, [
      [AuditAction.EstateCreated, 4],
      [AuditAction.EstateCreated, 2],
      [AuditAction.UnitCreated, 7],
      [AuditAction.PaymentPlanCreated, 9],
      [AuditAction.PaymentRecorded, 55],
      [AuditAction.PaymentRecorded, 41],
    ]);
    // Another company's, earlier: never mixed in.
    await made(other.organization.id, [[AuditAction.EstateCreated, 1]]);
    const admin = await signedInPlatformAdmin();
    const res = await admin.agent.get(path(owner.organization.id));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      firstHour: {
        createdAt: after(0),
        madeByStaff: false,
        startedAt: after(0),
        moments: [
          { moment: "estate", at: after(2) },
          { moment: "plot", at: after(7) },
          { moment: "plan", at: after(9) },
          { moment: "payment", at: after(41) },
          { moment: "imported_payment", at: null },
        ],
        days: 30,
        isOver: false,
      },
    });
    expect(res.text).not.toContain("Timed Homes");
  });

  it("finds what the screens really write: an estate, a plot and a plan", async () => {
    const owner = await signUpVerified();
    await makeEstate(owner.agent);
    const admin = await signedInPlatformAdmin();
    const { firstHour } = (await admin.agent.get(path(owner.organization.id))).body.data as { firstHour: IFirstHour };
    for (const moment of [FirstHourMoment.Estate, FirstHourMoment.Plot, FirstHourMoment.Plan]) expect(at(firstHour, moment), moment).toBeTruthy();
    expect(at(firstHour, FirstHourMoment.Payment)).toBeNull();
  });

  it("counts imported payments apart, and an import without payments not at all", async () => {
    const owner = await signUpVerified();
    const after = await made(owner.organization.id, [
      [AuditAction.ImportCompleted, 10, { buyersCreated: 3, payments: 0 }],
      [AuditAction.ImportCompleted, 20, { buyersCreated: 3, payments: 8 }],
    ]);
    const admin = await signedInPlatformAdmin();
    const { firstHour } = (await admin.agent.get(path(owner.organization.id))).body.data;
    expect(at(firstHour, FirstHourMoment.Payment)).toBeNull();
    expect(at(firstHour, FirstHourMoment.ImportedPayment)).toBe(after(20));
  });

  it("looks at the first 30 days only, and says when they are over", async () => {
    const owner = await signUpVerified();
    await mongoose.connection.db!.collection("organizations").updateOne({ _id: new Types.ObjectId(owner.organization.id) }, { $set: { createdAt: new Date(Date.now() - 40 * DAY) } });
    const after = await made(owner.organization.id, [
      [AuditAction.EstateCreated, 29 * 24 * 60],
      [AuditAction.UnitCreated, 31 * 24 * 60],
    ]);
    const admin = await signedInPlatformAdmin();
    const { firstHour } = (await admin.agent.get(path(owner.organization.id))).body.data;
    expect(firstHour.isOver).toBe(true);
    expect(at(firstHour, FirstHourMoment.Estate)).toBe(after(29 * 24 * 60));
    expect(at(firstHour, FirstHourMoment.Plot)).toBeNull();
  });

  it("for a company our staff made, starts when its owner accepts the invitation", async () => {
    const admin = await signedInPlatformAdmin();
    const ownerEmail = uniqueEmail("owner");
    const created = await admin.agent.post("/api/v1/platform-admin/organizations").send({ name: "Staff Made Homes", country: "NG", ownerEmail });
    const id = created.body.data.organization.id as string;
    const before = (await admin.agent.get(path(id))).body.data.firstHour;
    expect(before).toMatchObject({ madeByStaff: true, startedAt: null });

    expect((await acceptInvitation(newAgent(), await invitationTokenFor(ownerEmail))).status).toBe(201);
    const { startedAt, createdAt } = (await admin.agent.get(path(id))).body.data.firstHour;
    expect(Date.parse(startedAt)).toBeGreaterThan(Date.parse(createdAt));
  });

  it("is for companies made since it is measured: the list says which, and the others get a clear 404", async () => {
    const before = await signUpVerified({ organizationName: "Older Homes" });
    const since = await signUpVerified({ organizationName: "Newer Homes" });
    await mongoose.connection.db!.collection("organizations").updateOne({ _id: new Types.ObjectId(before.organization.id) }, { $unset: { setup: 1 } });
    const admin = await signedInPlatformAdmin();
    const rows = (await admin.agent.get("/api/v1/platform-admin/organizations")).body.data.organizations as { id: string; hasFirstHour: boolean }[];
    expect(rows.find((row) => row.id === before.organization.id)!.hasFirstHour).toBe(false);
    expect(rows.find((row) => row.id === since.organization.id)!.hasFirstHour).toBe(true);
    const res = await admin.agent.get(path(before.organization.id));
    expect(res.status).toBe(404);
    expect(res.body.description).toBe("This company was made before Estapath measured the first hour.");
    expect((await admin.agent.get(path(String(new Types.ObjectId())))).status).toBe(404);
    expect((await admin.agent.get(path("not-an-id"))).status).toBe(400);
  });

  it("is for platform staff, support too: never for a company's own people", async () => {
    const owner = await signUpVerified();
    const rep = await inviteSalesRep(owner.agent);
    const support = await signedInPlatformAdmin(PlatformAdminRole.Support);
    expect((await support.agent.get(path(owner.organization.id))).status).toBe(200);
    for (const agent of [owner.agent, rep.agent, newAgent()]) expect((await agent.get(path(owner.organization.id))).status).toBe(401);
  });
});

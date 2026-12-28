import crypto from "crypto";
import { beforeAll, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import { Types } from "mongoose";
import { inviteSalesRep, signUpVerified } from "../helpers/api";
import { requestContext } from "../../src/utils/requestContext";
import { transactionUtil } from "../../src/utils/transaction";
import { zonedTime } from "../../src/utils/zonedTime";
import { Buyer } from "../../src/buyer/entity";
import { timelineService } from "../../src/timeline/service";
import { DeliveryStatus, DraftSource, MessageChannel, MessageDirection, MessagePurpose, TimelineActorType } from "../../src/timeline/enum";

// 28 December 2026: only OUR messages count as our contact. A message the
// buyer sent never rests their debt, never takes a visit's reminder off
// Today, and is never the last time we reached them. Nothing writes inbound
// messages before Phase 9, so they are written directly here.
const M = 1_000_000 * 100;
const ZONE = "Africa/Lagos";
const inDays = (days: number) => zonedTime.addCalendarDays(zonedTime.calendarDate(new Date(), ZONE), days);
const midday = (days: number) => new Date(zonedTime.startOfDate(inDays(days), ZONE).getTime() + 12 * 3_600_000).toISOString();

let owner: TestAgent;
let ada: TestAgent;
let adaId: string;
let orgId: string;
let estateId: string;
let phone = 5_700_000;

const inOrg = <T>(fn: () => PromiseLike<T>) => requestContext.runInOrganization(new Types.ObjectId(orgId), async () => await fn());
const ok = <T extends { status: number; body: any }>(res: T, status = 200) => {
  expect(res.status, res.body.description).toBe(status);
  return res.body.data;
};
const addBuyer = async (name: string, body: Record<string, unknown> = {}) =>
  ok(await owner.post("/api/v1/buyers").send({ name, phone: `0807${++phone}`, source: "referral", assignedUserId: adaId, ...body }), 201).buyer.id as string;
const rowOf = async (id: string) => {
  const { rows } = ok(await ada.get("/api/v1/daily-list"));
  return rows.find((row: { buyer: { id: string } }) => row.buyer.id === id);
};
const write = (buyerId: string, direction: MessageDirection, about: Record<string, unknown> = {}, occurredAt = new Date()) =>
  inOrg(() =>
    transactionUtil.run((session) =>
      timelineService.addMessage(
        {
          buyerId: new Types.ObjectId(buyerId), actorType: direction === MessageDirection.Inbound ? TimelineActorType.Buyer : TimelineActorType.User, actorUserId: new Types.ObjectId(adaId), authorUserId: new Types.ObjectId(adaId),
          occurredAt, direction, channel: MessageChannel.WhatsApp, body: "Good day", deliveryStatus: DeliveryStatus.LoggedByRep, purpose: MessagePurpose.FollowUp,
          draftSource: DraftSource.Template, edited: false, sendKey: crypto.randomUUID(), before: {}, after: {}, ...about,
        },
        session
      )
    )
  );

beforeAll(async () => {
  const account = await signUpVerified({ organizationName: "Inbound Co" });
  owner = account.agent;
  orgId = account.organization.id;
  const rep = await inviteSalesRep(owner);
  ada = rep.agent;
  adaId = rep.user.id;
  estateId = ok(await owner.post("/api/v1/estates").send({ name: "Inbound Estate", location: { area: "Lekki", city: "Lagos" } }), 201).estate.id;
});

describe("a message the buyer sent is not us reaching them", () => {
  it("doesn't rest their debt or count as a reminder; ours does", async () => {
    const id = await addBuyer("Debt Writer");
    const { unit } = ok(await owner.post("/api/v1/units").send({ estateId, label: "IN-1", type: "plot", size: { value: 500, unit: "sqm" }, priceMinor: 10 * M }), 201);
    const terms = { depositType: "fixed", depositMinor: M, instalmentCount: 3, instalmentAmountRule: "equal_split" };
    ok(await owner.post("/api/v1/sales").send({ buyerId: id, unitId: unit.id, saleDate: inDays(-10), firstDueDate: inDays(30), terms }), 201);
    expect((await rowOf(id)).reason).toBe("instalment_overdue");
    await write(id, MessageDirection.Inbound, { purpose: MessagePurpose.InstalmentOverdue });
    expect((await rowOf(id))?.reason).toBe("instalment_overdue");
    await write(id, MessageDirection.Outbound, { purpose: MessagePurpose.InstalmentOverdue });
    expect((await rowOf(id))?.reason).not.toBe("instalment_overdue");
  });

  it("doesn't take tomorrow's visit off the list; our reminder does", async () => {
    const id = await addBuyer("Visit Writer");
    const { inspection } = ok(await owner.post("/api/v1/inspections").send({ buyerId: id, estateId, type: "physical", scheduledAt: midday(1) }), 201);
    const about = { purpose: MessagePurpose.InspectionReminder, inspectionId: new Types.ObjectId(inspection.id as string) };
    await write(id, MessageDirection.Inbound, about);
    expect((await rowOf(id))?.reason).toBe("inspection_tomorrow");
    await write(id, MessageDirection.Outbound, about);
    expect(await rowOf(id)).toBeUndefined();
  });

  it("isn't the last contact left when our message turns out not to have been sent", async () => {
    const id = await addBuyer("Last Writer");
    const hour = 3_600_000;
    const ours = new Date(Date.now() - 5 * hour);
    ok(await ada.post(`/api/v1/buyers/${id}/calls`).send({ direction: "outbound", outcome: "answered", startedAt: ours.toISOString() }), 201);
    const key = crypto.randomUUID();
    const words = { key, purpose: "follow_up", channel: "whatsapp", words: "Good day, any questions?", source: "template", edited: false };
    ok(await ada.post(`/api/v1/buyers/${id}/messages/opened`).send(words), 201);
    const { eventId } = ok(await ada.post(`/api/v1/buyers/${id}/messages/answer`).send({ key, answer: "sent", followUp: { choice: "keep" } }), 201);
    await write(id, MessageDirection.Inbound, {}, new Date(Date.now() - hour));
    ok(await ada.post(`/api/v1/buyers/${id}/messages/${eventId}/not-sent`).send(), 201);
    expect((await inOrg(() => Buyer.findById(id).lean()))!.lastContactAt!.toISOString()).toBe(ours.toISOString());
  });
});

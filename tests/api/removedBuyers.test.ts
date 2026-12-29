import mongoose, { Types } from "mongoose";
import { beforeAll, describe, expect, it } from "vitest";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction } from "../../src/auditEvent/enum";
import { LOCKED_OPEN_MS } from "../../src/buyerRemoval/constants";
import { buyerRemovalJobs } from "../../src/buyerRemoval/jobs";
import { IdempotencyRecord } from "../../src/idempotency/entity";
import { fullBuyer, IFullBuyer, IRemovalWorld, ok, removalWorld, removeBuyer } from "../helpers/fullBuyer";

type Json = Record<string, any>;
const LIST = "/api/v1/buyer-removals";
const REASON = "The bank asked who paid";

// Settings, "Removed buyers", and the locked record of one who paid (18 §E1, §E3).
let world: IRemovalWorld;
let paid: IFullBuyer;
let enquired: IFullBuyer;
let hidden: IFullBuyer;
let removals: Json[];
const removalOfBuyer = (buyer: IFullBuyer) => removals.find((row) => row.buyerId === buyer.id)!;
const open = (agent = world.owner, id = removalOfBuyer(paid).id, body: Json = { reason: REASON }) => agent.post(`${LIST}/${id}/open`).send(body);
const personal = (buyer: IFullBuyer) => [...buyer.name.split(" "), buyer.phone.slice(1), ...Object.values(buyer.words)];
const openings = () => world.inOrg(() => AuditEvent.countDocuments({ action: AuditAction.BuyerRecordOpened }));

beforeAll(async () => {
  world = await removalWorld();
  paid = await fullBuyer(world, true);
  enquired = await fullBuyer(world, false);
  hidden = await fullBuyer(world, false);
  ok(await removeBuyer(world, paid.id), 201);
  ok(await removeBuyer(world, enquired.id), 201);
  ok(await world.owner.delete(`/api/v1/buyers/${hidden.id}`));
  await buyerRemovalJobs.drain();
  removals = ok(await world.owner.get(LIST)).removals;
}, 120_000);

describe("the list of removed buyers", () => {
  it("says when, by whom, which plot and until when a record is locked, and never a name", async () => {
    expect(removals).toHaveLength(2);
    expect(removals[0].buyerId).toBe(enquired.id);
    expect(removalOfBuyer(paid)).toMatchObject({ requestedBy: expect.any(String), plots: [expect.any(String)], lockedUntil: expect.any(String) });
    expect(removalOfBuyer(enquired)).toMatchObject({ plots: [] });
    expect(removalOfBuyer(enquired).lockedUntil).toBeUndefined();
    for (const buyer of [paid, enquired]) expect(personal(buyer).filter((word) => JSON.stringify(removals).includes(word))).toEqual([]);
  });

  it("pages, newest first, and shows one buyer when asked for one", async () => {
    const first = ok(await world.owner.get(LIST).query({ limit: 1 }));
    const second = ok(await world.owner.get(LIST).query({ limit: 1, cursor: first.nextCursor }));
    expect([...first.removals, ...second.removals]).toEqual(removals);
    expect(second.nextCursor).toBeNull();
    expect(ok(await world.owner.get(LIST).query({ buyerId: paid.id })).removals).toEqual([removalOfBuyer(paid)]);
  });

  it("lists buyers who are only hidden, whose details can still be removed", async () => {
    const seen = ok(await world.owner.get(`${LIST}/hidden`));
    expect(seen).toEqual({ buyers: [{ id: hidden.id, name: hidden.name, hiddenAt: expect.any(String) }], nextCursor: null });
    // Reads the hidden ones by their own index, not every buyer.
    const plan = await mongoose.connection.db!.collection("buyers").find({ organizationId: new Types.ObjectId(world.orgId), isDeleted: true, removedAt: { $exists: false } }).sort({ deletedAt: -1, _id: -1 }).explain("executionStats");
    expect(plan.executionStats.totalDocsExamined).toBe(1);
    ok(await removeBuyer(world, hidden.id), 201);
    expect(ok(await world.owner.get(`${LIST}/hidden`)).buyers).toEqual([]);
    expect(ok(await world.owner.get(LIST)).removals).toHaveLength(3);
  });

  it("tells a phone which of its buyers are gone, and nothing about another company's", async () => {
    const ids = [paid.id, String(new Types.ObjectId()), enquired.id].join(",");
    expect(ok(await world.rep.get(`${LIST}/gone`).query({ ids })).buyerIds.sort()).toEqual([paid.id, enquired.id].sort());
    expect(ok(await world.outsider.get(`${LIST}/gone`).query({ ids })).buyerIds).toEqual([]);
    expect((await world.rep.get(`${LIST}/gone`).query({ ids: "x" })).status).toBe(400);
  });
});

describe("the locked record", () => {
  it("needs a reason; then shows only what is kept, and the activity log says who and why", async () => {
    const before = await openings();
    for (const body of [{}, { reason: "" }, { reason: "abc" }]) expect((await open(world.owner, undefined, body)).status).toBe(400);
    expect(await openings()).toBe(before);

    const res = await open();
    const { record } = ok(res, 200);
    expect(res.headers["cache-control"]).toContain("no-store");
    expect(record).toEqual({ name: paid.name, phoneE164: `+234${paid.phone.slice(1)}`, senderNames: expect.any(Array), photoIds: expect.any(Array), keptUntil: removalOfBuyer(paid).lockedUntil, openUntil: expect.any(String) });
    expect(record.senderNames.length).toBeGreaterThan(0);
    expect(record.photoIds).toContain(paid.photos[0]);

    const [event] = ok(await world.owner.get("/api/v1/audit-events").query({ limit: 1 })).events;
    expect(event).toMatchObject({ action: "buyer.record_opened", entityId: paid.id, details: { reason: REASON } });
    expect(await openings()).toBe(before + 1);
  });

  it("its answer is never kept for a save sent twice", async () => {
    ok(await open());
    const kept = await world.inOrg(() => IdempotencyRecord.find({}).lean());
    expect(JSON.stringify(kept)).not.toContain(paid.name.split(" ")[0]);
    expect(kept.filter((row) => row.route.endsWith("/open"))).toEqual([]);
  });

  it("a photo opens only for the person who opened the record, for 15 minutes", async () => {
    const { photoIds } = ok(await open()).record;
    const photo = (agent = world.owner, fileId = photoIds[0], id = removalOfBuyer(paid).id) => agent.get(`${LIST}/${id}/photos/${fileId}`);
    const seen = await photo();
    expect(seen.status).toBe(200);
    expect(seen.headers["content-type"]).toBe("image/png");
    expect(seen.headers["cache-control"]).toContain("no-store");
    // The usual way stays shut.
    expect((await world.owner.get(`/api/v1/files/receipts/${photoIds[0]}`)).status).toBe(410);
    expect((await photo(world.owner, String(new Types.ObjectId()))).status).toBe(404);

    // As if every opening was a little more than 15 minutes ago.
    await mongoose.connection.db!.collection("auditevents").updateMany({ action: AuditAction.BuyerRecordOpened }, { $set: { createdAt: new Date(Date.now() - LOCKED_OPEN_MS - 1000) } });
    const late = await photo();
    expect(late.status).toBe(403);
    expect(late.body.description).toMatch(/say why/);
  });

  it("none for a buyer who never paid", async () => {
    const res = await open(world.owner, removalOfBuyer(enquired).id);
    expect([res.status, res.body.description]).toEqual([404, "There is no locked record for this buyer."]);
  });

  it("a rep and another company get nothing, and no opening is written", async () => {
    const before = await openings();
    const { id } = removalOfBuyer(paid);
    for (const path of [LIST, `${LIST}/hidden`, `${LIST}/${id}/photos/${paid.photos[0]}`]) expect((await world.rep.get(path)).status, path).toBe(403);
    expect((await open(world.rep)).status).toBe(403);
    expect((await open(world.outsider)).status).toBe(404);
    expect((await world.outsider.get(`${LIST}/${id}/photos/${paid.photos[0]}`)).status).toBe(404);
    expect(ok(await world.outsider.get(LIST)).removals).toEqual([]);
    expect(ok(await world.outsider.get(`${LIST}/hidden`)).buyers).toEqual([]);
    expect(await openings()).toBe(before);
  });
});

it("cancelling a removed buyer's only sale asks nothing about where they go", async () => {
  ok(await world.owner.post(`/api/v1/sales/${paid.saleId}/cancel`).send({ reason: "The bank took the money back" }));
  expect(ok(await world.owner.get(`/api/v1/sales/${paid.saleId}`)).sale.isActive).toBe(false);
});

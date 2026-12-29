import fs from "fs/promises";
import path from "path";
import mongoose, { Types } from "mongoose";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction } from "../../src/auditEvent/enum";
import { BuyerRemoval } from "../../src/buyerRemoval/entity";
import { IdentityRecordPart, RemovalStep } from "../../src/buyerRemoval/enum";
import { IDENTITY_RECORD_KEEPS } from "../../src/buyerRemoval/constants";
import { buyerRemovalJobs } from "../../src/buyerRemoval/jobs";
import { removalList } from "../../src/buyerRemoval/list";
import { buyerRemovalService } from "../../src/buyerRemoval/service";
import { removalSteps } from "../../src/buyerRemoval/steps";
import config from "../../src/config";
import { marketConfig } from "../../src/config/market";
import { StorageUnavailableError } from "../../src/storage/error";
import { StoredFile } from "../../src/storedFile/entity";
import { fileRetention } from "../../src/storedFile/retention";
import { storageUtil } from "../../src/utils/storage";
import { requestContext } from "../../src/utils/requestContext";
import { fullBuyer, IFullBuyer, IRemovalWorld, ok, removalWorld, removeBuyer } from "../helpers/fullBuyer";
import { isImage, leftovers, storedKeys, textOf } from "../helpers/leftovers";
import { makeZip } from "../helpers/zip";

const DAY_MS = 86_400_000;
const later = (ms: number) => () => new Date(Date.now() + ms);
const LOOKED_TWICE = later(config.buyerRemoval.leaseMs + 1000);

let world: IRemovalWorld;
beforeAll(async () => {
  world = await removalWorld();
});
afterEach(() => vi.restoreAllMocks());

const removalOf = (buyer: { id: string }, inWorld = world) => inWorld.inOrg(() => BuyerRemoval.findOne({ buyerId: buyer.id }).lean());
// The whole of it: every step, the second look, and the day the shared files go.
const finish = async () => {
  await buyerRemovalJobs.drain();
  await buyerRemovalJobs.drain(LOOKED_TWICE);
  await requestContext.runAsPlatform(() => fileRetention.sweep(later(31 * DAY_MS)()));
  await buyerRemovalJobs.drain(later(32 * DAY_MS));
};
// The only places allowed to say something (18 §E6): the locked record, and
// the money record's own references, which hold the name the company gave a file.
const ALLOWED = ["buyerremovals.locked.", "sales.importRef", "payments.importRef"];
const unlocked = (hits: { place: string; word: string }[]) => hits.filter(({ place }) => !ALLOWED.some((start) => place.startsWith(start)));
const imagesOf = async (orgId: string) => {
  const keys: string[] = [];
  for (const key of await storedKeys(orgId)) if (isImage((await storageUtil.get(key))!)) keys.push(key);
  return keys;
};

describe("everything goes (18 §E6)", () => {
  let paid: IFullBuyer;
  let enquired: IFullBuyer;

  beforeAll(async () => {
    paid = await fullBuyer(world, true);
    enquired = await fullBuyer(world, false);
  }, 120_000);

  it("before: every made-up word is somewhere in the database or in a file, so the search below means something", async () => {
    for (const buyer of [paid, enquired]) {
      const seen = new Set((await leftovers(world.orgId, buyer)).map(({ word }) => word));
      // The note sent to the AI isn't kept, only its answer.
      const missing = Object.entries(buyer.words).filter(([place, word]) => place !== "aiOutcomeNote" && !seen.has(word)).map(([place]) => place);
      expect(missing).toEqual([]);
      expect(seen).toContain("the phone number");
    }
  });

  it("after the worker: nothing in any collection, and no file except the spreadsheet shared with another buyer", async () => {
    ok(await removeBuyer(world, paid.id), 201);
    ok(await removeBuyer(world, enquired.id), 201);
    await buyerRemovalJobs.drain();
    await buyerRemovalJobs.drain(LOOKED_TWICE);

    expect(await leftovers(world.orgId, enquired)).toEqual([]);
    expect((await removalOf(enquired))!.finishedAt).toBeInstanceOf(Date);

    const hits = unlocked(await leftovers(world.orgId, paid));
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.filter(({ place }) => !/^file .*\/spreadsheet/.test(place))).toEqual([]);
    const removal = (await removalOf(paid))!;
    expect(removal.finishedAt).toBeUndefined();
    expect(Math.round((removal.sharedUntil!.getTime() - Date.now()) / DAY_MS)).toBe(config.import.undoDays);
  });

  it("on the day the spreadsheet is erased, the removal is finished and only the locked record is left", async () => {
    await requestContext.runAsPlatform(() => fileRetention.sweep(later(31 * DAY_MS)()));
    await buyerRemovalJobs.drain(later(32 * DAY_MS));
    expect(unlocked(await leftovers(world.orgId, paid))).toEqual([]);
    const removal = (await removalOf(paid))!;
    expect(removal.finishedAt).toBeInstanceOf(Date);
    expect(removal.dueAt).toBeUndefined();
    expect(Object.keys(removal.locked!).sort()).toEqual([IdentityRecordPart.Name, "phoneE164", "receiptFileIds", "senderNames"]);
    expect(IDENTITY_RECORD_KEEPS).toHaveLength(4);
    expect(removal.locked).toMatchObject({ name: paid.name, phoneE164: `+234${paid.phone.slice(1)}` });
    expect(removal.locked!.senderNames!.join()).toContain(paid.words.senderName);

    // The one photo left is the locked one; opening it as usual is refused.
    const photo = await world.inOrg(() => StoredFile.findById(paid.photos[0]).lean());
    expect(await imagesOf(world.orgId)).toEqual([photo!.storageKey]);
    expect(photo!.originalName).toBeUndefined();
    expect((await world.owner.get(`/api/v1/files/receipts/${paid.photos[0]}`)).status).toBe(410);
  });

  it("when its years are up the locked record erases itself, and the activity log says so without a name", async () => {
    const { eraseAt } = (await removalOf(paid))!;
    await buyerRemovalJobs.eraseLocked(new Date(eraseAt!.getTime() - 1000));
    expect((await removalOf(paid))!.locked).toBeDefined();
    expect(await buyerRemovalJobs.eraseLocked(new Date(eraseAt!.getTime() + 1000))).toBe(1);
    expect(await removalOf(paid)).toMatchObject({ erasedAt: expect.any(Date) });
    expect(unlocked(await leftovers(world.orgId, paid))).toEqual([]);
    expect(await imagesOf(world.orgId)).toEqual([]);
    const events = await world.inOrg(() => AuditEvent.find({ action: AuditAction.BuyerRecordErased }).lean());
    expect(events.map((event) => [String(event.entityId), event.details, event.actorType])).toEqual([[paid.id, undefined, "system"]]);
    expect(await buyerRemovalJobs.eraseLocked(new Date(eraseAt!.getTime() + 1000))).toBe(0);
  });

  // The proof that the search finds what was forgotten.
  it("the search fails when one file, or one field, is left behind on purpose", async () => {
    const word = paid.words.note;
    const ExcelJS = (await import("exceljs")).default;
    const book = new ExcelJS.Workbook();
    book.addWorksheet("One").addRow(["x", word]);
    const { default: PDFDocument } = await import("pdfkit");
    const pdf = await new Promise<Buffer>((resolve) => {
      const parts: Buffer[] = [];
      const paper = new PDFDocument();
      paper.on("data", (part: Buffer) => parts.push(part)).on("end", () => resolve(Buffer.concat(parts)));
      paper.text(word);
      paper.end();
    });
    const files = [Buffer.from(`a ${word}`), Buffer.from(await book.xlsx.writeBuffer()), makeZip([{ name: "_chat.txt", data: Buffer.from(`Me: ${word}`) }]), pdf];
    // Not one of the last three has the word among its bytes.
    expect(files.map((bytes) => bytes.includes(word))).toEqual([true, false, false, false]);
    for (const bytes of files) {
      expect((await textOf(bytes)).toLowerCase()).toContain(word);
      const key = `org/${world.orgId}/receipt/${crypto.randomUUID()}`;
      await storageUtil.put(key, bytes);
      expect(unlocked(await leftovers(world.orgId, paid))).toEqual([{ place: `file ${key}`, word }]);
      await storageUtil.remove(key);
    }
    const left = mongoose.connection.db!.collection("campaigns");
    const { insertedId } = await left.insertOne({ organizationId: new Types.ObjectId(world.orgId), deep: { list: [{ said: `Rang 0${paid.phone.slice(1, 4)}-${paid.phone.slice(4)}` }] } });
    expect(unlocked(await leftovers(world.orgId, paid))).toEqual([{ place: "campaigns.deep.list.said", word: "the phone number" }]);
    await left.deleteOne({ _id: insertedId });
    expect(unlocked(await leftovers(world.orgId, paid))).toEqual([]);
  });
});

describe("a removal finishes whatever happens on the way", () => {
  const simple = async () => ok(await world.owner.post("/api/v1/buyers").send({ name: `Lone Zebulon${crypto.randomUUID().slice(0, 4).replace(/\d/g, "k")}`, phone: `0705${String(Math.floor(1_000_000 + Math.random() * 8_999_999))}`, source: "referral", assignedUserId: world.repId })).buyer as { id: string; name: string };

  it("the worker is stopped after each step in turn, and another finishes it", async () => {
    for (const step of Object.keys(removalSteps) as (keyof typeof removalSteps)[]) {
      const buyer = await fullBuyer(world, false);
      ok(await removeBuyer(world, buyer.id), 201);
      const real = removalSteps[step];
      const stopped = vi.spyOn(removalSteps, step).mockImplementationOnce(async (removal, organization) => {
        await real(removal, organization);
        throw new Error("The worker was stopped.");
      });
      await buyerRemovalJobs.drain();
      expect(stopped).toHaveBeenCalledTimes(1);
      expect(await removalOf(buyer)).toMatchObject({ step, dueAt: expect.any(Date) });
      stopped.mockRestore();
      // A minute on for the next try, then five for the second look.
      await buyerRemovalJobs.drain(later(61_000));
      await buyerRemovalJobs.drain(later(61_000 + config.buyerRemoval.leaseMs + 1000));
      expect((await removalOf(buyer))!.finishedAt, step).toBeInstanceOf(Date);
      expect(await leftovers(world.orgId, buyer), step).toEqual([]);
    }
  }, 120_000);

  it("a worker that died is taken over after five minutes, not before", async () => {
    const buyer = await simple();
    ok(await removeBuyer(world, buyer.id), 201);
    await world.inOrg(() => BuyerRemoval.updateOne({ buyerId: buyer.id }, { $set: { step: RemovalStep.Timeline, dueAt: LOOKED_TWICE() } }));
    await buyerRemovalJobs.drain();
    expect((await removalOf(buyer))!.step).toBe(RemovalStep.Timeline);
    await buyerRemovalJobs.drain(later(config.buyerRemoval.leaseMs + 2000));
    await buyerRemovalJobs.drain(later(2 * config.buyerRemoval.leaseMs + 9000));
    expect((await removalOf(buyer))!.finishedAt).toBeInstanceOf(Date);
  });

  it("two workers at once: each removal is done by one of them", async () => {
    const buyer = await simple();
    ok(await removeBuyer(world, buyer.id), 201);
    const records = vi.spyOn(removalSteps, RemovalStep.Records);
    await Promise.all([buyerRemovalJobs.drain(), buyerRemovalJobs.drain(), buyerRemovalJobs.drain()]);
    expect(records.mock.calls.filter(([removal]) => String(removal.buyerId) === buyer.id)).toHaveLength(1);
  });

  it("a save that ended just after the removal is found by the second look", async () => {
    const buyer = await simple();
    ok(await removeBuyer(world, buyer.id), 201);
    await buyerRemovalJobs.drain();
    const db = mongoose.connection.db!;
    const base = { organizationId: new Types.ObjectId(world.orgId), buyerId: new Types.ObjectId(buyer.id) };
    await db.collection("timelineevents").insertOne({ ...base, kind: "internal_note", body: "Late words", occurredAt: new Date(), actorType: "user", authorUserId: new Types.ObjectId(), createdAt: new Date() });
    await db.collection("inspections").insertOne({ ...base, estateId: new Types.ObjectId(world.estateId), type: "physical", status: "cancelled", cancelReason: "Late reason", scheduledAt: new Date(), isDeleted: false });
    await buyerRemovalJobs.drain(LOOKED_TWICE);
    expect(await db.collection("timelineevents").countDocuments({ body: "Late words" })).toBe(0);
    expect(await db.collection("inspections").findOne(base)).toMatchObject({ cancelReason: "[removed]", buyerRemovedAt: expect.any(Date) });
  });
});

describe("the list outside the database (18 §E2, step 5)", () => {
  const listed = async (buyerId: string) => {
    for await (const removal of removalList.read()) if (removal.buyerId === buyerId) return removal;
  };

  it("holds ids and dates only, apart from the files it protects", async () => {
    const buyer = await fullBuyer(world, false);
    ok(await removeBuyer(world, buyer.id), 201);
    await buyerRemovalJobs.drain();
    const entry = await listed(buyer.id);
    expect(entry).toEqual({ organizationId: world.orgId, buyerId: buyer.id, requestedBy: expect.stringMatching(/^[a-f0-9]{24}$/), requestedAt: expect.any(String) });
    expect(path.resolve(config.buyerRemoval.list.localDir)).not.toBe(path.resolve(config.storage.localDir));
    expect((await removalOf(buyer))!.listedAt).toBeInstanceOf(Date);
  });

  it("storage is down: the buyer is hidden at once, the words still go, and nothing is called finished until the list and the files are done", async () => {
    const buyer = await fullBuyer(world, false);
    const down = () => Promise.reject(new StorageUnavailableError());
    const list = vi.spyOn(removalList.store, "put").mockImplementation(down);
    const store = vi.spyOn(storageUtil, "remove").mockImplementation(down);
    ok(await removeBuyer(world, buyer.id), 201);
    expect((await world.owner.get(`/api/v1/buyers/${buyer.id}`)).status).toBe(404);

    await buyerRemovalJobs.drain();
    // Only the chat's own file is left.
    expect(new Set((await leftovers(world.orgId, buyer)).map(({ place }) => /^file .*\/chat/.test(place)))).toEqual(new Set([true]));
    expect(await removalOf(buyer)).toMatchObject({ step: RemovalStep.Files, dueAt: expect.any(Date) });
    expect((await removalOf(buyer))!.listedAt).toBeUndefined();

    // The files' store is back, the list's isn't.
    store.mockRestore();
    await buyerRemovalJobs.drain(later(61_000));
    await buyerRemovalJobs.drain(later(61_000 + config.buyerRemoval.leaseMs + 1000));
    expect(await leftovers(world.orgId, buyer)).toEqual([]);
    expect((await removalOf(buyer))!.finishedAt).toBeUndefined();
    list.mockRestore();
    await buyerRemovalJobs.drain(later(10 * config.buyerRemoval.leaseMs));
    expect(await removalOf(buyer)).toMatchObject({ finishedAt: expect.any(Date), listedAt: expect.any(Date) });
  });

  it("a restored old copy: everybody on the list is removed again, and the list can be applied twice", async () => {
    const buyer = await fullBuyer(world, true);
    const db = mongoose.connection.db!;
    // The backup: every document as it was, and the files.
    const backup = new Map<string, Record<string, unknown>[]>();
    for (const { name } of await db.listCollections().toArray()) backup.set(name, await db.collection(name).find().toArray());
    const files = path.join(config.storage.localDir, "org", world.orgId);
    await fs.cp(files, `${files}-backup`, { recursive: true });

    ok(await removeBuyer(world, buyer.id), 201);
    await finish();
    expect(unlocked(await leftovers(world.orgId, buyer))).toEqual([]);

    for (const { name } of await db.listCollections().toArray()) {
      await db.collection(name).deleteMany({});
      if (backup.get(name)?.length) await db.collection(name).insertMany(backup.get(name)!);
    }
    await fs.cp(`${files}-backup`, files, { recursive: true });
    await fs.rm(`${files}-backup`, { recursive: true });
    expect((await leftovers(world.orgId, buyer)).length).toBeGreaterThan(20);

    const result = await buyerRemovalService.applyList();
    expect(result).toMatchObject({ removed: expect.any(Number), failed: 0 });
    expect(result.removed).toBeGreaterThan(0);
    await finish();
    expect(unlocked(await leftovers(world.orgId, buyer))).toEqual([]);
    expect((await removalOf(buyer))!.locked).toMatchObject({ name: buyer.name });
    expect((await buyerRemovalService.applyList()).removed).toBe(0);
  }, 120_000);
});

describe("0 years to keep (correction 1)", () => {
  it("a buyer who paid leaves nothing at all, photos too", async () => {
    vi.spyOn(marketConfig, "identityRecordYears").mockReturnValue(0);
    const mine = await removalWorld();
    const buyer = await fullBuyer(mine, true);
    ok(await removeBuyer(mine, buyer.id), 201);
    await finish();
    expect(unlocked(await leftovers(mine.orgId, buyer))).toEqual([]);
    expect(await imagesOf(mine.orgId)).toEqual([]);
    expect(await removalOf(buyer, mine)).toMatchObject({ finishedAt: expect.any(Date), hadMoneyConfirmed: true });
  }, 60_000);
});

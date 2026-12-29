import crypto from "crypto";
import { Types } from "mongoose";
import TestAgent from "supertest/lib/agent";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { signUpVerified } from "../helpers/api";
import { asOrganization } from "../helpers/context";
import { importSheet, makeEstate, readBatch, toTrialRun, uploadSheet } from "../helpers/imports";
import { ImportBatch } from "../../src/importBatch/entity";
import { ImportBatchStatus } from "../../src/importBatch/enum";
import { ImportRow } from "../../src/importRow/entity";
import { StoredFile } from "../../src/storedFile/entity";
import { fileRetention } from "../../src/storedFile/retention";
import { storedFileService } from "../../src/storedFile/service";
import { StoredFilePurpose, ScanStatus } from "../../src/storedFile/enum";
import { storageUtil } from "../../src/utils/storage";

// What is kept for a time only (18 §E8). Before 29 December 2026 an import's
// files and the names in its trial run were kept for ever, and so was a
// receipt photo nobody used.
const DAY_MS = 24 * 60 * 60 * 1000;
const after = (days: number, from: Date | string = new Date()) => new Date(new Date(from).getTime() + days * DAY_MS);
const sheet = (name: string, phone: string, unit: string) =>
  `Buyer,Phone,Plot,Price,Plan,Sale date,Payment date,Amount,Reference\n${name},${phone},${unit},5000000,Outright,2026-08-01,2026-08-01,5000000,RCT-${unit}\n`;
const png = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), crypto.randomBytes(64)]);

let owner: TestAgent;
let orgId: string;
let estateId: string;
const inOrg = <T>(fn: () => PromiseLike<T>) => asOrganization(new Types.ObjectId(orgId), async () => await fn());
const batchOf = (id: string) => inOrg(() => ImportBatch.findById(id).lean());
const bytesOf = async (fileId: Types.ObjectId) => {
  const file = (await inOrg(() => StoredFile.findById(fileId).lean()))!;
  return storageUtil.get(file.storageKey);
};

beforeAll(async () => {
  const account = await signUpVerified();
  owner = account.agent;
  orgId = account.organization.id;
  estateId = await makeEstate(owner);
});

describe("an import's files and names", () => {
  it("the files go 30 days after it ends, the names at 90, and the totals stay", async () => {
    const done = await importSheet(owner, estateId, sheet("Amaka Retained", "08035550901", "R1"));
    const { files, importedAt } = (await batchOf(done.id))!;
    await fileRetention.sweep(after(29, importedAt));
    expect(await bytesOf(files[0].fileId)).not.toBeNull();

    await fileRetention.sweep(after(31, importedAt));
    expect(await bytesOf(files[0].fileId)).toBeNull();
    expect((await batchOf(done.id))!.dryRun!.buyers[0].name).toBe("Amaka Retained");

    await fileRetention.sweep(after(91, importedAt));
    const kept = (await batchOf(done.id))!;
    expect(JSON.stringify(kept)).not.toMatch(/Amaka|8035550901/);
    expect(kept.dryRun!.totals).toMatchObject({ buyers: 1 });
    expect(await inOrg(() => ImportRow.countDocuments({ batchId: kept._id }))).toBe(0);
    // The screen still opens, with its totals.
    expect(await readBatch(owner, done.id)).toMatchObject({ status: "done", dryRun: { buyers: [] } });
  });

  it("one that was never finished goes too, counted from when it was last touched", async () => {
    const id = await uploadSheet(owner, estateId, sheet("Bisi Abandoned", "08035550902", "R2"));
    const checked = await toTrialRun(owner, id);
    expect(checked.dryRun.buyers[0].name).toBe("Bisi Abandoned");
    await inOrg(() => ImportBatch.updateOne({ _id: id }, { $set: { status: ImportBatchStatus.Failed } }));
    const { files } = (await batchOf(id))!;
    await fileRetention.sweep(after(91));
    expect(await bytesOf(files[0].fileId)).toBeNull();
    const kept = (await batchOf(id))!;
    expect(JSON.stringify(kept)).not.toMatch(/Bisi/);
    // Its rows are gone, so it can't be tried again: the file can be brought in anew.
    expect(kept.status).toBe(ImportBatchStatus.Abandoned);
  });

  it("giving one up erases its file at once, as the screen says, and the names in its trial run", async () => {
    const id = await uploadSheet(owner, estateId, sheet("Emeka Given Up", "08035550905", "R5"));
    await toTrialRun(owner, id);
    const { files } = (await batchOf(id))!;
    expect((await owner.post(`/api/v1/imports/${id}/abandon`)).status).toBe(200);
    expect(await bytesOf(files[0].fileId)).toBeNull();
    expect(JSON.stringify(await batchOf(id))).not.toMatch(/Emeka/);
  });

  it("one given up while the store was down is finished by the clean-up", async () => {
    const id = await uploadSheet(owner, estateId, sheet("Femi Given Up", "08035550906", "R6"));
    const { files } = (await batchOf(id))!;
    vi.spyOn(storageUtil, "remove").mockRejectedValueOnce(new Error("storage down"));
    expect((await owner.post(`/api/v1/imports/${id}/abandon`)).status).toBe(200);
    expect(await bytesOf(files[0].fileId)).not.toBeNull();
    await fileRetention.sweep();
    expect(await bytesOf(files[0].fileId)).toBeNull();
  });

  it("one still being worked on keeps everything", async () => {
    const id = await uploadSheet(owner, estateId, sheet("Chidi Working", "08035550903", "R3"));
    await toTrialRun(owner, id);
    const { files } = (await batchOf(id))!;
    await fileRetention.sweep(after(200));
    expect(await bytesOf(files[0].fileId)).not.toBeNull();
    expect((await batchOf(id))!.dryRun!.buyers[0].name).toBe("Chidi Working");
  });

  it("is tried again when the store is down", async () => {
    const done = await importSheet(owner, estateId, sheet("Dayo Later", "08035550904", "R4"));
    const { files, importedAt } = (await batchOf(done.id))!;
    vi.spyOn(storageUtil, "remove").mockRejectedValueOnce(new Error("storage down"));
    expect((await fileRetention.sweep(after(31, importedAt))).failed).toBe(1);
    expect((await batchOf(done.id))!.filesPurgedAt).toBeUndefined();
    await fileRetention.sweep(after(31, importedAt));
    expect(await bytesOf(files[0].fileId)).toBeNull();
  });
});

describe("a receipt photo", () => {
  const upload = async () => (await owner.post("/api/v1/files/receipts").set("Content-Type", "image/png").send(png())).body.data.file.id as string;
  const record = (receiptFileId: string) =>
    owner.post("/api/v1/payments").send({ amountMinor: 1_000_00, paidAt: "2026-12-01", method: "bank_transfer", receiptFileId });

  it("goes after 30 days when no payment was recorded with it, and stays when one was", async () => {
    const [used, unused] = [await upload(), await upload()];
    const paid = await record(used);
    expect(paid.status, paid.body.description).toBe(201);
    await fileRetention.sweep(after(29));
    expect(await bytesOf(new Types.ObjectId(unused))).not.toBeNull();
    await fileRetention.sweep(after(31));
    expect(await bytesOf(new Types.ObjectId(unused))).toBeNull();
    expect(await bytesOf(new Types.ObjectId(used))).not.toBeNull();
    const late = await record(unused);
    expect(late.status).toBe(410);
    expect(late.body.description).toContain("Add it again.");
  });

  it("a company's logo is never erased, even when asked", async () => {
    const storageKey = `org/${orgId}/company_logo/${crypto.randomUUID()}`;
    await storageUtil.put(storageKey, png());
    const logo = await inOrg(() =>
      StoredFile.create({ purpose: StoredFilePurpose.CompanyLogo, storageKey, mimeType: "image/png", sizeBytes: 72, sha256: "a".repeat(64), uploadedBy: new Types.ObjectId(), scanStatus: ScanStatus.Clean })
    );
    await fileRetention.sweep(after(4000));
    expect(await bytesOf(logo._id)).not.toBeNull();
    await expect(inOrg(() => storedFileService.purge(logo._id))).rejects.toThrow("A company's logo is never erased.");
  });
});

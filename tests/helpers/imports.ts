import crypto from "crypto";
import TestAgent from "supertest/lib/agent";
import { expect } from "vitest";
import { importJobs } from "../../src/importBatch/jobs";

// An estate with one plan and one plot, and a spreadsheet taken all the way through.
export const makeEstate = async (owner: TestAgent) => {
  const estate = await owner.post("/api/v1/estates").send({ name: `QA Gardens ${crypto.randomBytes(3).toString("hex")}` });
  expect(estate.status, estate.body.description).toBe(201);
  const estateId = estate.body.data.estate.id as string;
  const plan = await owner.post("/api/v1/payment-plans").send({ estateId, name: "Outright", instalmentAmountRule: "equal_split", depositType: "percent", depositBasisPoints: 10_000, instalmentCount: 0 });
  expect(plan.status, plan.body.description).toBe(201);
  // New plots copy their type and size from one the estate already has.
  const unit = await owner.post("/api/v1/units").send({ estateId, label: "A1", type: "plot", size: { value: 500, unit: "sqm" }, priceMinor: 5_000_000_00 });
  expect(unit.status, unit.body.description).toBe(201);
  return estateId;
};

export const uploadSheet = async (owner: TestAgent, estateId: string, csv: string, name = "buyers.csv") => {
  const res = await owner.post("/api/v1/imports").query({ estateId, kind: "sheet", name }).set("Content-Type", "application/octet-stream").send(Buffer.from(csv));
  expect(res.status, res.body.description).toBe(201);
  await importJobs.drain();
  return res.body.data.batch.id as string;
};

export const readBatch = async (owner: TestAgent, id: string) => (await owner.get(`/api/v1/imports/${id}`)).body.data.batch;

export const toTrialRun = async (owner: TestAgent, id: string) => {
  const batch = await readBatch(owner, id);
  const mapped = await owner.put(`/api/v1/imports/${id}/mapping`).send({
    dateOrder: batch.dateOrder,
    blocks: batch.mapping.blocks.map((block: any) => ({ block: block.block, columns: block.columns.map(({ column, field }: any) => ({ column, field })) })),
  });
  expect(mapped.status, mapped.body.description).toBe(202);
  await importJobs.drain();
  expect((await owner.post(`/api/v1/imports/${id}/rows/bulk`).send({ action: "verify_all" })).status).toBe(200);
  const run = await owner.post(`/api/v1/imports/${id}/dry-run`);
  const { rows } = (await owner.get(`/api/v1/imports/${id}/rows`)).body.data;
  expect(run.status, `${run.body.description} ${JSON.stringify(rows.flatMap((row: any) => row.issues))}`).toBe(202);
  await importJobs.drain();
  return readBatch(owner, id);
};

export const importSheet = async (owner: TestAgent, estateId: string, csv: string, name?: string) => {
  const id = await uploadSheet(owner, estateId, csv, name);
  const checked = await toTrialRun(owner, id);
  expect(checked.dryRun.ok, JSON.stringify(checked.dryRun.errors)).toBe(true);
  expect((await owner.post(`/api/v1/imports/${id}/confirm`).send({ revision: checked.revision })).status).toBe(202);
  await importJobs.drain();
  const done = await readBatch(owner, id);
  expect(done.status, done.notice).toBe("done");
  return done;
};

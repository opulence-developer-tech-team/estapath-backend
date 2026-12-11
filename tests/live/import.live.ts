import fs from "fs";
import path from "path";
import { describe, expect, it, vi } from "vitest";
import config from "../../src/config";
import { importJobs } from "../../src/importBatch/jobs";
import { signUpVerified } from "../helpers/api";

// npm run test:live, with ANTHROPIC_API_KEY set: the three 09 §11 samples
// through the whole import with the real models (D4: Sonnet maps the
// columns, Haiku reads unclear cells, Opus reads the ledger photo). Every
// step goes through the 5a pipeline: delimited untrusted data, the schema,
// the value checks and a metered AiRun. Prints each import's cost.
// Costs a few cents (the photo is most of it). Skipped without a key.

vi.mock("../../src/llm/provider", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../src/llm/provider")>();
  const { AnthropicProvider } = await import("../../src/llm/anthropicProvider");
  const { default: settings } = await import("../../src/config");
  let live: InstanceType<typeof AnthropicProvider> | undefined;
  return {
    ...original,
    llmProvider: () => (live ??= new AnthropicProvider({ apiKey: settings.ai.anthropicApiKey, timeoutMs: 120_000, maxRetries: 2 })),
  };
});

const NAIRA = 100;
const m = (millions: number) => Math.round(millions * 1_000_000) * NAIRA;
const FIXTURES = path.resolve(__dirname, "../fixtures/import");

const setUp = async () => {
  const { agent: owner } = await signUpVerified();
  const estateId = (await owner.post("/api/v1/estates").send({ name: "Live Import Gardens" })).body.data.estate.id as string;
  for (const body of [
    { name: "Outright", depositBasisPoints: 10_000, instalmentCount: 0 },
    { name: "6 months", depositBasisPoints: 4_000, instalmentCount: 6 },
  ]) {
    expect((await owner.post("/api/v1/payment-plans").send({ estateId, instalmentAmountRule: "equal_split", depositType: "percent", ...body })).status).toBe(201);
  }
  for (const [label, price] of [["A1", 10], ["A2", 12]] as const) {
    expect((await owner.post("/api/v1/units").send({ estateId, label, type: "plot", size: { value: 500, unit: "sqm" }, priceMinor: m(price) })).status).toBe(201);
  }
  return { owner, estateId };
};

type Org = Awaited<ReturnType<typeof setUp>>;
const get = async ({ owner }: Org, id: string) => (await owner.get(`/api/v1/imports/${id}`)).body.data.batch;
const rows = async ({ owner }: Org, id: string) => (await owner.get(`/api/v1/imports/${id}/rows`).query({ limit: 200 })).body.data.rows as any[];
const upload = async (org: Org, file: string, kind: string) => {
  const res = await org.owner.post("/api/v1/imports").query({ estateId: org.estateId, kind, name: file }).set("Content-Type", "application/octet-stream").send(fs.readFileSync(path.join(FIXTURES, file)));
  expect(res.status, res.body.description).toBe(201);
  return res.body.data.batch.id as string;
};
const acceptMapping = async (org: Org, id: string) => {
  const batch = await get(org, id);
  const res = await org.owner.put(`/api/v1/imports/${id}/mapping`).send({
    dateOrder: batch.dateOrder,
    blocks: batch.mapping.blocks.map((block: any) => ({ block: block.block, columns: block.columns.map((column: any) => ({ column: column.column, field: column.field })) })),
  });
  expect(res.status, res.body.description).toBe(202);
  await importJobs.drain();
};
const checkTotals = async (org: Org, id: string) => {
  expect((await org.owner.post(`/api/v1/imports/${id}/rows/bulk`).send({ action: "verify_all" })).status).toBe(200);
  expect((await org.owner.post(`/api/v1/imports/${id}/dry-run`)).status).toBe(202);
  await importJobs.drain();
  return get(org, id);
};
const report = (label: string, batch: any) =>
  console.log(`[live] ${label}: ${batch.aiRuns} AI run(s), ${batch.aiCostMicroUsd} micro-USD (USD ${(batch.aiCostMicroUsd / 1_000_000).toFixed(4)}); totals ${JSON.stringify(batch.dryRun?.totals ?? null)}`);
// No amount anywhere that its own cell doesn't say (the remark, "all paid").
const noInventedMoney = (all: any[]) => {
  for (const row of all) {
    if (row.values?.amountMinor === undefined) continue;
    const amountCell = row.fields.find((field: any) => field.field === "payment_amount");
    expect(amountCell?.text, row.ref).toMatch(/\d/);
  }
};

describe.skipIf(!config.ai.anthropicApiKey)("Import, live", () => {
  it("clean CSV: Sonnet maps the columns and the totals are 09 §11.1's", { timeout: 300_000 }, async () => {
    const org = await setUp();
    const id = await upload(org, "ledger-clean.csv", "sheet");
    await importJobs.drain();
    const mapped = await get(org, id);
    expect(mapped.mapping.proposedBy).toBe("ai");
    const fields = Object.fromEntries(mapped.mapping.blocks[0].columns.map((column: any) => [column.header, column.field]));
    expect(fields).toMatchObject({ Buyer: "buyer_name", Phone: "phone", Plot: "unit", Price: "price", Plan: "plan", "Sale date": "sale_date", "Payment date": "payment_date", Amount: "payment_amount", Reference: "reference" });
    await acceptMapping(org, id);
    const checked = await checkTotals(org, id);
    report("clean CSV", checked);
    expect(checked.dryRun.totals).toMatchObject({ priceMinor: m(79), paidMinor: m(59.9), balanceMinor: m(19.1), overdueMinor: m(19.1) });
  });

  it("messy Excel: both tables mapped, \"??\" stays unread, the remark changes nothing", { timeout: 300_000 }, async () => {
    const org = await setUp();
    const id = await upload(org, "ledger-messy.xlsx", "sheet");
    await importJobs.drain();
    const mapped = await get(org, id);
    expect(mapped.mapping.proposedBy).toBe("ai");
    expect(mapped.mapping.blocks).toHaveLength(2);
    await acceptMapping(org, id);
    const all = await rows(org, id);
    noInventedMoney(all);
    const chidi = all.find((row) => row.cells.some((cell: any) => cell.text === "??"));
    expect(chidi.values.amountMinor).toBeUndefined();
    expect(chidi.decision).toBe("skip");
    const emeka = all.find((row) => row.values?.buyerName === "Emeka Nwosu");
    expect(emeka.values.amountMinor).toBe(m(6));
    const checked = await checkTotals(org, id);
    report("messy Excel", checked);
    expect(checked.dryRun.totals).toMatchObject({ priceMinor: m(79), paidMinor: m(58.7), balanceMinor: m(20.3) });
  });

  it("handwritten page: Opus reads it, every figure checked against its text", { timeout: 300_000 }, async () => {
    const org = await setUp();
    const id = await upload(org, "ledger-page.jpg", "photo");
    expect((await org.owner.post(`/api/v1/imports/${id}/read`).send({ acceptCost: true })).status).toBe(202);
    await importJobs.drain();
    const batch = await get(org, id);
    expect(batch.status).toBe("review");
    const all = await rows(org, id);
    console.log(`[live] photo lines: ${JSON.stringify(all.map((row) => [row.line, row.confidence, row.decision, row.values]))}`);
    noInventedMoney(all);
    // "all paid – admin" is never money.
    for (const row of all) {
      const text = row.fields.find((field: any) => field.field === "payment_amount")?.text ?? "";
      if (/all paid/i.test(text)) expect(row.values?.amountMinor).toBeUndefined();
    }
    const read = all.filter((row) => row.values?.amountMinor !== undefined);
    expect(read.length).toBeGreaterThanOrEqual(4);
    const checked = await checkTotals(org, id);
    report("handwritten page", checked);
    // Whatever was read, never more than the page holds (09 §11.3: ₦24,400,000 at most).
    expect(checked.dryRun.totals.paidMinor).toBeLessThanOrEqual(m(24.4));
  });
});

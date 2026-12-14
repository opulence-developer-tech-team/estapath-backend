import fs from "fs";
import path from "path";
import { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";
import config from "../../src/config";
import { requestContext } from "../../src/utils/requestContext";
import { AiRun } from "../../src/aiRun/entity";
import { signUpVerified } from "../helpers/api";

// npm run test:live, with ANTHROPIC_API_KEY set: every sample in
// tests/fixtures/receipts through the real models (11 §5: Sonnet 5.5 reads
// images, Haiku 5.5 pasted alerts), through the whole read: masking, the
// untrusted block, the schema, code checks and a metered AiRun. Compares
// each field with expected.json and prints the cost of each read.
// Costs about 4 US cents in all. Skipped without a key. The owner runs it.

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

const FIXTURES = path.resolve(__dirname, "../fixtures/receipts");
const expected: Record<string, Record<string, unknown>> = JSON.parse(fs.readFileSync(path.join(FIXTURES, "expected.json"), "utf8"));
const samples = Object.keys(expected).filter((name) => !name.startsWith("_"));
const SECRETS = ["0123456789", "0987654321", "22212345678", "4111"];

describe.skipIf(!config.ai.anthropicApiKey)("receipt reading, live", () => {
  it("each sample: the six fields as expected, nothing sensitive, nothing recorded, and its cost", { timeout: 600_000 }, async () => {
    const { agent: owner, organization } = await signUpVerified();
    const costs: string[] = [];
    let total = 0;
    for (const name of samples) {
      const bytes = fs.readFileSync(path.join(FIXTURES, name));
      let body: Record<string, string>;
      if (name.endsWith(".txt")) {
        body = { text: bytes.toString("utf8") };
      } else {
        const uploaded = await owner.post("/api/v1/files/receipts").set("Content-Type", "application/octet-stream").send(bytes);
        expect(uploaded.status, uploaded.body.description).toBe(201);
        body = { receiptFileId: uploaded.body.data.file.id };
      }
      const res = await owner.post("/api/v1/receipts/read").send(body);
      expect(res.status, `${name}: ${res.body.description}`).toBe(201);
      const want = expected[name];
      const got = res.body.data;
      expect(got.isReceipt, name).toBe(want.isReceipt);
      if (want.isReceipt) {
        for (const field of ["amountMinor", "currency", "paidOn"]) expect(got.read[field], `${name} ${field}`).toBe(want[field]);
        for (const field of ["senderName", "receivingBank", "reference"]) {
          if (want[field] !== undefined) expect(String(got.read[field] ?? "").toLowerCase(), `${name} ${field}`).toContain(String(want[field]).toLowerCase());
        }
      }
      expect(JSON.stringify(got), `${name}: nothing sensitive`).not.toMatch(new RegExp(SECRETS.join("|")));

      const run = await requestContext.runInOrganization(new Types.ObjectId(organization.id), async () => AiRun.findOne().sort({ createdAt: -1 }).lean());
      expect(run!.outcome, name).toBe("ok");
      total += run!.costMicroUsd;
      costs.push(`${name.padEnd(22)} ${run!.llmModel.padEnd(18)} in ${String(run!.inputTokens).padStart(5)} out ${String(run!.outputTokens).padStart(4)}  USD ${(run!.costMicroUsd / 1e6).toFixed(5)}`);
    }
    // eslint-disable-next-line no-console
    console.log(`Receipt reads (11 §11):\n${costs.join("\n")}\nTotal USD ${(total / 1e6).toFixed(5)}`);
    // Reading records nothing.
    const payments = await owner.get("/api/v1/payments").query({ list: "unmatched" });
    expect(payments.body.data.payments).toEqual([]);
  });
});

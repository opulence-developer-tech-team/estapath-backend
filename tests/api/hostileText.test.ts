import { beforeAll, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import { signUpVerified } from "../helpers/api";
import { fakeProvider } from "../../src/llm/provider";
import { chatImportJobs } from "../../src/chatImport/jobs";
import { ChatSenderRole } from "../../src/chatImport/enum";
import { CHAT_LIMITS } from "../../src/chatImport/constants";
import { RECEIPT_LIMITS } from "../../src/receipt/enum";
import { INSPECTION_LIMITS } from "../../src/inspection/constants";

// Final fix 1.1: long hostile text never holds the API. A chat upload, a
// pasted receipt and an inspection note full of digit groups ("100 100 …
// 1", the shape that took seconds for 40 groups) each finish within the
// time stated here, on this machine under the full test run's load. Each
// time is several times what the request takes alone, and far under what
// one stuck request took before (minutes).

let owner: TestAgent;
let estateId: string;
let phoneCounter = 6_900_000;

const addBuyer = async () => {
  const res = await owner.post("/api/v1/buyers").send({ name: `Hostile Text ${++phoneCounter}`, phone: `0809${phoneCounter}`, source: "referral", confirmSimilar: true });
  expect(res.status, res.body.description).toBe(201);
  return res.body.data.buyer.id as string;
};
const hostile = (groups: number) => `${"100 ".repeat(groups - 1)}1`;
const timed = async <T>(fn: () => PromiseLike<T>) => {
  const start = performance.now();
  const value = await fn();
  return { value, ms: performance.now() - start };
};

beforeAll(async () => {
  owner = (await signUpVerified()).agent;
  estateId = (await owner.post("/api/v1/estates").send({ name: "Hostile Estate" })).body.data.estate.id;
});

describe("hostile text through the API (final fix 1.1)", () => {
  it("a 5 MB chat full of digit-group lines uploads within 20 s and saves within 60 s", async () => {
    const buyerId = await addBuyer();
    const lines: string[] = [];
    let bytes = 0;
    for (let i = 0; bytes < CHAT_LIMITS.textBytes - 400; i++) {
      const minute = String(i % 60).padStart(2, "0");
      const line = `[12/12/2024, 10:${minute}:00] ${i % 2 ? "Ada Obi" : "Tunde"}: ${hostile(40)} ${i}`;
      lines.push(line);
      bytes += Buffer.byteLength(line) + 1;
    }
    const body = Buffer.from(lines.join("\n"));
    expect(body.length).toBeLessThanOrEqual(CHAT_LIMITS.textBytes);
    expect(body.length).toBeGreaterThan(CHAT_LIMITS.textBytes - 1_000);

    const up = await timed(() => owner.post("/api/v1/chat-imports").query({ buyerId, name: "WhatsApp Chat.txt" }).set("Content-Type", "application/octet-stream").send(body));
    expect(up.value.status, up.value.body.description).toBe(201);
    expect(up.ms, `upload took ${up.ms.toFixed(0)} ms`).toBeLessThan(20_000);

    const chatImport = up.value.body.data.chatImport as { id: string; senders: { index: number; label: string }[] };
    const roles = chatImport.senders.map((sender) => ({ index: sender.index, role: sender.label === "Ada Obi" ? ChatSenderRole.Buyer : ChatSenderRole.Staff }));
    fakeProvider.script({ text: JSON.stringify({ summary: null, stage: null, nextAction: null, details: [], flags: [] }) });
    const save = await timed(async () => {
      const res = await owner.post(`/api/v1/chat-imports/${chatImport.id}/confirm`).send({ roles });
      expect(res.status, res.body.description).toBe(202);
      await chatImportJobs.drain();
    });
    expect(save.ms, `save and read took ${save.ms.toFixed(0)} ms`).toBeLessThan(60_000);
    fakeProvider.reset();
  }, 120_000);

  it("a 5 MB chat that is one message (a header, then lines of digit groups) uploads within 20 s", async () => {
    const buyerId = await addBuyer();
    const line = hostile(40);
    const count = Math.floor((CHAT_LIMITS.textBytes - 100) / (line.length + 1));
    const body = Buffer.from(`[12/12/2024, 10:00:00] Ada Obi: start\n${`${line}\n`.repeat(count)}`);
    expect(body.length).toBeLessThanOrEqual(CHAT_LIMITS.textBytes);
    const up = await timed(() => owner.post("/api/v1/chat-imports").query({ buyerId, name: "WhatsApp Chat.txt" }).set("Content-Type", "application/octet-stream").send(body));
    expect(up.value.status, up.value.body.description).toBe(201);
    expect(up.ms, `upload took ${up.ms.toFixed(0)} ms`).toBeLessThan(20_000);
  }, 120_000);

  it("a 5 MB chat whose one message line is spaces uploads within 20 s", async () => {
    const buyerId = await addBuyer();
    const head = "[12/12/2024, 10:00:00] Ada Obi: start";
    const body = Buffer.from(`${head}${" ".repeat(CHAT_LIMITS.textBytes - head.length - 10)}x\n`);
    const up = await timed(() => owner.post("/api/v1/chat-imports").query({ buyerId, name: "WhatsApp Chat.txt" }).set("Content-Type", "application/octet-stream").send(body));
    expect(up.value.status, up.value.body.description).toBe(201);
    expect(up.ms, `upload took ${up.ms.toFixed(0)} ms`).toBeLessThan(20_000);
  }, 120_000);

  it("a chat read over 60,000 characters of digits and spaces checks its figures within 10 s", async () => {
    const buyerId = await addBuyer();
    // One long message: what the AI reads of it, and what its figures are checked against.
    const long = `${"1".repeat(29_000)}o ${" ".repeat(29_000)}o`;
    const chat = Buffer.from(`[12/12/2024, 10:00:00] Tunde: Hello, are you still looking?\n[12/12/2024, 10:05:00] Ada Obi: ${long}\n[12/12/2024, 10:06:00] Ada Obi: I want 5 plots?\n`);
    const up = await owner.post("/api/v1/chat-imports").query({ buyerId, name: "WhatsApp Chat.txt" }).set("Content-Type", "application/octet-stream").send(chat);
    expect(up.status, up.body.description).toBe(201);
    const chatImport = up.body.data.chatImport as { id: string; senders: { index: number; label: string }[] };
    const roles = chatImport.senders.map((sender) => ({ index: sender.index, role: sender.label === "Ada Obi" ? ChatSenderRole.Buyer : ChatSenderRole.Staff }));
    fakeProvider.script({
      text: JSON.stringify({ summary: "Wants 5 plots.", details: [], stage: null, lostReason: null, moveRef: null, moveWhy: null, moveConfidence: null, nextAction: "Send the price for 5 plots", nextDay: null, nextRef: null, nextConfidence: 0.8, flags: [] }),
    });
    const read = await timed(async () => {
      const res = await owner.post(`/api/v1/chat-imports/${chatImport.id}/confirm`).send({ roles });
      expect(res.status, res.body.description).toBe(202);
      await chatImportJobs.drain();
    });
    expect(read.ms, `save and read took ${read.ms.toFixed(0)} ms`).toBeLessThan(10_000);
    const review = (await owner.get(`/api/v1/chat-imports/${chatImport.id}`)).body.data.chatImport as { suggestions: { kind: string }[] };
    expect(review.suggestions.map((card) => card.kind)).toContain("chat_summary");
    fakeProvider.reset();
  }, 120_000);

  it("a pasted chat of 150,000 characters of digit groups within 10 s", async () => {
    const buyerId = await addBuyer();
    const line = `[12/12/2024, 10:00:00] Ada Obi: ${hostile(40)}\n`;
    const text = line.repeat(Math.floor(CHAT_LIMITS.pastedChars / line.length));
    const res = await timed(() => owner.post("/api/v1/chat-imports/paste").send({ buyerId, text }));
    expect(res.value.status, res.value.body.description).toBe(201);
    expect(res.ms, `paste took ${res.ms.toFixed(0)} ms`).toBeLessThan(10_000);
  }, 60_000);

  it("a pasted receipt of 4,000 characters of digit groups is read within 5 s", async () => {
    fakeProvider.script({
      text: JSON.stringify({ isReceipt: false, sum: null, isoCode: null, day: null, time: null, sender: null, toBank: null, reference: null, narration: null, sumConfidence: 0, dayConfidence: 0 }),
    });
    const text = `Credit ${hostile(Math.floor((RECEIPT_LIMITS.text - 7) / 4))}`.slice(0, RECEIPT_LIMITS.text);
    const res = await timed(() => owner.post("/api/v1/receipts/read").send({ text }));
    // Read and answered (the fake model says it isn't a receipt).
    expect(res.value.status, res.value.body.description).toBe(201);
    expect(res.ms, `receipt read took ${res.ms.toFixed(0)} ms`).toBeLessThan(5_000);
    fakeProvider.reset();
  }, 60_000);

  it("an inspection note of 2,000 characters of digit groups is filled in within 5 s, and saved as the rep's note within 5 s", async () => {
    const buyerId = await addBuyer();
    const booked = await owner.post("/api/v1/inspections").send({ buyerId, estateId, type: "physical", scheduledAt: new Date(Date.now() + 86_400_000).toISOString() });
    expect(booked.status, booked.body.description).toBe(201);
    const inspectionId = booked.body.data.inspection.id as string;
    const note = hostile(Math.floor(INSPECTION_LIMITS.repNote / 4)).slice(0, INSPECTION_LIMITS.repNote);
    fakeProvider.script({ text: JSON.stringify({ interest: null, concerns: [], tidyNotes: null, unitsText: [], nextAction: null, nextDay: null }) });
    const drafted = await timed(() => owner.post(`/api/v1/inspections/${inspectionId}/outcome-draft`).send({ note }));
    expect(drafted.value.status, drafted.value.body.description).toBe(201);
    expect(drafted.ms, `fill in took ${drafted.ms.toFixed(0)} ms`).toBeLessThan(5_000);
    const saved = await timed(() => owner.patch(`/api/v1/inspections/${inspectionId}/status`).send({ status: "completed", outcome: { interestLevel: "medium", repNote: note, notes: note.slice(0, INSPECTION_LIMITS.notes) } }));
    expect(saved.value.status, saved.value.body.description).toBe(200);
    expect(saved.ms, `saving took ${saved.ms.toFixed(0)} ms`).toBeLessThan(5_000);
    fakeProvider.reset();
  }, 60_000);
});

import crypto from "crypto";
import sharp from "sharp";
import TestAgent from "supertest/lib/agent";
import { Types } from "mongoose";
import { expect } from "vitest";
import { chatImportJobs } from "../../src/chatImport/jobs";
import { AiTask } from "../../src/llm/enum";
import { fakeProvider } from "../../src/llm/provider";
import { Permission } from "../../src/user/enum";
import { inviteSalesRep, signUpVerified } from "./api";
import { asOrganization } from "./context";
import { importSheet, makeEstate } from "./imports";

type Json = Record<string, any>;
const DAY_MS = 86_400_000;

export const ok = (res: { status: number; body: any }, status?: number) => {
  if (status) expect(res.status, res.body.description).toBe(status);
  else expect([200, 201, 202], `${res.status}: ${res.body.description} ${JSON.stringify(res.body.data)}`).toContain(res.status);
  return res.body.data;
};
// A real photo, never the same twice.
export const png = () => sharp(crypto.randomBytes(40 * 40 * 3), { raw: { width: 40, height: 40, channels: 3 } }).resize(400, 400, { kernel: "nearest" }).png().toBuffer();

export interface IRemovalWorld {
  owner: TestAgent;
  rep: TestAgent;
  repId: string;
  otherRep: TestAgent;
  outsider: TestAgent;
  orgId: string;
  estateId: string;
  inOrg: <T>(fn: () => PromiseLike<T>) => Promise<T>;
}

export const removalWorld = async (): Promise<IRemovalWorld> => {
  const account = await signUpVerified();
  const first = await inviteSalesRep(account.agent, [Permission.RecordPayments, Permission.VerifyPayments, Permission.ExportData]);
  const estateId = await makeEstate(account.agent);
  return {
    owner: account.agent,
    rep: first.agent,
    repId: first.user.id,
    otherRep: (await inviteSalesRep(account.agent)).agent,
    outsider: (await signUpVerified()).agent,
    orgId: account.organization.id,
    estateId,
    inOrg: async (fn) => asOrganization(new Types.ObjectId(account.organization.id), async () => await fn()),
  };
};

let made = 0;

export interface IFullBuyer {
  id: string;
  name: string;
  phone: string;
  // A different made-up word for each place, by the place's name.
  words: Record<string, string>;
  photos: string[];
  importId?: string;
  chatImportId: string;
  inspectionId: string;
  dayId: string;
  paymentId?: string;
  saleId?: string;
  receiptId?: string;
}

/**
 * A buyer filled through the real API with a different made-up word in every
 * place a word about them can go (18 §E6). `paid`: they came in on a
 * spreadsheet with another buyer, and have paid in full. Otherwise they only
 * enquired, and were marked as lost.
 */
export const fullBuyer = async (world: IRemovalWorld, paid: boolean): Promise<IFullBuyer> => {
  const { owner, rep, repId, estateId } = world;
  made++;
  const tag = made.toString(36).padStart(2, "q");
  const words: Record<string, string> = {};
  // Letters only, and unlike any real word, so nothing masks or matches one.
  const word = (place: string) => (words[place] = `zv${tag}${place.toLowerCase().replace(/[^a-z]/g, "")}xq`);
  const first = `Zorval${tag}`;
  const last = `Quent${tag}`;
  const name = `${first[0].toUpperCase()}${first.slice(1)} ${last}`;
  const phone = `0809${String(5_550_000 + made * 13)}`;
  const future = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString();

  const buyer = ok(
    await owner.post("/api/v1/buyers").send({
      name, phone, source: "referral", assignedUserId: repId, city: word("city"), notes: `Notes ${word("buyerNotes")}`,
      interests: { estateIds: [estateId], notes: `Wants ${word("interests")}` },
      nextAction: `Call ${word("nextAction")}`, nextActionAt: future(3),
    })
  ).buyer;
  const id = buyer.id as string;
  const at = (path: string) => `/api/v1/buyers/${id}/${path}`;

  ok(await rep.post(at("notes")).send({ body: `Note ${word("note")}` }));
  ok(await rep.post(at("calls")).send({ direction: "outbound", outcome: "answered", startedAt: new Date(Date.now() - 60_000).toISOString(), durationSeconds: 60, notes: `Call notes ${word("callNotes")}` }));
  const message = (place: string) => ({ purpose: "follow_up", channel: "whatsapp", words: `Good day ${word(place)}`, source: "template", edited: false });
  // One answered, which also keeps the follow-up before and after it; one not.
  const key = crypto.randomUUID();
  ok(await rep.post(at("messages/opened")).send({ key, ...message("sentMessage") }));
  ok(await rep.post(at("messages/answer")).send({ key, answer: "sent", followUp: { choice: "set", nextAction: `Visit ${word("followUpAfter")}`, nextActionAt: future(5), seen: { nextAction: `Call ${words.nextAction}`, nextActionAt: buyer.nextActionAt } } }));
  ok(await rep.post(at("messages/opened")).send({ key: crypto.randomUUID(), ...message("openMessage") }));

  // Visits: one written down, one cancelled, one on a group day that is over.
  const book = async () => ok(await rep.post("/api/v1/inspections").send({ buyerId: id, estateId, type: "physical", scheduledAt: future(1) })).inspection.id as string;
  const inspectionId = await book();
  fakeProvider.script({ text: JSON.stringify({ interest: null, concerns: [], tidyNotes: `Tidy ${word("aiOutcome")}`, unitsText: [], nextAction: null, nextDay: null }) });
  ok(await rep.post(`/api/v1/inspections/${inspectionId}/outcome-draft`).send({ note: `Said ${word("aiOutcomeNote")} ${words.aiOutcome}` }));
  ok(
    await rep.patch(`/api/v1/inspections/${inspectionId}/status`).send({
      status: "completed",
      outcome: { interestLevel: "high", objections: [`Too far ${word("objection")}`], notes: `Liked ${word("visitNotes")}`, repNote: `Typed ${word("repNote")}`, nextAction: `Send ${word("visitNext")}`, nextActionAt: future(6) },
    })
  );
  ok(await rep.patch(`/api/v1/inspections/${await book()}/status`).send({ status: "cancelled", cancelReason: `Because ${word("cancelReason")}` }));
  const day = ok(await owner.post("/api/v1/inspection-days").send({ estateId, startsAt: new Date(Date.now() - DAY_MS).toISOString(), meetingPoint: "Main gate", inChargeUserId: repId })).day;
  ok(await owner.post(`/api/v1/inspection-days/${day.id}/buyers`).send({ buyers: [{ buyerId: id }] }));

  // A chat, read by the (fake) AI, with a summary kept and a detail waiting.
  const chat = [
    `[05/12/2026, 09:14:02] ${name}: Good morning, is ${word("chatMessage")} still there?`,
    `[05/12/2026, 09:15:10] Ada Okafor: Yes, please come and see it.`,
    `[05/12/2026, 09:16:10] ${name}: I like the ${word("chatQuote")} near the road.`,
  ].join("\n");
  const uploaded = ok(await rep.post("/api/v1/chat-imports").query({ buyerId: id, name: `Chat ${word("chatFileName")}.txt` }).set("Content-Type", "application/octet-stream").send(Buffer.from(chat))).chatImport as Json;
  fakeProvider.script((request) => {
    const ref = /^(m\d+) \| Buyer/m.exec(request.content)?.[1] ?? "m1";
    return {
      text: JSON.stringify({
        summary: { text: `They asked about ${word("chatSummary")}.`, refs: [ref] }, details: [], stage: null, lostReason: null, moveRef: null, moveWhy: null, moveConfidence: null,
        nextAction: `Ring about ${word("chatNext")}`, nextDay: null, nextRef: ref, nextConfidence: 0.9, flags: [],
      }),
    };
  });
  const roles = (uploaded.senders as { index: number; label: string }[]).map((sender) => ({ index: sender.index, role: sender.label === name ? "buyer" : "staff" }));
  ok(await rep.post(`/api/v1/chat-imports/${uploaded.id}/confirm`).send({ roles }));
  await chatImportJobs.drain();
  const review = ok(await rep.get(`/api/v1/chat-imports/${uploaded.id}`)).chatImport as Json;
  for (const card of review.suggestions as Json[]) {
    const decision = card.kind === "chat_summary" ? "accept" : "reject";
    const res = await rep.post(`/api/v1/chat-imports/${uploaded.id}/suggestions/${card.id}/${decision}`).send({});
    expect([200, 201], `${card.kind}: ${res.body.description}`).toContain(res.status);
  }

  // Money: a photo read by the AI and recorded, on both kinds of buyer.
  const photos: string[] = [];
  const full: IFullBuyer = { id, name, phone, words, photos, chatImportId: uploaded.id, inspectionId, dayId: day.id };
  if (paid) {
    const plot = `Z${tag.toUpperCase()}`;
    const other = `0809${String(7_550_000 + made * 13)}`;
    const csv = [
      "Buyer,Phone,Plot,Price,Plan,Sale date,Payment date,Amount,Reference,Notes",
      `${name},${phone},${plot},5000000,Outright,2026-08-01,2026-08-01,3000000,RCT-${tag}-1,Sheet ${word("sheetNote")}`,
      `Other Person ${tag},${other},${plot}B,5000000,Outright,2026-08-01,2026-08-01,5000000,RCT-${tag}-2,Someone else`,
    ].join("\n");
    full.importId = (await importSheet(owner, estateId, `${csv}\n`, `ledger ${first}.csv`)).id;
    const { sales } = ok(await owner.get("/api/v1/sales").query({ buyerId: id }));
    full.saleId = sales[0].id;
    const file = ok(await owner.post("/api/v1/files/receipts").query({ name: `receipt-${word("photoName")}.png` }).set("Content-Type", "application/octet-stream").send(await png())).file.id as string;
    photos.push(file);
    const today = new Date().toISOString().slice(0, 10);
    fakeProvider.script({
      text: JSON.stringify({ isReceipt: true, sum: "2,000,000.00", isoCode: "NGN", day: today, time: "10:15", sender: `Sender ${word("aiSender")}`, toBank: "Zenith Bank", reference: `RF${tag}${made}`, narration: `For ${word("narration")}`, sumConfidence: 0.95, dayConfidence: 0.9 }),
    });
    const { suggestionId } = ok(await owner.post("/api/v1/receipts/read").send({ receiptFileId: file }));
    const payment = ok(
      await owner.post("/api/v1/payments").send({ method: "bank_transfer", receiptSuggestionId: suggestionId, buyerId: id, saleId: full.saleId, amountMinor: 2_000_000_00, paidAt: today, senderName: `Payer ${word("senderName")}`, senderBank: `Bank ${word("senderBank")}`, senderAccountLast4: "4321" })
    ).payment;
    full.paymentId = payment.id;
    ok(await owner.post(`/api/v1/payments/${payment.id}/confirm`).send({}));
    full.receiptId = ok(await owner.post(`/api/v1/payments/${payment.id}/issued-receipts`).send({})).receipt.id;
  } else {
    ok(await rep.patch(at("stage")).send({ stage: "lost", lostReason: "other", lostNote: `Went ${word("lostNote")}` }));
  }
  return full;
};

export const removalOf = async (world: IRemovalWorld, id: string, agent = world.owner) => ok(await agent.get(`/api/v1/buyers/${id}/removal`)) as Json;

export const removeBuyer = async (world: IRemovalWorld, id: string, change: Json = {}, agent = world.owner) => {
  const seen = await world.owner.get(`/api/v1/buyers/${id}/removal`);
  return agent.post(`/api/v1/buyers/${id}/removal`).send({ name: seen.body.data?.buyer.name ?? "x", version: seen.body.data?.version ?? new Date().toISOString(), ...change });
};

export const askedAi = (task: AiTask) => fakeProvider.calls.filter((call) => call.task === task);

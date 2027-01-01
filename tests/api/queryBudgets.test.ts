import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";
import sharp from "sharp";
import TestAgent from "supertest/lib/agent";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import config from "../../src/config";
import { dbConnectOptions, watchCommands } from "../../src/config/db";
import Logging from "../../src/utils/loggin";
import { requestContext } from "../../src/utils/requestContext";
import { zonedTime } from "../../src/utils/zonedTime";
import { importJobs } from "../../src/importBatch/jobs";
import { chatImportJobs } from "../../src/chatImport/jobs";
import { MAIN_TIMELINE_KINDS } from "../../src/timeline/enum";
import { fakeProvider } from "../../src/llm/provider";
import { LlmError } from "../../src/llm/interface";
import { AiErrorCode } from "../../src/llm/enum";
import { withoutGoogle, withTestGoogle } from "../helpers/google";
import { inviteSalesRep, latestEmail, newAgent, PASSWORD, signedInPlatformAdmin, signUpVerified, uniqueEmail } from "../helpers/api";

// Part B (11 December): a query budget per API endpoint used by the main
// screens and the money actions. Each database round trip costs the
// distance to the database (about 300 ms from Nigeria to a US cluster), so
// these are today's counts; raising one needs a reason. Run with
// QUERY_COUNTS=1 to print every endpoint's count.

const NAIRA = 100;
const M = 1_000_000 * NAIRA;

// Endpoint → the most database round trips one request may make (11
// December counts, after Part B's changes; the report in PROGRESS.md has the
// counts before). 14 December (A1): every create now carries an
// Idempotency-Key, which claims the key and stores the answer: two more
// round trips on estates, units, buyers and notes.
// A3 (14 December): the money actions read the payment and the sale in one
// aggregate each, reuse the organisation the sign-in check loaded, write a
// transaction's audit and timeline events in one insert each, and skip
// lookups of empty lists. Before → after: confirm 34 → 23, reject 23 → 17,
// reverse 31 → 21, refund 31 → 21, record 23 → 20, sale 26 → 24, plan
// change 25 → 20 (preview 8 → 3), cancel 27 → 20.
const BUDGET: Record<string, number> = {
  "POST /estates": 7,
  "POST /units": 8,
  // 8.2 (19 §A4): the same for 1 plot or 500.
  "POST /units/many": 8,
  "PATCH /units/prices": 8,
  "POST /buyers": 10,
  "POST /sales/preview": 7,
  "POST /sales": 24,
  "POST /payments": 20,
  // 5c (14 December): a receipt read, and recording from it (the read's
  // suggestion is decided inside the payment's transaction).
  "POST /receipts/read": 15,
  "POST /payments (from a receipt read)": 24,
  "POST /payments/:id/confirm": 23,
  "POST /payments/:id/reject": 17,
  // 21 → 22, both, 28 December 2026 (7b.2, 17 §A2): the answer says at once
  // who holds a receipt this has made untrue. One read, beside the others;
  // only a corrected payment has it.
  "POST /payments/:id/reverse": 22,
  "POST /payments/:id/refund": 22,
  // Money that takes the buyer's stage back: their record and a line on their
  // timeline more. It was always so; it is measured from 7b.2 on.
  "POST /payments/:id/reverse (the stage goes back)": 24,
  "POST /sales/:id/plan-change/preview": 3,
  "POST /sales/:id/plan-change": 20,
  "POST /sales/:id/cancel": 20,
  "POST /buyers/:id/notes": 8,
  "PATCH /buyers/:id/stage": 6,
  "GET /auth/me": 1,
  "GET /organizations/current/market": 1,
  "GET /dashboard": 14,
  // 8.2 (19 §G2): a company that has all but its first payment asks the most.
  "GET /setup": 12,
  "GET /setup (after 30 days)": 12,
  "PATCH /setup": 2,
  "PATCH /auth/me/first-steps": 2,
  // 8.2 (19 §F2): sign-in (two), the company, and three reads of its activity log
  // side by side: its plots, its payments, and the lines there are few of.
  "GET /platform-admin/organizations/:id/first-hour": 6,
  // 8.2 (19 §G2): there, back signed in, and back to the finishing page.
  "POST /auth/google/start": 1,
  "GET /auth/google/return": 6,
  "GET /auth/google/return (to a page)": 4,
  "GET /auth/google/pending": 1,
  // The key's two, the page, who it is now (two reads), then one transaction:
  // everything checked again, the company and its Owner, signed in.
  "POST /auth/google/finish (a new company)": 12,
  "POST /auth/google/finish (the password once)": 13,
  "POST /auth/google/join": 4,
  "GET /auth/google/return (joining)": 5,
  // 6 → 7, 1 January 2027 (the security review): the other devices signed out.
  "POST /auth/google/take-off": 7,
  "GET /auth/me/ways-in": 2,
  // 6 → 7, the same day: locked by too many wrong codes? Read beside the code.
  "POST /auth/password": 7,
  // One read more than GET /setup, only for somebody who came by Google.
  "GET /setup (came by Google)": 13,
  "GET /buyers": 4,
  // 2 → 3, 28 December 2026 (7b.2, 17 §A2): the receipts this buyer holds
  // that are no longer true, read beside the names.
  "GET /buyers/:id": 3,
  "GET /buyers/:id/timeline": 5,
  "GET /sales?buyerId": 7,
  "GET /sales/:id": 7,
  // 5c: 12 → 13, the one lookup of receipt files (a payment from a receipt read has one).
  "GET /sales/:id/payments": 13,
  // 5c: 4 → 10. Before, the verification list was empty here and skipped its
  // lookups; the receipt payment is pending, so this now measures a real list.
  // Each lookup is one $in query for the whole page, not one per row.
  "GET /payments?list": 10,
  "GET /payments/:id": 9,
  // One more than any other payment: who holds a receipt no longer true.
  "GET /payments/:id (corrected)": 10,
  // Phase 7b (17 §C3): first measured counts; the design allowed 14, 6 and 6.
  "POST /payments/:id/issued-receipts": 11,
  "GET /payments/:id/issued-receipts": 6,
  "GET /payments/:id/issued-receipts (no longer true)": 7,
  "POST /issued-receipts/:id/told": 8,
  "POST /buyers/:id/messages/opened (a receipt)": 9,
  "POST /buyers/:id/messages/answer (a receipt)": 10,
  // The receipts named on the page: one read, only when there is one.
  "GET /buyers/:id/timeline (with a receipt)": 6,
  "GET /issued-receipts/:id": 6,
  // Never had a budget. First measured counts, 29 December 2026 (18 §A). A
  // receipt's number adds one read, and only when what was typed can be one.
  "GET /search": 12,
  "GET /search (a receipt's number)": 7,
  "GET /issued-receipts/:id/file": 3,
  // One more than without a logo: the record of the logo it was made with.
  "GET /issued-receipts/:id/file (with a logo)": 4,
  // Phase 7b.5: however many payments the buyer has; the design allowed 12, 14 and 13.
  "GET /buyers/:id/statement": 10,
  "POST /buyers/:id/statements": 14,
  "GET /buyers/:id/statements/:id/file": 11,
  "POST /buyers/:id/messages/opened (a statement)": 17,
  "POST /buyers/:id/messages/answer (a statement)": 10,
  "POST /organizations/current/logo": 7,
  "GET /organizations/current/logo": 2,
  "DELETE /organizations/current/logo": 4,
  // Phase 7b (17 §C3): a group day, however many buyers are on it.
  "POST /inspection-days": 8,
  // 14 → 15, 29 December 2026 (8.1, 18 §E3): the buyers are held while they
  // are added, so that one whose details are being removed can't be put on a day.
  "POST /inspection-days/:id/buyers (50)": 15,
  "PATCH /inspection-days/:id/buyers/:buyerId": 8,
  "POST /inspection-days/:id/buyers/:buyerId/take-off": 11,
  "GET /inspection-days": 5,
  // 6 → 7, and 8 → 9 below, 28 December 2026 (7b.8): what was said to buyers
  // about the day, for who was asked and who must be told; beside the other
  // reads, and one however many buyers (17 §C3 allows 9).
  "GET /inspection-days/:id": 7,
  "PATCH /inspection-days/:id": 11,
  "POST /inspection-days/:id/cancel": 12,
  // 7b.8.
  "GET /inspection-days/:id/buyers/:buyerId/message": 6,
  "POST /buyers/:id/messages/opened (a group day)": 8,
  "POST /buyers/:id/messages/answer (a group day)": 10,
  // One read is where they meet, only for a visit on a group day.
  "GET /daily-list/buyers/:id (on a group day)": 7,
  "GET /inspection-days/:id (some to be told)": 7,
  "POST /inspection-days/:id/buyers/:buyerId/told": 11,
  // 7b.7: at the gate, on a day with 50 buyers.
  "GET /inspection-days/:id (somebody came)": 9,
  "POST /inspection-days/:id/marks": 11,
  "POST /inspection-days/:id/buyers/:buyerId/undo": 11,
  "POST /inspection-days/:id/arrivals/find": 5,
  "POST /inspection-days/:id/arrivals": 14,
  "PATCH /inspection-days/:id/gate": 7,
  "POST /inspection-days/:id/close": 12,
  "POST /inspection-days/:id/reopen": 9,
  // 7b.9.
  "PATCH /inspections/:id/outcome": 11,
  "GET /collections": 3,
  "GET /estates": 7,
  "GET /estates/:id": 7,
  "GET /units": 3,
  "GET /payment-plans": 3,
  "GET /property-info": 3,
  "GET /public/estate-pages/:slug": 5,
  // 5b: the import screens (polled while a job runs).
  "GET /imports": 3,
  "GET /imports/:id": 4,
  "GET /imports/:id/rows": 4,
  // 5d (13 §4.5): the chat import screens, measured with a buyer who has
  // 20,000 imported messages. Set to the first measured counts (24 December 2026). Remove
  // is one transaction (the import, its suggestions, the summary, the event
  // and the audit) and then the file.
  "POST /chat-imports": 11,
  "POST /chat-imports/paste": 11,
  // 5d slice 3: was 4. +1 for the review's cards (one read; the accepted
  // list is made from them, not read again).
  // Closing fix 1.2 (25 December 2026): +1 on every answer that holds the
  // cards (GET, accept, reject, done), to find the buyer's removed imports, so
  // no quote of a removed message is sent back. A second query (which quoted
  // messages are removed) runs only when the buyer has a removed import, which
  // this measurement doesn't have. Final fix 1.2 (25 December 2026): with a
  // removed import, and a card holding a Current value, a third reads the
  // removed imports' accepted cards (by the chat_suggestion_slot index), so a
  // Current value holding their words is left out. Not measured here either:
  // no budget changes.
  "GET /chat-imports/:id": 6,
  "POST /chat-imports/:id/confirm": 8,
  "POST /chat-imports/:id/discard": 12,
  // 5d slice 3: was 16, measured on an import with no suggestions. The
  // import now has cards (the AI read runs): +1 to withdraw the pending
  // ones, +1 to list the accepted ones to check (correction 2.1).
  "POST /chat-imports/:id/remove": 18,
  // 5d slice 3, measured: the decisions (each one transaction: the
  // suggestion from pending, the change, timeline event, audit), Done,
  // Read again, and the opt-out undo.
  // Closing fix 1.2: each was 1 lower (13, 13, 11, 10); +1, as for GET above.
  "POST /chat-imports/:id/suggestions/:sid/accept (stage)": 14,
  "POST /chat-imports/:id/suggestions/:sid/accept (stop request)": 14,
  "POST /chat-imports/:id/suggestions/:sid/reject": 12,
  "POST /chat-imports/:id/done": 11,
  "POST /chat-imports/:id/read-again": 9,
  "POST /buyers/:id/opt-out/undo": 8,
  "GET /buyers/:id/chat-imports": 4,
  "GET /buyers/:id/imported-messages": 4,
  "GET /buyers/:id/imported-messages (next page)": 4,
  // The main timeline of that buyer: the same budget as any buyer's.
  "GET /buyers/:id/timeline (20,000 imported messages)": 5,
  // 5d slice 4 (13 §8), first measured counts (24 December 2026). The
  // draft: the inspection and the buyer (scope), the limits, the AiRun and
  // its alert check, the estate's unit labels (one indexed read), the last
  // draft withdrawn and the new suggestion. The save with a draft: today's
  // completion plus the suggestion read and decided in its transaction.
  "POST /inspections/:id/outcome-draft": 13,
  "PATCH /inspections/:id/status (with a draft)": 15,
  // Phase 6 (15 §12.2): the daily list, measured with a visit, a debt partly
  // covered by a pending payment, a call and a new buyer on it. Each read is
  // one $in for all the buyers, so none grows with the number of rows. The
  // Owner's has two more: the team, and how many buyers each person has.
  // 10 → 11 and 12 → 13, 28 December 2026 (7b.2; the owner allowed 12 and
  // 14): the money corrections of the last 60 days, beside the other reads,
  // and, only when there are some, who holds a receipt they made untrue.
  // Both are measured here: this company has corrections.
  "GET /daily-list (rep)": 11,
  "GET /daily-list (Owner)": 13,
  // One buyer with a debt, a visit, an answered call today and an estate of
  // interest: sign-in, the buyer, inspections, sales, accounts, pending
  // payments, calls, plots, estates, names. Raised from 10 for slice 3: the
  // buyer's kept chat imports, to write in the language they write in
  // (15 §6.6). One more again (their messages) for a buyer who has one.
  "GET /daily-list/buyers/:id": 11,
  // An instalment reminder: what it is about is worked out again (buyer, sale,
  // account, pending), then the buyer is read and saved in one transaction.
  "POST /buyers/:id/messages/opened": 11,
  "POST /buyers/:id/messages/answer": 10,
  // Rare, and in one transaction: the message, whether it was corrected, and
  // the last contact without it (four reads).
  "POST /buyers/:id/messages/:eventId/not-sent": 14,
  // Slice 4 (15 §10): the row's own reads, the buyer's notes and imports, the
  // estate's gate, then the claim, the limits, the AiRun and the draft stored
  // in a transaction. First measured counts, for a buyer with a debt and a
  // visit; an estate with its AI on adds four (its approved information). The
  // rep has the plain message meanwhile, so nobody waits for these.
  "POST /buyers/:id/message-drafts": 23,
  "POST /buyers/:id/message-drafts (asked again)": 15,
  // Phase 7 (16 §12.1): both periods are read together, so the comparison
  // adds no round trip. The chart's six months (§11.2) are one more read, side
  // by side with the rest; the page asks once, not twice. First contact is two
  // small reads (messages marked not sent, then each buyer's first contact,
  // found by the database) in place of loading every message there is.
  "GET /metrics/sales": 11,
  // The chart needs to know whose each enquiry was: one more than the
  // company's. And these dates are this month so far in a new company, so what
  // was typed for last month is looked up (16 §9). 13 became 15 on 27 December
  // 2026: an enquiry is the first sales rep's (the owner's rule, 16 §7.3), so
  // who was a rep when is read, side by side with the rest: the people, and
  // the role changes in the activity log. Once for the figures and the chart.
  "GET /metrics/sales (rep)": 15,
  // 16 §12.1 guessed 10 and 5 rows. Each figure lives in its own collection:
  // payments (three reads: collected, waiting, paid after a reminder),
  // refunds, sales, accounts, schedules, instalments, ledger, reminders, those
  // marked not sent, buyers; plus sign-in and organisation. What two figures
  // share is read once, and the number doesn't grow with the sales or months.
  // A row that names a sale also reads the sale, its unit and its estate.
  // The chart's months are one more read, and the company's figures don't look
  // up whose each payment is: one fewer, so still 14. A rep's do, for the
  // figures and for the chart.
  "GET /metrics/collections": 14,
  "GET /metrics/collections (rep)": 17,
  "GET /metrics/baselines": 2,
  "PUT /metrics/baselines/:month": 7,
  // Two of them are first contact, as in Sales above. 15 became 16 with the
  // role changes (the same rule); the people were read already.
  "GET /metrics/reps": 16,
  // 16 §12.1 guessed 10: campaigns, first touches, their buyers, and those
  // buyers' visits and sales each come from their own collection.
  "GET /metrics/sources": 13,
  "GET /metrics/ai": 3,
  "GET /metrics/rows (enquiries)": 4,
  // Whose each enquiry was: the buyers' histories, the people, their roles.
  "GET /metrics/rows (enquiries, rep)": 6,
  // First measured on 27 December 2026. The rep's card needs whose each
  // enquiry was: the same reads, side by side with the card's others.
  "GET /dashboard (rep)": 25,
  "GET /metrics/rows (purchases)": 7,
  "GET /metrics/rows (collected)": 7,
  "GET /metrics/rows (overdue)": 9,
  // Phase 8.1 (18 §E): a buyer who paid, whose money went back since. New
  // routes, used a few times a year: every reason to refuse is read, and read
  // again inside the one transaction that then clears nine collections.
  "GET /buyers/:id/removal": 11,
  // 27 when first measured (slice 4), without a photo. With a receipt photo
  // on the payment it also finds the payments' photos and locks them.
  "POST /buyers/:id/removal": 29,
  "GET /buyer-removals": 8,
  "GET /buyer-removals/hidden": 8,
  "GET /buyer-removals/gone": 8,
  "POST /buyer-removals/:id/open": 12,
  "GET /buyer-removals/:id/photos/:fileId": 8,
};

// Empty since 8.1 (18 §H): the search for a sender's name had no index until
// 29 December 2026. Exact, so no scan can hide behind it.
const KNOWN_SCANS: string[] = [];

const lines: string[] = [];
const counts: [string, number, string[]][] = [];
// The reads the main screens make, to check each one's query plan.
interface IRead {
  endpoint: string;
  collection: string;
  method: string;
  args: unknown[];
}
const reads: IRead[] = [];
let reading: string | null = null;

// Stages of a plan, depth first.
const stages = (plan: Record<string, unknown> | undefined): string[] =>
  plan ? [String(plan.stage), ...stages(plan.inputStage as Record<string, unknown>), ...((plan.inputStages as Record<string, unknown>[]) ?? []).flatMap(stages)] : [];

const today = () => zonedTime.calendarDate(new Date(), "Africa/Lagos");
const key = () => crypto.randomUUID();

// The query count the request log line reports for the last such request.
const queriesFor = (method: string, path: string) => {
  const line = [...lines].reverse().find((entry) => entry.startsWith(`[${method}] ${path} `));
  const count = line?.match(/db: \[(\d+) queries/)?.[1];
  if (count === undefined) throw new Error(`No db count logged for ${method} ${path}`);
  return Number(count);
};

// Each request's database commands and their collections, by request id: a
// count alone can't say which one was new (28 December 2026: "POST /buyers"
// was once over its budget and nobody could see why). Names only, no values.
const commandsOf = new Map<string, string[]>();
const watchNames = () => {
  mongoose.connection.getClient().on("commandStarted", ({ commandName, command }) => {
    const id = requestContext.get()?.requestId;
    if (!id) return;
    const on = commandName === "getMore" ? command.collection : command[commandName];
    commandsOf.set(id, [...(commandsOf.get(id) ?? []), typeof on === "string" ? `${commandName} ${on}` : commandName]);
  });
};

// Every call over its budget, with what it asked the database, in order.
const overBudget = (budget: Record<string, number>) =>
  counts.filter(([name, count]) => budget[name] !== undefined && count > budget[name]).map(([name, count, commands]) => `${name}: ${count} > ${budget[name]}: ${commands.join(", ")}`);

let owner: TestAgent;

// Calls the endpoint, checks its status, and records its round trips under `name`.
const call = async (name: string, method: "get" | "post" | "patch" | "put" | "delete", path: string, body?: Record<string, unknown> | Buffer, status = method === "post" ? 201 : 200) => {
  reading = method === "get" ? name : null;
  let req = owner[method](path);
  if (method !== "get") req = req.set("Idempotency-Key", key());
  if (Buffer.isBuffer(body)) req = req.set("Content-Type", "application/octet-stream");
  const res = await (body ? req.send(body) : req);
  expect(res.status, `${name}: ${res.body.description}`).toBe(status);
  reading = null;
  counts.push([name, queriesFor(method.toUpperCase(), path.split("?")[0]), commandsOf.get(res.headers["x-request-id"] as string) ?? []]);
  return res.body.data;
};

// This file's own time limit: 120 s, not the 30 s of every other file. Its
// first test calls about 60 endpoints one after the other with every
// database command watched; alone it takes about 17 s, but beside the other
// test files on this 8 GB machine it went past 30 s twice (24 and 25
// December 2026) and stopped part-way, with no budget over. A longer limit
// only lets it finish; every budget stays as it is.
vi.setConfig({ testTimeout: 120_000 });

describe("database round trips per endpoint (main screens and money actions)", () => {
  beforeAll(async () => {
    config.db.monitorCommands = true;
    await mongoose.disconnect();
    await mongoose.connect(config.db.uri, { ...dbConnectOptions(), monitorCommands: true });
    watchCommands();
    watchNames();
    vi.spyOn(Logging, "info").mockImplementation((message: unknown) => {
      if (typeof message === "string") lines.push(message);
    });
    owner = (await signUpVerified({ organizationName: "Query Budget Co" })).agent;
    mongoose.set("debug", (collection: string, method: string, ...args: unknown[]) => {
      if (reading) reads.push({ endpoint: reading, collection, method, args });
    });
  });

  afterAll(() => {
    mongoose.set("debug", false);
    config.db.monitorCommands = false;
    vi.restoreAllMocks();
    if (process.env.QUERY_COUNTS) process.stdout.write(`\nQUERY COUNTS\n${counts.map(([name, count]) => `${name}\t${count}`).join("\n")}\n`);
  });

  it("each endpoint stays within its budget", async () => {
    // Set-up, as an owner does it (counted too: estates and units are main screens).
    const { estate } = await call("POST /estates", "post", "/api/v1/estates", { name: "Budget Estate", location: { area: "Lekki", city: "Lagos" } });
    const units: string[] = [];
    for (let index = 1; index <= 4; index++) {
      const { unit } = await call("POST /units", "post", "/api/v1/units", { estateId: estate.id, label: `B-${index}`, type: "plot", size: { value: 500, unit: "sqm" }, priceMinor: 10 * M });
      units.push(unit.id);
    }
    // Over 100 plots, so that a list which comes in two pieces shows.
    const many = Array.from({ length: 150 }, (_, index) => ({ label: `M-${index + 1}`, type: "plot", size: { value: 500, unit: "sqm" }, priceMinor: 10 * M }));
    await call("POST /units/many", "post", "/api/v1/units/many", { estateId: estate.id, units: many });
    const manyRows = ((await owner.get(`/api/v1/units?estateId=${estate.id}`)).body.data.units as { id: string; label: string; updatedAt: string }[]).filter((row) => row.label.startsWith("M-"));
    await call("PATCH /units/prices", "patch", "/api/v1/units/prices", { estateId: estate.id, priceMinor: 11 * M, units: manyRows.map(({ id, updatedAt }) => ({ id, updatedAt })) }, 200);
    const buyers: string[] = [];
    for (let index = 1; index <= 4; index++) {
      const { buyer } = await call("POST /buyers", "post", "/api/v1/buyers", { name: `Budget Buyer ${index}`, phone: `0807${String(1_000_000 + index)}`, source: "referral" });
      buyers.push(buyer.id);
    }
    const terms = { depositType: "fixed", depositMinor: 2 * M, instalmentCount: 4, instalmentAmountRule: "equal_split" };
    const saleBody = (index: number) => ({ buyerId: buyers[index], unitId: units[index], saleDate: today(), firstDueDate: zonedTime.addCalendarDays(today(), 30), terms });
    await call("POST /sales/preview", "post", "/api/v1/sales/preview", saleBody(0), 200);
    const sales: string[] = [];
    for (let index = 0; index < 3; index++) sales.push((await call("POST /sales", "post", "/api/v1/sales", saleBody(index))).sale.id);

    // Money actions.
    const record = (saleIndex: number, amountMinor: number) =>
      call("POST /payments", "post", "/api/v1/payments", { buyerId: buyers[saleIndex], saleId: sales[saleIndex], amountMinor, paidAt: today(), method: "bank_transfer", senderName: "Payer" });
    const first = (await record(0, 2 * M)).payment.id;
    await call("POST /payments/:id/confirm", "post", `/api/v1/payments/${first}/confirm`, {}, 200);
    const second = (await record(1, 3 * M)).payment.id;
    await call("POST /payments/:id/confirm", "post", `/api/v1/payments/${second}/confirm`, {}, 200);
    const rejected = (await record(2, 1 * M)).payment.id;
    await call("POST /payments/:id/reject", "post", `/api/v1/payments/${rejected}/reject`, { reason: "Not in the bank statement" }, 200);
    await call("POST /payments/:id/reverse", "post", `/api/v1/payments/${second}/reverse`, { amountMinor: 1 * M, reason: "Cheque part bounced" }, 200);
    // A refund needs credit: an overpaying payment on the first sale (price 10 M, 2 M paid).
    const overpaid = (await record(0, 9 * M)).payment.id;
    await call("POST /payments/:id/confirm", "post", `/api/v1/payments/${overpaid}/confirm`, {}, 200);
    await call("POST /payments/:id/refund", "post", `/api/v1/payments/${overpaid}/refund`, { amountMinor: 1 * M, method: "bank_transfer", payoutReference: "PAYOUT-1", paidOutAt: today(), reason: "Overpaid" }, 200);
    const change = { priceMinor: 11 * M, firstDueDate: zonedTime.addCalendarDays(today(), 60), terms: { ...terms, depositMinor: 0, instalmentCount: 3 } };
    await call("POST /sales/:id/plan-change/preview", "post", `/api/v1/sales/${sales[1]}/plan-change/preview`, change, 200);
    await call("POST /sales/:id/plan-change", "post", `/api/v1/sales/${sales[1]}/plan-change`, { ...change, reason: "Agreed a longer plan" }, 200);
    await call("POST /sales/:id/cancel", "post", `/api/v1/sales/${sales[2]}/cancel`, { reason: "Buyer withdrew", buyerStage: "negotiation" }, 200);

    // 5c: a pasted bank alert read by AI (the fake provider), then recorded from that read.
    const [year, month, day] = today().split("-");
    const alert = `Credit Alert!\nAmt: NGN1,000,000.00 CR\nDesc: TRF FROM BUDGET BUYER/Plot B-1\nRef: BUDGET0001\nDate: ${day}/${month}/${year} 10:15`;
    const readReceipt = await call("POST /receipts/read", "post", "/api/v1/receipts/read", { text: alert });
    await call("POST /payments (from a receipt read)", "post", "/api/v1/payments", {
      buyerId: buyers[0], saleId: sales[0], amountMinor: 1 * M, paidAt: today(), method: "bank_transfer", senderName: "Budget Buyer", receiptSuggestionId: readReceipt.suggestionId,
    });

    // Safe actions (optimistic in the app).
    await call("POST /buyers/:id/notes", "post", `/api/v1/buyers/${buyers[3]}/notes`, { body: "Called, will visit on Saturday" });
    await call("PATCH /buyers/:id/stage", "patch", `/api/v1/buyers/${buyers[3]}/stage`, { stage: "contacted" });

    // The main screens' reads.
    await call("GET /auth/me", "get", "/api/v1/auth/me");
    await call("GET /organizations/current/market", "get", "/api/v1/organizations/current/market");
    await call("GET /dashboard", "get", "/api/v1/dashboard");
    await call("GET /buyers", "get", "/api/v1/buyers");
    await call("GET /buyers/:id", "get", `/api/v1/buyers/${buyers[0]}`);
    await call("GET /buyers/:id/timeline", "get", `/api/v1/buyers/${buyers[0]}/timeline`);
    await call("GET /sales?buyerId", "get", `/api/v1/sales?buyerId=${buyers[0]}`);
    await call("GET /sales/:id", "get", `/api/v1/sales/${sales[0]}`);
    await call("GET /sales/:id/payments", "get", `/api/v1/sales/${sales[0]}/payments`);
    await call("GET /payments?list", "get", "/api/v1/payments?list=verification");
    await call("GET /payments/:id", "get", `/api/v1/payments/${first}`);
    const issued = (await call("POST /payments/:id/issued-receipts", "post", `/api/v1/payments/${first}/issued-receipts`, {})).receipt;
    await call("GET /payments/:id/issued-receipts", "get", `/api/v1/payments/${first}/issued-receipts`);
    await call("GET /issued-receipts/:id", "get", `/api/v1/issued-receipts/${issued.id}`);
    await call("GET /search", "get", "/api/v1/search?q=Budget");
    expect((await call("GET /search (a receipt's number)", "get", `/api/v1/search?q=${issued.number}`)).receipts).toMatchObject([{ id: issued.id }]);
    await call("GET /issued-receipts/:id/file", "get", `/api/v1/issued-receipts/${issued.id}/file`);
    // The buyer's statement (7b.5).
    await call("GET /buyers/:id/statement", "get", `/api/v1/buyers/${buyers[0]}/statement`);
    const { statement } = await call("POST /buyers/:id/statements", "post", `/api/v1/buyers/${buyers[0]}/statements`, {});
    await call("GET /buyers/:id/statements/:id/file", "get", `/api/v1/buyers/${buyers[0]}/statements/${statement.id}/file`);
    const given = { key: key(), purpose: "buyer_statement", channel: "shared", words: "Statement.", source: "template", edited: false, statementId: statement.id };
    await call("POST /buyers/:id/messages/opened (a statement)", "post", `/api/v1/buyers/${buyers[0]}/messages/opened`, given);
    await call("POST /buyers/:id/messages/answer (a statement)", "post", `/api/v1/buyers/${buyers[0]}/messages/answer`, { key: given.key, answer: "sent", followUp: { choice: "keep" } });
    // The company's logo (7b.4), and the file of a receipt that has one.
    const logo = await sharp({ create: { width: 600, height: 200, channels: 3, background: "#1a5c48" } }).png().toBuffer();
    await call("POST /organizations/current/logo", "post", "/api/v1/organizations/current/logo", logo);
    await call("GET /organizations/current/logo", "get", "/api/v1/organizations/current/logo");
    const withLogo = (await owner.post(`/api/v1/payments/${overpaid}/issued-receipts`).send({})).body.data.receipt;
    await call("GET /issued-receipts/:id/file (with a logo)", "get", `/api/v1/issued-receipts/${withLogo.id}/file`);
    await call("DELETE /organizations/current/logo", "delete", "/api/v1/organizations/current/logo");
    // Shared with the buyer, then no longer true.
    const share = { key: key(), purpose: "payment_receipt", channel: "shared", words: `Payment receipt ${issued.number}.`, source: "template", edited: false, issuedReceiptId: issued.id };
    await call("POST /buyers/:id/messages/opened (a receipt)", "post", `/api/v1/buyers/${buyers[0]}/messages/opened`, share);
    await call("POST /buyers/:id/messages/answer (a receipt)", "post", `/api/v1/buyers/${buyers[0]}/messages/answer`, { key: share.key, answer: "sent", followUp: { choice: "keep" } });
    await call("GET /buyers/:id/timeline (with a receipt)", "get", `/api/v1/buyers/${buyers[0]}/timeline`);
    await call("POST /payments/:id/reverse (the stage goes back)", "post", `/api/v1/payments/${first}/reverse`, { amountMinor: 1 * M, reason: "Bank recall" }, 200);
    expect((await call("GET /payments/:id (corrected)", "get", `/api/v1/payments/${first}`)).receiptsToTell).toHaveLength(1);
    await call("GET /payments/:id/issued-receipts (no longer true)", "get", `/api/v1/payments/${first}/issued-receipts`);
    expect((await call("GET /buyers/:id", "get", `/api/v1/buyers/${buyers[0]}`)).receiptsToTell).toHaveLength(1);
    await call("POST /issued-receipts/:id/told", "post", `/api/v1/issued-receipts/${issued.id}/told`, {});
    await call("GET /collections", "get", "/api/v1/collections");
    await call("GET /estates", "get", "/api/v1/estates");
    await call("GET /estates/:id", "get", `/api/v1/estates/${estate.id}`);
    await call("GET /units", "get", `/api/v1/units?estateId=${estate.id}`);
    await call("GET /payment-plans", "get", `/api/v1/payment-plans?estateId=${estate.id}`);
    await call("GET /property-info", "get", `/api/v1/property-info?estateId=${estate.id}`);

    // An import in review (the clean sample), as its screens read it.
    const csv = fs.readFileSync(path.resolve(__dirname, "../fixtures/import/ledger-clean.csv"));
    const uploaded = await owner.post("/api/v1/imports").query({ estateId: estate.id, kind: "sheet", name: "ledger-clean.csv" }).set("Content-Type", "application/octet-stream").send(csv);
    expect(uploaded.status, uploaded.body.description).toBe(201);
    const importId = uploaded.body.data.batch.id;
    await importJobs.drain();
    const proposed = (await owner.get(`/api/v1/imports/${importId}`)).body.data.batch;
    const blocks = proposed.mapping.blocks.map((block: { block: number; columns: { column: string; field: string }[] }) => ({ block: block.block, columns: block.columns.map(({ column, field }) => ({ column, field })) }));
    expect((await owner.put(`/api/v1/imports/${importId}/mapping`).send({ dateOrder: proposed.dateOrder, blocks })).status).toBe(202);
    await importJobs.drain();
    await call("GET /imports", "get", "/api/v1/imports");
    await call("GET /imports/:id", "get", `/api/v1/imports/${importId}`);
    await call("GET /imports/:id/rows", "get", `/api/v1/imports/${importId}/rows?confidence=check`);

    // The public estate page (no sign-in).
    const draft = (await owner.post("/api/v1/property-info").send({ estateId: estate.id })).body.data.version.id;
    await owner.patch(`/api/v1/property-info/${draft}`).send({ content: { prices: [{ unitType: "plot", priceMinor: 10 * M }], paymentPlans: [], titleDocuments: [], infrastructure: [], inspection: { days: [], videoAvailable: false }, approvedOffers: [], faqs: [] } });
    await owner.patch(`/api/v1/property-info/${draft}/approve`);
    const slug = (await owner.patch(`/api/v1/estates/${estate.id}/page`).send({ published: true })).body.data.estate.page.url.split("/e/")[1];
    const visitor = newAgent();
    const page = await visitor.get(`/api/v1/public/estate-pages/${slug}`);
    expect(page.status).toBe(200);
    counts.push(["GET /public/estate-pages/:slug", queriesFor("GET", `/api/v1/public/estate-pages/${slug}`), commandsOf.get(page.headers["x-request-id"] as string) ?? []]);

    // 5d: a buyer with 20,000 imported messages (the most one import saves).
    const { buyer: chatBuyer } = await owner.post("/api/v1/buyers").set("Idempotency-Key", key()).send({ name: "Budget Chat Buyer", phone: "08079000001", source: "referral" }).then((res) => res.body.data);
    const pad = (value: number) => String(value).padStart(2, "0");
    const chatLines: string[] = [];
    for (let index = 0; index < 20_000; index++) {
      const at = new Date(Date.UTC(2025, 0, 1, 8) + index * 30 * 60_000);
      const stamp = `[${pad(at.getUTCDate())}/${pad(at.getUTCMonth() + 1)}/${at.getUTCFullYear()}, ${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())}:00]`;
      chatLines.push(`${stamp} ${index % 2 ? "Ada Okafor" : "Budget Chat Buyer"}: Message ${index + 1} about the plot`);
    }
    // The buyer's last message asks to stop: the review has a stop card.
    chatLines[19_998] = chatLines[19_998].replace(/Message 19999 about the plot$/, "please stop messaging me");
    const chatFile = Buffer.from(chatLines.join("\n") + "\n");
    const chatQuery = { buyerId: chatBuyer.id, name: "WhatsApp Chat.txt" };
    reading = null;
    const chatUpload = await owner.post("/api/v1/chat-imports").query(chatQuery).set("Idempotency-Key", key()).set("Content-Type", "application/octet-stream").send(chatFile);
    expect(chatUpload.status, chatUpload.body.description).toBe(201);
    counts.push(["POST /chat-imports", queriesFor("POST", "/api/v1/chat-imports"), commandsOf.get(chatUpload.headers["x-request-id"] as string) ?? []]);
    const chatImport = chatUpload.body.data.chatImport;
    const roles = chatImport.senders.map((sender: { index: number; label: string }) => ({ index: sender.index, role: sender.label === "Ada Okafor" ? "staff" : "buyer" }));
    await call("POST /chat-imports/:id/confirm", "post", `/api/v1/chat-imports/${chatImport.id}/confirm`, { roles }, 202);
    await chatImportJobs.drain();
    await call("GET /chat-imports/:id", "get", `/api/v1/chat-imports/${chatImport.id}`);
    await call("GET /buyers/:id/chat-imports", "get", `/api/v1/buyers/${chatBuyer.id}/chat-imports`);
    const firstPage = await call("GET /buyers/:id/imported-messages", "get", `/api/v1/buyers/${chatBuyer.id}/imported-messages`);
    expect(firstPage.messages).toHaveLength(50);
    await call("GET /buyers/:id/imported-messages (next page)", "get", `/api/v1/buyers/${chatBuyer.id}/imported-messages?cursor=${firstPage.nextCursor}`);
    await call("GET /buyers/:id/timeline (20,000 imported messages)", "get", `/api/v1/buyers/${chatBuyer.id}/timeline`);
    // 5d slice 3: the review's decisions, the opt-out undo and Done.
    const review = (await owner.get(`/api/v1/chat-imports/${chatImport.id}`)).body.data.chatImport;
    const card = (kind: string, flagType?: string) => review.suggestions.find((item: { kind: string; proposal: { flagType?: string } }) => item.kind === kind && (!flagType || item.proposal.flagType === flagType)).id;
    const decide = `/api/v1/chat-imports/${chatImport.id}/suggestions`;
    await call("POST /chat-imports/:id/suggestions/:sid/accept (stage)", "post", `${decide}/${card("stage_change")}/accept`, {}, 200);
    await call("POST /chat-imports/:id/suggestions/:sid/reject", "post", `${decide}/${card("chat_summary")}/reject`, undefined, 200);
    await call("POST /chat-imports/:id/suggestions/:sid/accept (stop request)", "post", `${decide}/${card("chat_flag", "stop_contact")}/accept`, {}, 200);
    await call("POST /buyers/:id/opt-out/undo", "post", `/api/v1/buyers/${chatBuyer.id}/opt-out/undo`, { reason: "Budget check" }, 200);
    await call("POST /chat-imports/:id/done", "post", `/api/v1/chat-imports/${chatImport.id}/done`, undefined, 200);
    // Read again, after the AI was unavailable (a short chat on another buyer).
    const short = await call("POST /chat-imports/paste (read again)", "post", "/api/v1/chat-imports/paste", { buyerId: buyers[2], text: chatLines.slice(0, 40).join("\n").replace(/Budget Chat Buyer/g, "Budget Buyer 3") });
    const shortRoles = short.chatImport.senders.map((sender: { index: number; label: string }) => ({ index: sender.index, role: sender.label === "Ada Okafor" ? "staff" : "buyer" }));
    expect((await owner.post(`/api/v1/chat-imports/${short.chatImport.id}/confirm`).set("Idempotency-Key", key()).send({ roles: shortRoles })).status).toBe(202);
    fakeProvider.script(new LlmError(AiErrorCode.Unavailable, "down"));
    await chatImportJobs.drain();
    await call("POST /chat-imports/:id/read-again", "post", `/api/v1/chat-imports/${short.chatImport.id}/read-again`, undefined, 202);
    await chatImportJobs.drain();

    const pasted = await call("POST /chat-imports/paste", "post", "/api/v1/chat-imports/paste", { buyerId: buyers[3], text: chatLines.slice(0, 40).join("\n").replace(/Budget Chat Buyer/g, "Budget Buyer 4") });
    await call("POST /chat-imports/:id/discard", "post", `/api/v1/chat-imports/${pasted.chatImport.id}/discard`, {}, 200);
    await call("POST /chat-imports/:id/remove", "post", `/api/v1/chat-imports/${chatImport.id}/remove`, { reason: "Budget check" }, 200);

    // 5d slice 4: an inspection's outcome filled in from the rep's note.
    const { inspection } = await call("POST /inspections", "post", "/api/v1/inspections", { buyerId: buyers[3], estateId: estate.id, type: "physical", scheduledAt: new Date(Date.now() + 86_400_000).toISOString() });
    const { draft: outcomeDraft } = await call("POST /inspections/:id/outcome-draft", "post", `/api/v1/inspections/${inspection.id}/outcome-draft`, { note: "liked plot B-2, worried about road, call next week" });
    await call("PATCH /inspections/:id/status (with a draft)", "patch", `/api/v1/inspections/${inspection.id}/status`, {
      status: "completed",
      outcome: {
        interestLevel: outcomeDraft.proposal.interestLevel ?? "medium",
        objections: outcomeDraft.proposal.objections,
        notes: outcomeDraft.proposal.notes ?? "",
        unitIdsOfInterest: outcomeDraft.proposal.units.map((unit: { id: string }) => unit.id),
        repNote: "liked plot B-2, worried about road, call next week",
      },
      outcomeSuggestionId: outcomeDraft.suggestionId,
    });

    // Phase 6: a rep's list with every kind of read, then the Owner's own.
    const rep = await inviteSalesRep(owner);
    const daily = async (name: string, body: Record<string, unknown>, assigned = true) =>
      (await call("POST /buyers (daily list)", "post", "/api/v1/buyers", { name: `${name} ${assigned}`, phone: `0806${String(1_000_000 + counts.length)}`, source: "referral", ...(assigned && { assignedUserId: rep.user.id }), ...body })).buyer.id as string;
    for (const assigned of [true, false]) {
      const visitor = await daily("Daily Visit", {}, assigned);
      await call("POST /inspections", "post", "/api/v1/inspections", { buyerId: visitor, estateId: estate.id, unitId: units[3], type: "physical", scheduledAt: new Date(Date.now() + 86_400_000).toISOString() });
      const called = await daily("Daily Call", {}, assigned);
      await call("POST /buyers/:id/calls", "post", `/api/v1/buyers/${called}/calls`, { direction: "outbound", outcome: "no_answer", startedAt: new Date().toISOString() });
      const debtor = await daily("Daily Debt", {}, assigned);
      const { unit } = await call("POST /units (daily list)", "post", "/api/v1/units", { estateId: estate.id, label: assigned ? "D-1" : "D-2", type: "plot", size: { value: 500, unit: "sqm" }, priceMinor: 10 * M });
      const debt = await call("POST /sales (daily list)", "post", "/api/v1/sales", { buyerId: debtor, unitId: unit.id, saleDate: zonedTime.addCalendarDays(today(), -10), firstDueDate: zonedTime.addCalendarDays(today(), 30), terms });
      await call("POST /payments (daily list)", "post", "/api/v1/payments", { buyerId: debtor, saleId: debt.sale.id, amountMinor: 1 * M, paidAt: today(), method: "bank_transfer", senderName: "Payer" });
    }
    const asOwner = owner;
    owner = rep.agent;
    const repList = await call("GET /daily-list (rep)", "get", "/api/v1/daily-list");
    expect(repList.total).toBe(3);
    const debtRow = repList.rows.find((row: { reason: string }) => row.reason === "instalment_overdue");
    await call("POST /inspections", "post", "/api/v1/inspections", { buyerId: debtRow.buyer.id, estateId: estate.id, unitId: units[3], type: "physical", scheduledAt: new Date(Date.now() + 2 * 86_400_000).toISOString() });
    await call("POST /buyers/:id/calls", "post", `/api/v1/buyers/${debtRow.buyer.id}/calls`, { direction: "outbound", outcome: "answered", startedAt: new Date().toISOString() });
    const opened = await call("GET /daily-list/buyers/:id", "get", `/api/v1/daily-list/buyers/${debtRow.buyer.id}`);
    expect(opened.brief.map((line: { line: string }) => line.line)).toEqual(["last_contact", "next_inspection", "overdue"]);
    const sendKey = key();
    const message = { key: sendKey, purpose: "instalment_overdue", channel: "whatsapp", words: "Good day", source: "template", edited: false };
    await call("POST /buyers/:id/messages/opened", "post", `/api/v1/buyers/${debtRow.buyer.id}/messages/opened`, message);
    const { eventId } = await call("POST /buyers/:id/messages/answer", "post", `/api/v1/buyers/${debtRow.buyer.id}/messages/answer`, {
      key: sendKey,
      answer: "sent",
      followUp: { choice: "set", nextAction: "Check if the payment came in", nextActionAt: new Date(Date.now() + 3 * 86_400_000).toISOString() },
    });
    await call("POST /buyers/:id/messages/:eventId/not-sent", "post", `/api/v1/buyers/${debtRow.buyer.id}/messages/${eventId}/not-sent`, {});
    const written = await call("POST /buyers/:id/message-drafts", "post", `/api/v1/buyers/${debtRow.buyer.id}/message-drafts`, { purpose: "follow_up", language: "en" });
    expect(written.draft.text).toContain("Good day Daily");
    await call("POST /buyers/:id/message-drafts (asked again)", "post", `/api/v1/buyers/${debtRow.buyer.id}/message-drafts`, { purpose: "follow_up", language: "en" });
    await call("GET /metrics/sales (rep)", "get", "/api/v1/metrics/sales");
    await call("GET /metrics/collections (rep)", "get", "/api/v1/metrics/collections");
    await call("GET /metrics/rows (enquiries, rep)", "get", "/api/v1/metrics/rows?metric=enquiries");
    await call("GET /dashboard (rep)", "get", "/api/v1/dashboard");
    owner = asOwner;
    await call("GET /daily-list (Owner)", "get", "/api/v1/daily-list");

    // Phase 7: every section, with every kind of record above behind it.
    await call("GET /metrics/sales", "get", `/api/v1/metrics/sales?from=${zonedTime.addCalendarDays(today(), -30)}`);
    await call("GET /metrics/rows (enquiries)", "get", "/api/v1/metrics/rows?metric=enquiries");
    await call("GET /metrics/rows (purchases)", "get", "/api/v1/metrics/rows?metric=purchases");
    await call("GET /metrics/collections", "get", `/api/v1/metrics/collections?from=${zonedTime.addCalendarDays(today(), -30)}`);
    await call("GET /metrics/reps", "get", `/api/v1/metrics/reps?from=${zonedTime.addCalendarDays(today(), -30)}`);
    // A campaign that brought somebody, so its costs are worked out too.
    const { campaign } = (await owner.post("/api/v1/campaigns").set("Idempotency-Key", key()).send({ name: "Budget Campaign", platform: "facebook", destinationChannel: "whatsapp", destinationPhone: "0803 100 2000", leadCaptureMethod: "tracked_link", adSpendMinor: M })).body.data;
    expect((await owner.post("/api/v1/buyers").set("Idempotency-Key", key()).send({ name: "Budget Lead", phone: "08079000002", source: "facebook", campaignId: campaign.id })).status).toBe(201);
    await call("GET /metrics/sources", "get", `/api/v1/metrics/sources?from=${zonedTime.addCalendarDays(today(), -30)}`);
    await call("GET /metrics/ai", "get", `/api/v1/metrics/ai?from=${zonedTime.addCalendarDays(today(), -30)}`);
    const { lastMonth } = await call("GET /metrics/baselines", "get", "/api/v1/metrics/baselines");
    await call("PUT /metrics/baselines/:month", "put", `/api/v1/metrics/baselines/${lastMonth}`, { version: 0, metrics: { enquiries: 5 } });
    await call("GET /metrics/rows (collected)", "get", "/api/v1/metrics/rows?metric=collected");
    await call("GET /metrics/rows (overdue)", "get", "/api/v1/metrics/rows?metric=overdue");

    // Last, so its 50 buyers make no list above longer.
    // A group day (7b.6): made, filled, changed, one buyer off, called off.
    const dayBody = { startsAt: new Date(Date.now() + 5 * 86_400_000).toISOString(), meetingPoint: "Main gate", inChargeUserId: (await owner.get("/api/v1/auth/me")).body.data.user.id, seats: 90 };
    const { day: groupDay } = await call("POST /inspection-days", "post", "/api/v1/inspection-days", { estateId: estate.id, ...dayBody });
    const visitors: string[] = [];
    for (let index = 0; index < 50; index++) visitors.push((await owner.post("/api/v1/buyers").send({ name: `Budget Visitor ${index}`, phone: `0806${String(1_000_000 + index)}`, source: "referral" })).body.data.buyer.id);
    // The first already has a visit there that week, so it is moved.
    expect((await owner.post("/api/v1/inspections").send({ buyerId: visitors[0], estateId: estate.id, type: "physical", scheduledAt: new Date(Date.now() + 4 * 86_400_000).toISOString() })).status).toBe(201);
    await call("POST /inspection-days/:id/buyers (50)", "post", `/api/v1/inspection-days/${groupDay.id}/buyers`, { buyers: visitors.map((buyerId, index) => ({ buyerId, ...(!index && { earlierVisit: "move" }) })) });
    await call("PATCH /inspection-days/:id/buyers/:buyerId", "patch", `/api/v1/inspection-days/${groupDay.id}/buyers/${visitors[1]}`, { guests: 2 });
    await call("POST /inspection-days/:id/buyers/:buyerId/take-off", "post", `/api/v1/inspection-days/${groupDay.id}/buyers/${visitors[2]}/take-off`, {});
    await call("GET /inspection-days", "get", "/api/v1/inspection-days");
    await call("GET /inspection-days/:id", "get", `/api/v1/inspection-days/${groupDay.id}`);
    // 7b.8: somebody asked, somebody told, a reminder that names the meeting point.
    const invited = (await owner.post("/api/v1/buyers").send({ name: "Budget Invited", phone: "08068000001", source: "referral" })).body.data.buyer.id;
    const invitation = await call("GET /inspection-days/:id/buyers/:buyerId/message", "get", `/api/v1/inspection-days/${groupDay.id}/buyers/${invited}/message`);
    const inviteKey = key();
    await call("POST /buyers/:id/messages/opened (a group day)", "post", `/api/v1/buyers/${invited}/messages/opened`, { key: inviteKey, purpose: "day_invitation", channel: "whatsapp", words: invitation.message.texts[0].text, source: "template", edited: false, inspectionDayId: groupDay.id, dayVersion: invitation.dayVersion });
    await call("POST /buyers/:id/messages/answer (a group day)", "post", `/api/v1/buyers/${invited}/messages/answer`, { key: inviteKey, answer: "sent", followUp: { choice: "keep" } });
    await call("GET /daily-list/buyers/:id (on a group day)", "get", `/api/v1/daily-list/buyers/${visitors[1]}`);
    await call("PATCH /inspection-days/:id", "patch", `/api/v1/inspection-days/${groupDay.id}`, { ...dayBody, startsAt: new Date(Date.now() + 6 * 86_400_000).toISOString(), version: 1 });
    await call("GET /inspection-days/:id (some to be told)", "get", `/api/v1/inspection-days/${groupDay.id}`);
    await call("POST /inspection-days/:id/buyers/:buyerId/told", "post", `/api/v1/inspection-days/${groupDay.id}/buyers/${visitors[1]}/told`, { version: 2 });
    await call("POST /inspection-days/:id/cancel", "post", `/api/v1/inspection-days/${groupDay.id}/cancel`, { reason: "Rain" });

    // On the day (7b.7): a mark, an undo, an arrival, closing with 50 left.
    const { day: gateDay } = (await owner.post("/api/v1/inspection-days").send({ estateId: estate.id, ...dayBody, startsAt: new Date().toISOString() })).body.data;
    const gateUrl = `/api/v1/inspection-days/${gateDay.id}`;
    expect((await owner.post(`${gateUrl}/buyers`).send({ buyers: visitors.map((buyerId) => ({ buyerId, earlierVisit: "keep_both" })) })).status).toBe(201);
    const tap = (buyerId: string) => ({ buyerId, mark: "came", seen: "scheduled", tappedAgoMs: 0 });
    await call("POST /inspection-days/:id/marks", "post", `${gateUrl}/marks`, tap(visitors[3]));
    await call("GET /inspection-days/:id (somebody came)", "get", gateUrl);
    await call("POST /inspection-days/:id/buyers/:buyerId/undo", "post", `${gateUrl}/buyers/${visitors[3]}/undo`, { seen: "completed" });
    await call("PATCH /inspection-days/:id/gate", "patch", `${gateUrl}/gate`, { userId: dayBody.inChargeUserId });
    await call("POST /inspection-days/:id/arrivals/find", "post", `${gateUrl}/arrivals/find`, { phone: "08061000004" }, 200);
    await call("POST /inspection-days/:id/arrivals", "post", `${gateUrl}/arrivals`, { phone: "08069000001", name: "Budget Arrival", source: "walk_in", guests: 1 });
    await call("POST /inspection-days/:id/close", "post", `${gateUrl}/close`, { markRest: true });
    await call("POST /inspection-days/:id/reopen", "post", `${gateUrl}/reopen`, {});
    const arrived = (await owner.get(gateUrl)).body.data.buyers.find((row: { status: string }) => row.status === "completed");
    await call("PATCH /inspections/:id/outcome", "patch", `/api/v1/inspections/${arrived.inspectionId}/outcome`, { outcome: { notes: "Liked it" } });

    // A buyer who paid; the money went back since.
    const gone = (await call("POST /buyers", "post", "/api/v1/buyers", { name: "Budget Leaver", phone: "08071119999", source: "referral" })).buyer;
    const slip = (await owner.post("/api/v1/files/receipts").set("Content-Type", "image/png").send(logo)).body.data.file.id;
    const theirs = (await call("POST /payments", "post", "/api/v1/payments", { method: "bank_transfer", buyerId: gone.id, amountMinor: 1_000 * NAIRA, paidAt: "2026-12-01", senderName: "Leaver Sender", receiptFileId: slip })).payment;
    await call("POST /payments/:id/confirm", "post", `/api/v1/payments/${theirs.id}/confirm`, {}, 200);
    await call("POST /payments/:id/reverse", "post", `/api/v1/payments/${theirs.id}/reverse`, { amountMinor: 1_000 * NAIRA, reason: "Taken back" }, 200);
    const { version } = await call("GET /buyers/:id/removal", "get", `/api/v1/buyers/${gone.id}/removal`);
    await call("POST /buyers/:id/removal", "post", `/api/v1/buyers/${gone.id}/removal`, { name: "Budget Leaver", version });
    const { removals } = await call("GET /buyer-removals", "get", "/api/v1/buyer-removals");
    await call("GET /buyer-removals/hidden", "get", "/api/v1/buyer-removals/hidden");
    await call("GET /buyer-removals/gone", "get", `/api/v1/buyer-removals/gone?ids=${gone.id}`);
    const { record: locked } = await call("POST /buyer-removals/:id/open", "post", `/api/v1/buyer-removals/${removals[0].id}/open`, { reason: "To check the budget" }, 200);
    await call("GET /buyer-removals/:id/photos/:fileId", "get", `/api/v1/buyer-removals/${removals[0].id}/photos/${locked.photoIds[0]}`);

    // 8.2: a new company's setup, with everything to read and nothing to skip.
    const settled = owner;
    const fresh = await signUpVerified();
    owner = fresh.agent;
    const { estate: firstEstate } = await call("POST /estates", "post", "/api/v1/estates", { name: "First Estate" });
    await call("POST /units", "post", "/api/v1/units", { estateId: firstEstate.id, label: "A-1", type: "plot", size: { value: 500, unit: "sqm" }, priceMinor: 10 * M });
    await call("GET /setup", "get", "/api/v1/setup");
    await mongoose.connection.db!.collection("organizations").updateOne({ _id: new mongoose.Types.ObjectId(fresh.organization.id) }, { $set: { "setup.startedAt": new Date(Date.now() - 31 * 86_400_000) } });
    await call("GET /setup (after 30 days)", "get", "/api/v1/setup");
    await call("PATCH /setup", "patch", "/api/v1/setup", { step: "team", skipped: true });
    await call("PATCH /auth/me/first-steps", "patch", "/api/v1/auth/me/first-steps", { checklistHidden: true });

    const google = await withTestGoogle();
    const there = async () => (await call("POST /auth/google/start", "post", "/api/v1/auth/google/start", {}, 200)).url as string;
    const back = (url: string) => url.slice("http://localhost:4000".length);
    await call("GET /auth/google/return (to a page)", "get", back(google.approve(await there(), { email: fresh.email, sub: "budget" })), undefined, 303);
    await call("GET /auth/google/pending", "get", "/api/v1/auth/google/pending");
    await mongoose.connection.db!.collection("users").updateOne({ email: fresh.email }, { $set: { googleSub: "budget" } });
    await call("GET /auth/google/return", "get", back(google.approve(await there(), { email: fresh.email, sub: "budget" })), undefined, 303);
    // Joining, from Settings and on the finishing page, and the first password.
    owner = fresh.agent;
    await mongoose.connection.db!.collection("users").updateOne({ email: fresh.email }, { $unset: { googleSub: "" } });
    const joining = (await call("POST /auth/google/join", "post", "/api/v1/auth/google/join", { password: PASSWORD }, 200)).url as string;
    await call("GET /auth/google/return (joining)", "get", back(google.approve(joining, { email: fresh.email, sub: "budget" })), undefined, 303);
    await call("GET /auth/me/ways-in", "get", "/api/v1/auth/me/ways-in");
    await call("POST /auth/google/take-off", "post", "/api/v1/auth/google/take-off", { password: PASSWORD }, 200);
    await call("GET /auth/google/return (to a page)", "get", back(google.approve(await there(), { email: fresh.email, sub: "budget" })), undefined, 303);
    await call("POST /auth/google/finish (the password once)", "post", "/api/v1/auth/google/finish", { password: PASSWORD }, 200);
    owner = newAgent();
    const byGoogle = uniqueEmail("budget-google");
    await call("GET /auth/google/return (to a page)", "get", back(google.approve(await there(), { email: byGoogle, firstName: "Ada", lastName: "Obi" })), undefined, 303);
    await call("POST /auth/google/finish (a new company)", "post", "/api/v1/auth/google/finish", { organizationName: "By Google", country: "NG", currency: "NGN", timezone: "Africa/Lagos" }, 200);
    const { estate: theirFirst } = await call("POST /estates", "post", "/api/v1/estates", { name: "Their First" });
    await call("POST /units", "post", "/api/v1/units", { estateId: theirFirst.id, label: "A-1", type: "plot", size: { value: 500, unit: "sqm" }, priceMinor: 10 * M });
    await call("GET /setup (came by Google)", "get", "/api/v1/setup");
    await owner.post("/api/v1/auth/request-password-reset").send({ email: byGoogle });
    const otp = (await latestEmail(byGoogle))!.code;
    await call("POST /auth/password", "post", "/api/v1/auth/password", { otp, newPassword: PASSWORD, confirmPassword: PASSWORD }, 200);
    await withoutGoogle(google);
    owner = (await signedInPlatformAdmin()).agent;
    await call("GET /platform-admin/organizations/:id/first-hour", "get", `/api/v1/platform-admin/organizations/${fresh.organization.id}/first-hour`);
    owner = settled;

    expect(overBudget(BUDGET)).toEqual([]);
    expect(Object.keys(BUDGET).filter((name) => !counts.some(([counted]) => counted === name))).toEqual([]);
  });

  it("a broken budget names every query the request made", () => {
    const [, count, commands] = counts.find(([name]) => name === "POST /buyers")!;
    expect(commands).toHaveLength(count);
    const [said] = overBudget({ "POST /buyers": count - 1 });
    expect(said).toContain(`POST /buyers: ${count} > ${count - 1}: `);
    expect(said).toContain("insert buyers");
    expect(said).toContain("commitTransaction");
    expect(said).not.toMatch(/Budget Buyer|0807/);
  });

  // Every read of the main screens uses an index: no collection scan (Part B).
  it("the main screens' reads use indexes", async () => {
    const db = mongoose.connection.db!;
    const scans: string[] = [];
    const unread: string[] = [];
    expect(reads.length).toBeGreaterThan(30);
    for (const read of reads) {
      const collection = db.collection(read.collection);
      let plan: Record<string, any>;
      if (read.method === "find" || read.method === "findOne") {
        const [filter, , options] = read.args as [Record<string, unknown>, unknown, Record<string, any> | undefined];
        plan = await collection.find(filter, { sort: options?.sort, limit: options?.limit }).explain("queryPlanner");
      } else if (read.method === "countDocuments") {
        plan = await collection.find(read.args[0] as Record<string, unknown>).explain("queryPlanner");
      } else if (read.method === "distinct") {
        plan = await collection.find(read.args[1] as Record<string, unknown>).explain("queryPlanner");
      } else if (read.method === "aggregate") {
        plan = await collection.aggregate(read.args[0] as Record<string, unknown>[]).explain("queryPlanner");
      } else continue;
      const winning = plan.queryPlanner?.winningPlan ?? plan.stages?.[0]?.$cursor?.queryPlanner?.winningPlan;
      const found = stages(winning?.queryPlan ?? winning);
      if (!found.length) unread.push(`${read.collection}.${read.method}`);
      if (found.includes("COLLSCAN")) scans.push(`${read.endpoint}: ${read.collection}.${read.method} ${JSON.stringify(read.args[0]).slice(0, 160)}`);
    }
    if (process.env.QUERY_COUNTS) process.stdout.write(`\nCOLLECTION SCANS\n${[...new Set(scans)].join("\n")}\n`);
    expect([...new Set(scans)].map((scan) => scan.split(" {")[0])).toEqual(KNOWN_SCANS);
    // Every plan was read (an empty one would hide a scan).
    expect(unread).toEqual([]);
  });

  // The plan above is of an aggregate's first stage. The receipt found by its
  // number brings its buyer, its payment and its other versions with it.
  it("a receipt found by its number reads nothing by scanning, in any of its lookups", async () => {
    const read = reads.find((entry) => entry.endpoint === "GET /search (a receipt's number)" && entry.collection === "issuedreceipts");
    const plan = await mongoose.connection.db!.collection("issuedreceipts").aggregate(read!.args[0] as Record<string, unknown>[]).explain("executionStats");
    const lookups = (plan.stages as Record<string, any>[]).filter((stage) => stage.$lookup);
    expect(lookups.map((stage) => [stage.$lookup.from, Number(stage.collectionScans)])).toEqual([["buyers", 0], ["paymentstates", 0], ["issuedreceipts", 0]]);
  });

  // 13 §4.5: a buyer's main timeline reads at most limit + 1 rows per kind,
  // however many imported messages the buyer has; the imported-messages
  // page reads at most limit + 1 of them.
  it("20,000 imported messages don't make the timeline or the messages view read more", async () => {
    const db = mongoose.connection.db!;
    const examined = async (endpoint: string) => {
      const read = reads.find((entry) => entry.endpoint === endpoint && entry.collection === "timelineevents" && entry.method === "find");
      expect(read, endpoint).toBeDefined();
      // Mongoose logs find as (filter, options).
      const [filter, options] = read!.args as [Record<string, unknown>, Record<string, any> | undefined];
      const plan = await db.collection("timelineevents").find(filter, { sort: options?.sort, limit: options?.limit }).explain("executionStats");
      if (process.env.QUERY_COUNTS) process.stdout.write(`\nREAD ${endpoint} ${JSON.stringify(read!.args).slice(0, 400)}\n`);
      return { docs: plan.executionStats.totalDocsExamined as number, keys: plan.executionStats.totalKeysExamined as number, limit: options?.limit as number };
    };
    const timeline = await examined("GET /buyers/:id/timeline (20,000 imported messages)");
    // limit + 1 rows per main kind at most (three kinds today), plus the index's boundary keys.
    expect(timeline.docs).toBeLessThanOrEqual(timeline.limit * MAIN_TIMELINE_KINDS.length);
    expect(timeline.keys).toBeLessThanOrEqual(timeline.limit * MAIN_TIMELINE_KINDS.length + MAIN_TIMELINE_KINDS.length);
    const page = await examined("GET /buyers/:id/imported-messages (next page)");
    // The page, plus the row the cursor stands on (read and left out).
    expect(page.docs).toBeLessThanOrEqual(page.limit + 1);
  });
});

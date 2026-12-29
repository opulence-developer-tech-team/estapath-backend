import crypto from "node:crypto";
import { Types } from "mongoose";
import TestAgent from "supertest/lib/agent";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AiRun } from "../../src/aiRun/entity";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction } from "../../src/auditEvent/enum";
import { Buyer } from "../../src/buyer/entity";
import { MESSAGE_LIMITS } from "../../src/buyerMessage/constants";
import { IMadeStatement, IPublicStatement, IStatementPaper } from "../../src/buyerStatement/interface";
import { ReceiptReason } from "../../src/issuedReceipt/enum";
import { IPaperRow, IPublicIssuedReceipt } from "../../src/issuedReceipt/interface";
import { issuedReceiptService } from "../../src/issuedReceipt/service";
import { HistoryView } from "../../src/ledger/enum";
import { ledgerHistory } from "../../src/ledger/history";
import { ledgerService } from "../../src/ledger/service";
import { LedgerEntry } from "../../src/ledgerEntry/entity";
import { Organization } from "../../src/organization/entity";
import { Payment } from "../../src/payment/entity";
import { PaymentMethod } from "../../src/payment/enum";
import { PaymentEvent } from "../../src/paymentEvent/entity";
import { PaymentState } from "../../src/paymentState/entity";
import { maskSensitive } from "../../src/receipt/privacy";
import { Sale } from "../../src/sale/entity";
import { SaleAccount } from "../../src/saleAccount/entity";
import { User } from "../../src/user/entity";
import { BuyerSource } from "../../src/buyer/enum";
import { login, newAgent, signedInPlatformAdmin } from "../helpers/api";
import { day, equalTerms, naira, realTime } from "../helpers/ledger";
import { pdfPages, pdfText } from "../helpers/pdf";
import { buildReceiptsWorld, IReceiptsData } from "./dataset";
import { damiWithShared, IExpectedStatement, NO_STATEMENT, ReceiptKey, RECEIPTS, STATEMENTS } from "./expected";

// 17 §C4.4, copied by hand into expected.ts before any of this existed: each
// statement over the API and read back out of its PDF.
let data: IReceiptsData;
const made = {} as Record<ReceiptKey, IPublicIssuedReceipt>;
const agents = {} as Record<"owner" | "ada" | "bayo" | "outsider", TestAgent>;
const NAMES: Record<string, string> = { amaka: "Amaka Obi", sade: "Ṣadé Adéọlá", chike: "Chike Eze", dami: "Dami Ojo" };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const say = (date: string) => `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;
const money = (amount: number) => `₦${amount.toLocaleString("en-US")}`;
const ok = <T extends { status: number; body: any }>(res: T, status = 200) => {
  expect(res.status, res.body.description).toBe(status);
  return res.body.data;
};

const read = async (buyer: Types.ObjectId | string, asOf?: string, agent = agents.owner) => ok(await agent.get(`/api/v1/buyers/${buyer}/statement`).query(asOf ? { asOf } : {})).statement as IPublicStatement;
const make = async (buyer: Types.ObjectId | string, asOf?: string, agent = agents.owner) => ok(await agent.post(`/api/v1/buyers/${buyer}/statements`).send(asOf ? { asOf } : {}), 201).statement as IMadeStatement;
const fileUrl = (buyer: Types.ObjectId | string, id: string) => `/api/v1/buyers/${buyer}/statements/${id}/file`;
const fileOf = async (buyer: Types.ObjectId | string, id: string) => {
  const res = await agents.owner.get(fileUrl(buyer, id)).buffer(true).parse((response, done) => {
    const parts: Buffer[] = [];
    response.on("data", (part: Buffer) => parts.push(part));
    response.on("end", () => done(null, Buffer.concat(parts)));
  });
  expect(res.status).toBe(200);
  expect(res.headers["cache-control"]).toBe("private, no-store");
  return res.body as Buffer;
};
const wordsOf = (paper: IStatementPaper) => [
  paper.forLine, paper.title, paper.asAt, paper.company.name, ...paper.totals.flatMap(({ label, value }) => [label, value]),
  ...paper.sales.flatMap((sale) => [sale.title, ...sale.rows.flatMap(({ label, value }) => [label, value]), ...sale.instalments.map((row) => [row.due, row.amount, row.paid, row.left, row.words].join(" "))]),
  ...paper.payments.map((row) => [row.on, row.how, row.reference, row.amount, row.receipt].filter(Boolean).join(" ")),
  ...paper.corrections, ...paper.held.flatMap(({ label, value }) => [label, value]), ...paper.checking, ...paper.notes,
];
const moneyNow = () =>
  data.world.inOrg(async () => {
    const rest = [];
    for (const model of [Payment, PaymentEvent, PaymentState, LedgerEntry, Sale, SaleAccount]) rest.push(await (model as typeof Payment).find().sort({ _id: 1 }).lean());
    return JSON.stringify([await Buyer.find().sort({ _id: 1 }).select("stage stageChangedAt nextAction nextActionAt").lean(), rest]);
  });

beforeAll(async () => {
  data = await buildReceiptsWorld(async (key, now) => {
    const user = await now.world.inOrg(() => User.findById(now.world.actor._id).then((found) => found!));
    const organization = (await Organization.findById(now.world.organizationId))!;
    made[key] = await now.world.inOrg(() => issuedReceiptService.make(user, organization, String(now.payments[RECEIPTS[key].payment]), key === ReceiptKey.R7c ? ReceiptReason.NamesPlot : undefined));
  });
  realTime();
  for (const [name, email] of [["owner", data.world.ownerEmail], ["ada", data.world.emails.get("Ada")!], ["bayo", data.world.emails.get("Bayo")!], ["outsider", data.other.ownerEmail]] as const) {
    agents[name] = newAgent();
    expect((await login(agents[name], email)).status).toBe(200);
  }
}, 90_000);
afterAll(realTime);

const valueOf = (rows: IPaperRow[], label: string) => rows.find((row) => row.label === label)?.value;
const left = (amount: number) => (amount ? money(amount) : "₦0. Paid in full.");

// The hand-worked answer in the words the statement must use.
const inWords = (expected: IExpectedStatement) => ({
  paid: money(expected.paid),
  paidBack: expected.paidBack ? money(expected.paidBack) : undefined,
  left: expected.sales.some((sale) => sale.left !== null) ? left(expected.left) : undefined,
  held: expected.held ? money(expected.held) : undefined,
  sales: expected.sales.map((sale) => ({
    title: `${sale.plot}, Palm Grove`,
    paid: money(sale.paid),
    left: sale.left === null ? undefined : left(sale.left),
    overdue: sale.overdue && `${money(sale.overdue.amount)} since ${say(sale.overdue.since)}`,
    next: sale.next && `${money(sale.next.amount)} on ${say(sale.next.on)}`,
    paidBack: sale.paidBack && money(sale.paidBack),
    held: sale.held && money(sale.held),
  })),
  corrections: expected.corrections,
  checking: expected.checking.map(({ amount, on }) => `A payment of ${money(amount)} dated ${say(on).slice(0, -5)} is recorded and is being checked. It is not counted above.`),
});
const said = (paper: IStatementPaper) => ({
  paid: valueOf(paper.totals, "Paid in all"),
  paidBack: valueOf(paper.totals, "Paid back to you"),
  left: valueOf(paper.totals, "Left to pay"),
  held: valueOf(paper.totals, "Held for you"),
  sales: paper.sales.map(({ title, rows }) => ({
    title, paid: valueOf(rows, "Paid"), left: valueOf(rows, "Left to pay"), overdue: valueOf(rows, "Overdue"), next: valueOf(rows, "Next payment due"), paidBack: valueOf(rows, "Paid back to you"), held: valueOf(rows, "Held for you"),
  })),
  corrections: paper.corrections,
  checking: paper.checking,
});

describe("each statement says what was worked out by hand (17 §C4.4)", () => {
  for (const expected of STATEMENTS) {
    it(`${expected.buyer}, ${expected.asOf}`, async () => {
      const buyer = data.buyers[expected.buyer];
      const { paper, asOf } = await read(buyer, expected.asOf);
      expect([asOf, paper!.forLine, paper!.asAt]).toEqual([expected.asOf, `For ${NAMES[expected.buyer]}`, `As at ${say(expected.asOf)}`]);
      expect(said(paper!)).toEqual(inWords(expected));
      // The payments listed add up to "Paid in all", the held lines to "Held".
      const total = (values: string[]) => values.reduce((sum, value) => sum + Number(value.replace(/[₦,]/g, "")), 0);
      expect(total(paper!.payments.map((row) => row.amount))).toBe(expected.paid);
      expect(total(paper!.held.map((row) => row.value))).toBe(expected.held);

      const statement = await make(buyer, expected.asOf);
      expect(statement.paper).toEqual(paper);
      const file = await fileOf(buyer, statement.id);
      const text = await pdfText(file);
      for (const words of wordsOf(paper!)) expect(text).toContain(words.normalize("NFC"));
      expect(text).toMatch(/Page 1 of \d/);
      // The same statement is the same file.
      expect(Buffer.compare(await fileOf(buyer, statement.id), file)).toBe(0);
    }, 30_000);
  }

  it("nothing by that day: no statement, in words", async () => {
    for (const { buyer, asOf } of NO_STATEMENT) {
      expect(await read(data.buyers[buyer], asOf)).toMatchObject({ paper: null, why: "This buyer had bought and paid nothing by this day, so there is no statement." });
      expect((await agents.owner.post(`/api/v1/buyers/${data.buyers[buyer]}/statements`).send({ asOf })).status).toBe(409);
    }
  });

  it("each instalment and each payment, with the receipt in force", async () => {
    const { paper } = await read(data.buyers.amaka, "2026-08-20");
    // Plot 4: deposit 4,000,000 and three of 2,000,000; 6,000,000 paid.
    expect(paper!.sales[0].instalments.map((row) => [row.due, row.amount, row.paid, row.left, row.words])).toEqual([
      ["15 June 2026", "₦4,000,000", "₦4,000,000", "₦0", "Paid"],
      ["15 July 2026", "₦2,000,000", "₦2,000,000", "₦0", "Paid"],
      ["15 August 2026", "₦2,000,000", "₦0", "₦2,000,000", "Overdue"],
      ["15 September 2026", "₦2,000,000", "₦0", "₦2,000,000", "Not due yet"],
    ]);
    expect(paper!.sales[1].instalments).toEqual([]);
    expect(paper!.payments).toEqual([
      { on: "15 June 2026", how: "Bank transfer", reference: "REF P1", amount: "₦1,500,000", receipt: made.R1.number },
      { on: "10 July 2026", how: "Bank transfer", reference: "REF P2", amount: "₦4,500,000", receipt: made.R2b.number },
      { on: "20 July 2026", how: "Bank transfer", reference: "REF P4", amount: "₦1,000,000", receipt: made.R4b.number },
    ]);
  });
});

describe("a receipt they hold that is no longer valid (correction 6)", () => {
  // The phone's own record of a receipt shared when it was still true.
  const share = async (receipt: IPublicIssuedReceipt) => {
    const key = crypto.randomUUID();
    const message = { purpose: "payment_receipt", channel: "shared", words: `Payment receipt ${receipt.number}.`, source: "template", edited: false, issuedReceiptId: receipt.id, openedAt: new Date().toISOString() };
    return ok(await agents.ada.post(`/api/v1/buyers/${receipt.buyer.id}/messages/answer`).send({ key, answer: "sent", followUp: { choice: "keep" }, message }), 201).eventId as string;
  };

  it("Dami, 20 August: R10 and R14 shared, then R14 marked not sent; the figures never move", async () => {
    const buyer = data.buyers.dami;
    const without = STATEMENTS.find((row) => row.buyer === "dami")!;
    await share(made.R10);
    const eventId = await share(made.R14);
    const { paper } = await read(buyer, "2026-08-20");
    expect(paper!.corrections).toEqual(damiWithShared(made.R10.number, made.R14.number));
    expect({ ...said(paper!), corrections: [] }).toEqual({ ...inWords(without), corrections: [] });
    // Never where the money went, nor to whom.
    expect(JSON.stringify(paper)).not.toMatch(/Chike|Plot 7|2,000,000|[Ff]ake/);
    // R13 is explained by the line about its payment: it isn't named as well.
    await share(made.R13);
    expect((await read(buyer, "2026-08-20")).paper!.corrections).toEqual(damiWithShared(made.R10.number, made.R14.number));
    // Not on a day before its payment, and alone it makes no statement.
    expect((await read(buyer, "2026-07-31")).paper).toBeNull();
    expect((await read(buyer, "2026-08-09")).paper!.corrections).not.toContain(`Payment receipt ${made.R14.number} is no longer valid.`);

    ok(await agents.ada.post(`/api/v1/buyers/${buyer}/messages/${eventId}/not-sent`).send({}), 201);
    expect((await read(buyer, "2026-08-20")).paper!.corrections).toEqual(damiWithShared(made.R10.number, "").slice(0, 2));
  });

  it("one with a newer receipt in its place isn't named", async () => {
    await share(made.R2);
    await share(made.R4);
    expect((await read(data.buyers.amaka, "2026-08-20")).paper!.corrections).toEqual(STATEMENTS.find((row) => row.buyer === "amaka" && row.asOf === "2026-08-20")!.corrections);
  });
});

describe("made, and still what the ledger says", () => {
  const payment = async (buyer: Types.ObjectId, amount: number, reference: string) => {
    const { world } = data;
    const row = await world.inOrg(() => ledgerService.recordPayment(world.actor, { amountMinor: naira(amount), paidAt: day("2026-08-15"), method: PaymentMethod.Cash, reference, buyerId: String(buyer) }));
    await world.inOrg(() => ledgerService.confirm(world.actor, { paymentId: String(row._id) }));
    return row._id;
  };

  it("a payment confirmed since: the old file and message are refused in words, and a new one is made", async () => {
    const buyer = await data.world.buyer({ name: "Efe Okoro", source: BuyerSource.Referral, rep: data.reps.ada, on: "2026-08-15 09:00" });
    realTime();
    await payment(buyer, 100_000, "CASH A");
    const first = await make(buyer);
    await payment(buyer, 50_000, "CASH B");
    const res = await agents.owner.get(fileUrl(buyer, first.id));
    expect([res.status, res.body.description]).toEqual([409, "This buyer's account has changed since the statement was made. Make it again."]);
    const body = { key: crypto.randomUUID(), purpose: "buyer_statement", channel: "shared", words: "Statement.", source: "template", edited: false };
    expect((await agents.ada.post(`/api/v1/buyers/${buyer}/messages/opened`).send({ ...body, statementId: first.id })).status).toBe(409);
    const second = await make(buyer);
    ok(await agents.ada.post(`/api/v1/buyers/${buyer}/messages/opened`).send({ ...body, statementId: second.id }), 201);
    expect(valueOf(second.paper.totals, "Paid in all")).toBe("₦150,000");
  });

  it("a reference the filter would change is left off, whole (correction 2)", async () => {
    const buyer = await data.world.buyer({ name: "Ireti Bello", source: BuyerSource.Referral, rep: data.reps.ada, on: "2026-08-15 09:10" });
    realTime();
    for (const [index, reference] of ["TRF 0123456789", "5399 8300 0000 0008", "BVN 22212345678", "FBN 8812"].entries()) await payment(buyer, 10_000 + index, reference);
    const { id, paper } = await make(buyer);
    expect(paper.payments.map((row) => row.reference)).toEqual([undefined, undefined, undefined, "FBN 8812"]);
    const text = await pdfText(await fileOf(buyer, id));
    expect(text).not.toMatch(/number removed|0123456789|5399|22212345678/);
  });
});

describe("given to the buyer (17 §A6)", () => {
  const body = (statement: IMadeStatement, extra: Record<string, unknown> = {}) => ({ purpose: "buyer_statement", channel: "shared", words: `Statement as at ${statement.asOf}.`, source: "template", edited: false, statementId: statement.id, ...extra });
  const opened = (buyer: Types.ObjectId, key: string, message: Record<string, unknown>) => agents.ada.post(`/api/v1/buyers/${buyer}/messages/opened`).send({ key, ...message });
  const answer = (buyer: Types.ObjectId, key: string, answered = "sent", choice = "keep") => agents.ada.post(`/api/v1/buyers/${buyer}/messages/answer`).send({ key, answer: answered, ...(answered === "sent" && { followUp: { choice } }) });
  const messages = async (buyer: Types.ObjectId) => (ok(await agents.ada.get(`/api/v1/buyers/${buyer}/timeline`)).events as Record<string, any>[]).filter((event) => event.message?.purpose === "buyer_statement");

  it("nothing is recorded until 'Yes'; then the day, on the timeline and in the activity log, without the name", async () => {
    const buyer = data.buyers.amaka;
    const before = await moneyNow();
    const statement = await make(buyer, "2026-08-20", agents.ada);
    const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
    ok(await opened(buyer, first, body(statement)), 201);
    expect(await messages(buyer)).toEqual([]);
    ok(await answer(buyer, first, "not_sent"), 201);
    expect(await messages(buyer)).toEqual([]);

    ok(await opened(buyer, second, body(statement)), 201);
    expect((await answer(buyer, second, "sent", "tomorrow")).status).toBe(400);
    ok(await answer(buyer, second), 201);
    ok(await answer(buyer, second), 201);
    expect(await messages(buyer)).toMatchObject([{ message: { statementOn: "2026-08-20", channel: "shared" } }]);
    expect(await moneyNow()).toBe(before);
    const events = await data.world.inOrg(() => AuditEvent.find({ entityId: buyer, action: { $in: [AuditAction.StatementMade, AuditAction.StatementShared] } }).sort({ _id: -1 }).limit(2).lean());
    expect(events.map((event) => event.action)).toEqual([AuditAction.StatementShared, AuditAction.StatementMade]);
    expect(events[0].details).toMatchObject({ asOf: "2026-08-20", statementId: statement.id });
    expect(events[1].details).toMatchObject({ asOf: "2026-08-20", paidMinor: naira(7_000_000), paidBackMinor: naira(600_000), leftMinor: naira(4_000_000), heldMinor: naira(400_000) });
    expect(JSON.stringify(events)).not.toContain("Amaka");
    expect(await data.world.inOrg(() => AiRun.countDocuments())).toBe(0);
  });

  it("a buyer who asked not to be contacted: made and downloaded always, sent only with the tick, each time", async () => {
    const buyer = data.buyers.sade;
    await data.world.inOrg(() => Buyer.updateOne({ _id: buyer }, { $set: { optedOut: true, optedOutAt: new Date(Date.now() - 60_000) } }));
    const statement = await make(buyer, "2026-08-20", agents.ada);
    expect(statement.message!.optedOut).toBe(true);
    await fileOf(buyer, statement.id);
    const key = crypto.randomUUID();
    expect((await opened(buyer, key, body(statement))).status).toBe(409);
    ok(await opened(buyer, key, body(statement, { buyerAsked: true })), 201);
    ok(await answer(buyer, key), 201);
    expect(await messages(buyer)).toMatchObject([{ message: { buyerAsked: true } }]);
    expect((await opened(buyer, crypto.randomUUID(), body(statement))).status).toBe(409);
  });

  it("as text: every figure in both languages survives the privacy filter, and fits", async () => {
    for (const { buyer, asOf } of STATEMENTS) {
      const { paper, message } = await make(data.buyers[buyer], asOf);
      expect(message!.texts.map(({ code }) => code)).toEqual(["en", "pcm"]);
      for (const { text } of message!.texts) {
        expect(maskSensitive(text, { keepPhones: true })).toMatchObject({ text, removed: 0 });
        expect(text.length).toBeLessThanOrEqual(MESSAGE_LIMITS.paperText);
        for (const words of [...paper.totals.map((row) => row.value), ...paper.corrections, ...paper.checking]) expect(text).toContain(words);
      }
    }
  }, 30_000);

  it("refuses another buyer's statement, and a statement's id on a receipt", async () => {
    const statement = await make(data.buyers.amaka, "2026-08-20");
    expect((await opened(data.buyers.dami, crypto.randomUUID(), body(statement))).status).toBe(404);
    expect((await opened(data.buyers.amaka, crypto.randomUUID(), body(statement, { purpose: "payment_receipt" }))).status).toBe(400);
    expect((await agents.owner.get(fileUrl(data.buyers.dami, statement.id))).status).toBe(404);
  });
});

describe("who may (17 §A7)", () => {
  it("a buyer's own rep may; another rep and another company find nothing; signed out and support are refused", async () => {
    const support = await signedInPlatformAdmin();
    const { id } = await make(data.buyers.amaka, "2026-08-20");
    const routes: [string, (agent: TestAgent) => PromiseLike<{ status: number }>, number][] = [
      ["read", (agent) => agent.get(`/api/v1/buyers/${data.buyers.amaka}/statement`), 200],
      ["make", (agent) => agent.post(`/api/v1/buyers/${data.buyers.amaka}/statements`).send({}), 201],
      ["file", (agent) => agent.get(fileUrl(data.buyers.amaka, id)), 200],
    ];
    for (const [name, ask, good] of routes) {
      const found = [];
      for (const agent of [agents.ada, agents.bayo, agents.outsider, newAgent(), support.agent]) found.push((await ask(agent)).status);
      expect(found, name).toEqual([good, 404, 404, 401, 401]);
    }
  });

  it("needs an Idempotency-Key and a real day, today or before", async () => {
    const url = `/api/v1/buyers/${data.buyers.amaka}`;
    expect((await agents.owner.post(`${url}/statements`).set("Idempotency-Key", "").send({})).status).toBe(400);
    expect((await agents.owner.get(`${url}/statement?asOf=2026-02-31x`)).status).toBe(400);
    expect((await agents.owner.get(`${url}/statement?asOf=2999-01-01`)).status).toBe(400);
  });
});

describe("any company, and a long one", () => {
  // A small repeatable generator: the same companies on every run.
  const seeded = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

  it("every sale on a statement equals the sale page to the kobo, and money in equals money out", async () => {
    const { world } = data;
    const random = seeded(20261228);
    const pick = (from: number, to: number) => from + Math.floor(random() * (to - from + 1));
    for (let company = 0; company < 6; company++) {
      const buyer = await world.buyer({ name: `Any Buyer ${company}`, source: BuyerSource.Referral, on: "2026-05-03 09:00" });
      const sales: Types.ObjectId[] = [];
      for (let count = pick(1, 2); count > 0; count--) {
        sales.push(await world.sale({ buyer, on: "2026-05-10 10:00", saleDate: "2026-05-10", price: pick(1_000_000, 9_000_000), deposit: pick(100_000, 900_000), instalments: pick(1, 6), firstDue: "2026-06-10" }));
      }
      realTime();
      for (let count = pick(2, 6); count > 0; count--) {
        const amountMinor = pick(10_000_000, 400_000_000);
        const row = await world.inOrg(() => ledgerService.recordPayment(world.actor, { amountMinor, paidAt: day(`2026-0${pick(5, 8)}-${pick(11, 28)}`), method: PaymentMethod.Cash, reference: `ANY ${company}-${count}`, buyerId: String(buyer), saleId: String(sales[pick(0, sales.length - 1)]) }));
        await world.inOrg(() => ledgerService.confirm(world.actor, { paymentId: String(row._id) }));
        if (random() < 0.4) await world.inOrg(() => ledgerService.reverse(world.actor, { paymentId: String(row._id), amountMinor: pick(1, amountMinor), reason: "Bank recall" }));
      }
      for (const asOf of ["2026-06-15", "2026-07-20", "2026-12-01"]) {
        const statement = await world.inOrg(() => ledgerHistory.buyerStatement(buyer, asOf, HistoryView.AsCorrected));
        for (const sale of statement.sales) expect(sale).toEqual(await world.inOrg(() => ledgerHistory.salePosition(sale.saleId, asOf, HistoryView.AsCorrected)));
        const paid = statement.sales.reduce((sum, sale) => sum + sale.paidMinor, 0);
        expect(statement.receivedMinor - statement.reversedMinor - statement.refundedMinor, `${company} ${asOf}`).toBe(paid + statement.creditMinor + statement.unappliedMinor);
      }
    }
  }, 60_000);

  it("60 instalments and 100 payments: every row is in the file, with the headings again on each page", async () => {
    const { world } = data;
    const buyer = await world.buyer({ name: "Long Statement", source: BuyerSource.Referral, on: "2026-05-03 09:00" });
    realTime();
    const unit = await world.unit("Plot 60", 60_000_000);
    const { sale } = await world.inOrg(() => ledgerService.createSale(world.actor, { buyerId: String(buyer), unitId: String(unit), saleDate: "2026-05-10", firstDueDate: "2026-06-10", terms: equalTerms(naira(1_000_000), 59) }));
    for (let index = 0; index < 100; index++) {
      const row = await world.inOrg(() => ledgerService.recordPayment(world.actor, { amountMinor: naira(100_000 + index), paidAt: day(`2026-0${5 + (index % 3)}-${11 + (index % 17)}`), method: PaymentMethod.BankTransfer, reference: `LONG ${index}`, buyerId: String(buyer), saleId: String(sale._id) }));
      await world.inOrg(() => ledgerService.confirm(world.actor, { paymentId: String(row._id) }));
    }
    const { id, paper } = await make(buyer, "2026-08-20");
    expect([paper.sales[0].instalments.length, paper.payments.length]).toEqual([60, 100]);
    const pages = await pdfPages(await fileOf(buyer, id));
    const text = pages.join("\n");
    for (const words of wordsOf(paper)) expect(text).toContain(words);
    pages.forEach((page, index) => {
      expect(page).toContain(`Page ${index + 1} of ${pages.length}`);
      if (/\d+ \w+ 2026 Bank transfer/.test(page)) expect(page).toContain("Date How Reference Amount Receipt");
      if (/ (Paid|Not due yet) \d+ \w+ 20\d\d/.test(page)) expect(page).toContain("Due Amount Paid Still owed");
    });
  }, 90_000);
});

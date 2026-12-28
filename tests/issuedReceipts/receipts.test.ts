import fs from "node:fs";
import path from "node:path";
import { Types } from "mongoose";
import TestAgent from "supertest/lib/agent";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AiRun } from "../../src/aiRun/entity";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction } from "../../src/auditEvent/enum";
import { Buyer } from "../../src/buyer/entity";
import { Estate } from "../../src/estate/entity";
import { IssuedReceipt, IssuedReceiptParty } from "../../src/issuedReceipt/entity";
import { ReceiptReason, ReceiptStanding } from "../../src/issuedReceipt/enum";
import { IPaperRow, IPublicIssuedReceipt } from "../../src/issuedReceipt/interface";
import { layoutV1 } from "../../src/issuedReceipt/layouts/v1";
import { receiptNumber } from "../../src/issuedReceipt/number";
import { issuedReceiptService } from "../../src/issuedReceipt/service";
import { LedgerEntry } from "../../src/ledgerEntry/entity";
import { ledgerService } from "../../src/ledger/service";
import { Organization } from "../../src/organization/entity";
import { Payment } from "../../src/payment/entity";
import { PaymentMethod } from "../../src/payment/enum";
import { PaymentEvent } from "../../src/paymentEvent/entity";
import { PaymentState } from "../../src/paymentState/entity";
import { Sale } from "../../src/sale/entity";
import { SaleAccount } from "../../src/saleAccount/entity";
import { Unit } from "../../src/unit/entity";
import { User } from "../../src/user/entity";
import { amountWords } from "../../src/utils/amountWords";
import { login, newAgent, signedInPlatformAdmin, uniqueEmail } from "../helpers/api";
import { day, naira, realTime } from "../helpers/ledger";
import { pdfText } from "../helpers/pdf";
import { buildReceiptsWorld, IReceiptsData } from "./dataset";
import { ReceiptKey, RECEIPTS, REFUSED, Standing, WORDS } from "./expected";

// 17 §C4.3, copied by hand into expected.ts before any of this existed:
// each receipt made at its minute, then read over the API and out of its PDF.
let data: IReceiptsData;
const made = {} as Record<ReceiptKey, IPublicIssuedReceipt>;
const agents = {} as Record<"owner" | "ada" | "bayo" | "outsider", TestAgent>;
let onTenJune: ReceiptStanding | undefined;
let filesAtFirst: Record<string, Buffer> = {};

const owner = (from = data) => from.world.inOrg(() => User.findById(from.world.actor._id).then((user) => user!));
const make = async (from: IReceiptsData, payment: Types.ObjectId, reason?: ReceiptReason.NamesPlot | ReceiptReason.NameCorrected) => {
  const user = await owner(from);
  const organization = (await Organization.findById(from.world.organizationId))!;
  return from.world.inOrg(() => issuedReceiptService.make(user, organization, String(payment), reason));
};
const fileOf = async (id: string, agent = agents.owner) => {
  const res = await agent.get(`/api/v1/issued-receipts/${id}/file`).buffer(true).parse((response, done) => {
    const parts: Buffer[] = [];
    response.on("data", (part: Buffer) => parts.push(part));
    response.on("end", () => done(null, Buffer.concat(parts)));
  });
  expect(res.status).toBe(200);
  return res.body as Buffer;
};

// Every money record as it stands: making and reading receipts changes none.
const moneyNow = () =>
  data.world.inOrg(async () => {
    const buyers = await Buyer.find().sort({ _id: 1 }).select("stage stageChangedAt").lean();
    const rest = [];
    for (const model of [Payment, PaymentEvent, PaymentState, LedgerEntry, Sale, SaleAccount]) rest.push(await (model as typeof Payment).find().sort({ _id: 1 }).lean());
    return JSON.stringify([buyers, rest]);
  });

beforeAll(async () => {
  data = await buildReceiptsWorld(
    async (key, now) => {
      made[key] = await make(now, now.payments[RECEIPTS[key].payment], key === ReceiptKey.R7c ? ReceiptReason.NamesPlot : undefined);
    },
    {
      // After the 400,000 went to the plot, before R7c (correction 3).
      "2026-06-10 12:00": async (now) => {
        const user = await owner(now);
        const organization = (await Organization.findById(now.world.organizationId))!;
        const { receipts } = await now.world.inOrg(() => issuedReceiptService.forPayment(user, organization, String(now.payments.P7)));
        onTenJune = receipts.find((receipt) => receipt.id === made.R7b.id)!.standing;
      },
    }
  );
  realTime();
  for (const [name, email] of [["owner", data.world.ownerEmail], ["ada", data.world.emails.get("Ada")!], ["bayo", data.world.emails.get("Bayo")!], ["outsider", data.other.ownerEmail]] as const) {
    agents[name] = newAgent();
    expect((await login(agents[name], email)).status).toBe(200);
  }
}, 90_000);
afterAll(realTime);

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August"];
const say = (date: string) => `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;
const money = (amount: number) => `₦${amount.toLocaleString("en-US")}`;
const NAMES: Record<string, string> = { amaka: "Amaka Obi", sade: "Ṣadé Adéọlá", chike: "Chike Eze", dami: "Dami Ojo" };
const valueOf = (rows: IPaperRow[], label: string) => rows.filter((row) => row.label.startsWith(label)).map((row) => row.value);

describe("each receipt says what was worked out by hand (17 §C4.3)", () => {
  for (const [key, expected] of Object.entries(RECEIPTS)) {
    it(`${key}: ${expected.payment} for ${expected.buyer}`, async () => {
      const res = await agents.owner.get(`/api/v1/issued-receipts/${made[key as ReceiptKey].id}`);
      expect(res.status).toBe(200);
      const { paper, buyer } = res.body.data.receipt as IPublicIssuedReceipt;
      const { rows } = paper;
      expect(buyer.name).toBe(NAMES[expected.buyer]);
      expect(paper.amount).toBe(money(expected.amount));
      expect(paper.madeOn).toBe(say(expected.made));
      expect(paper.replaces).toBe(expected.replaces && `This replaces receipt ${made[expected.replaces].number}.`);
      expect(valueOf(rows, "Received from")).toEqual([NAMES[expected.buyer]]);
      expect(valueOf(rows, "Paid on")).toEqual([say(expected.paidOn)]);
      expect(valueOf(rows, "Paid by")).toEqual(["Bank transfer"]);
      expect(valueOf(rows, "Payment reference")).toEqual([`REF ${expected.payment}`]);
      expect(valueOf(rows, "For")).toEqual([expected.plot ? `${expected.plot}, Palm Grove` : "Held for you. Not yet put towards a plot."]);
      expect(valueOf(rows, "Held for you")).toEqual(expected.held ? [money(expected.held)] : []);
      expect(valueOf(rows, "Paid ahead")).toEqual(expected.paidAhead ? [money(expected.paidAhead)] : []);
      expect(valueOf(rows, "Paid back")).toEqual(expected.paidBack ? [`${money(expected.paidBack.amount)} on ${say(expected.paidBack.on)}`] : []);
      expect(valueOf(rows, "Sale cancelled")).toEqual(expected.cancelledOn ? [say(expected.cancelledOn)] : []);
      expect(valueOf(rows, "Left to pay")).toEqual(expected.left === null ? [] : [expected.left ? money(expected.left) : "₦0. Paid in full."]);
      if (expected.left !== null) expect(rows.find((row) => row.label.startsWith("Left"))!.label).toBe(`Left to pay on ${say(expected.made)}`);
      expect(valueOf(rows, "Confirmed by")).toEqual(["Ngozi Test"]);

      // The PDF, read back, holds every one of those words and no other row.
      const text = await pdfText(await fileOf(made[key as ReceiptKey].id));
      for (const words of [paper.forLine, paper.title, paper.number, paper.amount, paper.amountInWords, "Palm Homes Ltd", ...(paper.replaces ? [paper.replaces] : []), ...paper.notes, ...rows.flatMap((row) => [row.label, row.value])]) {
        expect(text).toContain(words.normalize("NFC"));
      }
    }, 20_000);
  }

  it("amounts in words, by hand", () => {
    const names = { major: "naira", minor: "kobo" };
    for (const [amount, words] of WORDS) expect(amountWords(Math.round(amount * 100), "NGN", names)).toBe(words);
    const more: [number, string][] = [
      [1, "One kobo"], [100, "One naira"], [101, "One naira, one kobo"], [2_100, "Twenty-one naira"], [10_000, "One hundred naira"], [11_500, "One hundred and fifteen naira"],
      [100_500, "One thousand and five naira"], [100_000_000, "One million naira"], [100_000_500, "One million and five naira"], [110_110_100, "One million, one hundred and one thousand, one hundred and one naira"],
      [Number.MAX_SAFE_INTEGER, "Ninety trillion, seventy-one billion, nine hundred and ninety-two million, five hundred and forty-seven thousand, four hundred and nine naira, ninety-one kobo"],
    ];
    for (const [minor, words] of more) expect(amountWords(minor, "NGN", names)).toBe(words);
    expect(amountWords(50_050, "USD")).toBe("Five hundred US dollars, 50/100");
  });
});

describe("whether it is still true, today (17 §A2)", () => {
  const EXPECTED: Record<Standing, { standing: ReceiptStanding; replaced: boolean }> = {
    [Standing.True]: { standing: ReceiptStanding.Valid, replaced: false },
    [Standing.WrongReplaced]: { standing: ReceiptStanding.NotValid, replaced: true },
    [Standing.Replaced]: { standing: ReceiptStanding.Replaced, replaced: true },
    [Standing.Wrong]: { standing: ReceiptStanding.NotValid, replaced: false },
  };
  for (const [key, expected] of Object.entries(RECEIPTS)) {
    it(`${key} is ${expected.today}`, async () => {
      const { receipt } = (await agents.owner.get(`/api/v1/issued-receipts/${made[key as ReceiptKey].id}`)).body.data;
      const next = Object.entries(RECEIPTS).find(([, other]) => other.replaces === key)?.[0] as ReceiptKey | undefined;
      expect({ standing: receipt.standing, replaced: Boolean(receipt.replacedBy) }).toEqual(EXPECTED[expected.today]);
      expect(receipt.replacedBy).toBe(next && made[next].number);
    });
  }

  it("money put towards a plot later doesn't make the held receipt untrue (correction 3)", () => {
    expect(onTenJune).toBe(ReceiptStanding.Valid);
  });
});

describe("when there is no receipt (17 §A1)", () => {
  for (const key of REFUSED) {
    it(`${key} is refused, in words`, async () => {
      const res = await agents.owner.post(`/api/v1/payments/${data.payments[key]}/issued-receipts`).send({});
      expect([res.status, res.body.data]).toEqual([409, null]);
      expect(res.body.description).toMatch(/no receipt/);
      const page = (await agents.owner.get(`/api/v1/payments/${data.payments[key]}/issued-receipts`)).body.data;
      expect(page).toMatchObject({ canMake: false, why: res.body.description });
    });
  }

  it("a payment matched to nobody is refused", async () => {
    const payment = await data.world.inOrg(() => ledgerService.recordPayment(data.world.actor, { amountMinor: naira(10_000), paidAt: day("2026-08-01"), method: PaymentMethod.Cash }));
    const res = await agents.owner.post(`/api/v1/payments/${payment._id}/issued-receipts`).send({});
    expect([res.status, res.body.description]).toEqual([409, "This payment isn't matched to a buyer yet, so it has no receipt."]);
  });
});

describe("one receipt, not two", () => {
  // A payment of its own: Amaka's receipts stay as they were worked out.
  const newPayment = async (reference?: string, method = PaymentMethod.BankTransfer) => {
    const payment = await data.world.inOrg(() =>
      ledgerService.recordPayment(data.world.actor, { amountMinor: naira(1_000), paidAt: day("2026-08-02"), method, reference, buyerId: String(data.buyers.chike) })
    );
    await data.world.inOrg(() => ledgerService.confirm(data.world.actor, { paymentId: String(payment._id) }));
    return payment._id;
  };

  it("asking again gives the same receipt and number", async () => {
    const res = await agents.owner.post(`/api/v1/payments/${data.payments.P1}/issued-receipts`).send({});
    expect([res.status, res.body.data.receipt.id, res.body.data.receipt.number]).toEqual([201, made.R1.id, made.R1.number]);
  });

  it("fifty people asking at once get one receipt", async () => {
    const payment = await newPayment();
    const answers = await Promise.all(Array.from({ length: 50 }, () => make(data, payment)));
    expect(new Set(answers.map((receipt) => receipt.number)).size).toBe(1);
    expect(await data.world.inOrg(() => IssuedReceipt.countDocuments({ paymentId: payment }))).toBe(1);
    expect(await data.world.inOrg(() => IssuedReceiptParty.countDocuments({ receiptId: answers[0].id }))).toBe(1);
  }, 60_000);

  it("a number already used is drawn again", async () => {
    const payment = await newPayment();
    const draw = vi.spyOn(receiptNumber, "draw").mockReturnValueOnce(made.R1.number);
    const receipt = await make(data, payment);
    expect(draw).toHaveBeenCalledTimes(2);
    draw.mockRestore();
    expect(receipt.number).not.toBe(made.R1.number);
  });

  it("the check digit catches any one wrong digit", () => {
    for (let round = 0; round < 50; round++) {
      const number = receiptNumber.draw();
      expect(number).toMatch(/^[1-9]\d\d-\d{3}-\d{3}$/);
      expect(receiptNumber.parse(number.replaceAll("-", ""))).toBe(number);
      for (let at = 0; at < number.length; at++) {
        if (number[at] === "-") continue;
        const wrong = number.slice(0, at) + String((Number(number[at]) + 1 + (round % 9)) % 10) + number.slice(at + 1);
        if (wrong !== number) expect(receiptNumber.parse(wrong)).toBeNull();
      }
    }
  });

  it("a reference the filter would change is left off, whole (correction 2)", async () => {
    for (const reference of ["TRF 0123456789", "5399 8300 0000 0008", "BVN 22212345678", "NIN 12345678901 Obi"]) {
      const receipt = await make(data, await newPayment(reference));
      expect(valueOf(receipt.paper.rows, "Payment reference")).toEqual([]);
      const text = await pdfText(await fileOf(receipt.id));
      expect(text).not.toMatch(/Payment reference|number removed/);
      expect(text.replace(/\D/g, "")).not.toContain(reference.replace(/\D/g, ""));
    }
  }, 30_000);
});

describe("who may (17 §A7)", () => {
  const routes = (payment: Types.ObjectId, receipt: string) => [
    ["post", `/api/v1/payments/${payment}/issued-receipts`],
    ["get", `/api/v1/payments/${payment}/issued-receipts`],
    ["get", `/api/v1/issued-receipts/${receipt}`],
    ["get", `/api/v1/issued-receipts/${receipt}/file`],
  ] as const;
  const ask = (agent: TestAgent, [method, url]: readonly ["post" | "get", string]) => (method === "post" ? agent.post(url).send({}) : agent.get(url));

  it("a buyer's own rep may; another rep and another company find nothing; signed out and support are refused", async () => {
    const support = await signedInPlatformAdmin();
    for (const route of routes(data.payments.P1, made.R1.id)) {
      expect((await ask(agents.ada, route)).status, route[1]).toBe(route[0] === "post" ? 201 : 200);
      expect((await ask(agents.bayo, route)).status, route[1]).toBe(404);
      expect((await ask(agents.outsider, route)).status, route[1]).toBe(404);
      expect((await ask(newAgent(), route)).status, route[1]).toBe(401);
      expect((await ask(support.agent, route)).status, route[1]).toBe(401);
    }
  });

  it("a payment that moved: each rep sees only their own buyer's receipt, and neither names the other", async () => {
    // P10: Dami's (Ada's buyer), then Chike's (Bayo's).
    const seenBy = async (agent: TestAgent) => (await agent.get(`/api/v1/payments/${data.payments.P10}/issued-receipts`)).body.data;
    const [ada, bayo, all] = [await seenBy(agents.ada), await seenBy(agents.bayo), await seenBy(agents.owner)];
    expect(ada.receipts.map((receipt: IPublicIssuedReceipt) => receipt.id)).toEqual([made.R10.id]);
    expect(ada).toMatchObject({ canMake: false });
    expect(ada.buyer).toBeUndefined();
    expect(JSON.stringify(ada)).not.toMatch(/Chike/);
    expect(bayo.receipts.map((receipt: IPublicIssuedReceipt) => receipt.id)).toEqual([made.R10b.id]);
    expect(JSON.stringify(bayo)).not.toMatch(new RegExp(`Dami|${made.R10.number}`));
    expect(all.receipts).toHaveLength(2);
    expect((await agents.bayo.get(`/api/v1/issued-receipts/${made.R10.id}/file`)).status).toBe(404);
    expect((await agents.ada.get(`/api/v1/issued-receipts/${made.R10b.id}`)).status).toBe(404);
    expect((await agents.ada.post(`/api/v1/payments/${data.payments.P10}/issued-receipts`).send({})).status).toBe(404);
    expect(await pdfText(await fileOf(made.R10b.id))).not.toMatch(new RegExp(`Dami|${made.R10.number}`));
    expect(await pdfText(await fileOf(made.R10.id))).not.toMatch(/Chike/);
  });

  it("only an Owner/Admin puts a name right, and the old receipt keeps the old name", async () => {
    const url = `/api/v1/payments/${data.payments.P12}/issued-receipts`;
    expect((await agents.ada.post(url).send({ reason: ReceiptReason.NameCorrected })).status).toBe(403);
    // The same name: the same receipt.
    expect((await agents.owner.post(url).send({ reason: ReceiptReason.NameCorrected })).body.data.receipt.id).toBe(made.R12.id);
    await data.world.inOrg(() => Buyer.updateOne({ _id: data.buyers.dami }, { $set: { name: "Damilola Ojo" } }));
    // Offered to the Owner/Admin only, and only while the names differ.
    const offered = async (agent: TestAgent) => (await agent.get(url)).body.data.canCorrectName;
    expect([await offered(agents.owner), await offered(agents.ada)]).toEqual([true, false]);
    const { receipt } = (await agents.owner.post(url).send({ reason: ReceiptReason.NameCorrected })).body.data;
    expect(await offered(agents.owner)).toBe(false);
    expect([receipt.reason, receipt.paper.replaces, receipt.paper.forLine]).toEqual([ReceiptReason.NameCorrected, `This replaces receipt ${made.R12.number}.`, "For Damilola Ojo"]);
    expect((await agents.owner.get(`/api/v1/issued-receipts/${made.R12.id}`)).body.data.receipt.paper.forLine).toBe("For Dami Ojo");
    await data.world.inOrg(() => Buyer.updateOne({ _id: data.buyers.dami }, { $set: { name: "Dami Ojo" } }));
  });

  it("needs an Idempotency-Key, and a reason it knows", async () => {
    const url = `/api/v1/payments/${data.payments.P1}/issued-receipts`;
    expect((await agents.owner.post(url).set("Idempotency-Key", "").send({})).status).toBe(400);
    expect((await agents.owner.post(url).send({ reason: "because" })).status).toBe(400);
    expect((await agents.owner.get("/api/v1/issued-receipts/nonsense")).status).toBe(400);
  });
});

describe("what is written stays written", () => {
  it("no update or delete path is open", async () => {
    await data.world.inOrg(async () => {
      const receipt = (await IssuedReceipt.findById(made.R1.id))!;
      receipt.set({ number: "111-111-111" });
      await expect(receipt.save()).rejects.toThrow(/append-only/);
      await expect(IssuedReceipt.updateOne({ _id: receipt._id }, { $set: { version: 9 } })).rejects.toThrow(/append-only/);
      await expect(IssuedReceipt.deleteOne({ _id: receipt._id })).rejects.toThrow(/append-only/);
      await expect(IssuedReceipt.deleteMany({})).rejects.toThrow(/append-only/);
      await expect(IssuedReceiptParty.deleteOne({ receiptId: receipt._id })).rejects.toThrow();
    });
  });

  it("the same file, byte for byte, after every name around it changes", async () => {
    const keys = [ReceiptKey.R2, ReceiptKey.R7c, ReceiptKey.R8];
    filesAtFirst = Object.fromEntries(await Promise.all(keys.map(async (key) => [key, await fileOf(made[key].id)] as const)));
    const { world } = data;
    const before = await world.inOrg(async () => ({ units: await Unit.find().lean(), estates: await Estate.find().lean(), buyers: await Buyer.find().lean() }));
    await Organization.updateOne({ _id: world.organizationId }, { $set: { name: "New Name Ltd", "settings.salesPhoneE164": "+2348035550142" } });
    await world.inOrg(async () => {
      await Buyer.updateMany({}, { $set: { name: "Someone Else" } });
      await Estate.updateMany({}, { $set: { name: "Another Estate" } });
      for (const unit of before.units) await Unit.updateOne({ _id: unit._id }, { $set: { label: `New ${unit.label}`, priceMinor: 1 } });
    });
    for (const key of keys) expect(Buffer.compare(await fileOf(made[key].id), filesAtFirst[key]), key).toBe(0);
    await Organization.updateOne({ _id: world.organizationId }, { $set: { name: "Palm Homes Ltd" }, $unset: { "settings.salesPhoneE164": 1 } });
    await world.inOrg(async () => {
      for (const row of before.buyers) await Buyer.updateOne({ _id: row._id }, { $set: { name: row.name } });
      for (const row of before.estates) await Estate.updateOne({ _id: row._id }, { $set: { name: row.name } });
      for (const row of before.units) await Unit.updateOne({ _id: row._id }, { $set: { label: row.label, priceMinor: row.priceMinor } });
    });
  }, 30_000);

  it("a name removed on request: the money stays, and the file says so", async () => {
    await data.world.inOrg(() => IssuedReceiptParty.updateOne({ receiptId: made.R14.id }, { $set: { buyerName: "removed", anonymisedAt: new Date() } }));
    const text = await pdfText(await fileOf(made.R14.id));
    expect(text).toContain("Name removed at the buyer's request");
    expect(text).toContain("₦100,000");
    expect(text).not.toMatch(/Dami/);
  });

  it("making, reading and downloading change no payment, sale, balance or stage, and ask no AI", async () => {
    const before = await moneyNow();
    const runs = await data.world.inOrg(() => AiRun.countDocuments());
    for (const key of ["P1", "P8", "P11"]) {
      expect((await agents.owner.post(`/api/v1/payments/${data.payments[key]}/issued-receipts`).send({})).status).toBe(201);
      expect((await agents.owner.get(`/api/v1/payments/${data.payments[key]}/issued-receipts`)).status).toBe(200);
    }
    await fileOf(made.R1.id);
    expect(await moneyNow()).toBe(before);
    expect(await data.world.inOrg(() => AiRun.countDocuments())).toBe(runs);
  });

  it("the activity log has the number and the amount, never the name", async () => {
    const event = await data.world.inOrg(() => AuditEvent.findOne({ action: AuditAction.IssuedReceiptMade, entityId: new Types.ObjectId(made.R2b.id) }).lean());
    expect(event!.details).toEqual({ paymentId: String(data.payments.P2), buyerId: String(data.buyers.amaka), number: made.R2b.number, version: 2, reason: "corrected", amountMinor: naira(4_500_000), currency: "NGN", replaces: made.R2.number });
    expect(JSON.stringify(event)).not.toMatch(/Amaka/);
  });

  it("the file is never cached, and is named by its number", async () => {
    const res = await agents.owner.get(`/api/v1/issued-receipts/${made.R1.id}/file`);
    expect(res.headers).toMatchObject({ "content-type": "application/pdf", "cache-control": "private, no-store", "content-disposition": `attachment; filename="Payment receipt ${made.R1.number}.pdf"` });
  });
});

// Correction 7: the approved file of each layout. If this fails, old
// receipts would come out different: put the layout, the font or PDFKit
// back, or add a new layout. Never approve a new file for an old layout.
describe("layout 1, byte for byte", () => {
  const APPROVED = path.join(__dirname, "approved", "v1.pdf");
  const paper = layoutV1.paper(
    {
      number: "482-930-716", replacesNumber: "151-515-151",
      facts: {
        amountMinor: 1_234_567_890_050, currency: "NGN", symbol: "₦", digits: 2, amountInWords: "Twelve billion, three hundred and forty-five million, six hundred and seventy-eight thousand, nine hundred naira, fifty kobo",
        paidOn: "2026-07-10", madeOn: "2026-08-06", method: PaymentMethod.BankTransfer, reference: "REF P2", estateName: "Palm Grove", unitLabel: "Plot 4", paidAheadMinor: 40_000_000, leftMinor: 400_000_000,
        paidBack: [{ amountMinor: 60_000_000, on: "2026-08-05" }], saleCancelledOn: "2026-08-05",
        company: { name: "Palm Homes Ltd", phone: "+234 803 555 0142", address: "12 Admiralty Way, Lekki Phase 1, Lagos", registrationNumber: "RC 1234567" },
      },
    },
    { buyerName: "Ṣadé Adéọlá Ọ̀ṣunníyì Ǹkẹ́m 😀", confirmedByName: "Ngozi Okafor", isAnonymised: false }
  );
  const logo = fs.readFileSync(path.join(__dirname, "approved", "logo.jpg"));
  const draw = () => layoutV1.draw(paper, logo, new Date("2026-08-06T08:00:00.000Z"));

  it("is the approved file", async () => {
    const bytes = await draw();
    expect(Buffer.compare(bytes, fs.readFileSync(APPROVED))).toBe(0);
  });

  it("holds every letter and sign, and drops only what the font can't draw", async () => {
    const text = await pdfText(await draw());
    expect(text).toContain("Ṣadé Adéọlá Ọ̀ṣunníyì Ǹkẹ́m".normalize("NFC"));
    expect(text).toContain("₦12,345,678,900.50");
    expect(text).not.toContain("😀");
  });
});

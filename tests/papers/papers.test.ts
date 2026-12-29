import fs from "fs";
import path from "path";
import { Worker } from "worker_threads";
import { afterEach, describe, expect, it } from "vitest";
import config from "../../src/config";
import { drawStatement } from "../../src/buyerStatement/file";
import { IStatementPaper } from "../../src/buyerStatement/interface";
import { layoutV1 } from "../../src/issuedReceipt/layouts/v1";
import { IReceiptPaper } from "../../src/issuedReceipt/interface";
import { PaperKind } from "../../src/papers/enum";
import { IDrawing } from "../../src/papers/interface";
import { paperService } from "../../src/papers/service";

// Files are drawn in a thread of their own (18 §D): ten large statements at
// once held every other request up for over a second.
const AT = new Date("2026-12-28T10:00:00Z");
const MADE_ON = "2026-12-28";
const times = <T>(count: number, thing: T) => Array.from({ length: count }, () => thing);
const largest = {
  forLine: "For Amaka Obi", title: "Statement of account", asAt: "As at 28 December 2026", totals: [{ label: "Paid in all", value: "₦25,000,000" }],
  sales: [{ title: "Plot 4, Palm Grove Estate", rows: [{ label: "Price", value: "₦15,000,000" }], instalments: times(60, { due: "28 December 2026", amount: "₦250,000", paid: "₦0", left: "₦250,000", words: "Not due yet" }) }],
  payments: times(100, { on: "28 December 2026", how: "Bank transfer", reference: "NIP 000013261225101500", amount: "₦250,000", receipt: "179-455-050" }),
  corrections: [], held: [], checking: [], notes: ["This is a statement of your payments."], company: { name: "Palm Homes" },
} as unknown as IStatementPaper;
const statement: IDrawing = { kind: PaperKind.Statement, paper: largest, madeOn: MADE_ON, logo: null, at: AT };
const logo = fs.readFileSync(path.join(__dirname, "../issuedReceipts/approved/logo.jpg"));

// The service's own thread, to end it as a crash would.
const seats = (paperService as unknown as { seats: { thread: Worker | null; job: object | null }[] }).seats;
const { drawTimeoutMs } = config.papers;
afterEach(() => {
  config.papers.drawTimeoutMs = drawTimeoutMs;
});

describe("files are drawn beside the requests, not in front of them", () => {
  it("lets everything else run while ten of the largest statements are drawn", async () => {
    await paperService.draw(statement);
    let turns = 0;
    let isDrawing = true;
    const count = () => {
      turns++;
      if (isDrawing) setImmediate(count);
    };
    setImmediate(count);
    await Promise.all(times(10, statement).map((drawing) => paperService.draw(drawing)));
    isDrawing = false;
    // Drawn on this thread it is a few dozen, however fast the machine is.
    expect(turns).toBeGreaterThan(1000);
  });

  it("draws the same bytes as before, for a statement and for a receipt with a logo", async () => {
    expect(Buffer.compare(await paperService.draw(statement), await drawStatement(largest, MADE_ON, null, AT))).toBe(0);
    const paper: IReceiptPaper = {
      forLine: "For Ṣadé Adéọlá", title: "Payment receipt", number: "482-930-716", madeOn: "6 August 2026", replaces: undefined, amount: "₦200,000", amountInWords: "Two hundred thousand naira",
      rows: [{ label: "Received from", value: "Ṣadé Adéọlá 😀" }], notes: ["This is a receipt for a payment."], company: { name: "Palm Homes" },
    };
    const drawn = await paperService.draw({ kind: PaperKind.Receipt, layout: 1, paper, logo, at: AT });
    expect(Buffer.compare(drawn, await layoutV1.draw(paper, logo, AT))).toBe(0);
  });

  it("starts the thread again when it dies halfway, and draws the file once more", async () => {
    const expected = await drawStatement(largest, MADE_ON, null, AT);
    const drawn = Promise.all(times(3, statement).map((drawing) => paperService.draw(drawing)));
    const first = seats[0].thread!;
    expect(seats[0].job).not.toBeNull();
    await first.terminate();
    for (const bytes of await drawn) expect(Buffer.compare(bytes, expected)).toBe(0);
    expect(seats[0].thread).not.toBe(first);
  });

  it("gives up after the second time, in words, and still draws the next one", async () => {
    config.papers.drawTimeoutMs = 1;
    await expect(paperService.draw(statement)).rejects.toMatchObject({ status: 503, description: "The file could not be made. Try again in a moment." });
    config.papers.drawTimeoutMs = drawTimeoutMs;
    expect((await paperService.draw(statement)).subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("lets twenty wait and tells the next person to try again", async () => {
    const asked = await Promise.allSettled(times(23, statement).map((drawing) => paperService.draw(drawing)));
    expect(asked.filter(({ status }) => status === "fulfilled")).toHaveLength(21);
    const refused = asked.filter((answer) => answer.status === "rejected").map(({ reason }) => reason);
    expect(refused).toHaveLength(2);
    expect(refused[0]).toMatchObject({ status: 503, description: "Many files are being made. Try again in a moment." });
  });

  it("a file that can't be drawn fails by itself", async () => {
    await expect(paperService.draw({ ...statement, paper: {} as IStatementPaper })).rejects.toThrow("A file could not be drawn");
    expect((await paperService.draw(statement)).length).toBeGreaterThan(1000);
  });
});

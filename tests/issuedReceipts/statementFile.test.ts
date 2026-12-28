import { describe, expect, it } from "vitest";
import { drawStatement } from "../../src/buyerStatement/file";
import { IStatementPaper } from "../../src/buyerStatement/interface";
import { pdfPages } from "../helpers/pdf";

// The statement on paper (17 §A5), whatever its length. Found by looking at
// the files on 28 December 2026: a date in the computer's own form, and a last
// page with nothing on it but the closing line.
const NOTE = "This is a statement of your payments. It is not a tax invoice or a proof of ownership.";
const DAY = "28 December 2026";
const instalment = { due: DAY, amount: "₦250,000", paid: "₦0", left: "₦250,000", words: "Not due yet" };
const payment = { on: DAY, how: "Bank transfer", reference: "NIP 000013261225101500", amount: "₦250,000", receipt: "179-455-050" };
const paper = (parts: object) =>
  ({
    forLine: "For Amaka Obi", title: "Statement of account", asAt: `As at ${DAY}`, totals: [{ label: "Paid in all", value: "₦250,000" }], sales: [], payments: [], corrections: [], held: [], checking: [], notes: [NOTE],
    company: { name: "Palm Homes" }, ...parts,
  }) as unknown as IStatementPaper;
const draw = async (parts: object) => pdfPages(await drawStatement(paper(parts), "2026-12-28", null, new Date("2026-12-28T10:00:00Z")));
const times = <T>(count: number, thing: T) => Array.from({ length: count }, () => thing);
const alone = (pages: string[]) => pages[pages.length - 1].replace(/Page \d+ of \d+/, "").replace(/\s+/g, " ").trim() === NOTE;

describe("the statement's file", () => {
  it("says the day it was made in words", async () => {
    const [page] = await draw({});
    expect(page).toContain(`Made on ${DAY}`);
    expect(page).not.toContain("2026-12-28");
  });

  // 17 §C3: it must be on a slow phone within 4 seconds, at 50 KB a second.
  // Found by timing it on 28 December 2026: 347 KB, 7.4 seconds.
  it("is a small file, however long the statement is", async () => {
    const sale = { title: "Plot 4, Palm Grove Estate", rows: [{ label: "Price", value: "₦10,000,000" }], instalments: times(60, instalment) };
    const file = await drawStatement(paper({ sales: [sale], payments: times(100, payment) }), "2026-12-28", null, new Date("2026-12-28T10:00:00Z"));
    expect(file.length).toBeLessThan(80_000);
    expect((await pdfPages(file)).join(" ")).toContain("179-455-050");
  });

  it("never leaves the closing line alone on a page, whatever comes last and however long it is", async () => {
    const lonely: string[] = [];
    const sale = { title: "Plot 4, Palm Grove Estate", rows: [{ label: "Price", value: "₦10,000,000" }] };
    for (let count = 12; count <= 40; count++) {
      const kinds = {
        payments: { payments: times(count, payment) },
        instalments: { sales: [{ ...sale, instalments: times(count, instalment) }] },
        corrections: { corrections: times(count, "Payment of ₦200,000 on 8 August was taken off your account on 14 August. Please ask us if you have a question.") },
        held: { held: times(count, { label: "Plot 9", value: "₦400,000" }) },
        checking: { checking: times(count, "A payment of ₦300,000 dated 25 December is recorded and is being checked. It is not counted above.") },
      };
      for (const [kind, parts] of Object.entries(kinds)) {
        const pages = await draw(parts);
        expect(pages[pages.length - 1]).toContain("not a tax invoice");
        if (alone(pages)) lonely.push(`${kind} ${count}`);
      }
    }
    expect(lonely).toEqual([]);
  }, 60_000);
});

import { ILlmRequest } from "../llm/interface";
import { DateOrder, ImportField } from "./enum";
import { guessColumns } from "./headers";
import { columnIndex, columnLetter } from "./parse";
import { importConvert } from "./convert";

// What the fake provider answers for the import tasks when nothing is
// scripted (local development, the e2e server and the walkthrough without a
// key). Never used with a real key: the real model reads the file.

const unescape = (text: string) => text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

const untrustedBlocks = (content: string) =>
  [...content.matchAll(/<untrusted_data marker="[a-f0-9]+" source="[a-z_]+" ref="([^"]*)">\n([\s\S]*?)\n<\/untrusted_data>/g)].map(([, ref, text]) => ({ ref, text: unescape(text) }));

// The header guess, table by table.
export const fakeMapping = (request: ILlmRequest) => ({
  blocks: untrustedBlocks(request.content).flatMap(({ ref, text }) => {
    const block = Number(/^table\.(\d+)$/.exec(ref)?.[1]);
    const header = /^Header: (.*)$/m.exec(text)?.[1] ?? "";
    if (!block) return [];
    const cells: string[] = [];
    for (const [, column, cell] of header.matchAll(/\[([A-Z]{1,2})\] ([^|]*)/g)) cells[columnIndex(column)] = cell.trim();
    const filled = Array.from({ length: cells.length }, (_, index) => cells[index] ?? "");
    return [{ block, columns: guessColumns(filled).map(({ index, field }) => ({ column: columnLetter(index), field })) }];
  }),
  dateOrder: null,
});

// The first figure, date, number or name in each cell: a plain reader.
export const fakeReadRows = (request: ILlmRequest) => ({
  cells: untrustedBlocks(request.content).map(({ ref, text }) => {
    const field = ref.split(".")[2] as ImportField;
    let value = "";
    if (field === ImportField.Amount || field === ImportField.Price) value = String(importConvert.amountCandidates(text, 0, "NGN")[0] ?? "");
    else if (field === ImportField.PaymentDate || field === ImportField.SaleDate) {
      const words = text.split(/\s+/);
      for (let size = Math.min(words.length, 4); size > 0 && !value; size--) {
        for (let start = 0; start + size <= words.length && !value; start++) value = importConvert.date(words.slice(start, start + size).join(" "), DateOrder.DayFirst)?.iso ?? "";
      }
    } else if (field === ImportField.Phone) value = /\+?\d[\d -]{8,}\d/.exec(text)?.[0] ?? "";
    else if (field === ImportField.BuyerName) value = /[\p{L}][\p{L} .'-]+[\p{L}]/u.exec(text)?.[0] ?? "";
    return { ref, value };
  }),
});

// The sample ledger page of 09 §11.3, as a careful reader would transcribe
// it: Bayo's 5 July figure is written over a crossed-out 1,000,000, so it is
// read at low confidence; the last line is a remark, not a record.
export const SAMPLE_PAGE_LINES: { cells: [ImportField, string, string, number][] }[] = [
  {
    cells: [
      [ImportField.BuyerName, "Amaka Obi", "Amaka Obi", 0.97],
      [ImportField.Phone, "0803 111 0001", "08031110001", 0.95],
      [ImportField.Unit, "A1", "A1", 0.96],
      [ImportField.Price, "10,000,000", "10000000", 0.95],
      [ImportField.Plan, "Outright", "Outright", 0.95],
      [ImportField.SaleDate, "02/03/2026", "2026-03-02", 0.93],
      [ImportField.PaymentDate, "02/03/2026", "2026-03-02", 0.93],
      [ImportField.Amount, "10,000,000", "10000000", 0.95],
    ],
  },
  {
    cells: [
      [ImportField.BuyerName, "Bayo Adeyemi", "Bayo Adeyemi", 0.96],
      [ImportField.Phone, "0803 111 0002", "08031110002", 0.94],
      [ImportField.Unit, "A2", "A2", 0.96],
      [ImportField.Price, "12,000,000", "12000000", 0.94],
      [ImportField.Plan, "6 months", "6 months", 0.93],
      [ImportField.SaleDate, "01/04/2026", "2026-04-01", 0.92],
      [ImportField.PaymentDate, "01/04/2026", "2026-04-01", 0.92],
      [ImportField.Amount, "4,800,000", "4800000", 0.94],
    ],
  },
  { cells: [[ImportField.PaymentDate, "03/05/2026", "2026-05-03", 0.92], [ImportField.Amount, "1,200,000", "1200000", 0.93]] },
  { cells: [[ImportField.PaymentDate, "02/06/2026", "2026-06-02", 0.91], [ImportField.Amount, "1,200,000", "1200000", 0.93]] },
  { cells: [[ImportField.PaymentDate, "05/07/2026", "2026-07-05", 0.9], [ImportField.Amount, "1,200,000", "1200000", 0.62]] },
  {
    cells: [
      [ImportField.BuyerName, "Emeka Nwosu", "Emeka Nwosu", 0.96],
      [ImportField.Phone, "0803 111 0005", "08031110005", 0.94],
      [ImportField.Unit, "B2", "B2", 0.95],
      [ImportField.Price, "10,000,000", "10000000", 0.94],
      [ImportField.Plan, "Outright", "Outright", 0.94],
      [ImportField.SaleDate, "01/09/2026", "2026-09-01", 0.92],
      [ImportField.PaymentDate, "01/09/2026", "2026-09-01", 0.92],
      [ImportField.Amount, "6,000,000", "6000000", 0.94],
    ],
  },
  { cells: [[ImportField.Notes, "all paid – admin", "all paid – admin", 0.9]] },
];

export const fakeReadPhoto = () => {
  const band = 0.8 / SAMPLE_PAGE_LINES.length;
  return {
    lines: SAMPLE_PAGE_LINES.map((line, index) => ({
      line: index + 1,
      top: Number((0.12 + index * band).toFixed(3)),
      bottom: Number((0.12 + (index + 1) * band).toFixed(3)),
      cells: line.cells.map(([field, text, value, confidence]) => ({ field, text, value, confidence })),
    })),
  };
};

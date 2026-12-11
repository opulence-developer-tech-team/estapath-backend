import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { importConvert } from "../../src/importBatch/convert";
import { sheetParser } from "../../src/importBatch/parse";
import { guessColumns } from "../../src/importBatch/headers";
import { DateOrder, ImportField, SheetFormat } from "../../src/importBatch/enum";

// 5b: what code reads from a cell. The AI only fills gaps, and every value
// it gives is checked against these readings of the same text.
describe("amounts", () => {
  const naira = (text: string) => importConvert.amount(text, 2, "NGN");

  it("reads the ways a ledger writes naira, in kobo", () => {
    expect(naira("₦10,000,000")).toEqual({ minor: 1_000_000_000, negative: false });
    expect(naira("N 4,800,000")).toEqual({ minor: 480_000_000, negative: false });
    expect(naira("NGN 1200000")).toEqual({ minor: 120_000_000, negative: false });
    expect(naira("1.2m")).toEqual({ minor: 120_000_000, negative: false });
    expect(naira("4.8 million")).toEqual({ minor: 480_000_000, negative: false });
    expect(naira("600k")).toEqual({ minor: 60_000_000, negative: false });
    expect(naira("1,200,000.50")).toEqual({ minor: 120_000_050, negative: false });
  });

  it("marks money going out (D9) and refuses what isn't one amount", () => {
    expect(naira("(500,000)")).toEqual({ minor: 50_000_000, negative: true });
    expect(naira("-500000")).toEqual({ minor: 50_000_000, negative: true });
    for (const text of ["??", "", "all paid", "1.2m bal 600k", "1,2,3"]) expect(naira(text), text).toBeNull();
  });

  it("refuses another currency's amount, so a reader can't claim it either", () => {
    for (const text of ["$500", "USD 1,200,000", "£600k", "€ 2m"]) {
      expect(naira(text), text).toBeNull();
      expect(importConvert.amountCandidates(text, 2, "NGN"), text).toEqual([]);
    }
  });

  it("lists every figure in a cell, to check what a reader claims", () => {
    expect(importConvert.amountCandidates("1.2m bal 600k", 2, "NGN")).toEqual(expect.arrayContaining([120_000_000, 60_000_000]));
    expect(importConvert.amountCandidates("all paid – admin", 2, "NGN")).toEqual([]);
  });
});

describe("dates", () => {
  it("reads day first in Nigeria and says when that was a guess (D8)", () => {
    expect(importConvert.date("02/03/2026", DateOrder.DayFirst)).toEqual({ iso: "2026-03-02", ambiguous: true });
    expect(importConvert.date("02/03/2026", DateOrder.MonthFirst)).toEqual({ iso: "2026-02-03", ambiguous: true });
    expect(importConvert.date("15/01/2026", DateOrder.DayFirst)).toEqual({ iso: "2026-01-15", ambiguous: false });
    expect(importConvert.date("2026-10-01", DateOrder.DayFirst)).toEqual({ iso: "2026-10-01", ambiguous: false });
    expect(importConvert.date("5th July 2026", DateOrder.DayFirst)).toEqual({ iso: "2026-07-05", ambiguous: false });
    expect(importConvert.date("Jul 5 2026", DateOrder.DayFirst)).toEqual({ iso: "2026-07-05", ambiguous: false });
  });

  it("refuses dates that don't exist", () => {
    for (const text of ["31/02/2026", "13/13/2026", "yesterday", ""]) expect(importConvert.date(text, DateOrder.DayFirst), text).toBeNull();
  });

  it("finds a date's parts in its source text, however written", () => {
    expect(importConvert.dateInText("2026-07-05", "5th July 2026")).toBe(true);
    expect(importConvert.dateInText("2026-07-05", "05/07/2026")).toBe(true);
    expect(importConvert.dateInText("2026-07-06", "05/07/2026")).toBe(false);
  });
});

describe("phones and names", () => {
  it("reads Nigerian numbers however written, and refuses what isn't one", () => {
    for (const text of ["0803-111-0001", "+234 803 111 0001", "8031110001", "0803 111 0001"]) expect(importConvert.phone(text, "NG"), text).toBe("+2348031110001");
    expect(importConvert.phone("12345", "NG")).toBeNull();
    expect(importConvert.phoneInText("+2348031110001", "call 0803 111 0001", "NG")).toBe(true);
    expect(importConvert.phoneInText("+2348031110009", "call 0803 111 0001", "NG")).toBe(false);
  });

  it("keeps a name only if it is in the cell", () => {
    expect(importConvert.nameInText("Bayo Adeyemi", "bayo  adeyemi (A2)")).toBe(true);
    expect(importConvert.nameInText("Bayo Adeyemi", "Chidi Eze")).toBe(false);
  });

  it("knows totals rows and words that need a person", () => {
    expect(importConvert.isTotalsText("TOTAL")).toBe(true);
    expect(importConvert.isTotalsText("Grand total")).toBe(true);
    expect(importConvert.needsPerson("refund to client")).toBe(true);
    expect(importConvert.needsPerson("deposit")).toBe(false);
  });
});

describe("headers", () => {
  it("guesses the usual ledger headers, and never takes a balance for an amount", () => {
    expect(guessColumns(["Client", "Tel", "Plot No", "Amt Pd", "Date", "Remarks", "Balance"]).map((column) => column.field)).toEqual([
      ImportField.BuyerName,
      ImportField.Phone,
      ImportField.Unit,
      ImportField.Amount,
      ImportField.PaymentDate,
      ImportField.Notes,
      ImportField.Ignore,
    ]);
  });
});

describe("sheets", () => {
  it("parses a CSV with quotes, a BOM and semicolons", async () => {
    const csv = Buffer.from('﻿Buyer;Amount\n"Obi, Amaka";"1.200.000"\n"Say ""hi""";5\n');
    const parsed = await sheetParser.parse(csv);
    expect(parsed.format).toBe(SheetFormat.Csv);
    expect(parsed.blocks[0].header).toEqual(["Buyer", "Amount"]);
    expect(parsed.blocks[0].rows.map((row) => row.cells)).toEqual([
      ["Obi, Amaka", "1.200.000"],
      ['Say "hi"', "5"],
    ]);
  });

  it("refuses an old Excel file and a binary file in words", async () => {
    const ole = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(64)]);
    await expect(sheetParser.parse(ole)).rejects.toMatchObject({ status: 415 });
    await expect(sheetParser.parse(Buffer.from([0x00, 0x01, 0x02, 0xff, 0xfe]))).rejects.toMatchObject({ status: 415 });
  });

  it("reads a formula's saved result without running it", async () => {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet("Ledger");
    sheet.addRow(["Buyer", "Amount"]);
    sheet.addRow(["Amaka Obi", { formula: "1000000*10", result: 10_000_000 }]);
    sheet.addRow(["Bayo Adeyemi", { formula: 'HYPERLINK("http://example.invalid","1200000")', result: "1200000" }]);
    const parsed = await sheetParser.parse(Buffer.from(await book.xlsx.writeBuffer()));
    expect(parsed.format).toBe(SheetFormat.Xlsx);
    expect(parsed.blocks[0].rows.map((row) => row.cells[1])).toEqual(["10000000", "1200000"]);
  });
});

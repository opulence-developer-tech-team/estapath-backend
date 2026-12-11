import ExcelJS from "exceljs";
import config from "../config";
import { AppError } from "../utils/error";
import { SheetFormat } from "./enum";
import { importConvert } from "./convert";

// One table in a sheet: a header row and the rows under it, up to the next
// header row. A developer's sheet often has two (09 §11.2: plots with their
// price and plan at the top, payments below).
export interface ISheetBlock {
  block: number;
  headerRow: number;
  header: string[];
  rows: ISheetRow[];
}

export interface ISheetRow {
  rowNumber: number;
  cells: string[];
}

export interface IParsedSheet {
  format: SheetFormat;
  sheetNames: string[];
  sheet: string;
  blocks: ISheetBlock[];
  // Rows above the first header: titles and notes, shown as skipped.
  loose: ISheetRow[];
  rowCount: number;
}

const MAX_CELL = 500;
const ZIP_LOCAL = 0x04034b50;
const ZIP_END = 0x06054b50;
const ZIP_CENTRAL = 0x02014b50;
const OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

export const columnLetter = (index: number): string => {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
};

export const columnIndex = (letter: string): number => [...letter].reduce((total, char) => total * 26 + (char.charCodeAt(0) - 64), 0) - 1;

const tooBig = () => new AppError(413, `A sheet can have at most ${config.import.maxRows.toLocaleString("en")} rows. Split it into smaller files.`);

class SheetParser {
  // What the bytes are, whatever the file is called.
  public sniff(bytes: Buffer): SheetFormat {
    if (bytes.length >= 4 && bytes.readUInt32LE(0) === ZIP_LOCAL) return SheetFormat.Xlsx;
    if (bytes.subarray(0, 8).equals(OLE)) throw new AppError(415, "This is an old Excel file (.xls). Save it as .xlsx or .csv and upload that.");
    if (bytes.includes(0)) throw new AppError(415, "This file isn't a spreadsheet. Upload a .csv or .xlsx file.");
    const text = bytes.toString("utf8");
    if (text.includes("�")) throw new AppError(415, "This file isn't readable text. Save it as CSV (UTF-8) or .xlsx and upload that.");
    return SheetFormat.Csv;
  }

  public async parse(bytes: Buffer, sheet?: string): Promise<IParsedSheet> {
    const format = this.sniff(bytes);
    if (format === SheetFormat.Csv) return this.split(format, ["CSV"], "CSV", this.csv(bytes.toString("utf8")));
    return this.xlsx(bytes, sheet);
  }

  // ---- CSV (RFC 4180, with ; or tab as the separator when that is what's used)

  private csv(text: string): string[][] {
    const body = text.replace(/^﻿/, "");
    const firstLine = body.slice(0, body.search(/\r?\n|$/));
    const separator = [",", ";", "\t"].map((char) => ({ char, count: firstLine.split(char).length })).sort((a, b) => b.count - a.count)[0].char;
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < body.length; i++) {
      const char = body[i];
      if (quoted) {
        if (char === '"' && body[i + 1] === '"') {
          cell += '"';
          i++;
        } else if (char === '"') quoted = false;
        else cell += char;
        continue;
      }
      if (char === '"' && cell === "") quoted = true;
      else if (char === separator) {
        row.push(cell);
        cell = "";
      } else if (char === "\n" || char === "\r") {
        if (char === "\r" && body[i + 1] === "\n") i++;
        row.push(cell);
        rows.push(row);
        if (rows.length > config.import.maxRows + 1) throw tooBig();
        row = [];
        cell = "";
      } else cell += char;
    }
    if (cell !== "" || row.length) {
      row.push(cell);
      rows.push(row);
    }
    return rows;
  }

  // ---- Excel -------------------------------------------------------------------

  // The unpacked size and entry count from the zip's own directory, before
  // anything is unpacked: a small file that unpacks to gigabytes is refused.
  private checkZip(bytes: Buffer) {
    const from = Math.max(0, bytes.length - 65_557);
    let end = -1;
    for (let i = bytes.length - 22; i >= from; i--) {
      if (bytes.readUInt32LE(i) === ZIP_END) {
        end = i;
        break;
      }
    }
    if (end < 0) throw new AppError(415, "This Excel file is damaged. Open it in Excel, save it again and upload that.");
    const entries = bytes.readUInt16LE(end + 10);
    let offset = bytes.readUInt32LE(end + 16);
    let unpacked = 0;
    if (entries > 2000) throw new AppError(413, "This Excel file has too many parts to read.");
    for (let i = 0; i < entries; i++) {
      if (offset + 46 > bytes.length || bytes.readUInt32LE(offset) !== ZIP_CENTRAL) throw new AppError(415, "This Excel file is damaged. Open it in Excel, save it again and upload that.");
      unpacked += bytes.readUInt32LE(offset + 24);
      offset += 46 + bytes.readUInt16LE(offset + 28) + bytes.readUInt16LE(offset + 30) + bytes.readUInt16LE(offset + 32);
    }
    if (unpacked > config.import.sheetMaxUnpackedBytes) throw new AppError(413, "This Excel file is too large once opened. Save only the sheet you need and upload that.");
  }

  // A cell as text. Formulas are never worked out: the value Excel saved
  // with the file is used, or the formula itself as text (09 §4 step 2).
  private cellText(value: ExcelJS.CellValue): string {
    if (value === null || value === undefined) return "";
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    if (typeof value === "object") {
      if ("richText" in value) return value.richText.map((part) => part.text).join("");
      if ("formula" in value || "sharedFormula" in value) {
        const result = (value as ExcelJS.CellFormulaValue).result;
        if (result === undefined || result === null || typeof result === "object") return result instanceof Date ? result.toISOString().slice(0, 10) : "";
        return String(result);
      }
      if ("text" in value) return String((value as ExcelJS.CellHyperlinkValue).text);
      if ("error" in value) return "";
    }
    return String(value);
  }

  private async xlsx(bytes: Buffer, wanted?: string): Promise<IParsedSheet> {
    this.checkZip(bytes);
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(bytes as unknown as ArrayBuffer);
    } catch {
      throw new AppError(415, "This Excel file couldn't be opened. Open it in Excel, save it again and upload that.");
    }
    const sheets = workbook.worksheets.filter((sheet) => sheet.state !== "hidden" && sheet.state !== "veryHidden");
    const sheetNames = sheets.map((sheet) => sheet.name);
    const chosen = wanted ? sheets.find((sheet) => sheet.name === wanted) : (sheets.find((sheet) => sheet.actualRowCount > 0) ?? sheets[0]);
    if (!chosen) throw new AppError(wanted ? 400 : 415, wanted ? "That sheet isn't in this file." : "This Excel file has no sheets.");
    if (chosen.rowCount > config.import.maxRows + 1) throw tooBig();

    const rows: string[][] = [];
    for (let r = 1; r <= chosen.rowCount; r++) {
      const row = chosen.getRow(r);
      const cells: string[] = [];
      for (let c = 1; c <= Math.min(chosen.columnCount, config.import.maxColumns); c++) cells.push(this.cellText(row.getCell(c).value));
      rows.push(cells);
    }
    return this.split(SheetFormat.Xlsx, sheetNames, chosen.name, rows);
  }

  // ---- tables --------------------------------------------------------------------

  private split(format: SheetFormat, sheetNames: string[], sheet: string, raw: string[][]): IParsedSheet {
    if (raw.length > config.import.maxRows + 1) throw tooBig();
    const rows = raw.map((cells, index) => ({
      rowNumber: index + 1,
      cells: cells.slice(0, config.import.maxColumns).map((cell) => importConvert.cleanText(cell).slice(0, MAX_CELL)),
    }));
    const blocks: ISheetBlock[] = [];
    const loose: ISheetRow[] = [];
    let current: ISheetBlock | null = null;
    for (const row of rows) {
      if (importConvert.isHeaderRow(row.cells)) {
        current = { block: blocks.length + 1, headerRow: row.rowNumber, header: row.cells, rows: [] };
        blocks.push(current);
        continue;
      }
      if (current) current.rows.push(row);
      else if (row.cells.some((cell) => !importConvert.isBlank(cell))) loose.push(row);
    }
    // No header anywhere: the first filled row is the header.
    if (!blocks.length && loose.length) {
      const [header, ...rest] = loose.splice(0);
      blocks.push({ block: 1, headerRow: header.rowNumber, header: header.cells, rows: rest });
    }
    if (!blocks.length) throw new AppError(400, "This sheet is empty.");
    if (blocks.length > 20) throw new AppError(400, "This sheet has more than 20 tables. Upload one table at a time.");
    return { format, sheetNames, sheet, blocks, loose, rowCount: rows.length };
  }
}

export const sheetParser = new SheetParser();

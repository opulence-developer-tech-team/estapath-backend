import fs from "fs/promises";
import path from "path";
import zlib from "zlib";
import ExcelJS from "exceljs";
import mongoose from "mongoose";
import config from "../../src/config";
import { IFullBuyer } from "./fullBuyer";
import { pdfText } from "./pdf";

export interface ILeftover {
  // A collection and field, or a stored file.
  place: string;
  word: string;
}

const NUMBERED = /\.\d+(?=\.|$)/g;
const IMAGES = [Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.from([0xff, 0xd8, 0xff]), Buffer.from("RIFF")];
export const isImage = (bytes: Buffer) => IMAGES.some((start) => bytes.subarray(0, start.length).equals(start));

// Every string anywhere inside a value, with where it is.
const strings = (value: unknown, at: string): [string, string][] => {
  if (typeof value === "string") return [[at, value]];
  if (typeof value === "number") return [[at, String(value)]];
  if (!value || typeof value !== "object" || value instanceof Date || value instanceof mongoose.Types.ObjectId) return [];
  // The names of keys too: a map can be keyed by a name.
  return Object.entries(value).flatMap(([key, inner]) => [[`${at}.${key}`, key] as [string, string], ...strings(inner, `${at}.${key}`)]);
};

const wordsOf = (buyer: IFullBuyer) => [...buyer.name.split(" "), ...Object.values(buyer.words)].map((word) => word.toLowerCase());
const found = (text: string, buyer: IFullBuyer) => {
  const lower = text.toLowerCase();
  const hits = wordsOf(buyer).filter((word) => lower.includes(word));
  // The number however it is written: +234 809…, 0809…, 0809-555-….
  if (text.replace(/[^\d]/g, "").includes(buyer.phone.slice(1))) hits.push("the phone number");
  return hits;
};

// Every file inside a zip, by its directory at the end.
const unzip = (bytes: Buffer) => {
  const files: Record<string, Buffer> = {};
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let at = bytes.readUInt32LE(end + 16);
  for (let count = bytes.readUInt16LE(end + 10); count > 0; count--) {
    const [method, size, nameLength, extra, comment, local] = [bytes.readUInt16LE(at + 10), bytes.readUInt32LE(at + 20), bytes.readUInt16LE(at + 28), bytes.readUInt16LE(at + 30), bytes.readUInt16LE(at + 32), bytes.readUInt32LE(at + 42)];
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const body = bytes.subarray(start, start + size);
    files[bytes.toString("utf8", at + 46, at + 46 + nameLength)] = method === 8 ? zlib.inflateRawSync(body) : body;
    at += 46 + nameLength + extra + comment;
  }
  return files;
};

/** A stored file's text. A word in a compressed file isn't in its bytes, so it is opened (18 §E6). */
export const textOf = async (bytes: Buffer): Promise<string> => {
  if (isImage(bytes)) return "";
  if (bytes.subarray(0, 4).toString() === "%PDF") return pdfText(bytes);
  if (bytes.subarray(0, 2).toString() !== "PK") return bytes.toString("utf8");
  const parts = unzip(bytes);
  if (parts["xl/workbook.xml"]) {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(bytes as unknown as ArrayBuffer);
    const cells: string[] = [];
    book.eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => void cells.push(cell.text))));
    return cells.join("\n");
  }
  return (await Promise.all(Object.entries(parts).map(async ([name, inner]) => `${name}\n${await textOf(inner)}`))).join("\n");
};

/** Every file on the disk of the tests' store that belongs to this organisation, by its key. */
export const storedKeys = async (orgId: string) => {
  const root = path.join(config.storage.localDir, "org", orgId);
  const names = await fs.readdir(root, { recursive: true, withFileTypes: true }).catch(() => []);
  return names.filter((entry) => entry.isFile()).map((entry) => path.relative(config.storage.localDir, path.join(entry.parentPath, entry.name)));
};

/**
 * Reads every document in every collection and every stored file, and gives
 * every place that still says something of this buyer (18 §E6, test 1).
 */
export const leftovers = async (orgId: string, buyer: IFullBuyer): Promise<ILeftover[]> => {
  const db = mongoose.connection.db!;
  const hits: ILeftover[] = [];
  for (const { name } of await db.listCollections().toArray()) {
    for await (const document of db.collection(name).find()) {
      for (const [at, text] of strings(document, name)) hits.push(...found(text, buyer).map((word) => ({ place: at.replace(NUMBERED, ""), word })));
    }
  }
  for (const key of await storedKeys(orgId)) {
    const text = await textOf(await fs.readFile(path.join(config.storage.localDir, key)));
    hits.push(...found(text, buyer).map((word) => ({ place: `file ${key}`, word })));
  }
  return hits;
};

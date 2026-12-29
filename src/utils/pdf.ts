import fs from "fs";
import path from "path";
import * as fontkit from "fontkit";
import PDFDocument from "pdfkit";
import { Response } from "express";

// PDFs for buyers (17 §A6): made by PDFKit, with our own font inside, so ₦
// and names such as Ṣadé look the same on every phone. The same input gives
// the same bytes: the dates come from the record, and PDFKit is pinned. A receipt is
// not compressed (two versions of Node may compress differently), so that it is
// the same file years later. A statement is made anew each time and can be
// long: compressed, the largest is a tenth of the size (17 §C3).
const FONTS = path.resolve(__dirname, "../../config/fonts");
// Opened once and kept: opening the two fonts again for every document was a
// third of the work (18 §D). PDFKit takes an open font, and each document
// still makes its own subset, so the bytes are the same.
const open = (name: string) => fontkit.create(fs.readFileSync(path.join(FONTS, name)));
let fonts: Record<PdfFont, fontkit.Font> | undefined;

export enum PdfFont {
  Regular = "Regular",
  Bold = "Bold",
}

type Doc = PDFKit.PDFDocument;
type Element = PDFKit.PDFStructureElement;
interface IFontkitHolder {
  _font: { font: { hasGlyphForCodePoint(code: number): boolean } };
}

export interface IPdfPage {
  doc: Doc;
  // One tagged piece of text, so a screen reader reads it in order.
  tag(type: string, draw: () => void, alt?: string): void;
  font(font: PdfFont, size: number, color: string): Doc;
  // Without the letters the font doesn't have (an emoji in a name).
  clean(text: string): string;
}

export const renderPdf = (options: { title: string; at: Date; margin: number; compress?: boolean }, draw: (page: IPdfPage) => void): Promise<Buffer> => {
  fonts ??= { [PdfFont.Regular]: open("Inter-Regular.ttf"), [PdfFont.Bold]: open("Inter-Bold.ttf") };
  const doc = new PDFDocument({
    size: "A4", margin: options.margin, pdfVersion: "1.7", subset: "PDF/UA", tagged: true, lang: "en", displayTitle: true, compress: options.compress ?? false, bufferPages: true,
    info: { Title: options.title, CreationDate: options.at, ModDate: options.at },
  } as unknown as PDFKit.PDFDocumentOptions);
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  for (const [name, font] of Object.entries(fonts)) doc.registerFont(name, font as unknown as Buffer);
  doc.font(PdfFont.Regular);
  const known = (doc as unknown as IFontkitHolder)._font.font;
  const parts: Element[] = [];
  draw({
    doc,
    tag(type, content, alt) {
      const marked = doc.markStructureContent(type);
      content();
      doc.endMarkedContent();
      parts.push(doc.struct(type, alt ? { alt } : {}, marked));
    },
    font: (font, size, color) => doc.font(font).fontSize(size).fillColor(color),
    clean: (text) => [...text.normalize("NFC")].filter((letter) => known.hasGlyphForCodePoint(letter.codePointAt(0)!)).join("").replace(/\s+/g, " ").trim(),
  });
  doc.addStructure(doc.struct("Document", {}, parts));
  doc.end();
  return done;
};

// Never cached: it holds a buyer's money.
export const sendPdf = (res: Response, name: string, bytes: Buffer) => {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
  return res.status(200).type("application/pdf").send(bytes);
};

import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

// A made PDF, read back as a person's phone would: every page's words.
export const pdfPages = async (bytes: Buffer) => {
  const pdf = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  const pages: string[] = [];
  for (let page = 1; page <= pdf.numPages; page++) {
    const { items } = await (await pdf.getPage(page)).getTextContent();
    pages.push(items.map((item) => ("str" in item ? item.str : "")).join(" ").replace(/\s+/g, " ").normalize("NFC"));
  }
  return pages;
};

export const pdfText = async (bytes: Buffer) => (await pdfPages(bytes)).join("\n");

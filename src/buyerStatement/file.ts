import { PdfFont, renderPdf } from "../utils/pdf";
import { IStatementPaper } from "./interface";

// The statement on paper (17 §A5): one column, nothing under 10 points, each
// table's headings again on every page, and "Page 2 of 5" at the foot.
const INK = "#0f172a";
const QUIET = "#475569";
const LINE = "#cbd5e1";
const MARGIN = 48;
const LABEL = 168;
const FOOT = 26;
const LOGO = { width: 150, height: 56 };
const SIZE = 10;

interface IColumn {
  title: string;
  width: number;
  isAmount?: boolean;
}
const INSTALMENTS: IColumn[] = [{ title: "Due", width: 103 }, { title: "Amount", width: 106, isAmount: true }, { title: "Paid", width: 106, isAmount: true }, { title: "Still owed", width: 106, isAmount: true }, { title: "", width: 78 }];
const PAYMENTS: IColumn[] = [{ title: "Date", width: 103 }, { title: "How", width: 84 }, { title: "Reference", width: 132 }, { title: "Amount", width: 104, isAmount: true }, { title: "Receipt", width: 76 }];

export const drawStatement = (paper: IStatementPaper, madeOn: string, logo: Buffer | null, at: Date) =>
  renderPdf({ title: `${paper.title}, ${paper.asAt.toLowerCase()}`, at, margin: MARGIN }, ({ doc, tag, font, clean }) => {
    const width = doc.page.width - 2 * MARGIN;
    const bottom = doc.page.height - MARGIN - FOOT;
    // Never a heading alone at the foot of a page.
    const room = (height: number) => {
      if (doc.y + height <= bottom) return false;
      doc.addPage();
      return true;
    };
    const line = (type: string, weight: PdfFont, size: number, color: string, text: string, gap = 3) => {
      room(font(weight, size, color).heightOfString(clean(text), { width }));
      tag(type, () => font(weight, size, color).text(clean(text), MARGIN, doc.y, { width }));
      doc.y += gap;
    };
    const rule = (gap = 14) => {
      doc.markContent("Artifact", { type: "Layout" });
      doc.moveTo(MARGIN, doc.y).lineTo(MARGIN + width, doc.y).lineWidth(0.75).strokeColor(LINE).stroke();
      doc.endMarkedContent();
      doc.y += gap;
    };
    const heading = (text: string, needs = 60) => {
      doc.y += 12;
      room(needs);
      line("H2", PdfFont.Bold, 14, INK, text, 6);
    };
    const pairs = (rows: { label: string; value: string }[], size: number) => {
      for (const { label, value } of rows) {
        const height = Math.max(font(PdfFont.Regular, size - 1, QUIET).heightOfString(clean(label), { width: LABEL - 12 }), font(PdfFont.Bold, size, INK).heightOfString(clean(value), { width: width - LABEL }));
        room(height);
        const top = doc.y;
        tag("P", () => {
          font(PdfFont.Regular, size - 1, QUIET).text(clean(label), MARGIN, top, { width: LABEL - 12 });
          font(PdfFont.Bold, size, INK).text(clean(value), MARGIN + LABEL, top, { width: width - LABEL });
        });
        doc.y = top + height + 6;
      }
    };
    const table = (columns: IColumn[], rows: string[][]) => {
      const cells = (values: string[], weight: PdfFont, color: string) => {
        const top = doc.y;
        const height = Math.max(...values.map((value, index) => font(weight, SIZE, color).heightOfString(clean(value) || " ", { width: columns[index].width - 8 })));
        tag("P", () => {
          let left = MARGIN;
          values.forEach((value, index) => {
            const { width: wide, isAmount } = columns[index];
            if (value) font(weight, SIZE, color).text(clean(value), left, top, { width: wide - 8, align: isAmount ? "right" : "left" });
            left += wide;
          });
        });
        doc.y = top + height + 5;
      };
      const head = () => {
        cells(columns.map((column) => column.title), PdfFont.Regular, QUIET);
        rule(6);
      };
      head();
      for (const row of rows) {
        const height = Math.max(...row.map((value, index) => font(PdfFont.Regular, SIZE, INK).heightOfString(clean(value) || " ", { width: columns[index].width - 8 })));
        if (room(height)) head();
        cells(row, PdfFont.Regular, INK);
      }
    };

    line("P", PdfFont.Bold, 14, INK, paper.forLine, 14);
    if (logo) {
      const top = doc.y;
      tag("Figure", () => doc.image(logo, MARGIN, top, { fit: [LOGO.width, LOGO.height] }), "Company logo");
      doc.y = top + LOGO.height + 10;
    }
    line("P", PdfFont.Bold, logo ? 15 : 24, INK, paper.company.name);
    for (const detail of [paper.company.address, paper.company.phone, paper.company.registrationNumber]) if (detail) line("P", PdfFont.Regular, 12, QUIET, detail, 2);
    doc.y += 10;
    rule();
    line("H1", PdfFont.Bold, 20, INK, paper.title);
    line("P", PdfFont.Bold, 13, INK, paper.asAt, 2);
    line("P", PdfFont.Regular, 12, QUIET, `Made on ${madeOn}`, 14);
    pairs(paper.totals, 13);

    for (const sale of paper.sales) {
      heading(sale.title, 110);
      pairs(sale.rows, 12);
      doc.y += 4;
      if (sale.instalments.length) table(INSTALMENTS, sale.instalments.map((row) => [row.due, row.amount, row.paid, row.left, row.words]));
    }
    if (paper.payments.length) {
      heading("Payments");
      table(PAYMENTS, paper.payments.map((row) => [row.on, row.how, row.reference ?? "", row.amount, row.receipt ?? ""]));
    }
    if (paper.corrections.length) {
      heading("Corrections");
      for (const text of paper.corrections) line("P", PdfFont.Regular, 11, INK, text, 5);
    }
    if (paper.held.length) {
      heading("Held for you");
      pairs(paper.held, 12);
    }
    if (paper.checking.length) {
      heading("Payments we are still checking");
      for (const text of paper.checking) line("P", PdfFont.Regular, 11, INK, text, 5);
    }
    doc.y += 8;
    room(40);
    rule();
    for (const note of paper.notes) line("P", PdfFont.Regular, 11, QUIET, note);

    const { count } = doc.bufferedPageRange();
    for (let page = 0; page < count; page++) {
      doc.switchToPage(page);
      doc.page.margins.bottom = 0;
      doc.markContent("Artifact", { type: "Pagination" });
      font(PdfFont.Regular, SIZE, QUIET).text(`Page ${page + 1} of ${count}`, MARGIN, doc.page.height - MARGIN - 12, { width, align: "right", lineBreak: false });
      doc.endMarkedContent();
    }
  });

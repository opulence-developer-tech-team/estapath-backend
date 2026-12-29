import { REMOVED_NAME_ON_PAPER } from "../../buyerRemoval/constants";
import { PaymentMethod } from "../../payment/enum";
import { moneyUtil } from "../../utils/money";
import { PdfFont, renderPdf } from "../../utils/pdf";
import { IPaperRow, IReceiptLayout } from "../interface";

// Layout 1 (28 December 2026). Never edited once a receipt has been made
// with it, and never removed: an old receipt must come out the same, byte
// for byte (17 §A4). A new design is a new file beside this one; the
// approved file in tests/issuedReceipts/approved holds it to that.
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const longDate = (date: string) => {
  const [year, month, day] = date.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
};

const METHODS: Record<PaymentMethod, string> = {
  [PaymentMethod.BankTransfer]: "Bank transfer",
  [PaymentMethod.Cash]: "Cash",
  [PaymentMethod.Pos]: "Card (POS)",
  [PaymentMethod.Cheque]: "Cheque",
  [PaymentMethod.Other]: "Another way",
};

const INK = "#0f172a";
const QUIET = "#475569";
const LINE = "#cbd5e1";
const MARGIN = 48;
const LABEL = 168;
const LOGO = { width: 150, height: 56 };

export const layoutV1: IReceiptLayout = {
  paper({ facts, number, replacesNumber }, names) {
    const money = (amountMinor: number) => moneyUtil.display(amountMinor, facts.symbol, facts.digits);
    const buyer = names.isAnonymised ? REMOVED_NAME_ON_PAPER : names.buyerName;
    const rows: IPaperRow[] = [{ label: "Received from", value: buyer }, { label: "Paid on", value: longDate(facts.paidOn) }, { label: "Paid by", value: METHODS[facts.method] }];
    const add = (label: string, value: string | false | undefined) => value && rows.push({ label, value });
    add("Payment reference", facts.reference);
    if (facts.unitLabel) add("For", `${facts.unitLabel}, ${facts.estateName}`);
    else if (facts.heldMinor) {
      add("For", "Held for you. Not yet put towards a plot.");
      add("Held for you", money(facts.heldMinor));
    } else add("For", "Not put towards a plot.");
    add("Paid ahead, held for you", Boolean(facts.paidAheadMinor) && money(facts.paidAheadMinor!));
    for (const back of facts.paidBack) add("Paid back to you", `${money(back.amountMinor)} on ${longDate(back.on)}`);
    add("Sale cancelled on", facts.saleCancelledOn && longDate(facts.saleCancelledOn));
    if (facts.leftMinor !== undefined) add(`Left to pay on ${longDate(facts.madeOn)}`, facts.leftMinor ? money(facts.leftMinor) : `${money(0)}. Paid in full.`);
    add("Confirmed by", names.confirmedByName);
    const { name, phone, address, registrationNumber } = facts.company;
    return {
      forLine: `For ${buyer}`,
      title: "Payment receipt",
      number,
      madeOn: longDate(facts.madeOn),
      replaces: replacesNumber && `This replaces receipt ${replacesNumber}.`,
      amount: money(facts.amountMinor),
      amountInWords: facts.amountInWords,
      rows,
      notes: ["This is a receipt for a payment. It is not a tax invoice or a proof of ownership."],
      company: { name, phone, address, registrationNumber },
    };
  },

  draw: (paper, logo, at) =>
    renderPdf({ title: `Payment receipt ${paper.number}`, at, margin: MARGIN }, ({ doc, tag, font, clean }) => {
      const width = doc.page.width - 2 * MARGIN;
      const line = (type: string, weight: PdfFont, size: number, color: string, text: string, gap = 0.3) =>
        tag(type, () => font(weight, size, color).text(clean(text), MARGIN, doc.y, { width }).moveDown(gap));
      const rule = () => {
        doc.markContent("Artifact", { type: "Layout" });
        doc.moveTo(MARGIN, doc.y).lineTo(MARGIN + width, doc.y).lineWidth(1).strokeColor(LINE).stroke();
        doc.endMarkedContent();
        doc.y += 14;
      };
      line("P", PdfFont.Bold, 14, INK, paper.forLine, 0.9);
      if (logo) {
        const top = doc.y;
        tag("Figure", () => doc.image(logo, MARGIN, top, { fit: [LOGO.width, LOGO.height] }), "Company logo");
        doc.y = top + LOGO.height + 10;
      }
      line("P", PdfFont.Bold, logo ? 15 : 24, INK, paper.company.name, 0.15);
      const { address, phone, registrationNumber } = paper.company;
      for (const detail of [address, phone, registrationNumber]) if (detail) line("P", PdfFont.Regular, 12, QUIET, detail, 0.1);
      doc.y += 10;
      rule();
      line("H1", PdfFont.Bold, 20, INK, paper.title, 0.15);
      line("P", PdfFont.Regular, 14, INK, `Receipt number ${paper.number}`, 0.1);
      line("P", PdfFont.Regular, 12, QUIET, `Made on ${paper.madeOn}`, 0.1);
      if (paper.replaces) line("P", PdfFont.Regular, 12, INK, paper.replaces, 0.1);
      doc.y += 12;
      line("P", PdfFont.Bold, 32, INK, paper.amount, 0.05);
      line("P", PdfFont.Regular, 13, INK, paper.amountInWords, 0.6);
      doc.y += 4;
      rule();
      for (const { label, value } of paper.rows) {
        const top = doc.y;
        tag("P", () => {
          font(PdfFont.Regular, 12, QUIET).text(label, MARGIN, top, { width: LABEL - 12 });
          const left = doc.y;
          font(PdfFont.Bold, 13, INK).text(clean(value) || "-", MARGIN + LABEL, top, { width: width - LABEL });
          doc.y = Math.max(doc.y, left) + 9;
        });
      }
      doc.y += 4;
      rule();
      for (const note of paper.notes) line("P", PdfFont.Regular, 11, QUIET, note);
    }),
};

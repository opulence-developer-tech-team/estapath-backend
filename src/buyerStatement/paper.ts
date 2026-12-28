import { IPaperRow } from "../issuedReceipt/interface";
import { safeReference } from "../issuedReceipt/facts";
import { ISalePosition } from "../ledger/interface";
import { PaymentEventType } from "../paymentEvent/enum";
import { VerificationStatus } from "../paymentState/enum";
import { moneyUtil } from "../utils/money";
import { zonedTime } from "../utils/zonedTime";
import { METHOD_WORDS, STANDING_WORDS } from "./constants";
import { InstalmentStanding } from "./enum";
import { IStatementInput, IStatementPaper, IStatementSale, IStatementTotals } from "./interface";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const longDate = (date: string) => {
  const [year, month, day] = date.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
};
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const least = (dates: (string | undefined)[]) => dates.filter((date): date is string => Boolean(date)).sort()[0];
const ASK = "Please ask us if you have a question.";

// The first unpaid instalment due on that day or later (17 §A5): the ledger's
// own next date may be overdue already.
const nextOn = (sale: ISalePosition) => sale.instalments.find((row) => row.owedMinor > 0 && row.dueDate >= sale.asOf)?.dueDate;
const owedOn = (sales: ISalePosition[], date: string) => sum(sales.flatMap((sale) => sale.instalments.filter((row) => row.dueDate === date).map((row) => row.owedMinor)));

const standing = (row: ISalePosition["instalments"][number], asOf: string) => {
  if (row.owedMinor <= 0) return InstalmentStanding.Paid;
  if (row.isOverdue) return InstalmentStanding.Overdue;
  if (row.paidMinor > 0) return InstalmentStanding.PartPaid;
  return row.dueDate === asOf ? InstalmentStanding.DueThatDay : InstalmentStanding.NotDueYet;
};

/**
 * What a statement says, or null when there is nothing to say (17 §A5).
 * Every figure is the ledger's own, as corrected; this only adds up the
 * sales and puts it in a buyer's words. No sentence says more than the
 * record proves (correction 5), and none names anyone else.
 */
export const statementPaper = (input: IStatementInput): { paper: IStatementPaper; totals: IStatementTotals } | null => {
  const { statement, sales, payments, events, receipts, company, currency, timezone, today } = input;
  const { asOf } = statement;
  const symbol = moneyUtil.symbol(currency);
  const digits = moneyUtil.exponent(currency);
  const money = (amountMinor: number) => moneyUtil.display(amountMinor, symbol, digits);
  const on = (at: Date) => zonedTime.calendarDate(at, timezone);
  // "10 July"; with its year when that isn't the statement's.
  const shortDate = (date: string) => (date.slice(0, 4) === asOf.slice(0, 4) ? longDate(date).replace(/ \d{4}$/, "") : longDate(date));

  const confirmed = statement.payments.filter((payment) => payment.verificationStatus === VerificationStatus.Confirmed);
  const pending = statement.payments.filter((payment) => payment.verificationStatus === VerificationStatus.PendingVerification);
  if (!statement.sales.length && !confirmed.length && !pending.length) return null;

  const titleOf = (sale: ISalePosition) => `${sales.get(sale.saleId)!.unitLabel}, ${sales.get(sale.saleId)!.estateName}`;
  const isCancelled = (sale: ISalePosition) => Boolean(sales.get(sale.saleId)!.cancelledOn);
  const active = statement.sales.filter((sale) => !isCancelled(sale));
  // Cancelling a sale leaves its money where it was, on its instalments: it
  // is the buyer's until it is paid back, so it is held, not paid for a plot.
  const heldOn = (sale: ISalePosition) => sale.creditMinor + (isCancelled(sale) ? sale.paidMinor : 0);
  const totals: IStatementTotals = {
    paidMinor: statement.receivedMinor - statement.reversedMinor,
    paidBackMinor: statement.refundedMinor,
    leftMinor: sum(active.map((sale) => sale.balanceMinor)),
    heldMinor: sum(statement.sales.map(heldOn)) + statement.unappliedMinor,
  };
  const left = (amountMinor: number) => (amountMinor ? money(amountMinor) : `${money(0)}. Paid in full.`);
  // Overdue, and what comes next: of one sale, or of all of them together.
  const ahead = (of: ISalePosition[]): IPaperRow[] => {
    const overdueMinor = sum(of.map((sale) => sale.overdueMinor));
    const next = least(of.map(nextOn));
    return [
      ...(overdueMinor ? [{ label: "Overdue", value: `${money(overdueMinor)} since ${longDate(least(of.map((sale) => sale.overdueSince)))}` }] : []),
      ...(next ? [{ label: "Next payment due", value: `${money(owedOn(of, next))} on ${longDate(next)}` }] : []),
    ];
  };

  const saleOf = (sale: ISalePosition): IStatementSale => {
    const { cancelledOn } = sales.get(sale.saleId)!;
    if (cancelledOn) {
      const rows = [
        { label: "Cancelled on", value: longDate(cancelledOn) },
        { label: "Paid", value: money(heldOn(sale) + sale.refundedMinor) },
        ...(sale.refundedMinor ? [{ label: "Paid back to you", value: money(sale.refundedMinor) }] : []),
        ...(heldOn(sale) ? [{ label: "Held for you", value: money(heldOn(sale)) }] : []),
      ];
      return { title: titleOf(sale), rows, instalments: [] };
    }
    return {
      title: titleOf(sale),
      rows: [{ label: "Price", value: money(sale.dueMinor) }, { label: "Paid", value: money(sale.paidMinor) }, { label: "Left to pay", value: left(sale.balanceMinor) }, ...ahead([sale])],
      instalments: sale.instalments.map((row) => {
        const is = standing(row, asOf);
        return { due: longDate(row.dueDate), amount: money(row.amountDueMinor), paid: money(row.paidMinor), left: money(row.owedMinor), standing: is, words: STANDING_WORDS[is] };
      }),
    };
  };

  // Corrections, in the order of the dates they are about.
  const lines: { date: string; text: string; paymentId: string }[] = [];
  for (const payment of confirmed) {
    const about = events.filter((event) => String(event.paymentId) === payment.paymentId);
    const paidOn = on(payment.paidAt);
    const reversals = about.filter((event) => event.type === PaymentEventType.Reversed);
    if (payment.reversedMinor && reversals.length) {
      const corrected = shortDate(on(reversals[reversals.length - 1].createdAt));
      const rest = payment.amountMinor - payment.reversedMinor;
      const what = `Payment of ${money(payment.amountMinor)} on ${shortDate(paidOn)} was`;
      lines.push({ date: paidOn, paymentId: payment.paymentId, text: `${what} ${rest > 0 ? `corrected to ${money(rest)}` : "taken off your account"} on ${corrected}. ${ASK}` });
    }
    for (const event of about.filter((row) => row.type === PaymentEventType.Refunded)) {
      const paidBackOn = on(event.refund?.paidOutAt ?? event.effectiveAt);
      if (paidBackOn <= asOf) lines.push({ date: paidBackOn, paymentId: payment.paymentId, text: `We paid back ${money(event.amountMinor!)} on ${shortDate(paidBackOn)}.` });
    }
  }
  // A paper they hold that is no longer valid, when nothing above says why
  // (correction 6). Never where the money went.
  const explained = new Set(lines.map((line) => line.paymentId));
  for (const receipt of receipts) {
    if (!receipt.wasShared || receipt.isStillTrue || receipt.isReplaced || receipt.paidOn > asOf || explained.has(receipt.paymentId)) continue;
    lines.push({ date: receipt.paidOn, paymentId: receipt.paymentId, text: `Payment receipt ${receipt.number} is no longer valid.` });
  }
  lines.sort((a, b) => a.date.localeCompare(b.date));

  const { name, phone, address, registrationNumber } = company;
  const paper: IStatementPaper = {
    forLine: `For ${input.buyerName}`,
    title: "Statement of account",
    asAt: `As at ${longDate(asOf)}`,
    totals: [
      { label: "Paid in all", value: money(totals.paidMinor) },
      ...(totals.paidBackMinor ? [{ label: "Paid back to you", value: money(totals.paidBackMinor) }] : []),
      ...(active.length ? [{ label: "Left to pay", value: left(totals.leftMinor) }] : []),
      ...ahead(active),
      ...(totals.heldMinor ? [{ label: "Held for you", value: money(totals.heldMinor) }] : []),
    ],
    sales: statement.sales.map(saleOf),
    payments: confirmed
      .filter((payment) => payment.amountMinor > payment.reversedMinor)
      .map((payment) => {
        const { method, reference } = payments.get(payment.paymentId)!;
        return {
          on: longDate(on(payment.paidAt)),
          how: METHOD_WORDS[method],
          reference: safeReference(reference),
          amount: money(payment.amountMinor - payment.reversedMinor),
          receipt: receipts.find((receipt) => receipt.paymentId === payment.paymentId && receipt.isStillTrue && !receipt.isReplaced)?.number,
        };
      }),
    corrections: lines.map((line) => line.text),
    held: [
      ...statement.sales.filter((sale) => heldOn(sale) > 0).map((sale) => ({ label: isCancelled(sale) ? `From ${titleOf(sale)}` : `Paid ahead on ${titleOf(sale)}`, value: money(heldOn(sale)) })),
      ...(statement.unappliedMinor > 0 ? [{ label: "Not yet put towards a plot", value: money(statement.unappliedMinor) }] : []),
    ],
    checking: pending.map((payment) => `A payment of ${money(payment.amountMinor)} dated ${shortDate(on(payment.paidAt))} is recorded and is being checked. It is not counted above.`),
    notes: [
      ...(asOf < today ? ["Corrections made after this day are already counted."] : []),
      "This is a statement of your payments. It is not a tax invoice or a proof of ownership.",
    ],
    company: { name, phone, address, registrationNumber },
  };
  return { paper, totals };
};

/**
 * The statement as a message, for a buyer who can't open the file: the
 * figures and the corrections, without every instalment and payment. One too
 * long for a message keeps the totals and says where the rest is.
 */
export const statementInWords = (paper: IStatementPaper, longest: number) => {
  const rows = (list: IPaperRow[]) => list.map(({ label, value }) => `${label}: ${value}`);
  const head = [`${paper.title}. ${paper.asAt}.`, ...rows(paper.totals)];
  const whole = [
    ...head,
    ...paper.sales.flatMap((sale) => ["", sale.title, ...rows(sale.rows)]),
    ...(paper.corrections.length ? ["", ...paper.corrections] : []),
    ...(paper.checking.length ? ["", ...paper.checking] : []),
    "",
    ...paper.notes,
  ].join("\n");
  return whole.length <= longest ? whole : [...head, "", "The full statement is a file. Please ask us for it.", ...paper.notes].join("\n");
};

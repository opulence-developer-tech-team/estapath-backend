import { Types } from "mongoose";
import { IEventRow, ILedgerRow, IScheduleRow } from "./interface";
import { INSTALMENT_LOTS, LOT_TYPES, REFUNDED_TYPES, REVERSED_TYPES } from "./constants";
import { LedgerEntryType } from "../ledgerEntry/enum";
import { PaymentEventType } from "../paymentEvent/enum";
import { VerificationStatus } from "../paymentState/enum";
import { IPaymentFigures } from "../paymentState/interface";
import { ISaleFigures } from "../saleAccount/interface";

const VERIFICATION = [PaymentEventType.VerificationConfirmed, PaymentEventType.VerificationRejected];
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const id = (value?: Types.ObjectId) => (value ? String(value) : "");

// Oldest first: due date, then sequence (the deposit is instalment 0).
export const byDueDate = <T extends IScheduleRow>(rows: T[]) =>
  [...rows].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.sequence - b.sequence);

// The arithmetic of 04 §2, on entries already in memory. Pure functions, so
// the cache an operation writes and a rebuild from the ledger always agree.
class LedgerBook {
  public isLot(row: ILedgerRow) {
    return LOT_TYPES.includes(row.entryType);
  }

  public isInstalmentLot(row: ILedgerRow) {
    return INSTALMENT_LOTS.includes(row.entryType);
  }

  // A lot's open amount: its amount less every adjustment that names it.
  public openAmounts(rows: ILedgerRow[]) {
    const open = new Map<string, number>();
    for (const row of rows) if (LOT_TYPES.includes(row.entryType)) open.set(id(row._id), row.amountMinor);
    for (const row of rows) {
      if (!row.adjustsEntryId) continue;
      const key = id(row.adjustsEntryId);
      open.set(key, (open.get(key) ?? 0) - row.amountMinor);
    }
    return open;
  }

  // Paid on each instalment: the open amount of its lots.
  public instalmentPaid(rows: ILedgerRow[], open = this.openAmounts(rows)) {
    const paid = new Map<string, number>();
    for (const row of rows) {
      if (!INSTALMENT_LOTS.includes(row.entryType) || !row.instalmentId) continue;
      const key = id(row.instalmentId);
      paid.set(key, (paid.get(key) ?? 0) + (open.get(id(row._id)) ?? 0));
    }
    return paid;
  }

  public creditOpen(rows: ILedgerRow[], open = this.openAmounts(rows)) {
    return sum(rows.filter((row) => row.entryType === LedgerEntryType.CreditCreated).map((row) => open.get(id(row._id)) ?? 0));
  }

  public totalOf(rows: ILedgerRow[], types: readonly LedgerEntryType[]) {
    return sum(rows.filter((row) => types.includes(row.entryType)).map((row) => row.amountMinor));
  }

  // A sale's figures from its schedule and its entries.
  public saleFigures(scheduleVersionId: Types.ObjectId, schedule: IScheduleRow[], rows: ILedgerRow[], isActive: boolean): ISaleFigures {
    const open = this.openAmounts(rows);
    const paidOn = this.instalmentPaid(rows, open);
    const instalments = byDueDate(schedule).map((row) => ({
      instalmentId: row._id,
      sequence: row.sequence,
      dueDate: row.dueDate,
      amountDueMinor: row.amountDueMinor,
      paidMinor: paidOn.get(id(row._id)) ?? 0,
    }));
    const dueMinor = sum(instalments.map((row) => row.amountDueMinor));
    const paidMinor = sum(instalments.map((row) => row.paidMinor));
    return {
      scheduleVersionId,
      paidMinor,
      balanceMinor: dueMinor - paidMinor,
      creditMinor: this.creditOpen(rows, open),
      refundedMinor: this.totalOf(rows, REFUNDED_TYPES),
      reversedMinor: this.totalOf(rows, REVERSED_TYPES),
      instalments,
      nextDueDate: instalments.find((row) => row.paidMinor < row.amountDueMinor)?.dueDate,
      isFullyPaid: paidMinor === dueMinor,
      isActive,
    };
  }

  // The tip of a supersession chain: the latest event of those types.
  public chainTip(events: IEventRow[], types: readonly PaymentEventType[]) {
    return [...events].filter((event) => types.includes(event.type)).sort((a, b) => b.sequence - a.sequence)[0];
  }

  public verificationTip(events: IEventRow[]) {
    return this.chainTip(events, VERIFICATION);
  }

  public matchTip(events: IEventRow[]) {
    return this.chainTip(events, [PaymentEventType.Matched]);
  }

  public verificationStatus(events: IEventRow[]) {
    const tip = this.verificationTip(events);
    if (!tip) return VerificationStatus.PendingVerification;
    return tip.type === PaymentEventType.VerificationConfirmed ? VerificationStatus.Confirmed : VerificationStatus.Rejected;
  }

  // A payment's figures (04 §2): confirmed = applied + credit + unapplied +
  // reversed + refunded, with unapplied derived and never below zero.
  public paymentFigures(amountMinor: number, events: IEventRow[], rows: ILedgerRow[]): IPaymentFigures & { confirmedMinor: number } {
    const open = this.openAmounts(rows);
    const verification = this.verificationTip(events);
    const match = this.matchTip(events);
    const verificationStatus = this.verificationStatus(events);
    const confirmedMinor = verificationStatus === VerificationStatus.Confirmed ? amountMinor : 0;
    const appliedMinor = sum(rows.filter((row) => INSTALMENT_LOTS.includes(row.entryType)).map((row) => open.get(id(row._id)) ?? 0));
    const creditMinor = this.creditOpen(rows, open);
    const reversedMinor = this.totalOf(rows, REVERSED_TYPES);
    const refundedMinor = this.totalOf(rows, REFUNDED_TYPES);
    return {
      verificationStatus,
      currentVerificationEventId: verification?._id,
      currentMatchEventId: match?._id,
      currentBuyerId: match?.buyerId,
      currentSaleId: match?.saleId,
      isMatched: Boolean(match),
      expectedInstalmentIds: match?.expectedInstalmentIds ?? [],
      confirmedMinor,
      appliedMinor,
      creditMinor,
      unappliedMinor: confirmedMinor - appliedMinor - creditMinor - reversedMinor - refundedMinor,
      reversedMinor,
      refundedMinor,
    };
  }
}

export const book = new LedgerBook();

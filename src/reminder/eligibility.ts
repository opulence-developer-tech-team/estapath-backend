import { DUE_SOON_DAYS } from "../collections/constants";
import { zonedTime } from "../utils/zonedTime";
import { DueTiming, ReminderStop } from "./enum";
import { IReminderEligibility, IReminderInput, IReminderInstalment } from "./interface";

const timingOf = (dueDate: string, today: string) => (dueDate < today ? DueTiming.Overdue : dueDate === today ? DueTiming.Today : DueTiming.Soon);

/**
 * Which instalments a buyer may be reminded about (Q38; 04 §7; 15 §5.3).
 * A pure function: Phase 6 uses it for drafts, Phase 9 for automatic
 * reminders. The checks run in the order of the table in 15 §5.3.
 *
 * Money waiting to be checked stops every kind of reminder (due soon, due
 * today, overdue) for the instalments it reaches: those it names, else the
 * oldest still owed, even one it covers only in part (correction 3.5).
 */
export const reminderEligibility = ({ buyer, account, pending, now, timeZone }: IReminderInput): IReminderEligibility => {
  const none = (stop: NonNullable<IReminderEligibility["stop"]>, extra: Partial<IReminderEligibility> = {}): IReminderEligibility => ({ stop, instalments: [], ...extra });
  if (buyer.optedOut) return none(ReminderStop.OptedOut);
  if (!account) return none(ReminderStop.NoSale);
  if (!account.isActive || account.isFullyPaid) return none(ReminderStop.SaleClosed);
  if (!buyer.paymentReminders) return none(ReminderStop.RemindersOff);
  if (buyer.paymentRemindersPausedUntil && buyer.paymentRemindersPausedUntil > now) {
    return none(ReminderStop.Paused, { pausedUntil: buyer.paymentRemindersPausedUntil, pauseReason: buyer.pauseReason });
  }

  const today = zonedTime.calendarDate(now, timeZone);
  const soonEnd = zonedTime.addCalendarDays(today, DUE_SOON_DAYS.week);
  const owed = account.instalments
    .map((row) => ({ instalmentId: row.instalmentId, sequence: row.sequence, dueDate: row.dueDate, owedMinor: row.amountDueMinor - row.paidMinor }))
    .filter((row) => row.owedMinor > 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.sequence - b.sequence);

  // Named instalments stop; money past what they owe flows on, oldest first.
  const reached = new Set<string>();
  let flowing = 0;
  for (const money of pending) {
    const named = new Set(money.expectedInstalmentIds.map(String));
    for (const id of named) reached.add(id);
    const namedOwed = owed.filter((row) => named.has(String(row.instalmentId))).reduce((sum, row) => sum + row.owedMinor, 0);
    flowing += Math.max(0, money.amountMinor - namedOwed);
  }
  for (const row of owed) {
    if (flowing <= 0) break;
    if (reached.has(String(row.instalmentId))) continue;
    reached.add(String(row.instalmentId));
    flowing -= row.owedMinor;
  }

  const instalments: IReminderInstalment[] = owed
    .filter((row) => row.dueDate < soonEnd)
    .map((row) => {
      const stopped = reached.has(String(row.instalmentId));
      return {
        instalmentId: row.instalmentId,
        sequence: row.sequence,
        dueDate: row.dueDate,
        owedMinor: row.owedMinor,
        timing: timingOf(row.dueDate, today),
        allowed: !stopped,
        ...(stopped && { stop: ReminderStop.PaymentBeingChecked as const }),
      };
    });
  return { instalments };
};

import { IBuildScheduleInput, IScheduleLine, ITermsInput } from "./interface";
import { InstalmentKind } from "../instalment/enum";
import { DepositType, InstalmentAmountRule } from "../paymentPlan/enum";
import { AppError } from "../utils/error";

const pad = (value: number) => String(value).padStart(2, "0");
const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

// Schedule arithmetic (Q29): calendar dates with no zone, month-end clamped,
// the rounding remainder on the last instalment, the deposit as instalment 0.
class ScheduleGenerator {
  // The same day of the month, a number of months later; 31 Jan + 1 month is
  // 28 (or 29) Feb.
  public addMonths(date: string, months: number) {
    const [year, month, day] = date.split("-").map(Number);
    const total = year * 12 + (month - 1) + months;
    const y = Math.floor(total / 12);
    const m = (total % 12) + 1;
    return `${y}-${pad(m)}-${pad(Math.min(day, daysInMonth(y, m)))}`;
  }

  // A percentage deposit is rounded down to a whole minor unit.
  public depositFor(priceMinor: number, terms: ITermsInput) {
    const deposit =
      terms.depositType === DepositType.Fixed ? terms.depositMinor ?? 0 : Math.floor((priceMinor * (terms.depositBasisPoints ?? 0)) / 10_000);
    if (deposit > priceMinor) throw new AppError(400, "The deposit can't be more than the price.");
    return deposit;
  }

  // The deposit (if any) due on its date, then the instalments monthly from
  // the first due date, covering totalMinor exactly.
  public build(input: IBuildScheduleInput): IScheduleLine[] {
    const { totalMinor, depositMinor, terms } = input;
    if (depositMinor > totalMinor) throw new AppError(400, "The deposit can't be more than the price.");
    const lines: IScheduleLine[] = [];
    if (depositMinor > 0) lines.push({ sequence: 0, kind: InstalmentKind.Deposit, dueDate: input.depositDueDate, amountDueMinor: depositMinor });

    const remaining = totalMinor - depositMinor;
    if (remaining === 0) return lines;
    const count = terms.instalmentCount;
    if (count < 1) throw new AppError(400, "Add at least one instalment, or make the deposit the full price.");

    const amounts = this.amounts(remaining, count, terms);
    amounts.forEach((amountDueMinor, index) =>
      lines.push({
        sequence: input.nextSequence + index,
        kind: InstalmentKind.Instalment,
        dueDate: this.addMonths(input.firstDueDate, index),
        amountDueMinor,
      })
    );
    return lines;
  }

  private amounts(remaining: number, count: number, terms: ITermsInput) {
    if (terms.instalmentAmountRule === InstalmentAmountRule.EqualSplit) {
      const each = Math.floor(remaining / count);
      if (each < 1) throw new AppError(400, "Too many instalments for the amount left to pay.");
      return [...Array(count - 1).fill(each), remaining - each * (count - 1)];
    }
    // Fixed amount: the last instalment balances the price (your decision of
    // 5 December 2026); refused if the fixed amounts reach it before then.
    const each = terms.instalmentAmountMinor ?? 0;
    const last = remaining - each * (count - 1);
    if (each < 1 || last < 1) {
      throw new AppError(400, "The fixed instalments reach the price before the last one. Use custom terms instead.");
    }
    return [...Array(count - 1).fill(each), last];
  }
}

export const scheduleGenerator = new ScheduleGenerator();

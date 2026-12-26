import { moneyUtil } from "./money";
import { zonedTime } from "./zonedTime";

// Dates, times and money in words, for text the server writes (the daily
// list's lines and the drafted messages). Always from a real date or an
// integer amount; never the other way round.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const words = {
  // "8 Jan" from "2027-01-08".
  day(date: string) {
    const [, month, day] = date.split("-").map(Number);
    return `${day} ${MONTHS[month - 1]}`;
  },
  // "8 Jan 2027".
  dayYear(date: string) {
    return `${words.day(date)} ${date.slice(0, 4)}`;
  },
  // "12 January".
  dayLong(date: string) {
    return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
  },
  // "Tuesday".
  weekday(date: string) {
    return new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
  },
  // "2:00 pm" in the zone.
  time(at: Date, timeZone: string) {
    return new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "2-digit", hour12: true, timeZone }).format(at).replace(/\s/g, " ").toLowerCase();
  },
  // The day an instant falls on in the zone: "8 Jan".
  dayOf(at: Date, timeZone: string) {
    return words.day(zonedTime.calendarDate(at, timeZone));
  },
  days(count: number) {
    return `${count} ${count === 1 ? "day" : "days"}`;
  },
  // "₦500,000", or "₦500,000.50" when there are kobo.
  money(amountMinor: number, currency: string, locale: string) {
    const exponent = moneyUtil.exponent(currency);
    const whole = amountMinor % 10 ** exponent === 0;
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: whole ? 0 : exponent,
      maximumFractionDigits: whole ? 0 : exponent,
    }).format(amountMinor / 10 ** exponent);
  },
};

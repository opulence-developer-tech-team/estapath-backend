// Calendar boundaries in an organisation's time zone, as UTC instants: the
// start of today, of this week (Monday) and of this month.

// One formatter per zone, kept: making one costs far more than using it, and
// a year of a large company asks thousands of times (16 §12.3). There are only
// as many as there are time zones.
const formatters = new Map<string, Intl.DateTimeFormat>();
const formatterFor = (timeZone: string) => {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "short",
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
};

const parts = (at: Date, timeZone: string) => {
  const values = Object.fromEntries(
    formatterFor(timeZone)
      .formatToParts(at)
      .map((part) => [part.type, part.value])
  );
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
    weekday: values.weekday as string,
  };
};

// How far the zone is ahead of UTC at this instant, in milliseconds.
const offsetAt = (at: Date, timeZone: string) => {
  const p = parts(at, timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at.getTime() / 1000) * 1000;
};

// The instant a local date's midnight falls on in the zone (DST-safe: the
// offset is read at the guess, then once more at the answer).
const midnight = (year: number, month: number, day: number, timeZone: string) => {
  const guess = Date.UTC(year, month - 1, day);
  const first = guess - offsetAt(new Date(guess), timeZone);
  return new Date(guess - offsetAt(new Date(first), timeZone));
};

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_MS = 86_400_000;

export const zonedTime = {
  startOfDay(at: Date, timeZone: string) {
    const p = parts(at, timeZone);
    return midnight(p.year, p.month, p.day, timeZone);
  },
  // Weeks start on Monday.
  startOfWeek(at: Date, timeZone: string) {
    const p = parts(at, timeZone);
    const back = WEEKDAYS.indexOf(p.weekday);
    const monday = new Date(Date.UTC(p.year, p.month - 1, p.day) - back * DAY_MS);
    return midnight(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate(), timeZone);
  },
  startOfMonth(at: Date, timeZone: string) {
    const p = parts(at, timeZone);
    return midnight(p.year, p.month, 1, timeZone);
  },
  // The calendar date ("2026-01-15") an instant falls on in the zone.
  calendarDate(at: Date, timeZone: string) {
    const p = parts(at, timeZone);
    return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
  },
  // The instant a calendar date ("2026-01-15") starts in the zone.
  startOfDate(date: string, timeZone: string) {
    const [year, month, day] = date.split("-").map(Number);
    return midnight(year, month, day, timeZone);
  },
  // The instant a local date and time ("2026-01-15", 14:05:30) falls on in
  // the zone (5d: a chat export's times have no zone). DST-safe like midnight.
  localInstant(date: string, hour: number, minute: number, second: number, timeZone: string) {
    const [year, month, day] = date.split("-").map(Number);
    const guess = Date.UTC(year, month - 1, day, hour, minute, second);
    const first = guess - offsetAt(new Date(guess), timeZone);
    return new Date(guess - offsetAt(new Date(first), timeZone));
  },
  // The local midnight a number of calendar days after another.
  addDays(start: Date, days: number, timeZone: string) {
    const p = parts(new Date(start.getTime() + 12 * 3_600_000), timeZone);
    const next = new Date(Date.UTC(p.year, p.month - 1, p.day) + days * DAY_MS);
    return midnight(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), timeZone);
  },
  // Calendar-date arithmetic, no zone needed: "2026-01-30" + 3 = "2026-02-02".
  addCalendarDays(date: string, days: number) {
    const [year, month, day] = date.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day) + days * DAY_MS).toISOString().slice(0, 10);
  },
  // Whole days from one calendar date to a later one.
  daysBetween(from: string, to: string) {
    const utc = (date: string) => {
      const [year, month, day] = date.split("-").map(Number);
      return Date.UTC(year, month - 1, day);
    };
    return Math.round((utc(to) - utc(from)) / DAY_MS);
  },
};

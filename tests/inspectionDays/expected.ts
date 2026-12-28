// The hand-worked group day of docs/architecture/17 §C4.5, copied as it stands
// there and committed before any Phase 7b code. If the code disagrees, the
// code is wrong until shown otherwise by hand. Naira.

export const NOW = "2026-08-20 12:00"; // Thursday, in Lagos
export const PERIOD = { from: "2026-08-01", to: "2026-08-20" };
export const DAY = { startsAt: "2026-08-15 10:00", seats: 9 }; // Saturday
export const PRICES = { kola: 5_000_000, nura: 4_000_000 };

export enum Rep {
  Ada = "ada",
  Bayo = "bayo",
}
export enum Step {
  // An ordinary visit, not on the day.
  Visit = "visit",
  VisitDone = "visit_done",
  Add = "add",
  // Their own visit moved to the day, refused because it is full.
  MoveRefused = "move_refused",
  Move = "move",
  TakeOff = "take_off",
  Arrive = "arrive",
  Came = "came",
  DidNotCome = "did_not_come",
  Buy = "buy",
  CancelSale = "cancel_sale",
}

export interface IDayStep {
  on: string;
  step: Step;
  buyer: string;
  by: Rep;
  guests?: number;
  visitAt?: string;
  // Seats taken straight after it, of 9.
  taken?: number;
}

// Everything that happens, in order, with the seats after each step
// (correction 14).
export const STEPS: IDayStep[] = [
  { on: "2026-08-03 10:00", step: Step.Visit, buyer: "rotimi", by: Rep.Bayo, visitAt: "2026-08-14 16:00" },
  { on: "2026-08-05 10:00", step: Step.Visit, buyer: "tobi", by: Rep.Ada, visitAt: "2026-08-13 10:00" },
  { on: "2026-08-10 10:00", step: Step.Add, buyer: "kola", by: Rep.Ada, guests: 1, taken: 2 },
  { on: "2026-08-10 11:00", step: Step.Add, buyer: "lami", by: Rep.Ada, taken: 3 },
  { on: "2026-08-11 10:00", step: Step.Add, buyer: "moji", by: Rep.Ada, taken: 4 },
  { on: "2026-08-11 11:00", step: Step.Add, buyer: "nura", by: Rep.Bayo, guests: 2, taken: 7 },
  { on: "2026-08-12 10:00", step: Step.Add, buyer: "sani", by: Rep.Ada, taken: 8 },
  { on: "2026-08-12 11:00", step: Step.Add, buyer: "ola", by: Rep.Bayo, taken: 9 },
  { on: "2026-08-12 12:00", step: Step.MoveRefused, buyer: "rotimi", by: Rep.Bayo, taken: 9 },
  { on: "2026-08-13 12:00", step: Step.VisitDone, buyer: "tobi", by: Rep.Ada },
  { on: "2026-08-14 10:00", step: Step.TakeOff, buyer: "ola", by: Rep.Bayo, taken: 8 },
  { on: "2026-08-14 11:00", step: Step.Move, buyer: "rotimi", by: Rep.Bayo, taken: 9 },
  { on: "2026-08-15 10:05", step: Step.Came, buyer: "kola", by: Rep.Ada, taken: 9 },
  { on: "2026-08-15 10:06", step: Step.Came, buyer: "lami", by: Rep.Ada, taken: 9 },
  { on: "2026-08-15 10:10", step: Step.Came, buyer: "nura", by: Rep.Bayo, taken: 9 },
  { on: "2026-08-15 10:12", step: Step.Came, buyer: "rotimi", by: Rep.Bayo, taken: 9 },
  // Never refused for seats: they are standing there.
  { on: "2026-08-15 10:20", step: Step.Arrive, buyer: "peju", by: Rep.Bayo, taken: 10 },
  { on: "2026-08-15 12:00", step: Step.DidNotCome, buyer: "moji", by: Rep.Ada, taken: 10 },
  // Nobody marks Sani.
  { on: "2026-08-18 10:00", step: Step.Buy, buyer: "kola", by: Rep.Ada },
  { on: "2026-08-19 10:00", step: Step.Buy, buyer: "nura", by: Rep.Bayo },
  { on: "2026-08-20 10:00", step: Step.CancelSale, buyer: "nura", by: Rep.Bayo },
];

// Phase 7's figures for 1 to 20 August.
export const FIGURES = {
  company: { booked: 9, completed: 6, noShows: 1, purchases: 2, value: 9_000_000, cancelled: 1, cancelledValue: 4_000_000 },
  // Kola, Lami, Moji, Sani, Tobi; came: Kola, Lami, Tobi.
  [Rep.Ada]: { booked: 5, completed: 3, noShows: 1, purchases: 1, value: 5_000_000, cancelled: 0, cancelledValue: 0 },
  // Nura, Rotimi, Ola, Peju; came: Nura, Rotimi, Peju.
  [Rep.Bayo]: { booked: 4, completed: 3, noShows: 0, purchases: 1, value: 4_000_000, cancelled: 1, cancelledValue: 4_000_000 },
};

// The day's own page.
export const DAY_PAGE = {
  company: { bookedBefore: 6, arrivedUnbooked: 1, came: 5, didNotCome: 1, notMarked: 1, cancelled: 1, boughtSince: 1 },
  [Rep.Ada]: { bookedBefore: 4, arrivedUnbooked: 0, came: 2, didNotCome: 1, notMarked: 1, cancelled: 0, boughtSince: 1 },
  [Rep.Bayo]: { bookedBefore: 2, arrivedUnbooked: 1, came: 3, didNotCome: 0, notMarked: 0, cancelled: 1, boughtSince: 0 },
};

// Kola 2, Lami 1, Nura 3, Rotimi 1, Peju 1.
export const PEOPLE_WHO_CAME = 8;

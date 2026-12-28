const DAY_MS = 86_400_000;

export const INSPECTION_DAY = {
  meetingPoint: 200,
  note: 500,
  maxSeats: 1000,
  // One request adds at most this many, and a day holds at most this many
  // added buyers: the largest that moves in one transaction (17 §B5). Someone
  // who turns up is never refused for it.
  addAtOnce: 50,
  maxBuyers: 200,
  // "That week": a visit at the same estate this near the day.
  nearMs: 7 * DAY_MS,
  // The list shows every open day, and the latest that ended.
  openDays: 100,
  endedDays: 20,
  // Each time the gate list was given to somebody on one day.
  gates: 50,
  reason: 300,
  // A mark kept on a phone longer than this is refused (§B4).
  lateMs: 2 * DAY_MS,
};

export const TAKEN_OFF = "Taken off the group day.";

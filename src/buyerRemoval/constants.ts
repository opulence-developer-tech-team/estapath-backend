import { IdentityRecordPart } from "./enum";

// What takes the place of a removed buyer's name, and of words typed about them.
export const REMOVED_NAME = "Removed buyer";
// On a receipt or a statement.
export const REMOVED_NAME_ON_PAPER = "Name removed at the buyer's request";
export const REMOVED_WORDS = "[removed]";

// The one list of what is kept of a buyer who paid (18 §E1, correction 1). The
// lawyer's answer changes this list and nothing else.
export const IDENTITY_RECORD_KEEPS: readonly IdentityRecordPart[] = [IdentityRecordPart.Name, IdentityRecordPart.Phone, IdentityRecordPart.SenderNames, IdentityRecordPart.ReceiptPhotos];

// How long the photos of a locked record stay open to the person who gave a reason.
export const LOCKED_OPEN_MS = 15 * 60 * 1000;

export const REMOVAL_LIMITS = {
  page: 25,
  // Buyers one phone may ask about at once.
  gone: 100,
  reasonMin: 5,
  reason: 300,
  // Lines shown for one reason; the rest are counted.
  perBlock: 5,
  dayNotes: 5,
};

// In place of a kept answer that spoke of them. Sent again if the same save is
// sent twice, so it reads like any other answer.
export const REMOVED_ANSWER = JSON.stringify({ message: "success", description: "This was saved before. The buyer's details have been removed since.", data: null });

// One file for each removal, on the list outside the database.
export const REMOVAL_KEY = /^org\/[a-f0-9]{24}\/removals\/[a-f0-9]{24}$/;

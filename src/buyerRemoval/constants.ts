import { IdentityRecordPart } from "./enum";

// What takes the place of a removed buyer's name, and of words typed about them.
export const REMOVED_NAME = "Removed buyer";
// On a receipt or a statement.
export const REMOVED_NAME_ON_PAPER = "Name removed at the buyer's request";
export const REMOVED_WORDS = "[removed]";

// The one list of what is kept of a buyer who paid (18 §E1, correction 1). The
// lawyer's answer changes this list and nothing else.
export const IDENTITY_RECORD_KEEPS: readonly IdentityRecordPart[] = [IdentityRecordPart.Name, IdentityRecordPart.Phone, IdentityRecordPart.SenderNames, IdentityRecordPart.ReceiptPhotos];

export const REMOVAL_LIMITS = {
  // Lines shown for one reason; the rest are counted.
  perBlock: 5,
  dayNotes: 5,
};

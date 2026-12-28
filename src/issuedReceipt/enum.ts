// Why this one was made (17 §A2).
export enum ReceiptReason {
  First = "first",
  // The payment was corrected since: this replaces the old one.
  Corrected = "corrected",
  // The money was held; now it is on a plot, and the buyer wants that said.
  NamesPlot = "names_plot",
  // An Owner/Admin put a misspelt name right.
  NameCorrected = "name_corrected",
}

export enum ReceiptStanding {
  // Its buyer's newest for this payment, and still true.
  Valid = "valid",
  // It was true to the end; a newer one is in its place.
  Replaced = "replaced",
  // No longer true, whether or not a newer one is in its place.
  NotValid = "not_valid",
}

// Why there can be no receipt now; the screen says it in words.
export enum NoReceipt {
  Pending = "pending",
  Rejected = "rejected",
  NoBuyer = "no_buyer",
  NothingLeft = "nothing_left",
}

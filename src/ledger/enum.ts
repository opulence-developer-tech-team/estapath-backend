// The two ways to read history (04 §2): what the books said on a date
// (createdAt), or the true position on it, using everything known today
// (effectiveAt).
export enum HistoryView {
  AsRecorded = "as_recorded",
  AsCorrected = "as_corrected",
}

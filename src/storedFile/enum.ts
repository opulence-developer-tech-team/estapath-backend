// What a file is for (07 §5). Phase 4 stores receipts; the rest come later.
export enum StoredFilePurpose {
  Receipt = "receipt",
  LedgerPhoto = "ledger_photo",
  Spreadsheet = "spreadsheet",
  ChatExport = "chat_export",
  QrCode = "qr_code",
  CallRecording = "call_recording",
  Transcript = "transcript",
  Attachment = "attachment",
  // Estate photos (Part 1 of 10 December): the storage path of each size.
  EstatePhoto = "estate_photo",
  // Phase 7b: kept for good, also after a new one. An old receipt is made
  // again with the logo it had (17 §A4), so no clean-up may remove one.
  CompanyLogo = "company_logo",
}

export enum ScanStatus {
  Pending = "pending",
  Clean = "clean",
  Rejected = "rejected",
}

// The image types a receipt may be, read from the file's first bytes (the
// name and the browser's Content-Type are not trusted).
export enum ReceiptMimeType {
  Jpeg = "image/jpeg",
  Png = "image/png",
  Webp = "image/webp",
}

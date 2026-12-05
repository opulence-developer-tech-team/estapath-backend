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

// The market file may hide some of these (config/markets).
export enum PaymentMethod {
  BankTransfer = "bank_transfer",
  Cash = "cash",
  Pos = "pos",
  Cheque = "cheque",
  Other = "other",
}

export enum PaymentSource {
  Manual = "manual",
  AiReceipt = "ai_receipt",
  Import = "import",
  WhatsApp = "whatsapp",
}

// How a buyer can be reached; one contact per channel and address, so an
// opt-out can be per channel (spec §2b).
export enum ContactChannel {
  WhatsApp = "whatsapp",
  Sms = "sms",
  Call = "call",
  Messenger = "messenger",
  Instagram = "instagram",
}

export enum ContactSource {
  Manual = "manual",
  Import = "import",
  Inbound = "inbound",
}

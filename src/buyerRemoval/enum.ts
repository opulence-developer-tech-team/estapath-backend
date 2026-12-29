// Why a buyer's details can't be removed yet (18 §E3).
export enum RemovalBlock {
  OwesOnSale = "owes_on_sale",
  MoneyHeld = "money_held",
  RefundDue = "refund_due",
  PaymentWaiting = "payment_waiting",
  VisitAhead = "visit_ahead",
  ImportOpen = "import_open",
  ChatOpen = "chat_open",
  // They paid, and no lawyer has said yet what the company must keep.
  LawNotAnswered = "law_not_answered",
}

// What the worker does after the buyer has disappeared, in this order. Each
// can be done again without harm.
export enum RemovalStep {
  // What the first transaction overwrote, for anything saved since.
  Records = "records",
  Suggestions = "suggestions",
  Chats = "chats",
  Timeline = "timeline",
  Answers = "answers",
  // Last: a store that is down keeps back only the files.
  Files = "files",
  // Everything once more, for a save that began just before the removal.
  SecondLook = "second_look",
  // A spreadsheet or ledger photo with other buyers in it, erased later.
  SharedFiles = "shared_files",
}

// What the locked record of a buyer who paid keeps, and nothing else.
export enum IdentityRecordPart {
  Name = "name",
  Phone = "phone",
  SenderNames = "sender_names",
  ReceiptPhotos = "receipt_photos",
}

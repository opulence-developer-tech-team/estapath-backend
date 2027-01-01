// A new company's first hour (doc 19 §A, §B). The first four are required:
// without them nobody can record a sale.
export enum SetupStep {
  Company = "company",
  Estate = "estate",
  Units = "units",
  Plan = "plan",
  FirstPayment = "first_payment",
  Team = "team",
  PropertyInfo = "property_info",
  SalesAi = "sales_ai",
  Campaign = "campaign",
  ReceiptDetails = "receipt_details",
  // Only for somebody who came by Google and has no password (19 §D6).
  Password = "password",
  Import = "import",
}

export enum SetupStepState {
  Done = "done",
  Open = "open",
  // "Skip for now": stays in the list and is never offered as next again.
  Skipped = "skipped",
  // Waits for another step (the sales AI waits for its information).
  Later = "later",
}

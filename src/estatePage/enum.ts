// What a buyer did on an estate page (Part 1, 10 December): opened it, or
// tapped its WhatsApp button (an enquiry).
export enum PageVisitKind {
  View = "view",
  WhatsApp = "whatsapp",
}

// Where a visit came from, for the developer's counts.
export enum PageVisitSource {
  Campaign = "campaign",
  Share = "share",
  Direct = "direct",
}

// What an estate photo shows (Part 1, 10 December).
export enum PhotoKind {
  Site = "site",
  LayoutPlan = "layout_plan",
  EstateMap = "estate_map",
}

// The sizes made from every upload: a phone-sized one for pages, a full one
// to open, and a 1200x630 JPEG for WhatsApp and other link previews.
export enum PhotoSize {
  Phone = "phone",
  Full = "full",
  Share = "share",
}

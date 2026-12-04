export enum UnitType {
  Plot = "plot",
  House = "house",
  Apartment = "apartment",
  Other = "other",
}

// Available and reserved are set by hand; sold and allocated only by a sale
// (Phase 4: conditional available → sold inside the sale transaction).
export enum UnitStatus {
  Available = "available",
  Reserved = "reserved",
  Sold = "sold",
  Allocated = "allocated",
}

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

// House details (11 December, spec §8 Unit): for houses and apartments.
export enum HouseType {
  Terrace = "terrace",
  SemiDetached = "semi_detached",
  Detached = "detached",
  Duplex = "duplex",
  Bungalow = "bungalow",
  Other = "other",
}

export enum FinishingLevel {
  Carcass = "carcass",
  SemiFinished = "semi_finished",
  FullyFinished = "fully_finished",
}

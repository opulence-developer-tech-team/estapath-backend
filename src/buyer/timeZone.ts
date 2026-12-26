import { BuyerLocationType } from "./enum";
import { IBuyer } from "./interface";

// Zones per country, from Node's own data; an unknown country has none.
const zonesOf = (countryCode: string): string[] => {
  try {
    const locale = new Intl.Locale(`und-${countryCode}`) as Intl.Locale & { getTimeZones?: () => string[] | undefined; timeZones?: string[] };
    // Older versions of Node have it as a property.
    return locale.getTimeZones?.() ?? locale.timeZones ?? [];
  } catch {
    return [];
  }
};

/**
 * The time zone a buyer lives in, when it differs from the organisation's
 * and is known. A buyer is saved with the organisation's zone, so for one
 * abroad it is worked out from the country when that has only one zone
 * (the United Kingdom has; the United States hasn't). Never guessed.
 */
export const buyerTimeZone = (buyer: Pick<IBuyer, "locationType" | "timezone" | "countryCode">, organizationZone: string): string | undefined => {
  if (buyer.locationType !== BuyerLocationType.Abroad) return undefined;
  if (buyer.timezone && buyer.timezone !== organizationZone) return buyer.timezone;
  const zones = zonesOf(buyer.countryCode);
  return zones.length === 1 && zones[0] !== organizationZone ? zones[0] : undefined;
};

import { describe, expect, it } from "vitest";
import { marketConfig } from "../../src/config/market";
import { phoneUtil } from "../../src/utils/phone";

// Spec §2a: nothing is hard-coded to one country; markets are config files.
describe("marketConfig", () => {
  it("loads Nigeria from config/markets/NG.json", () => {
    const ng = marketConfig.get("ng");
    expect(ng).toMatchObject({ country: "NG", currency: "NGN", timezone: "Africa/Lagos", phoneCountryCode: "234" });
    expect(ng?.regions).toContain("Lagos");
  });

  // UI-M B4: phone fields show an example from the organisation's market.
  it("every market's phone example is a valid number there, written as people at home write it", () => {
    for (const country of marketConfig.countries()) {
      const market = marketConfig.get(country)!;
      expect(phoneUtil.toE164(market.phoneExample, country), country).toMatch(/^\+\d+$/);
      expect(market.phoneExample.startsWith("+"), country).toBe(false);
    }
    expect(marketConfig.get("NG")?.phoneExample).toBe("0803 555 0100");
  });

  it("lists public market fields only", () => {
    const [first] = marketConfig.list();
    expect(Object.keys(first).sort()).toEqual(["country", "currency", "locale", "name", "phoneCountryCode", "timezone"]);
  });

  it("validates currencies and timezones against the runtime's ISO lists", () => {
    expect(marketConfig.isCurrency("GHS")).toBe(true);
    expect(marketConfig.isCurrency("XYZ")).toBe(false);
    expect(marketConfig.isTimezone("Africa/Accra")).toBe(true);
    expect(marketConfig.isTimezone("Mars/Olympus")).toBe(false);
  });
});

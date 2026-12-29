import fs from "fs";
import path from "path";
import Joi from "joi";
import config from ".";
import { IMarket, IPublicMarket } from "../market/interface";
import { DateOrder } from "../importBatch/enum";

const MARKETS_DIR = path.resolve(__dirname, "../../config/markets");
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const currencies = new Set(Intl.supportedValuesOf("currency"));
const timezones = new Set(Intl.supportedValuesOf("timeZone"));

const marketSchema = Joi.object<IMarket>({
  country: Joi.string().length(2).uppercase().required(),
  name: Joi.string().required(),
  currency: Joi.string()
    .length(3)
    .uppercase()
    .custom((value, helpers) => (currencies.has(value) ? value : helpers.error("any.invalid")))
    .required(),
  // The money's names, for an amount in words on a receipt (17 §A4).
  currencyWords: Joi.object({ major: Joi.string().required(), minor: Joi.string().required() }).required(),
  timezone: Joi.string()
    .custom((value, helpers) => (timezones.has(value) ? value : helpers.error("any.invalid")))
    .required(),
  locale: Joi.string()
    .custom((value, helpers) => (Intl.DateTimeFormat.supportedLocalesOf(value).length ? value : helpers.error("any.invalid")))
    .required(),
  phoneCountryCode: Joi.string().pattern(/^\d{1,3}$/).required(),
  // A made-up number in the national format, for phone fields' "e.g." placeholder.
  phoneExample: Joi.string().pattern(/^[\d ()-]{6,20}$/).required(),
  dateFormat: Joi.string().required(),
  // How people write a date with every part 12 or less (5b imports, D8).
  dateOrder: Joi.string()
    .valid(...Object.values(DateOrder))
    .required(),
  dataProtectionLaw: Joi.string().required(),
  identityRecordYears: Joi.number().integer().min(0).max(50),
  quietHours: Joi.object({ start: Joi.string().pattern(TIME).required(), end: Joi.string().pattern(TIME).required() }).required(),
  reminderSendTime: Joi.string().pattern(TIME).required(),
  regions: Joi.array().items(Joi.string()).min(1).required(),
  titleDocuments: Joi.array()
    .items(Joi.object({ code: Joi.string().pattern(/^[a-z_]+$/).required(), label: Joi.string().required() }))
    .min(1)
    .required(),
  paymentMethods: Joi.array().items(Joi.string().pattern(/^[a-z_]+$/)).min(1).required(),
  sizeUnits: Joi.array().items(Joi.string()).min(1).required(),
  sms: Joi.object({
    senderIdRegistrationRequired: Joi.boolean().required(),
    doNotDisturbRegistry: Joi.boolean().required(),
  }).required(),
  buyerQuestions: Joi.array()
    .items(Joi.object({ key: Joi.string().pattern(/^[a-z_]+$/).required(), question: Joi.string().max(300).required() }))
    .min(1)
    .unique("key")
    .required(),
});

// Loads and validates every config/markets/*.json once, at startup. A bad
// market file stops the server rather than surfacing later as wrong money or
// dates. Adding a country is adding a file (spec §2a).
class MarketConfig {
  private markets = new Map<string, IMarket>();

  constructor() {
    for (const file of fs.readdirSync(MARKETS_DIR).filter((name) => name.endsWith(".json"))) {
      const raw = JSON.parse(fs.readFileSync(path.join(MARKETS_DIR, file), "utf8"));
      const { error, value } = marketSchema.validate(raw);
      if (error) throw new Error(`Market file ${file} is invalid: ${error.message}`);
      if (`${value.country}.json` !== file) throw new Error(`Market file ${file} must be named ${value.country}.json`);
      this.markets.set(value.country, value);
    }
  }

  public get(country: string): IMarket | undefined {
    return this.markets.get(country.toUpperCase());
  }

  // The questions the AI gate needs answered (none for an unknown market).
  public buyerQuestions(country: string) {
    return this.get(country)?.buyerQuestions ?? [];
  }

  // The server's own number, else the market file's; undefined: not answered yet.
  public identityRecordYears(country: string): number | undefined {
    return config.buyerRemoval.identityRecordYears[country.toUpperCase()] ?? this.get(country)?.identityRecordYears;
  }

  // "naira" and "kobo", for a currency one of the markets uses.
  public currencyWords(currency: string) {
    return [...this.markets.values()].find((market) => market.currency === currency)?.currencyWords;
  }

  public countries(): string[] {
    return [...this.markets.keys()];
  }

  public list(): IPublicMarket[] {
    return [...this.markets.values()].map(({ country, name, currency, timezone, locale, phoneCountryCode }) => ({
      country,
      name,
      currency,
      timezone,
      locale,
      phoneCountryCode,
    }));
  }

  public isCurrency(code: string) {
    return currencies.has(code);
  }

  public isTimezone(zone: string) {
    return timezones.has(zone);
  }
}

export const marketConfig = new MarketConfig();

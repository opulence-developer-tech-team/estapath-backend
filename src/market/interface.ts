import { DateOrder } from "../importBatch/enum";

// One market file in config/markets/<COUNTRY>.json (spec §2a). Everything
// country-specific comes from here or from organisation settings, never code.
export interface IMarketTitleDocument {
  code: string;
  label: string;
}

export interface IMarketQuietHours {
  start: string;
  end: string;
}

export interface IMarketSms {
  senderIdRegistrationRequired: boolean;
  doNotDisturbRegistry: boolean;
}

// A question every buyer asks in this market. The property information
// must answer each one before the AI can be switched on (spec §15 item 13).
export interface IMarketBuyerQuestion {
  key: string;
  question: string;
}

// "naira" and "kobo".
export interface ICurrencyWords {
  major: string;
  minor: string;
}

export interface IMarket {
  country: string;
  name: string;
  currency: string;
  currencyWords: ICurrencyWords;
  timezone: string;
  locale: string;
  phoneCountryCode: string;
  phoneExample: string;
  dateFormat: string;
  dateOrder: DateOrder;
  dataProtectionLaw: string;
  // How long the name and number of a buyer who paid are kept, locked, after
  // their details are removed (18 §E1). Not set: no lawyer has answered, so
  // such a buyer can't be removed. 0: nothing is kept.
  identityRecordYears?: number;
  quietHours: IMarketQuietHours;
  reminderSendTime: string;
  regions: string[];
  titleDocuments: IMarketTitleDocument[];
  paymentMethods: string[];
  sizeUnits: string[];
  sms: IMarketSms;
  buyerQuestions: IMarketBuyerQuestion[];
}

// What sign-up needs to fill the form.
export interface IPublicMarket {
  country: string;
  name: string;
  currency: string;
  timezone: string;
  locale: string;
  phoneCountryCode: string;
}

// GET /organizations/current/market: the choices estates and property
// information offer (regions, size units, title documents).
export interface IOrganizationMarket {
  country: string;
  name: string;
  currency: string;
  locale: string;
  phoneExample: string;
  dateOrder: DateOrder;
  regions: string[];
  sizeUnits: string[];
  titleDocuments: IMarketTitleDocument[];
  paymentMethods: string[];
  buyerQuestions: IMarketBuyerQuestion[];
}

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

export interface IMarket {
  country: string;
  name: string;
  currency: string;
  timezone: string;
  locale: string;
  phoneCountryCode: string;
  phoneExample: string;
  dateFormat: string;
  dataProtectionLaw: string;
  quietHours: IMarketQuietHours;
  reminderSendTime: string;
  regions: string[];
  titleDocuments: IMarketTitleDocument[];
  paymentMethods: string[];
  sizeUnits: string[];
  sms: IMarketSms;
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
  regions: string[];
  sizeUnits: string[];
  titleDocuments: IMarketTitleDocument[];
  paymentMethods: string[];
}

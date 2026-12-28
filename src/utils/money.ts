// Money is stored as integer minor units with a currency code (spec §8a.7):
// kobo for NGN, cents for USD, none for JPY. Conversions and display happen
// in the web app; the API only checks the stored number.
class MoneyUtil {
  public isMinor(value: unknown) {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
  }

  // For Mongoose: `validate: moneyUtil.minorValidator`.
  public minorValidator = {
    validator: (value: number) => this.isMinor(value),
    message: "Amounts are whole numbers of minor units (for example kobo), zero or more.",
  };

  // Digits after the decimal point for a currency (ISO 4217): NGN 2, JPY 0, KWD 3.
  public exponent(currency: string) {
    return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  }

  // "₦", "$"; the code itself for a currency with no sign.
  public symbol(currency: string) {
    return new Intl.NumberFormat("en", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).formatToParts(0).find((part) => part.type === "currency")!.value;
  }

  // "₦4,500,000", "₦500,000.50": the parts after the point only when there are any.
  public display(amountMinor: number, symbol: string, digits: number) {
    const unit = 10 ** digits;
    const rest = amountMinor % unit;
    const whole = String((amountMinor - rest) / unit).replace(/\B(?=(\d{3})+$)/g, ",");
    return `${symbol}${/[A-Za-z]$/.test(symbol) ? " " : ""}${whole}${rest ? `.${String(rest).padStart(digits, "0")}` : ""}`;
  }
}

export const moneyUtil = new MoneyUtil();

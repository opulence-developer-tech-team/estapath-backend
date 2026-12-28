import { IBuyer } from "../buyer/interface";
import { marketConfig } from "../config/market";
import { IOrganization } from "../organization/interface";
import { IPayment } from "../payment/interface";
import { IPaymentEvent } from "../paymentEvent/interface";
import { PaymentEventType } from "../paymentEvent/enum";
import { IPaymentState } from "../paymentState/interface";
import { VerificationStatus } from "../paymentState/enum";
import { maskSensitive } from "../receipt/privacy";
import { ISale } from "../sale/interface";
import { amountWords } from "../utils/amountWords";
import { moneyUtil } from "../utils/money";
import { phoneUtil } from "../utils/phone";
import { zonedTime } from "../utils/zonedTime";
import { ISSUED_RECEIPT } from "./constants";
import { NoReceipt } from "./enum";
import { IReceiptCompany, IReceiptFacts } from "./interface";

type State = Pick<IPaymentState, "verificationStatus" | "currentBuyerId" | "amountMinor" | "reversedMinor">;

// Why this payment can have no receipt now (17 §A1), or null.
export const whyNoReceipt = (state: State) => {
  if (state.verificationStatus === VerificationStatus.Rejected) return NoReceipt.Rejected;
  // The ledger confirms nothing without a buyer, so this comes first.
  if (!state.currentBuyerId) return NoReceipt.NoBuyer;
  if (state.verificationStatus === VerificationStatus.PendingVerification) return NoReceipt.Pending;
  return state.amountMinor - state.reversedMinor <= 0 ? NoReceipt.NothingLeft : null;
};

// A reference the privacy filter would change is left off, whole: a buyer
// never reads "[number removed]", nor an account number (correction 2).
export const safeReference = (reference?: string) => {
  const text = reference?.trim();
  return text && maskSensitive(text).removed === 0 ? text : undefined;
};

// The company, as its papers show it today.
export const receiptCompany = ({ name, settings }: IOrganization): IReceiptCompany => ({
  name,
  phone: settings.salesPhoneE164 && phoneUtil.display(settings.salesPhoneE164),
  address: settings.address,
  registrationNumber: settings.registrationNumber,
  logoFileId: settings.logoFileId,
});

export interface IReceiptSale extends Pick<ISale, "_id" | "isActive" | "cancelledAt"> {
  unitLabel: string;
  estateName: string;
  balanceMinor: number;
}

export interface IFactsInput {
  payment: IPayment;
  state: IPaymentState;
  events: IPaymentEvent[];
  buyer: Pick<IBuyer, "_id">;
  sale: IReceiptSale | null;
  organization: IOrganization;
  now: Date;
}

// Everything the receipt says about the money, as it is this minute. All of
// it is the ledger's own figure; nothing is worked out a second way.
export const receiptFacts = ({ payment, state, events, sale, organization, now }: IFactsInput): IReceiptFacts => {
  const on = (at: Date) => zonedTime.calendarDate(at, organization.timezone);
  const amountMinor = state.amountMinor - state.reversedMinor;
  const active = sale?.isActive ? sale : null;
  return {
    amountMinor,
    currency: payment.currency,
    symbol: moneyUtil.symbol(payment.currency),
    digits: moneyUtil.exponent(payment.currency),
    amountInWords: amountWords(amountMinor, payment.currency, marketConfig.currencyWords(payment.currency)),
    paidOn: on(payment.paidAt),
    madeOn: on(now),
    method: payment.method,
    reference: safeReference(payment.reference)?.slice(0, ISSUED_RECEIPT.text),
    ...(sale ? { estateName: sale.estateName, unitLabel: sale.unitLabel } : { heldMinor: state.unappliedMinor }),
    ...(active && { leftMinor: active.balanceMinor, ...(state.creditMinor > 0 && { paidAheadMinor: state.creditMinor }) }),
    ...(sale && !active && sale.cancelledAt && { saleCancelledOn: on(sale.cancelledAt) }),
    paidBack: events
      .filter((event) => event.type === PaymentEventType.Refunded)
      .map((event) => ({ amountMinor: event.amountMinor!, on: on(event.refund?.paidOutAt ?? event.effectiveAt) })),
    company: receiptCompany(organization),
  };
};

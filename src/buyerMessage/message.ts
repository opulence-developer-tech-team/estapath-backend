import { IContactGate } from "../buyer/contactGate";
import { PreferredChannel } from "../buyer/enum";
import { IBuyer } from "../buyer/interface";
import { buyerTimeZone } from "../buyer/timeZone";
import { marketConfig } from "../config/market";
import { IPlaybook } from "../config/playbook";
import { followUpFor } from "../dailyList/followUp";
import { DailyBuyer } from "../dailyList/interface";
import { MessageChannel, MessagePurpose } from "../timeline/enum";
import { IMarket } from "../market/interface";
import { IOrganization } from "../organization/interface";
import { MessageLanguage } from "./enum";
import { factsFor } from "./facts";
import { IMessageContext, IMessageFacts, IPublicMessage } from "./interface";
import { templateText } from "./text";

// Which message is offered first when the row's own reason has none.
const ORDER: readonly MessagePurpose[] = [
  MessagePurpose.InspectionConfirm,
  MessagePurpose.InstalmentOverdue,
  MessagePurpose.AfterNoShow,
  MessagePurpose.AfterInspection,
  MessagePurpose.InstalmentDueToday,
  MessagePurpose.InspectionReminder,
  MessagePurpose.InstalmentDueSoon,
  MessagePurpose.FirstContact,
  MessagePurpose.FollowUp,
];

// Messenger and Instagram have no link: we don't hold those addresses.
const PREFERRED: Partial<Record<PreferredChannel, MessageChannel>> = {
  [PreferredChannel.Messenger]: MessageChannel.Messenger,
  [PreferredChannel.Instagram]: MessageChannel.Instagram,
};

const minutes = (clock: string) => {
  const [hour, minute] = clock.split(":").map(Number);
  return hour * 60 + minute;
};

/** When the buyer's morning starts ("8:00 am"), if it is late for them now (15 §7.4). */
export const quietUntil = (now: Date, timeZone: string, { start, end }: IMarket["quietHours"]): string | undefined => {
  const parts = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(now);
  const at = minutes(parts);
  const quiet = minutes(start) > minutes(end) ? at >= minutes(start) || at < minutes(end) : at >= minutes(start) && at < minutes(end);
  if (!quiet) return undefined;
  const [hour, minute] = end.split(":").map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "am" : "pm"}`;
};

/** Whose chat to choose, the links their number allows, and whether it is late for them. */
export const sendingTo = (buyer: Pick<IBuyer, "locationType" | "timezone" | "countryCode">, { phoneE164, canMessage }: IContactGate, organization: Pick<IOrganization, "timezone" | "country">, now: Date) => {
  const market = marketConfig.get(organization.country);
  const quiet = market && quietUntil(now, buyerTimeZone(buyer, organization.timezone) ?? organization.timezone, market.quietHours);
  return {
    ...(phoneE164 && { phoneE164 }),
    ...(phoneE164 && canMessage && { whatsapp: `https://wa.me/${phoneE164.slice(1)}`, sms: `sms:${phoneE164}` }),
    ...(quiet && { quietUntil: quiet }),
  };
};

/** Every kind of message that fits this buyer now, first the one to offer. */
export const kindsFor = (context: IMessageContext, playbook: IPlaybook): IMessageFacts[] =>
  ORDER.map((purpose) => factsFor(purpose, context, playbook.titles, playbook.greeting)).filter((facts): facts is IMessageFacts => facts !== null);

interface IMessageChoice {
  // Asked for by the person, then the row's own reason.
  wanted?: MessagePurpose;
  rowPurpose?: MessagePurpose;
  language: MessageLanguage;
}

/** The message to offer: the kind asked for, else the row's own, else the first that fits. */
export const chooseFacts = (kinds: IMessageFacts[], wanted?: MessagePurpose, rowPurpose?: MessagePurpose) =>
  kinds.find((kind) => kind.purpose === wanted) ?? kinds.find((kind) => kind.purpose === rowPurpose) ?? kinds[0];

/**
 * The plain message ready to send, with the number part of its links
 * (15 §6.4, §7.3). Never called for a buyer who asked not to be contacted.
 */
export const messageFor = (buyer: DailyBuyer, gate: IContactGate, context: IMessageContext, playbook: IPlaybook, market: IMarket, choice: IMessageChoice): IPublicMessage => {
  const kinds = kindsFor(context, playbook);
  const facts = chooseFacts(kinds, choice.wanted, choice.rowPurpose);
  const quiet = quietUntil(context.now, context.buyer.timeZone ?? context.timeZone, market.quietHours);
  return {
    purpose: facts.purpose,
    kinds: kinds.map((kind) => kind.purpose),
    language: choice.language,
    languages: playbook.languages,
    text: templateText(playbook, facts, choice.language),
    channel: PREFERRED[buyer.preferredChannel] ?? (!gate.canMessage ? MessageChannel.Copied : buyer.preferredChannel === PreferredChannel.Sms ? MessageChannel.Sms : MessageChannel.WhatsApp),
    ...(gate.canMessage && gate.phoneE164 && { whatsapp: `https://wa.me/${gate.phoneE164.slice(1)}`, sms: `sms:${gate.phoneE164}` }),
    ...(quiet && { quietUntil: quiet }),
    followUp: followUpFor(buyer, facts.purpose, context.now, context.timeZone),
  };
};

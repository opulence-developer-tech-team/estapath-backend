import { contactGate } from "../buyer/contactGate";
import { IBuyer } from "../buyer/interface";
import { buyerTimeZone } from "../buyer/timeZone";
import { MESSAGE_LIMITS } from "../buyerMessage/constants";
import { MessageLanguage, PaperMarker } from "../buyerMessage/enum";
import { buyerCalled } from "../buyerMessage/facts";
import { quietUntil } from "../buyerMessage/message";
import { marketConfig } from "../config/market";
import { playbookConfig } from "../config/playbook";
import { IOrganization } from "../organization/interface";
import { PaperPurpose } from "../timeline/enum";
import { IUser } from "../user/interface";
import { IPaperMessage, IReceiptPaper } from "./interface";

// The whole receipt as a message, for a buyer who can't open the file. The
// number is followed by a full stop, never by a space and another digit: the
// privacy filter would take the two for one long number (17 §A3).
export const receiptInWords = (paper: IReceiptPaper) =>
  [`${paper.title} ${paper.number}.`, ...(paper.replaces ? [paper.replaces] : []), `Amount: ${paper.amount}`, ...paper.rows.map((row) => `${row.label}: ${row.value}`), "", ...paper.notes].join("\n");

export type PaperBuyer = Pick<IBuyer, "_id" | "name" | "phoneE164" | "optedOut" | "locationType" | "timezone" | "countryCode">;

// A statement is as long as the room the rest of the message leaves it.
interface IStatementWords {
  statement: (longest: number) => string;
}

/** Everything the screen needs to send a paper, or to say a receipt is no longer valid. */
export const paperMessage = (purpose: PaperPurpose, paper: IReceiptPaper | IStatementWords, buyer: PaperBuyer, user: IUser, organization: IOrganization, now = new Date()): IPaperMessage => {
  const playbook = playbookConfig.get(organization.country);
  const market = marketConfig.get(organization.country);
  // The buyer may have asked for it: the screen asks that first.
  const gate = contactGate(buyer, { buyerAsked: true });
  const quiet = market && quietUntil(now, buyerTimeZone(buyer, organization.timezone) ?? organization.timezone, market.quietHours);
  const called = playbook && buyerCalled(buyer.name, playbook.titles);
  const values: Record<PaperMarker, string> = {
    [PaperMarker.Buyer]: called ? `${playbook.greeting} ${called}` : (playbook?.greeting ?? ""),
    [PaperMarker.Rep]: user.firstName,
    [PaperMarker.Company]: organization.name,
    [PaperMarker.Receipt]: "statement" in paper ? "" : receiptInWords(paper),
    [PaperMarker.ReceiptNumber]: "statement" in paper ? "" : paper.number,
    [PaperMarker.Statement]: "",
  };
  const put = (language: MessageLanguage, filled: Record<PaperMarker, string>) => playbook!.papers[purpose][language].replace(/\{\{(.*?)\}\}/g, (_, marker: PaperMarker) => filled[marker]);
  const fill = (language: MessageLanguage) => put(language, "statement" in paper ? { ...values, [PaperMarker.Statement]: paper.statement(MESSAGE_LIMITS.paperText - put(language, values).length) } : values);
  return {
    purpose,
    optedOut: buyer.optedOut,
    texts: playbook ? playbook.languages.map(({ code, label }) => ({ code, label, text: fill(code) })) : [],
    ...(gate.phoneE164 && { phoneE164: gate.phoneE164 }),
    ...(gate.canMessage && { whatsapp: `https://wa.me/${gate.phoneE164!.slice(1)}`, sms: `sms:${gate.phoneE164}` }),
    ...(quiet && { quietUntil: quiet }),
  };
};

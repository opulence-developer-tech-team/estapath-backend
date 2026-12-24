import { ILlmRequest } from "../llm/interface";
import { IChatReadOutput } from "../llm/schemas";
import { BuyerStage } from "../buyer/enum";
import { ChatFlagType } from "./enum";
import { phrases } from "./phrases";

// The fake provider's chat_read answer (tests, local development, the
// walkthrough): read from the packed lines themselves, so it is believable
// and every quote is in the message it cites. It never invents a figure.
const LINE = /^(m\d+) \| (Buyer|Team \d+) \| [^|]+ \| (.*)$/;
const DISCOUNT = /\b(reduce|discount|% off|cheaper)\b/i;
const unescape = (text: string) => text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

export const fakeChatRead = (request: ILlmRequest): IChatReadOutput => {
  const lines = request.content
    .split("\n")
    .map((line) => LINE.exec(line))
    .filter((match): match is RegExpExecArray => Boolean(match))
    .map((match) => ({ ref: match[1], role: match[2], text: unescape(match[3].replace(/ \[continues\]$/, "")) }));
  const buyer = lines.filter((line) => line.role === "Buyer");
  const team = lines.filter((line) => line.role !== "Buyer");
  const quote = (text: string) => text.slice(0, 120);
  const flags: IChatReadOutput["flags"] = [];
  for (const line of buyer) {
    if (phrases.asksToStop(line.text, "NG")) flags.push({ type: ChatFlagType.StopContact, quote: quote(line.text), ref: line.ref });
    else if (phrases.claimsPayment(line.text, "NG")) flags.push({ type: ChatFlagType.PaymentClaim, quote: quote(line.text), ref: line.ref });
    else if (DISCOUNT.test(line.text)) flags.push({ type: ChatFlagType.DiscountRequest, quote: quote(line.text), ref: line.ref });
  }
  const asked = buyer.filter((line) => line.text.includes("?")).pop();
  return {
    summary: buyer.length ? "The buyer asked about the estate and how to buy. The team replied and offered to share more details." : null,
    details: [],
    stage: team.length && buyer.length ? BuyerStage.Contacted : null,
    lostReason: null,
    moveRef: team.length && buyer.length ? team[0].ref : null,
    moveWhy: team.length && buyer.length ? "The team has replied to the buyer in the chat." : null,
    moveConfidence: team.length && buyer.length ? 0.9 : null,
    nextAction: asked ? "Reply to the buyer's last question" : null,
    nextDay: null,
    nextRef: asked?.ref ?? null,
    nextConfidence: asked ? 0.7 : null,
    flags,
  };
};

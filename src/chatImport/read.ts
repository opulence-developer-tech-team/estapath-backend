import { Types } from "mongoose";
import { aiRunner } from "../ai/runner";
import { AiRun } from "../aiRun/entity";
import { AiErrorCode, AiTask, PromptSource } from "../llm/enum";
import { CHAT_READ_STAGES, IChatReadOutput } from "../llm/schemas";
import config from "../config";
import { AppError } from "../utils/error";
import Logging from "../utils/loggin";
import { zonedTime } from "../utils/zonedTime";
import { moneyUtil } from "../utils/money";
import { importConvert } from "../importBatch/convert";
import { Buyer } from "../buyer/entity";
import { IBuyer } from "../buyer/interface";
import { BuyerLocationType, BuyerStage, LostReason, PreferredChannel } from "../buyer/enum";
import { SALE_STAGES } from "../buyer/constants";
import { STAGE_ORDER } from "../buyer/stage";
import { Estate } from "../estate/entity";
import { UnitType } from "../unit/enum";
import { IOrganization } from "../organization/interface";
import { AiSuggestion } from "../aiSuggestion/entity";
import { AiSuggestionKind } from "../aiSuggestion/enum";
import { ImportedMessage } from "../timeline/entity";
import { IImportedMessage } from "../timeline/interface";
import { ChatImport } from "./entity";
import { ChatDetailField, ChatFlagSource, ChatFlagType, ChatImportStatus, ChatLanguage, ChatMarker, ChatReadProblem, ChatSenderRole } from "./enum";
import { CHAT_LIMITS } from "./constants";
import { IChatImport, IChatProposal, IChatQuote, IChatSuggestion } from "./interface";
import { chatImportService } from "./service";
import { maskForPrompt } from "./mask";
import { IPackMessage, packChat } from "./pack";
import { phrases } from "./phrases";

// 13 §6, §7: one chat_read call over the most recent 60,000 characters of
// the buyer's saved messages (every import that isn't removed), then code
// checks each proposal against the message it cites, and makes at most 20
// suggestions. A word check over every saved buyer message finds stop
// requests and payment claims the AI didn't read. Nothing changes until a
// person accepts a suggestion; no path here touches money.

const DAY_MS = 24 * 60 * 60 * 1000;
const QUOTE_CHARS = 300;

interface IReadMessage {
  id: Types.ObjectId;
  chatImportId: Types.ObjectId;
  at: Date;
  role: ChatSenderRole;
  label: string;
  // The saved words (masked as saved) and what the model saw (phones and emails too).
  body: string;
  prompt: string;
  marker?: ChatMarker;
}

interface ICandidate {
  kind: AiSuggestionKind;
  order: number;
  proposal: IChatProposal;
  before?: unknown;
  quotes: IChatQuote[];
  confidence?: number;
  why?: string;
}

const normalise = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
const unescape = (text: string) => text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const pad = (value: number) => String(value).padStart(2, "0");

const localStamp = (at: Date, timeZone: string) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(at)
      .map((part) => [part.type, part.value])
  );
  return `${parts.year}-${parts.month}-${parts.day} ${pad(Number(parts.hour))}:${parts.minute}`;
};

// The stages a suggestion may propose from where the buyer is (13 §6.2):
// forward only, or to Lost; from Lost, back into the pipeline; none in a
// sale stage. Never Enquiry or the inspection stages.
export const allowedStages = (current: BuyerStage): BuyerStage[] => {
  if (SALE_STAGES.includes(current)) return [];
  const pipeline = CHAT_READ_STAGES.filter((stage) => stage !== BuyerStage.Lost);
  if (current === BuyerStage.Lost) return [...pipeline];
  const at = STAGE_ORDER.indexOf(current);
  return [...pipeline.filter((stage) => STAGE_ORDER.indexOf(stage) > at), BuyerStage.Lost];
};

// ---- figures -------------------------------------------------------------------

const NUMBER_WORDS = /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|half)\b/gi;
const FOREIGN: Record<string, RegExp> = {
  USD: /\$|\busd\b|\bdollars?\b/i,
  GBP: /£|\bgbp\b|\bpounds?\b/i,
  EUR: /€|\beur\b|\beuros?\b/i,
  NGN: /₦|\bngn\b|\bnaira\b/i,
};
const foreignCurrency = (text: string, own: string) => Object.entries(FOREIGN).find(([code, mark]) => code !== own && mark.test(text))?.[0] ?? null;

// A percentage ("10%", "10 per cent") and a clock time ("3pm", "15:30")
// are figures of their own (fault 1.5): each must be in a source as the
// same kind, and is taken out before amounts are read, so "3pm" is never
// three million and "20%" never matches "20 plots".
// Not inside a longer number (final fix 1.1: one try per number, not one per digit).
const PERCENT = /(?<!\d)(\d+(?:\.\d+)?)\s*(?:%|per\s?cent\b)/gi;
// A percentage in words (final fix 1.4): "ten percent", "twenty-five per
// cent", "a hundred percent" read as 10, 25 and 100.
const UNIT_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TEN_WORDS = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const WORD_PERCENT = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:(${TEN_WORDS.join("|")})(?:[ \\t-]+(${UNIT_WORDS.slice(1, 10).join("|")}))?|(${UNIT_WORDS.join("|")})|(?:(?:one|a)\\s+)?(hundred))\\s*(?:%|per\\s?cent(?![\\p{L}\\p{N}]))`,
  "giu"
);
const wordPercent = (match: RegExpMatchArray) => {
  if (match[4]) return "100";
  if (match[3]) return String(UNIT_WORDS.indexOf(match[3].toLowerCase()));
  return String((TEN_WORDS.indexOf(match[1].toLowerCase()) + 2) * 10 + (match[2] ? UNIT_WORDS.indexOf(match[2].toLowerCase()) : 0));
};
const TIME = /\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b|\b(\d{1,2}):(\d{2})\b/gi;
const timeOf = (match: RegExpMatchArray) => {
  if (match[3]) return `${Number(match[1]) % 12 + (match[3].toLowerCase() === "pm" ? 12 : 0)}:${match[2] ?? "00"}`;
  return `${Number(match[4])}:${match[5]}`;
};
const figureParts = (text: string) => {
  const percents = [...text.matchAll(PERCENT)].map((match) => String(Number(match[1])));
  const withoutDigitPercents = text.replace(PERCENT, " ");
  percents.push(...[...withoutDigitPercents.matchAll(WORD_PERCENT)].map(wordPercent));
  const withoutPercents = withoutDigitPercents.replace(WORD_PERCENT, " ");
  const times = [...withoutPercents.matchAll(TIME)].map(timeOf);
  return { percents, times, rest: withoutPercents.replace(TIME, " ") };
};

// Every figure in the text, in digits or in words, is in one of the
// sources (a message read, or a rep's note).
export const figuresIn = (text: string, sources: string[], currency: string) => {
  const exponent = moneyUtil.exponent(currency);
  const own = figureParts(text);
  const from = sources.map(figureParts);
  const percents = new Set(from.flatMap((part) => part.percents));
  const times = new Set(from.flatMap((part) => part.times));
  if (own.percents.some((percent) => !percents.has(percent))) return false;
  if (own.times.some((time) => !times.has(time))) return false;
  const inSources = new Set(from.flatMap((part) => importConvert.amountCandidates(part.rest.replace(/[^\d.,kmbilon\s]/gi, " "), exponent, currency)));
  const amounts = importConvert.amountCandidates(own.rest.replace(/[^\d.,kmbilon\s]/gi, " "), exponent, currency);
  if (amounts.some((amount) => !inSources.has(amount))) return false;
  // Number words outside the percentages and times, in the sources' words
  // outside theirs: "ten plots" isn't backed by "ten percent off".
  const words = own.rest.match(NUMBER_WORDS) ?? [];
  const sourceWords = new Set(from.flatMap((part) => (part.rest.match(NUMBER_WORDS) ?? []).map((word) => word.toLowerCase())));
  return words.every((word) => sourceWords.has(word.toLowerCase()));
};

// A next action never suggests a price or a discount (fault 1.5). Code
// can't tell "repeat the buyer's ask" from "offer a price", so a next
// action holding a price, a percentage or a discount is left out.
const PRICE = /[₦$£€]|\b(?:ngn|naira|usd|dollars?|pounds?|euros?)\b|\d[\d,.]*\s*(?:k|m|mn|million|bn|b|billion)\b|\b\d{1,3}(?:,\d{3})+\b|\b\d{5,}\b|\b(?:discount|rebate|price\s+(?:cut|reduction|drop)|(?:reduce|lower|cut|drop)\s+the\s+price)\b|\d\s*off\b/i;
export const holdsPrice = (text: string) => {
  const { percents, rest } = figureParts(text);
  return percents.length > 0 || PRICE.test(rest);
};

// Every figure in the summary is in a message that was read (13 §6.1).
export const figuresInChat = (summary: string, read: IReadMessage[], currency: string) => figuresIn(summary, read.map((message) => message.prompt), currency);

// A budget the buyer states ("between 10 and 15m"): code parses it, and it
// must be in the buyer's own message (13 §6.4).
export const parseBudget = (text: string, message: string, currency: string): { min: number; max: number } | null => {
  if (foreignCurrency(text, currency) || foreignCurrency(message, currency)) return null;
  // A percentage ("50% off") is never a budget.
  if (/\d\s*(%|per\s?cent\b|percent\b)/i.test(text) || figureParts(text).percents.length) return null;
  const exponent = moneyUtil.exponent(currency);
  const tokens = [...text.matchAll(/(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(k|mn|m|million|bn|b|billion)?\b/gi)].map((match) => ({ number: match[1], suffix: match[2] }));
  if (!tokens.length || tokens.length > 2) return null;
  // "10 and 15m": the second figure's multiplier goes with the first.
  const last = tokens[tokens.length - 1].suffix;
  const values = tokens.map((token) => importConvert.amount(`${token.number}${token.suffix ?? (last && tokens.length === 2 ? last : "")}`, exponent, currency)?.minor ?? null);
  if (values.some((value) => value === null)) return null;
  // The digits as written must be in the message.
  const digits = (value: string) => value.replace(/[^\d.]/g, "");
  const messageDigits = new Set((message.match(/\d[\d,.]*/g) ?? []).map(digits));
  if (tokens.some((token) => !messageDigits.has(digits(token.number)))) return null;
  const [a, b] = values as number[];
  const min = Math.min(a, b ?? a);
  const max = Math.max(a, b ?? a);
  return { min, max };
};

// The cards kept (correction 2.5): stop_contact and payment_claim always,
// first; then the order stop contact, payment claim, the other flags,
// summary, stage, next action, details; at most 20. With today's rules a
// read makes at most 19 (7 flag types, 3, and 8 detail fields, the estate
// one becoming interest notes when no estate matches), so the limit is a
// guard for later fields.
export const keepSuggestions = <T extends { kind: AiSuggestionKind; order: number; proposal: IChatProposal }>(list: T[]) => {
  const always = (item: T) => item.kind === AiSuggestionKind.ChatFlag && (item.proposal.flagType === ChatFlagType.StopContact || item.proposal.flagType === ChatFlagType.PaymentClaim);
  const sorted = [...list].sort((a, b) => a.order - b.order);
  const first = sorted.filter(always);
  const rest = sorted.filter((item) => !always(item));
  const kept = [...first, ...rest].slice(0, Math.max(CHAT_LIMITS.suggestions, first.length));
  return { kept, leftOut: list.length - kept.length };
};

// The fields whose words are kept as written.
const FREE_TEXT_FIELDS = [ChatDetailField.City, ChatDetailField.InterestNotes, ChatDetailField.Estate];

// ---- countries -------------------------------------------------------------------

const ALIASES: Record<string, string> = {
  uk: "GB",
  "united kingdom": "GB",
  britain: "GB",
  "great britain": "GB",
  england: "GB",
  scotland: "GB",
  wales: "GB",
  london: "GB",
  usa: "US",
  us: "US",
  america: "US",
  "united states": "US",
  "united states of america": "US",
  uae: "AE",
  dubai: "AE",
};
// A country's main time zone, where there is one obvious one (13 §6.4).
const MAIN_ZONES: Record<string, string> = {
  NG: "Africa/Lagos",
  GH: "Africa/Accra",
  KE: "Africa/Nairobi",
  ZA: "Africa/Johannesburg",
  GB: "Europe/London",
  IE: "Europe/Dublin",
  DE: "Europe/Berlin",
  FR: "Europe/Paris",
  NL: "Europe/Amsterdam",
  IT: "Europe/Rome",
  ES: "Europe/Madrid",
  AE: "Asia/Dubai",
  QA: "Asia/Qatar",
  SA: "Asia/Riyadh",
  US: "America/New_York",
  CA: "America/Toronto",
};
let countryNames: Map<string, string> | null = null;
export const countryFrom = (text: string): string | null => {
  const plain = normalise(text).replace(/[^a-z ]/g, "").trim();
  if (ALIASES[plain]) return ALIASES[plain];
  if (!countryNames) {
    const names = new Intl.DisplayNames(["en"], { type: "region" });
    countryNames = new Map();
    for (let a = 65; a <= 90; a++)
      for (let b = 65; b <= 90; b++) {
        const code = String.fromCharCode(a, b);
        const name = names.of(code);
        if (name && name !== code) countryNames.set(normalise(name).replace(/[^a-z ]/g, ""), code);
      }
  }
  return countryNames.get(plain) ?? null;
};

const LANGUAGE_NAMES: Record<string, ChatLanguage> = { english: ChatLanguage.English, pidgin: ChatLanguage.Pidgin, yoruba: ChatLanguage.Yoruba, hausa: ChatLanguage.Hausa, igbo: ChatLanguage.Igbo };
const CHANNELS: Record<string, PreferredChannel> = { call: PreferredChannel.Call, calls: PreferredChannel.Call, phone: PreferredChannel.Call, whatsapp: PreferredChannel.WhatsApp, sms: PreferredChannel.Sms, text: PreferredChannel.Sms };

// ---- the read ------------------------------------------------------------------------

class ChatRead {
  // The buyer's saved messages of every import that isn't removed, oldest
  // first, with "continued" parts joined back to their message.
  private async messages(chatImport: IChatImport, importIds: Types.ObjectId[], country: string): Promise<IReadMessage[]> {
    const rows = await ImportedMessage.find({ chatImportId: { $in: importIds } })
      .sort({ occurredAt: 1, _id: 1 })
      .select("_id chatImportId occurredAt senderLabel senderRole body marker")
      .lean<IImportedMessage[]>();
    const out: IReadMessage[] = [];
    for (const row of rows) {
      const last = out[out.length - 1];
      if (row.marker === ChatMarker.Continued && last && String(last.chatImportId) === String(row.chatImportId)) {
        last.body += row.body;
        last.prompt += maskForPrompt(row.body, country);
        continue;
      }
      out.push({
        id: row._id,
        chatImportId: row.chatImportId,
        at: row.occurredAt,
        role: row.senderRole as ChatSenderRole,
        label: row.senderLabel,
        body: row.body,
        prompt: maskForPrompt(row.body, country),
        ...(row.marker && { marker: row.marker }),
      });
    }
    return out;
  }

  public async run(start: IChatImport, organization: IOrganization) {
    const chatImport = start;
    if (chatImport.status !== ChatImportStatus.Reading) return;
    const buyer = (await Buyer.findById(chatImport.buyerId)) as IBuyer;
    const importIds = await chatImportService.activeImportIds(chatImport.buyerId);
    const all = await this.messages(chatImport, importIds, organization.country);

    // Roles, never names: "Buyer", "Team 1" … in order of first appearance.
    const teams = new Map<string, string>();
    const roleOf = (message: IReadMessage) => {
      if (message.role === ChatSenderRole.Buyer) return "Buyer";
      if (!teams.has(message.label)) teams.set(message.label, `Team ${teams.size + 1}`);
      return teams.get(message.label)!;
    };
    const refs = new Map<string, IReadMessage>();
    const packIn: IPackMessage[] = all.map((message, index) => {
      const ref = `m${index + 1}`;
      refs.set(ref, message);
      return { ref, role: roleOf(message), at: localStamp(message.at, chatImport.timezone), text: message.prompt, ...(message.marker && { marker: message.marker }) };
    });
    const packed = packChat(packIn);
    const readRefs = new Set(packed.refs);
    const read = packed.refs.map((ref) => refs.get(ref)!);
    const readInfo = {
      fromAt: read[0]?.at,
      toAt: read[read.length - 1]?.at,
      messages: packed.read,
      of: packed.of,
      importIds: [...new Set(read.map((message) => String(message.chatImportId)))].map((id) => new Types.ObjectId(id)),
    };

    // A retry after the answer was stored never calls the AI again (13 §7).
    let output = chatImport.aiOutput as IChatReadOutput | undefined;
    let runId: Types.ObjectId | undefined = chatImport.aiRunIds[chatImport.aiRunIds.length - 1];
    let problem: ChatReadProblem | undefined;
    let notice: string | undefined;
    if (!output) {
      const started = new Date();
      const today = zonedTime.calendarDate(new Date(), organization.timezone);
      const estates = await Estate.find().select("name").limit(200).lean();
      try {
        const { value, run } = await aiRunner.runDataTask({
          task: AiTask.ChatRead,
          organization,
          requestedBy: chatImport.job?.by ?? chatImport.createdBy,
          inputRef: { entity: "ChatImport", id: chatImport._id },
          reference: [
            {
              label: "buyer_and_company",
              source: PromptSource.ImportedChat,
              data: {
                today,
                timeZone: chatImport.timezone,
                buyer: {
                  stage: buyer.stage,
                  stagesYouMayPropose: allowedStages(buyer.stage),
                  nextAction: buyer.nextAction ?? null,
                  city: buyer.city ?? null,
                  country: buyer.countryCode,
                  language: buyer.language ?? null,
                  preferredChannel: buyer.preferredChannel,
                  interests: { unitTypes: buyer.interests?.unitTypes ?? [], notes: buyer.interests?.notes ?? null },
                },
                estates: estates.map((estate) => estate.name),
                messagesRead: `${packed.read} of ${packed.of}, the most recent`,
              },
            },
          ],
          untrusted: packed.blocks.map((text, index) => ({ source: PromptSource.ImportedChat, ref: `chat-${index + 1}`, text })),
          strict: true,
          count: (answer) => answer.flags.length + answer.details.length + (answer.summary ? 1 : 0) + (answer.stage ? 1 : 0) + (answer.nextAction ? 1 : 0),
        });
        output = value;
        runId = run._id;
        await ChatImport.updateOne({ _id: chatImport._id, status: ChatImportStatus.Reading }, { $set: { aiOutput: value, read: readInfo }, $unset: { readProblem: 1, notice: 1 }, $push: { aiRunIds: { $each: [run._id], $slice: -5 } } });
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        const failed = await AiRun.findOne({ createdAt: { $gte: started }, "inputRef.id": chatImport._id }).sort({ createdAt: -1 }).select("_id errorCode").lean();
        runId = failed?._id;
        const limited = failed?.errorCode === AiErrorCode.OrganizationLimit || failed?.errorCode === AiErrorCode.PlatformCap;
        problem = limited ? ChatReadProblem.OverLimit : error.status === 502 ? ChatReadProblem.Unusable : ChatReadProblem.Unavailable;
        notice = limited
          ? "Your organisation has used this month's Estapath AI allowance. The messages are saved; you can have them read next month."
          : problem === ChatReadProblem.Unusable
            ? "Estapath AI gave an answer we couldn't use. The messages are saved. Try reading again."
            : "Estapath AI is unavailable right now. The messages are saved. Try reading again.";
        Logging.warn(`Chat import ${String(chatImport._id)}: read not done (${problem})`);
        await ChatImport.updateOne(
          { _id: chatImport._id, status: ChatImportStatus.Reading },
          { $set: { read: { ...readInfo, messages: 0 }, readProblem: problem, notice }, ...(runId && { $push: { aiRunIds: { $each: [runId], $slice: -5 } } }) }
        );
      }
    }

    const candidates = await this.candidates(output ?? null, { buyer, organization, chatImport, refs, readRefs, read, all });
    await this.save(chatImport, buyer, candidates.list, runId, output ? candidates.summaryLeftOut : false, output ? candidates.figuresLeftOut : 0);
  }

  // Code checks each proposal against its source (13 §6) and gives the cards in order.
  private async candidates(
    output: IChatReadOutput | null,
    context: { buyer: IBuyer; organization: IOrganization; chatImport: IChatImport; refs: Map<string, IReadMessage>; readRefs: Set<string>; read: IReadMessage[]; all: IReadMessage[] }
  ) {
    const { buyer, organization, refs, readRefs, read, all } = context;
    const currency = organization.currency;
    const list: ICandidate[] = [];
    const quoteOf = (message: IReadMessage, source: ChatFlagSource, ref?: string): IChatQuote => ({
      eventId: message.id,
      ...(ref && { ref }),
      senderRole: message.role,
      senderLabel: message.label,
      at: message.at,
      text: message.body.length > QUOTE_CHARS ? `${message.body.slice(0, QUOTE_CHARS - 1)}…` : message.body,
      source,
    });
    // The message a ref names, only if it was read.
    const cited = (ref: string | null | undefined) => (ref && readRefs.has(ref) ? (refs.get(ref) ?? null) : null);
    const said = (message: IReadMessage, quote: string) => normalise(message.prompt).includes(normalise(unescape(quote)));

    // Flags: one card per type, newest first, the AI's and the word check's together.
    const flags = new Map<ChatFlagType, Map<string, IChatQuote>>();
    const addFlag = (type: ChatFlagType, quote: IChatQuote) => {
      const quotes = flags.get(type) ?? new Map<string, IChatQuote>();
      const key = String(quote.eventId);
      const had = quotes.get(key);
      // Found by both: still one quote.
      if (!had || (had.source !== quote.source && had.source === ChatFlagSource.WordCheck)) quotes.set(key, quote);
      flags.set(type, quotes);
    };
    const BUYER_ONLY = [ChatFlagType.StopContact, ChatFlagType.DiscountRequest, ChatFlagType.FraudWorry, ChatFlagType.WantsPerson];
    for (const flag of output?.flags ?? []) {
      const message = cited(flag.ref);
      if (!message || !said(message, flag.quote)) continue;
      if (BUYER_ONLY.includes(flag.type) && message.role !== ChatSenderRole.Buyer) continue;
      if (flag.type === ChatFlagType.TeamPromise && message.role !== ChatSenderRole.Staff) continue;
      addFlag(flag.type, quoteOf(message, ChatFlagSource.Ai, flag.ref));
    }
    // The word check: every saved buyer message, read or not (13 §6.6, §6.7).
    for (const message of all) {
      if (message.role !== ChatSenderRole.Buyer) continue;
      if (phrases.asksToStop(message.body, organization.country)) addFlag(ChatFlagType.StopContact, quoteOf(message, ChatFlagSource.WordCheck));
      if (phrases.claimsPayment(message.body, organization.country)) addFlag(ChatFlagType.PaymentClaim, quoteOf(message, ChatFlagSource.WordCheck));
    }

    // Buyer details (13 §6.4), one per field, from the buyer's own messages.
    const details: ICandidate[] = [];
    const seen = new Set<ChatDetailField>();
    let detailsLeftOut = 0;
    const estates = output?.details.some((detail) => detail.field === ChatDetailField.Estate) ? await Estate.find().select("name").limit(200).lean() : [];
    for (const detail of output?.details ?? []) {
      const message = cited(detail.ref);
      if (!message || message.role !== ChatSenderRole.Buyer) continue;
      // A budget in another currency is a flag even when a budget card was
      // already made: the check comes before "one card per field".
      if (detail.field === ChatDetailField.Budget && (foreignCurrency(detail.text, organization.currency) || foreignCurrency(message.body, organization.currency))) {
        addFlag(ChatFlagType.PriceTalk, quoteOf(message, ChatFlagSource.Ai, detail.ref));
        continue;
      }
      if (seen.has(detail.field)) continue;
      // Words kept as written (the city, the interest notes, an estate not
      // matched): a figure in them must be in the chat (fault 1.5).
      if (FREE_TEXT_FIELDS.includes(detail.field) && !figuresInChat(detail.text, read, organization.currency)) {
        detailsLeftOut++;
        continue;
      }
      const proposal = this.detail(detail.field, detail.text, message, buyer, organization, estates);
      if (proposal === "foreign_budget") {
        addFlag(ChatFlagType.PriceTalk, quoteOf(message, ChatFlagSource.Ai, detail.ref));
        continue;
      }
      if (!proposal) continue;
      seen.add(detail.field);
      details.push({ kind: AiSuggestionKind.BuyerFieldUpdate, order: 0, proposal: proposal.proposal, before: proposal.before, quotes: [quoteOf(message, ChatFlagSource.Ai, detail.ref)], confidence: detail.confidence });
    }

    const flagOrder = Object.values(ChatFlagType);
    for (const type of flagOrder) {
      const quotes = flags.get(type);
      if (!quotes?.size) continue;
      const sorted = [...quotes.values()].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, CHAT_LIMITS.quotesPerFlag);
      let claimMinor: number | undefined;
      if (type === ChatFlagType.PaymentClaim) {
        const amounts = importConvert.amountCandidates(sorted[0].text, moneyUtil.exponent(currency), currency);
        if (amounts.length === 1 && !foreignCurrency(sorted[0].text, currency)) claimMinor = amounts[0];
      }
      list.push({ kind: AiSuggestionKind.ChatFlag, order: flagOrder.indexOf(type), proposal: { flagType: type, ...(claimMinor && { claimMinor }) }, quotes: sorted });
    }

    // The summary: offered only if every figure in it is in the chat (13 §6.1).
    // So is every other card's own text (fault 1.5); what is left out for a
    // figure is counted for the review screen.
    let summaryLeftOut = false;
    let figuresLeftOut = 0;
    const fits = (text: string) => figuresInChat(text, read, currency);
    if (output?.summary) {
      if (figuresInChat(output.summary, read, currency)) {
        list.push({ kind: AiSuggestionKind.ChatSummary, order: 10, proposal: { text: output.summary.trim() }, before: buyer.aiSummary?.text ?? null, quotes: [] });
      } else summaryLeftOut = true;
    }

    // The stage (13 §6.2).
    if (output?.stage && allowedStages(buyer.stage).includes(output.stage) && output.stage !== buyer.stage) {
      const message = cited(output.moveRef);
      const lostOk = output.stage !== BuyerStage.Lost || (output.lostReason && output.lostReason !== LostReason.NotReady);
      if (message && lostOk) {
        list.push({
          kind: AiSuggestionKind.StageChange,
          order: 11,
          proposal: { stage: output.stage, ...(output.stage === BuyerStage.Lost && { lostReason: output.lostReason! }) },
          before: buyer.stage,
          quotes: [quoteOf(message, ChatFlagSource.Ai, output.moveRef!)],
          confidence: output.moveConfidence ?? undefined,
          // A reason with a figure not in the chat: the stage stays, the reason goes.
          why: output.moveWhy && fits(output.moveWhy) ? output.moveWhy : undefined,
        });
        if (output.moveWhy && !fits(output.moveWhy)) figuresLeftOut++;
      }
    }

    // The next action (13 §6.3): a date only after today and within 366 days.
    const nextAction = output?.nextAction?.trim();
    if (nextAction && (!fits(nextAction) || holdsPrice(nextAction))) figuresLeftOut++;
    else if (output?.nextAction?.trim()) {
      const message = cited(output.nextRef);
      const today = zonedTime.calendarDate(new Date(), organization.timezone);
      const latest = zonedTime.addCalendarDays(today, 366);
      const day = output.nextDay && output.nextDay > today && output.nextDay <= latest && !Number.isNaN(Date.parse(`${output.nextDay}T00:00:00Z`)) ? output.nextDay : undefined;
      list.push({
        kind: AiSuggestionKind.NextAction,
        order: 12,
        proposal: { nextAction: output.nextAction.trim().slice(0, 280), ...(day && { nextDay: day }) },
        before: { nextAction: buyer.nextAction ?? null, nextActionAt: buyer.nextActionAt?.toISOString() ?? null },
        quotes: message ? [quoteOf(message, ChatFlagSource.Ai, output.nextRef!)] : [],
        confidence: output.nextConfidence ?? undefined,
      });
    }
    details.forEach((detail, index) => list.push({ ...detail, order: 20 + index }));
    list.sort((a, b) => a.order - b.order);
    return { list, summaryLeftOut, figuresLeftOut: figuresLeftOut + detailsLeftOut };
  }

  // One buyer detail as a value code made, with the field's current value.
  private detail(
    field: ChatDetailField,
    text: string,
    message: IReadMessage,
    buyer: IBuyer,
    organization: IOrganization,
    estates: { _id: Types.ObjectId; name: string }[]
  ): { proposal: IChatProposal; before: unknown } | "foreign_budget" | null {
    const words = text.trim();
    switch (field) {
      case ChatDetailField.Country: {
        const code = countryFrom(words);
        if (!code || code === buyer.countryCode) return null;
        const value = { countryCode: code, locationType: code === organization.country ? BuyerLocationType.InCountry : BuyerLocationType.Abroad, ...(MAIN_ZONES[code] && { timezone: MAIN_ZONES[code] }) };
        return { proposal: { field, value, display: new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code }, before: { countryCode: buyer.countryCode, locationType: buyer.locationType, timezone: buyer.timezone } };
      }
      case ChatDetailField.City: {
        const city = words.slice(0, 80);
        if (!city || normalise(city) === normalise(buyer.city ?? "")) return null;
        return { proposal: { field, value: city, display: city }, before: buyer.city ?? null };
      }
      case ChatDetailField.Language: {
        const plain = normalise(words);
        const language = (Object.values(ChatLanguage) as string[]).includes(plain) ? (plain as ChatLanguage) : LANGUAGE_NAMES[plain];
        if (!language || language === buyer.language) return null;
        return { proposal: { field, value: language, display: language }, before: buyer.language ?? null };
      }
      case ChatDetailField.UnitType: {
        const plain = normalise(words).replace(/s$/, "");
        const type = (Object.values(UnitType) as string[]).includes(plain) ? (plain as UnitType) : null;
        const current = buyer.interests?.unitTypes ?? [];
        if (!type || current.includes(type)) return null;
        return { proposal: { field, value: [...current, type], display: type }, before: current };
      }
      case ChatDetailField.Estate: {
        const key = (name: string) => normalise(name).replace(/[^a-z0-9]/g, "");
        const exact = estates.filter((estate) => key(estate.name) === key(words));
        const close = exact.length ? exact : estates.filter((estate) => key(estate.name).includes(key(words)) || key(words).includes(key(estate.name)));
        const current = (buyer.interests?.estateIds ?? []).map(String);
        if (close.length !== 1) {
          // No match: kept as words in the interest notes instead (13 §6.4).
          const notes = [buyer.interests?.notes, words].filter(Boolean).join("; ").slice(0, 500);
          return words ? { proposal: { field: ChatDetailField.InterestNotes, value: notes, display: notes }, before: buyer.interests?.notes ?? null } : null;
        }
        if (current.includes(String(close[0]._id))) return null;
        return { proposal: { field, value: [...current, String(close[0]._id)], display: close[0].name }, before: current };
      }
      case ChatDetailField.InterestNotes: {
        const notes = words.slice(0, 500);
        if (!notes || normalise(notes) === normalise(buyer.interests?.notes ?? "")) return null;
        return { proposal: { field, value: notes, display: notes }, before: buyer.interests?.notes ?? null };
      }
      case ChatDetailField.Channel: {
        const channel = CHANNELS[normalise(words)];
        if (!channel || channel === buyer.preferredChannel) return null;
        return { proposal: { field, value: channel, display: channel }, before: buyer.preferredChannel };
      }
      case ChatDetailField.Budget: {
        if (foreignCurrency(words, organization.currency) || foreignCurrency(message.body, organization.currency)) return "foreign_budget";
        const budget = parseBudget(words, message.prompt, organization.currency);
        if (!budget) return null;
        if (budget.min === buyer.budgetMinMinor && budget.max === buyer.budgetMaxMinor) return null;
        return { proposal: { field, value: { budgetMinMinor: budget.min, budgetMaxMinor: budget.max } }, before: { budgetMinMinor: buyer.budgetMinMinor ?? null, budgetMaxMinor: buyer.budgetMaxMinor ?? null } };
      }
    }
  }

  // At most 20 suggestions; stop_contact and payment_claim always kept
  // (they come first); what's left out is counted (correction 2.5). Then
  // the import is ready for review.
  private async save(chatImport: IChatImport, buyer: IBuyer, list: ICandidate[], runId: Types.ObjectId | undefined, summaryLeftOut: boolean, figuresLeftOut: number) {
    const { kept, leftOut } = keepSuggestions(list);
    const ids: Types.ObjectId[] = [];
    if (kept.length && runId) {
      const expiresAt = new Date(Date.now() + CHAT_LIMITS.abandonDays * DAY_MS);
      const base = chatImport.slotBase ?? 0;
      const docs = kept.map((candidate, index) => {
        const chat: IChatSuggestion = {
          chatImportId: chatImport._id,
          slot: base + index,
          proposal: candidate.proposal,
          ...(candidate.before !== undefined && { before: candidate.before }),
          quotes: candidate.quotes,
          ...(candidate.confidence !== undefined && { confidence: candidate.confidence }),
          ...(candidate.why && { why: candidate.why }),
        };
        return {
          _id: new Types.ObjectId(),
          kind: candidate.kind,
          subjectEntity: "Buyer",
          subjectId: buyer._id,
          aiRunId: runId,
          llmModel: config.ai.models[AiTask.ChatRead],
          chat,
          schemaVersion: 1,
          reasons: candidate.why ? [candidate.why] : [],
          expiresAt,
        };
      });
      try {
        await AiSuggestion.insertMany(docs, { ordered: false });
      } catch (error) {
        // A retried read: the slots already made are kept as they are.
        const writeErrors = (error as { writeErrors?: { code?: number; err?: { code?: number } }[] }).writeErrors ?? [];
        if (!writeErrors.length || !writeErrors.every((item) => (item.code ?? item.err?.code) === 11000)) throw error;
      }
      const made = await AiSuggestion.find({ "chat.chatImportId": chatImport._id, "chat.slot": { $gte: base } }).sort({ "chat.slot": 1 }).select("_id").lean();
      ids.push(...made.map((row) => row._id));
    }
    await ChatImport.updateOne(
      { _id: chatImport._id, status: ChatImportStatus.Reading },
      { $set: { status: ChatImportStatus.ReadyForReview, aiSuggestionIds: ids, suggestionsLeftOut: leftOut, figuresLeftOut, ...(summaryLeftOut && { summaryLeftOut: true }) } }
    );
  }
}

export const chatRead = new ChatRead();

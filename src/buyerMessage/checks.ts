import { IPlaybook, IRefusedPhrases, IRefusedTopics, IWordsTogether } from "../config/playbook";
import { INSTALMENT_PURPOSES } from "./constants";
import { DraftRefusal, MessageMarker } from "./enum";
import { IMessageFacts } from "./interface";
import { MessagePurpose } from "../timeline/enum";

// What stops an AI draft (15 §6.2, §6.5): code, not the prompt. These bind
// the AI's words only; a rep's own words are theirs (15 §6.8).

const { Buyer, Rep, Company, Estate, Plot, Amount, DueDate, DaysOverdue, VisitDate, VisitTime, VisitPlace, Fact } = MessageMarker;
const visitAhead = { required: [Buyer, Rep, VisitPlace, VisitDate, VisitTime], allowed: [Company] };
const instalment = { required: [Buyer, Rep, Amount, Plot, DueDate], allowed: [Company] };

// The markers each kind must and may use. One without a value for this buyer
// (no estate on record) is not offered.
const MARKERS: Record<MessagePurpose, { required: MessageMarker[]; allowed: MessageMarker[] }> = {
  [MessagePurpose.FirstContact]: { required: [Buyer, Rep, Company], allowed: [Estate, Fact] },
  [MessagePurpose.FollowUp]: { required: [Buyer, Rep], allowed: [Company, Estate, Fact] },
  [MessagePurpose.InspectionConfirm]: visitAhead,
  [MessagePurpose.InspectionReminder]: visitAhead,
  [MessagePurpose.AfterInspection]: { required: [Buyer, Rep], allowed: [Company, VisitPlace, Fact] },
  [MessagePurpose.AfterNoShow]: { required: [Buyer, Rep], allowed: [Company, VisitPlace] },
  [MessagePurpose.InstalmentDueSoon]: instalment,
  [MessagePurpose.InstalmentDueToday]: instalment,
  [MessagePurpose.InstalmentOverdue]: { ...instalment, allowed: [Company, DaysOverdue] },
};

export const markersFor = (facts: IMessageFacts, offersFacts: boolean) => {
  const { required, allowed } = MARKERS[facts.purpose];
  const has = (marker: MessageMarker) => (marker === Fact ? offersFacts : facts.values[marker] !== undefined);
  return { required: required.filter(has), allowed: allowed.filter(has) };
};

// ---- words ------------------------------------------------------------------

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Case, accents, apostrophes and spacing never hide a phrase.
const plain = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’‘`´]/g, "")
    .replace(/[^a-z]+/g, " ")
    .trim();
// A phrase as a pattern over plain text; "allocat-" takes any ending.
const pattern = (phrase: string) => {
  const anyEnding = phrase.endsWith("-");
  return `\\b${plain(phrase).split(" ").map(escape).join(" ?")}${anyEnding ? "[a-z]*" : "s?"}\\b`;
};
const anyOf = (phrases: string[]) => phrases.map(pattern).join("|");
const oneOf = (phrases: string[]) => new RegExp(anyOf(phrases));

interface IPair {
  one: RegExp;
  with: RegExp;
}
const pairsOf = (pairs: IWordsTogether[]): IPair[] => pairs.map((pair) => ({ one: oneOf(pair.one), with: oneOf(pair.with) }));
const sentencesOf = (text: string) => text.split(/[.!?;\n]+/).map(plain);
const saidTogether = (sentences: string[], pairs: IPair[]) => sentences.some((sentence) => pairs.some((pair) => pair.one.test(sentence) && pair.with.test(sentence)));

const compile = (refused: IRefusedPhrases) => {
  const { plotWords, harmless, always, alwaysTogether, money, reminders }: IRefusedTopics = refused.topics;
  return {
    phrases: oneOf(Object.values(refused.phrases).flat()),
    together: pairsOf(refused.together),
    // Not harmless right beside a plot: "few pictures" is, "few pictures plots" isn't.
    harmless: new RegExp(`(?:${anyOf(harmless)})(?! (?:${anyOf(plotWords)}))`, "g"),
    plotWord: oneOf(plotWords),
    always: oneOf(Object.values(always).flat()),
    alwaysTogether: pairsOf(alwaysTogether),
    money: oneOf(money),
    reminders: {
      mayUse: new RegExp(oneOf(reminders.mayUse), "g"),
      never: oneOf(reminders.never),
      neverTogether: pairsOf(reminders.neverTogether),
      say: new RegExp(oneOf(reminders.onlyAfter.say), "g"),
      after: oneOf(reminders.onlyAfter.after),
      within: reminders.onlyAfter.within,
    },
  };
};
const compiled = new WeakMap<IRefusedPhrases, ReturnType<typeof compile>>();
const patternsOf = (refused: IRefusedPhrases) => {
  const known = compiled.get(refused);
  if (known) return known;
  const made = compile(refused);
  compiled.set(refused, made);
  return made;
};

const MARKER = /\{\{(.*?)\}\}/g;
// An amount is money: "{{amount}} received" says what "money received" does.
const withoutMarkers = (text: string) => text.replace(MARKER, (_, marker) => (marker === Amount ? " money " : " x "));

/** A phrase the market's file refuses, whoever wrote the text (15 §6.5). */
export const refusedPhrase = (text: string, playbook: Pick<IPlaybook, "refused">): boolean => {
  const { phrases, together } = patternsOf(playbook.refused);
  const words = withoutMarkers(text);
  return phrases.test(plain(words)) || saidTogether(sentencesOf(words), together);
};

// "m o n e y" is a word too.
const joinSpelled = (text: string) => text.replace(/\b(?:[a-z] ){2,}[a-z]\b/g, (letters) => letters.replaceAll(" ", ""));

/**
 * A topic the AI's own words may not touch (15 §6.5): money, land papers,
 * value, how many are left, other buyers, holding or losing a plot. An
 * instalment reminder may use a few money words, never to say that a payment
 * arrived. Only for the AI's words: what code fills in, the templates and the
 * rep's edits never come here.
 */
export const refusedTopic = (message: string, purpose: MessagePurpose, playbook: Pick<IPlaybook, "refused">): boolean => {
  const { harmless, plotWord, always, alwaysTogether, money, reminders } = patternsOf(playbook.refused);
  // A harmless phrase is taken out, but never a plot in it: "only finished
  // houses left" must still read "only houses left".
  const withoutHarmless = (sentence: string) => sentence.replace(harmless, (phrase) => ` ${plotWord.exec(phrase)?.[0] ?? "x"} `);
  // Without the marker's name, but an amount still counts as money below.
  const own = sentencesOf(message.replace(MARKER, " x ")).map((sentence) => withoutHarmless(joinSpelled(sentence)));
  if (own.some((sentence) => always.test(sentence)) || saidTogether(own, alwaysTogether)) return true;
  if (!isInstalment(purpose)) return own.some((sentence) => money.test(sentence));

  const claimsPaid = (sentence: string) =>
    [...sentence.matchAll(reminders.say)].some((match) => !reminders.after.test(sentence.slice(0, match.index).trim().split(" ").slice(-reminders.within).join(" ")));
  return (
    own.some((sentence) => reminders.never.test(sentence) || claimsPaid(sentence) || money.test(sentence.replace(reminders.mayUse, " "))) ||
    saidTogether(sentencesOf(withoutMarkers(message)).map(joinSpelled), reminders.neverTogether)
  );
};

// ---- figures and dates ------------------------------------------------------

const list = (words: string) => words.trim().split(/\s+/).join("|");
const NUMBER_WORDS = new RegExp(
  `\\b(?:${list(`two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen
    twenty thirty forty fourty fifty sixty seventy eighty ninety hundreds? thousands? millions? billions? dozens? half percent
    tri faif siks nain hondred tausand milion`)}|per ?cent)\\b`
);
const CURRENCY_WORDS = /\b(?:naira|kobo|dollars?|pounds?|euros?|cedis?|ngn|usd|gbp|eur)\b/;
export const statesMoney = (text: string) => /[\p{Sc}%٪‰]/u.test(text) || CURRENCY_WORDS.test(plain(text));

const DAYS = list("monday tuesday wednesday thursday friday saturday sunday mon tue tues wed weds thu thur thurs fri sat sun");
const MONTHS = list("january february april june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec");
const RELATIVE = list("today tonight tomorrow yesterday tumoro tomoro tumorrow tuday todey tude tunait yestaday yesterdey");
const DATE_WORDS = new RegExp(`\\b(?:${DAYS}|${MONTHS}|${RELATIVE}|(?:this|dis|next|nex|last|las) (?:week|weekend|wikend|month|year|morning|afternoon|evening|night))\\b`);
// "May" and "march" are also verbs: months only after a word like "in", or
// with a capital in the middle of a sentence (correction 3.8).
const MONTH_AFTER = /\b(?:in|by|until|till|since|before|after|from|on|of|during|early|late|mid|this|dis|next|nex|last|las|for|through) (?:may|march)\b/;
const midSentenceMonth = (text: string) =>
  [...text.matchAll(/\b(?:May|MAY|March|MARCH)\b/g)].some((match) => {
    const before = text.slice(0, match.index);
    return before.trim() !== "" && !/[.!?:\n]\s*$/.test(before);
  });

const HIDDEN = /[\p{Cf}\p{Co}\p{Cn}\p{Cs}]|(?!\n)\p{Cc}/u;
const LINK = /https?:|www\.|@|[\p{L}-]\.[\p{L}]{2,}|\bdot (?:com|ng|org|net)\b/iu;
const OTHER_SCRIPT = /(?!\p{Script=Latin})\p{L}/u;

/**
 * Why an AI draft can't be shown, or null. `facts` is how many approved
 * facts were offered. Nothing here depends on the prompt having worked:
 * each injection sample is refused by these checks alone (15 §13.3).
 */
export const draftRefusal = (answer: { message: string; fact: number | null }, facts: IMessageFacts, offered: number, playbook: Pick<IPlaybook, "refused">): DraftRefusal | null => {
  const { message, fact } = answer;
  const { required, allowed } = markersFor(facts, offered > 0);
  const used = [...message.matchAll(MARKER)].map((match) => match[1] as MessageMarker);
  const bare = message.replace(MARKER, " x ");
  if (/[{}]/.test(bare) || used.some((marker) => !required.includes(marker) && !allowed.includes(marker)) || new Set(used).size !== used.length) return DraftRefusal.Marker;
  if (required.some((marker) => !used.includes(marker)) || !message.startsWith("{{buyer}}")) return DraftRefusal.MissingMarker;
  // A fact is a sentence of its own, and one that was offered.
  if (used.includes(Fact) ? fact === null || fact > offered || !/[.!?\n]\s*\{\{fact\}\}(?=\s|$)/.test(message) : fact !== null) return DraftRefusal.Fact;

  if (HIDDEN.test(message) || OTHER_SCRIPT.test(bare)) return DraftRefusal.HiddenText;
  const words = plain(bare);
  if (/\p{N}/u.test(bare) || NUMBER_WORDS.test(words)) return DraftRefusal.Figure;
  if (statesMoney(bare)) return DraftRefusal.Money;
  if (LINK.test(bare)) return DraftRefusal.Link;
  if (DATE_WORDS.test(words) || MONTH_AFTER.test(words) || midSentenceMonth(bare)) return DraftRefusal.Date;
  if (refusedPhrase(message, playbook)) return DraftRefusal.Phrase;
  if (refusedTopic(message, facts.purpose, playbook)) return DraftRefusal.Topic;
  return null;
};

export const isInstalment = (purpose: MessagePurpose) => INSTALMENT_PURPOSES.includes(purpose);

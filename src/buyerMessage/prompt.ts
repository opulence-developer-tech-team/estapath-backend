import { InfrastructureStatus } from "../propertyInfo/enum";
import { IApprovedForAi } from "../propertyInfo/interface";
import { maskNoteForPrompt } from "../chatImport/mask";
import { IPlaybook } from "../config/playbook";
import { PromptSource } from "../llm/enum";
import { IReferenceBlock, IUntrustedBlock } from "../llm/interface";
import { withoutHidden } from "../llm/promptBuilder";
import { MessagePurpose } from "../timeline/enum";
import { isInstalment, markersFor, refusedPhrase, statesMoney } from "./checks";
import { DRAFT_LIMITS } from "./constants";
import { MessageLanguage, MessageMarker } from "./enum";
import { IMessageFacts } from "./interface";

// What the model is sent for one message (15 §6.7), and nothing else: never
// a name, a number, an amount, a balance or a date.

const KINDS: Record<MessagePurpose, string> = {
  [MessagePurpose.FirstContact]: "The first message to someone who has just asked about buying.",
  [MessagePurpose.FollowUp]: "A follow-up to someone who asked about buying and has been in touch before.",
  [MessagePurpose.InspectionConfirm]: "Confirming an inspection that is a few hours away.",
  [MessagePurpose.InspectionReminder]: "A reminder of an inspection that is a day away.",
  [MessagePurpose.AfterInspection]: "After the buyer has seen the property.",
  [MessagePurpose.AfterNoShow]: "The buyer had an inspection booked and didn't come.",
  [MessagePurpose.InstalmentDueSoon]: "A reminder of an instalment that is due soon.",
  [MessagePurpose.InstalmentDueToday]: "A reminder of an instalment that is due now.",
  [MessagePurpose.InstalmentOverdue]: "A reminder of an instalment that is late.",
};
const LANGUAGES: Record<MessageLanguage, string> = {
  [MessageLanguage.English]: "Plain Nigerian English",
  [MessageLanguage.Pidgin]: "Nigerian Pidgin",
};
const MARKER_MEANING: Record<MessageMarker, string> = {
  [MessageMarker.Buyer]: "the greeting and the buyer's name",
  [MessageMarker.Rep]: "the name of the person writing",
  [MessageMarker.Company]: "the company's name",
  [MessageMarker.Estate]: "the estate they asked about",
  [MessageMarker.Plot]: "the plot and estate, or how many plots",
  [MessageMarker.Amount]: "the amount due",
  [MessageMarker.DueDate]: "the date it is or was due",
  [MessageMarker.DaysOverdue]: "how late it is, such as a number of days",
  [MessageMarker.VisitDate]: "the day of the inspection",
  [MessageMarker.VisitTime]: "the time of the inspection",
  [MessageMarker.VisitPlace]: "the plot and estate of the inspection",
  [MessageMarker.Fact]: "one approved fact, as a sentence of its own",
};

const FIGURE = /[\p{Sc}+]?\s?\p{N}[\p{N}\p{L}.,:/%-]*/gu;
const SHORT_NAME = 2;
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A note or message for the prompt: hidden characters, bank and identity
 * numbers, phone numbers and emails out, then every word of the buyer's name
 * and every figure.
 */
export const forDraftPrompt = (text: string, buyerName: string, country: string): string => {
  const names = (buyerName.normalize("NFC").match(/[\p{L}\p{M}]+/gu) ?? []).filter((part) => part.length >= SHORT_NAME);
  const masked = maskNoteForPrompt(withoutHidden(text).normalize("NFC"), country);
  const nameless = names.length ? masked.replace(new RegExp(`(?<![\\p{L}\\p{M}])(?:${names.map(escape).join("|")})(?![\\p{L}\\p{M}])`, "giu"), "[buyer]") : masked;
  return nameless.replace(FIGURE, (match) => `${/^\s/.test(match) ? " " : ""}[figure]`);
};

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);
// Whole sentences of the approved wording, up to the limit.
const shortened = (text: string) => {
  let kept = "";
  for (const part of text.trim().replace(/\s+/g, " ").match(/[^.!?]+(?:[.!?]+|$)/g) ?? []) {
    if ((kept + part).trim().length > DRAFT_LIMITS.factChars) break;
    kept += part;
  }
  return kept.trim();
};
const day = (name: string) => `${name[0].toUpperCase()}${name.slice(1)}s`;

/**
 * Up to six approved facts, in the approved wording (15 §6.3): location,
 * what is there, and inspection days. Never title, price, allocation or
 * returns: one that mentions them, or money, isn't offered.
 */
export const approvedFacts = ({ content, estate }: Pick<IApprovedForAi, "content" | "estate">, playbook: Pick<IPlaybook, "refused">): string[] => {
  const { days, times } = content.inspection ?? { days: [] };
  const area = [estate.location?.area, estate.location?.city].filter(Boolean).join(", ");
  const found = [
    shortened(content.locationDescription ?? ""),
    area && `The estate is in ${area}`,
    days?.length && `Inspections are on ${days.map(day).join(" and ")}${times?.trim() ? `, ${times.trim()}` : ""}`,
    ...(content.infrastructure ?? []).filter((line) => line.status === InfrastructureStatus.Done).map((line) => `Already in place: ${line.item.trim()}`),
    ...(content.infrastructure ?? []).filter((line) => line.status === InfrastructureStatus.InProgress).map((line) => `Work is going on now: ${line.item.trim()}`),
  ];
  return found
    .filter((text): text is string => Boolean(text))
    .map(sentence)
    .filter((text) => text.length <= DRAFT_LIMITS.factChars && !/[{}]/.test(text) && !statesMoney(text) && !refusedPhrase(text, playbook))
    .slice(0, DRAFT_LIMITS.facts);
};

const DAY_MS = 86_400_000;
const lastContact = (at: Date | undefined, now: Date) => {
  if (!at) return "never";
  const days = (now.getTime() - at.getTime()) / DAY_MS;
  return days < 7 ? "days ago" : days < 31 ? "weeks ago" : "months ago";
};

export interface IDraftNotes {
  nextAction?: string;
  summary?: string;
  inspection?: { id: string; text: string };
  messages: { id: string; body: string }[];
}

export interface IDraftPromptInput {
  facts: IMessageFacts;
  language: MessageLanguage;
  playbook: IPlaybook;
  offered: string[];
  buyer: { name: string; stage: string; lastContactAt?: Date };
  notes: IDraftNotes;
  country: string;
  now: Date;
}

export const draftPrompt = (input: IDraftPromptInput): { reference: IReferenceBlock[]; untrusted: IUntrustedBlock[] } => {
  const { facts, language, playbook, offered, buyer, notes, country, now } = input;
  const { required, allowed } = markersFor(facts, offered.length > 0);
  const owing = isInstalment(facts.purpose);
  const show = (text: string, max: number) => forDraftPrompt(text, buyer.name, country).slice(0, max);
  const reference: IReferenceBlock[] = [
    {
      label: "message",
      source: PromptSource.MessageBrief,
      data: {
        kind: facts.purpose,
        about: KINDS[facts.purpose],
        languageCode: language,
        language: LANGUAGES[language],
        mustUse: required.map((marker) => `{{${marker}}}`),
        mayUse: allowed.map((marker) => `{{${marker}}}`),
        meaning: Object.fromEntries([...required, ...allowed].map((marker) => [marker, MARKER_MEANING[marker]])),
        ...(!owing && { stage: buyer.stage, lastContact: lastContact(buyer.lastContactAt, now) }),
        ...(offered.length > 0 && { facts: offered.map((text, index) => ({ number: index + 1, text })) }),
      },
    },
    { label: "playbook", source: PromptSource.Playbook, data: owing ? playbook.reminders : playbook.followUps },
  ];
  // An instalment reminder needs none, and it is where a planted
  // instruction could do most harm (15 §6.7).
  if (owing) return { reference, untrusted: [] };

  const untrusted: IUntrustedBlock[] = [];
  if (notes.nextAction) untrusted.push({ source: PromptSource.NextActionNote, ref: "next_action", text: show(notes.nextAction, DRAFT_LIMITS.noteChars) });
  if (notes.summary) untrusted.push({ source: PromptSource.KeptSummary, ref: "summary", text: show(notes.summary, DRAFT_LIMITS.noteChars) });
  if (notes.inspection) untrusted.push({ source: PromptSource.InspectionNote, ref: notes.inspection.id, text: show(notes.inspection.text, DRAFT_LIMITS.noteChars) });
  // Newest first until the limit, then in the order they were written.
  let left: number = DRAFT_LIMITS.messageChars;
  const lines: string[] = [];
  for (const { body } of notes.messages) {
    const line = show(body, left);
    if (!line.trim()) continue;
    lines.unshift(line);
    left -= line.length;
    if (left <= 0) break;
  }
  if (lines.length) untrusted.push({ source: PromptSource.ImportedChat, ref: "messages", text: lines.join("\n") });
  return { reference, untrusted };
};

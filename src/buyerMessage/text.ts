import { IPlaybook } from "../config/playbook";
import { MessageLanguage, MessageMarker } from "./enum";
import { IMessageFacts } from "./interface";

const MARKER = /\{\{(.*?)\}\}/g;

/** Every marker replaced by code's own value. Null when one has none. */
export const fillMarkers = (text: string, facts: IMessageFacts): string | null => {
  let missing = false;
  const filled = text.replace(MARKER, (_, marker: MessageMarker) => {
    const value = facts.values[marker];
    if (value === undefined) missing = true;
    return value ?? "";
  });
  if (missing) return null;
  return facts.breakdown ? `${filled}\n\n${facts.breakdown}` : filled;
};

/** The plain message, always there (15 §6.4). */
export const templateText = (playbook: IPlaybook, facts: IMessageFacts, language: MessageLanguage): string => {
  const template = playbook.templates[facts.purpose][language];
  const text = facts.values[MessageMarker.Estate] === undefined && template.noEstate ? template.noEstate : template.text;
  const filled = fillMarkers(text, facts);
  if (filled === null) throw new Error(`Template ${facts.purpose} (${language}) uses a marker this kind doesn't have.`);
  return filled;
};

/**
 * English, unless the buyer's own imported messages hold at least three
 * different words of the market's list (15 §6.6). Never from a name, a place
 * or a rep's message.
 */
export const languageFrom = (playbook: IPlaybook, buyersOwnMessages: string[]): MessageLanguage => {
  const { words, atLeast, code } = playbook.otherLanguage;
  const known = new Set(words);
  const said = new Set(buyersOwnMessages.flatMap((message) => message.toLowerCase().match(/\p{L}+/gu) ?? []).filter((word) => known.has(word)));
  return said.size >= atLeast ? code : MessageLanguage.English;
};

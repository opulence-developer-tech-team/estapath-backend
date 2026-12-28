import fs from "fs";
import path from "path";
import Joi from "joi";
import { DayMarker, MessageLanguage, MessageMarker, PaperMarker } from "../buyerMessage/enum";
import { MESSAGE_LIMITS } from "../buyerMessage/constants";
import { DayPurpose, MessagePurpose, PaperPurpose } from "../timeline/enum";

// The playbook: /playbook/<COUNTRY>/ (15 §6.4, §6.5, §6.9), edited without code
// and read once at startup. A bad file stops the server, like a bad market
// file, rather than sending a buyer a broken message.
const PLAYBOOK_DIR = path.resolve(__dirname, "../../playbook");

export interface ITemplate {
  text: string;
  // For a buyer with no estate on record.
  noEstate?: string;
}

// What the AI's draft may never say (15 §6.5). A phrase ending in "-" covers
// every ending of its last word.
export interface IRefusedPhrases {
  phrases: Record<string, string[]>;
  // A word of `one` and a word of `with` in the same sentence.
  together: IWordsTogether[];
  topics: IRefusedTopics;
}

export interface IWordsTogether {
  one: string[];
  with: string[];
}

// What the AI's own words may not speak of at all, however worded.
export interface IRefusedTopics {
  // What is for sale, in a buyer's words. A harmless phrase beside one of
  // these isn't harmless.
  plotWords: string[];
  // Everyday uses of a refused word ("where we left off"): taken out first.
  harmless: string[];
  always: Record<string, string[]>;
  alwaysTogether: IWordsTogether[];
  // Refused everywhere, except the few words an instalment reminder needs.
  money: string[];
  reminders: {
    mayUse: string[];
    never: string[];
    neverTogether: IWordsTogether[];
    // "Paid" only with a word like "if" at most `within` words before it.
    onlyAfter: { say: string[]; after: string[]; within: number };
  };
}

export interface IPlaybook {
  languages: { code: MessageLanguage; label: string }[];
  greeting: string;
  titles: string[];
  otherLanguage: { code: MessageLanguage; atLeast: number; words: string[] };
  templates: Record<MessagePurpose, Record<MessageLanguage, ITemplate>>;
  // Messages that carry a paper of ours (17 §A6): never worded by the AI.
  papers: Record<PaperPurpose, Record<MessageLanguage, string>>;
  // Messages about a group day (17 §B6): the same.
  days: Record<DayPurpose, Record<MessageLanguage, string>>;
  refused: IRefusedPhrases;
  // How to write each sort of message, for the AI.
  followUps: string;
  reminders: string;
}

type ITemplatesFile = Omit<IPlaybook, "refused" | "followUps" | "reminders">;
const MAX_GUIDE_WORDS = 600;

const markersIn = (text: string) => [...text.matchAll(/\{\{(.*?)\}\}/g)].map((match) => match[1]);
const templateText = Joi.string()
  .max(MESSAGE_LIMITS.text)
  .pattern(/^\{\{buyer\}\}, /)
  .custom((value: string, helpers) => {
    const markers = markersIn(value);
    const known = Object.values(MessageMarker) as string[];
    if (markers.some((marker) => !known.includes(marker)) || new Set(markers).size !== markers.length) return helpers.error("any.invalid");
    return value;
  });

// These hold their own few markers, each known, and no digits.
const plainText = (known: string[]) => Joi.object(
  Object.fromEntries(
    Object.values(MessageLanguage).map((language) => [
      language,
      Joi.string()
        .max(MESSAGE_LIMITS.text)
        .pattern(/^\{\{buyer\}\}, /)
        .pattern(/\d/, { invert: true })
        .custom((value: string, helpers) => (markersIn(value).every((marker) => known.includes(marker)) ? value : helpers.error("any.invalid")))
        .required(),
    ])
  )
);

const template = Joi.object<ITemplate>({ text: templateText.required(), noEstate: templateText });
const everyLanguage = Joi.object(Object.fromEntries(Object.values(MessageLanguage).map((language) => [language, template.required()])));

const schema = Joi.object<ITemplatesFile>({
  languages: Joi.array()
    .items(Joi.object({ code: Joi.string().valid(...Object.values(MessageLanguage)).required(), label: Joi.string().required() }))
    .min(1)
    .required(),
  greeting: Joi.string().required(),
  titles: Joi.array().items(Joi.string().lowercase()).required(),
  otherLanguage: Joi.object({
    code: Joi.string().valid(...Object.values(MessageLanguage)).required(),
    atLeast: Joi.number().integer().min(1).required(),
    words: Joi.array().items(Joi.string().lowercase()).min(1).required(),
  }).required(),
  templates: Joi.object(Object.fromEntries(Object.values(MessagePurpose).map((purpose) => [purpose, everyLanguage.required()]))).required(),
  papers: Joi.object(Object.fromEntries(Object.values(PaperPurpose).map((purpose) => [purpose, plainText(Object.values(PaperMarker)).required()]))).required(),
  days: Joi.object(Object.fromEntries(Object.values(DayPurpose).map((purpose) => [purpose, plainText(Object.values(DayMarker)).required()]))).required(),
});

const phraseList = Joi.array().items(Joi.string().min(3).pattern(/\p{L}/u)).min(1).required();
const wordsTogether = Joi.array()
  .items(Joi.object({ one: phraseList, with: phraseList }))
  .required();
const refusedSchema = Joi.object<IRefusedPhrases>({
  phrases: Joi.object().pattern(Joi.string(), phraseList).min(1).required(),
  together: wordsTogether,
  topics: Joi.object({
    plotWords: phraseList,
    harmless: phraseList,
    always: Joi.object().pattern(Joi.string(), phraseList).min(1).required(),
    alwaysTogether: wordsTogether,
    money: phraseList,
    reminders: Joi.object({
      mayUse: phraseList,
      never: phraseList,
      neverTogether: wordsTogether,
      onlyAfter: Joi.object({ say: phraseList, after: Joi.array().items(Joi.string().min(2)).min(1).required(), within: Joi.number().integer().min(1).required() }).required(),
    }).required(),
  }).required(),
});

class PlaybookConfig {
  private playbooks = new Map<string, IPlaybook>();

  constructor() {
    for (const country of fs.readdirSync(PLAYBOOK_DIR, { withFileTypes: true }).filter((entry) => entry.isDirectory())) {
      const read = (file: string) => fs.readFileSync(path.join(PLAYBOOK_DIR, country.name, file), "utf8");
      const json = <T>(file: string, shape: Joi.ObjectSchema<T>): T => {
        const { error, value } = shape.validate(JSON.parse(read(file)));
        if (error) throw new Error(`Playbook ${country.name}/${file} is invalid: ${error.message}`);
        return value;
      };
      // Without the line that names the file: that one is for people.
      const guide = (file: string) => {
        const text = read(file).replace(/^\*\*File:\*\*.*\n+/, "").trim();
        const count = text.split(/\s+/).length;
        if (!text || count > MAX_GUIDE_WORDS) throw new Error(`Playbook ${country.name}/${file} has ${count} words; it needs 1 to ${MAX_GUIDE_WORDS}.`);
        return text;
      };
      this.playbooks.set(country.name, {
        ...json("templates.json", schema),
        refused: json("refused-phrases.json", refusedSchema),
        followUps: guide("follow-ups.md"),
        reminders: guide("reminders.md"),
      });
    }
  }

  // None for a market without a playbook: no message is offered there.
  public get(country: string): IPlaybook | undefined {
    return this.playbooks.get(country.toUpperCase());
  }
}

export const playbookConfig = new PlaybookConfig();

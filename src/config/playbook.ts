import fs from "fs";
import path from "path";
import Joi from "joi";
import { MessageLanguage, MessageMarker } from "../buyerMessage/enum";
import { MESSAGE_LIMITS } from "../buyerMessage/constants";
import { MessagePurpose } from "../timeline/enum";

// The playbook: /playbook/<COUNTRY>/ (15 §6.4, §6.9), edited without code
// and read once at startup. A bad file stops the server, like a bad market
// file, rather than sending a buyer a broken message.
const PLAYBOOK_DIR = path.resolve(__dirname, "../../playbook");

export interface ITemplate {
  text: string;
  // For a buyer with no estate on record.
  noEstate?: string;
}

export interface IPlaybook {
  languages: { code: MessageLanguage; label: string }[];
  greeting: string;
  titles: string[];
  otherLanguage: { code: MessageLanguage; atLeast: number; words: string[] };
  templates: Record<MessagePurpose, Record<MessageLanguage, ITemplate>>;
}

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

const template = Joi.object<ITemplate>({ text: templateText.required(), noEstate: templateText });
const everyLanguage = Joi.object(Object.fromEntries(Object.values(MessageLanguage).map((language) => [language, template.required()])));

const schema = Joi.object<IPlaybook>({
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
});

class PlaybookConfig {
  private playbooks = new Map<string, IPlaybook>();

  constructor() {
    for (const country of fs.readdirSync(PLAYBOOK_DIR, { withFileTypes: true }).filter((entry) => entry.isDirectory())) {
      const file = path.join(PLAYBOOK_DIR, country.name, "templates.json");
      const { error, value } = schema.validate(JSON.parse(fs.readFileSync(file, "utf8")));
      if (error) throw new Error(`Playbook ${country.name}/templates.json is invalid: ${error.message}`);
      this.playbooks.set(country.name, value);
    }
  }

  // None for a market without a playbook: no message is offered there.
  public get(country: string): IPlaybook | undefined {
    return this.playbooks.get(country.toUpperCase());
  }
}

export const playbookConfig = new PlaybookConfig();

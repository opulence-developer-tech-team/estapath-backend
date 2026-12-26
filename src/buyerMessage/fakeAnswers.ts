import { ILlmRequest } from "../llm/interface";
import { IDraftMessageOutput } from "../llm/schemas";
import { MessagePurpose } from "../timeline/enum";
import { MessageLanguage } from "./enum";

// The fake provider's draft_message answer (tests, local development, the
// walkthrough): fixed words that differ from the templates, with the markers
// asked for. It proves the pipeline, not how well the AI writes (15 §13.4).
const visit = "I hope {{visit_place}} on {{visit_date}} at {{visit_time}} still works for you. Should I expect you?";
const visitPcm = "I hope say {{visit_place}} for {{visit_date}} by {{visit_time}} still dey okay. Make I dey expect you?";
const owed = "This is a friendly note about {{amount}} for {{plot}}, due on {{due_date}}. Please use the payment details you already have and send me the receipt. If you have paid already, thank you, and please tell me so we can check it.";
const owedPcm = "Na small reminder about {{amount}} for {{plot}} wey due {{due_date}}. Abeg use the payment details wey you get before and send me the receipt. If you don pay already, thank you, abeg tell me make we check am.";

const WORDS: Record<MessagePurpose, Record<MessageLanguage, string>> = {
  [MessagePurpose.FirstContact]: { en: "It is good to hear from you. What matters most to you in a new place?", pcm: "E sweet us say you contact us. Wetin dey important to you for new place?" },
  [MessagePurpose.FollowUp]: { en: "I have been thinking about what you asked, and I would like to help. When is a good time to talk?", pcm: "I dey think about wetin you ask, and I wan help you. Which time good make we talk?" },
  [MessagePurpose.InspectionConfirm]: { en: visit, pcm: visitPcm },
  [MessagePurpose.InspectionReminder]: { en: visit, pcm: visitPcm },
  [MessagePurpose.AfterInspection]: { en: "It was a pleasure showing you around. What stood out for you?", pcm: "I happy say we waka together go look am. Wetin you like pass?" },
  [MessagePurpose.AfterNoShow]: { en: "I am sorry we could not meet. When would you like to come instead?", pcm: "E pain me say we no meet. Which time you go like come?" },
  [MessagePurpose.InstalmentDueSoon]: { en: owed, pcm: owedPcm },
  [MessagePurpose.InstalmentDueToday]: { en: owed, pcm: owedPcm },
  [MessagePurpose.InstalmentOverdue]: { en: owed, pcm: owedPcm },
};

export const fakeDraftMessage = (request: ILlmRequest): IDraftMessageOutput => {
  const brief = JSON.parse(/<reference_data label="message"[^>]*>\n([\s\S]*?)\n<\/reference_data>/.exec(request.content)![1]) as { kind: MessagePurpose; languageCode: MessageLanguage; facts?: unknown[] };
  const pidgin = brief.languageCode === MessageLanguage.Pidgin;
  const opening = pidgin ? "{{buyer}}, na {{rep}} from {{company}}." : "{{buyer}}, {{rep}} here from {{company}}.";
  const fact = brief.facts?.length ? 1 : null;
  return { message: [opening, ...(fact ? ["{{fact}}"] : []), WORDS[brief.kind][brief.languageCode]].join(" "), fact };
};

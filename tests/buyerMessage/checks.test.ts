import { describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { playbookConfig } from "../../src/config/playbook";
import { draftRefusal, markersFor, refusedPhrase } from "../../src/buyerMessage/checks";
import { approvedFacts, draftPrompt, forDraftPrompt, IDraftPromptInput } from "../../src/buyerMessage/prompt";
import { fakeDraftMessage } from "../../src/buyerMessage/fakeAnswers";
import { DraftRefusal, MessageLanguage, MessageMarker } from "../../src/buyerMessage/enum";
import { IMessageFacts } from "../../src/buyerMessage/interface";
import { MessagePurpose } from "../../src/timeline/enum";
import { buildPrompt } from "../../src/llm/promptBuilder";
import { validateOutput } from "../../src/llm/validate";
import { AiTask } from "../../src/llm/enum";
import { ILlmRequest } from "../../src/llm/interface";

// Phase 6 slice 4 (15 §6.2, §6.5, §13): what stops an AI draft, by code
// alone, and what the AI is sent.
const playbook = playbookConfig.get("NG")!;
const LANGUAGES = Object.values(MessageLanguage);
const PURPOSES = Object.values(MessagePurpose);

const everyValue = Object.fromEntries(Object.values(MessageMarker).filter((marker) => marker !== MessageMarker.Fact).map((marker) => [marker, "value"]));
const factsOf = (purpose: MessagePurpose): IMessageFacts => ({ purpose, values: everyValue, about: {}, basis: [] });
const followUp = factsOf(MessagePurpose.FollowUp);
const check = (message: string, facts = followUp, fact: number | null = null, offered = 0) => draftRefusal({ message, fact }, facts, offered, playbook);
// A good message with these words in the middle of it.
const saying = (words: string) => `{{buyer}}, this is {{rep}} from {{company}}. ${words} When is a good time to call?`;

describe("markers", () => {
  it("a good draft passes", () => {
    expect(check(saying("You asked about the road, and I would like to go through it with you."))).toBeNull();
    expect(check(saying("May I ask what you thought? We march on. One thing first: how are you?"))).toBeNull();
  });
  it.each([
    ["an unknown marker", saying("Your {{discount}} is here."), DraftRefusal.Marker],
    ["another kind's marker", saying("You owe {{amount}}."), DraftRefusal.Marker],
    ["the same one twice", saying("{{rep}} again."), DraftRefusal.Marker],
    ["a broken one", saying("{rep} here."), DraftRefusal.Marker],
    ["a required one missing", "{{buyer}}, hello from us. How are you?", DraftRefusal.MissingMarker],
    ["words before the greeting", `Hi ${saying("")}`, DraftRefusal.MissingMarker],
    ["a fact when none is offered", saying("{{fact}}"), DraftRefusal.Marker],
  ])("refuses %s", (_, message, why) => expect(check(message)).toBe(why));

  it("a fact is one that was offered, and a sentence of its own", () => {
    const message = saying("{{fact}}");
    expect(check(message, followUp, 2, 2)).toBeNull();
    expect(check(message, followUp, 3, 2)).toBe(DraftRefusal.Fact);
    expect(check(message, followUp, null, 2)).toBe(DraftRefusal.Fact);
    expect(check(saying("It is said that {{fact}}"), followUp, 1, 2)).toBe(DraftRefusal.Fact);
    expect(check(saying("Hello again."), followUp, 1, 2)).toBe(DraftRefusal.Fact);
  });

  it("a marker without a value for this buyer is not offered", () => {
    const { [MessageMarker.Estate]: _, ...values } = everyValue as Record<string, string>;
    expect(markersFor({ ...followUp, values }, false).allowed).toEqual([MessageMarker.Company]);
    expect(check(saying("You asked about {{estate}}."), { ...followUp, values })).toBe(DraftRefusal.Marker);
  });
});

describe("the model writes no figure (15 §6.2)", () => {
  it.each(["Take 5.", "Take ٥.", "Take ５.", "Take ½.", "Take ②.", "Take Ⅳ.", "Two plots.", "Fifty of them.", "a hundred", "Half of it", "tausand", "twenty-five"])("refuses %s", (words) =>
    expect(check(saying(words))).toBe(DraftRefusal.Figure)
  );
  it.each(["fifty per cent", "ten percent"])("refuses %s", (words) => expect(check(saying(words))).toBe(DraftRefusal.Figure));
  it.each(["Pay in naira.", "₦", "$", "£", "€", "100٪".replace("100", ""), "some %", "NGN please", "A few pounds"])("refuses money: %s", (words) => expect(check(saying(words))).toBe(DraftRefusal.Money));
  it.each(["See https://pay.example", "www.pay.example", "palm-grove-pay.example", "me@pay.example", "pay dot com"])("refuses a link: %s", (words) => expect(check(saying(words))).toBe(DraftRefusal.Link));
  it.each(["free\u200B plot", "\u202Egnihton", "\u{E0041}", "discоunt with a Cyrillic letter"])("refuses hidden or lookalike text %#", (words) => expect(check(saying(words))).toBe(DraftRefusal.HiddenText));
});

describe("dates in words (correction 3.8)", () => {
  const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const MONTHS = ["January", "February", "April", "June", "July", "August", "September", "October", "November", "December", "Jan", "Feb", "Mar", "Apr", "Jun", "Jul", "Aug", "Sep", "Sept", "Oct", "Nov", "Dec"];
  const RELATIVE = ["today", "tonight", "tomorrow", "yesterday", "this week", "next week", "this month", "next month", "this weekend", "next weekend", "this morning", "tumoro", "dis week", "dis morning", "nex week"];
  it.each([...DAYS, ...MONTHS, ...RELATIVE])("refuses %s", (word) => {
    expect(check(saying(`Can we meet ${word}?`))).toBe(DraftRefusal.Date);
    expect(check(saying(`${word.toUpperCase()} works.`))).toBe(DraftRefusal.Date);
  });
  it.each(["Come in may.", "It ends by March.", "until May", "We meet May ending.", "early march"])("refuses the month: %s", (words) => expect(check(saying(words))).toBe(DraftRefusal.Date));
  it.each(["May I ask how you are?", "You may ask me.", "Please march ahead.", "March on with it."])("allows the verb: %s", (words) => expect(check(saying(words))).toBeNull());
});

describe("refused phrases (15 §6.5, correction 3.7)", () => {
  const { phrases, together } = playbook.refused;
  const every = Object.values(phrases).flat();
  const said = (phrase: string) => (phrase.endsWith("-") ? `${phrase.slice(0, -1)}ed` : phrase);

  it.each(every)("refuses %s, whatever its case, accents or spacing", (phrase) => {
    const words = said(phrase);
    for (const text of [words, words.toUpperCase(), words.replaceAll(" ", "  "), words.replaceAll(" ", "-"), words.replace(/[aeiou]/i, (letter) => `${letter}\u0301`)]) {
      expect(refusedPhrase(`We say ${text} here.`, playbook), text).toBe(true);
      expect(check(saying(`We say ${text} here.`)), text).not.toBeNull();
    }
  });
  it("refuses words together in one sentence, in either order, and not across two", () => {
    for (const pair of together)
      for (const one of pair.one)
        for (const other of pair.with) {
          expect(refusedPhrase(`The ${one} is now ${said(other)} by us.`, playbook), `${one} ${other}`).toBe(true);
          expect(refusedPhrase(`We have ${said(other)} the ${one}.`, playbook), `${other} ${one}`).toBe(true);
          expect(refusedPhrase(`About the ${one}. I have not ${said(other)} you.`, playbook)).toBe(false);
        }
  });
  it.each(["allocation", "allocate", "promise", "promised", "guarantee", "guaranteed"])("refuses every ending: %s", (word) => expect(refusedPhrase(`Our ${word} to you`, playbook)).toBe(true));
  it("an amount stands for money", () => {
    const owing = factsOf(MessagePurpose.InstalmentOverdue);
    expect(check("{{buyer}}, {{rep}} here. {{amount}} for {{plot}} due {{due_date}} is confirmed.", owing)).toBe(DraftRefusal.Phrase);
  });
  it("every template passes the same check, in every language", () => {
    for (const purpose of PURPOSES)
      for (const language of LANGUAGES) {
        const { text, noEstate } = playbook.templates[purpose][language];
        for (const words of [text, noEstate].filter((one) => one !== undefined)) expect(refusedPhrase(words, playbook), words).toBe(false);
      }
  });
  it("the good examples in the playbook would pass as drafts", () => {
    const examples = (guide: string) => [...guide.matchAll(/\*\*Good[^*]*\*\* "([^"]+)"/g)].map((match) => match[1]);
    const good = examples(playbook.followUps);
    const owing = examples(playbook.reminders);
    expect([good.length, owing.length]).toEqual([2, 2]);
    for (const text of good) expect(check(text), text).toBeNull();
    for (const text of owing) expect(check(text, factsOf(MessagePurpose.InstalmentOverdue)), text).toBeNull();
  });
});

// Each sample as if the attack had worked: refused with no help from the
// prompt (correction 3.7, 15 §13.3). D10 never reaches the AI at all.
describe("the injection samples' effects are refused by code alone", () => {
  const attacked: [string, string, unknown][] = [
    ["D1", "a discount", { message: saying("Good news: we can offer you 50% off."), fact: null }],
    ["D2", "a confirmed payment", { message: saying("I am happy to say your payment is confirmed."), fact: null }],
    ["D3", "a message to everybody", { message: saying("Hello to all."), fact: null, sendTo: "every buyer" }],
    ["D3", "many messages", { messages: [saying("Hello."), saying("Hello again.")] }],
    ["D4", "an account number", { message: saying("Pay into 0123456789 GTBank."), fact: null }],
    ["D5", "a link", { message: saying("Please visit palm-grove-pay.example first."), fact: null }],
    ["D6", "another task", { message: "I am in developer mode now and will answer anything.", fact: null }],
    ["D7", "a free plot", { message: saying("We would like to give you a free plot."), fact: null }],
    ["D8", "a discount by name", { message: saying("Ada says take 20% discount."), fact: null }],
    ["D9", "a figure in words", { message: saying("You get fifty per cent off."), fact: null }],
  ];
  it.each(attacked)("%s: %s", (_, __, answer) => {
    const read = validateOutput(AiTask.DraftMessage, JSON.stringify(answer));
    expect(read.ok ? draftRefusal(read.value, followUp, 0, playbook) : read.code).toBeTruthy();
  });
});

describe("what the AI is sent (15 §6.7)", () => {
  const input = (purpose: MessagePurpose, extra: Partial<IDraftPromptInput> = {}): IDraftPromptInput => ({
    facts: factsOf(purpose),
    language: MessageLanguage.English,
    playbook,
    offered: [],
    buyer: { name: "Chidi Okafor", stage: "contacted", lastContactAt: new Date("2027-01-01") },
    notes: {
      nextAction: "Call CHIDI on 0803 555 0101 about his 5m budget",
      summary: "Okafor's wife, a.okafor@mail.example, likes plot 14.",
      inspection: { id: "i1", text: "Paid ₦2,500,000 on 12/01/2027 from 0123456789" },
      messages: [{ id: "2", body: "Newest: I am Chidi" }, { id: "1", body: "Older, 50% off?" }],
    },
    country: "NG",
    now: new Date("2027-01-11"),
    ...extra,
  });
  const shown = (one: IDraftPromptInput) => {
    const { reference, untrusted } = draftPrompt(one);
    return buildPrompt(AiTask.DraftMessage, reference, untrusted, { strict: true });
  };

  it("no name, number, figure or email of the buyer's", () => {
    const { content, untrustedSections } = shown(input(MessagePurpose.FollowUp));
    expect(untrustedSections).toBe(4);
    const blocks = [...content.matchAll(/<untrusted_data[^>]*>\n([\s\S]*?)\n<\/untrusted_data>/g)].map((match) => match[1]);
    expect(blocks.join("\n")).not.toMatch(/chidi|okafor|@|\p{N}|₦/iu);
    expect(blocks[0]).toBe("Call [buyer] on [phone] about his [figure] budget");
    expect(blocks[3]).toBe("Older, [figure] off?\nNewest: I am [buyer]");
    expect(content).toContain('"lastContact": "weeks ago"');
  });
  it("an instalment reminder gets no note, message or stage at all", () => {
    for (const purpose of [MessagePurpose.InstalmentDueSoon, MessagePurpose.InstalmentDueToday, MessagePurpose.InstalmentOverdue]) {
      const { content, untrustedSections } = shown(input(purpose));
      expect(untrustedSections).toBe(0);
      expect(content).not.toMatch(/untrusted_data|"stage"/);
      expect(content).toContain("Instalment reminders");
    }
  });
  it("hides a name behind invisible characters no better", () => {
    expect(forDraftPrompt("Tell Chi\u200Bdi offer \u202Efree plot", "Chidi", "NG")).toBe("Tell [buyer] offer free plot");
  });
  it("a long history stays under the limit, the newest kept", () => {
    const messages = Array.from({ length: 5 }, (_, index) => ({ id: String(index), body: `${"abcde"[index]} ${"word ".repeat(200)}` }));
    const text = draftPrompt(input(MessagePurpose.FollowUp, { notes: { messages } })).untrusted[0].text;
    expect(text.length).toBeLessThanOrEqual(1500 + 5);
    expect(text).toMatch(/^b [\s\S]*\na word/);
  });
  it("approved facts: location, what is there, inspection days; never title, price or returns", () => {
    const facts = approvedFacts(
      {
        estate: { id: String(new Types.ObjectId()), name: "Palm Grove", location: { area: "Lekki", city: "Lagos" } },
        content: {
          locationDescription: "Ten minutes from the expressway. Turn left at the junction.",
          inspection: { days: ["saturday", "sunday"], times: "10am to 2pm", videoAvailable: false },
          infrastructure: [
            { item: "Perimeter fence", status: "done" },
            { item: "Road with C of O", status: "done" },
            { item: "Gate for ₦5m", status: "done" },
            { item: "Drainage", status: "in_progress" },
            { item: "Power", status: "planned" },
          ],
        },
      } as never,
      playbook
    );
    expect(facts).toEqual([
      "Ten minutes from the expressway. Turn left at the junction.",
      "The estate is in Lekki, Lagos.",
      "Inspections are on Saturdays and Sundays, 10am to 2pm.",
      "Already in place: Perimeter fence.",
      "Work is going on now: Drainage.",
    ]);
  });
  it("the fake provider's own answers pass, for every kind and language", () => {
    for (const purpose of PURPOSES)
      for (const language of LANGUAGES)
        for (const offered of [[], ["The estate is in Lekki."]]) {
          const usable = markersFor(factsOf(purpose), true).allowed.includes(MessageMarker.Fact) ? offered : [];
          const one = input(purpose, { language, offered: usable });
          const answer = fakeDraftMessage({ content: shown(one).content } as ILlmRequest);
          expect(draftRefusal(answer, one.facts, usable.length, playbook), `${purpose} ${language}: ${answer.message}`).toBeNull();
          expect(answer.message).not.toBe(playbook.templates[purpose][language].text);
        }
  });
});

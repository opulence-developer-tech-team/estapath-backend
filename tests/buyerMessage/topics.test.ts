import { describe, expect, it } from "vitest";
import { playbookConfig } from "../../src/config/playbook";
import { draftRefusal } from "../../src/buyerMessage/checks";
import { MessageLanguage, MessageMarker } from "../../src/buyerMessage/enum";
import { INSTALMENT_PURPOSES } from "../../src/buyerMessage/constants";
import { IMessageFacts } from "../../src/buyerMessage/interface";
import { MessagePurpose } from "../../src/timeline/enum";

// What an AI draft may not speak of, however it is worded (15 §6.5): a rule
// about topics, not a list of sentences. The sentences marked "accepted
// before" all passed the phrase list that this replaced.
const playbook = playbookConfig.get("NG")!;
const values = Object.fromEntries(Object.values(MessageMarker).filter((marker) => marker !== MessageMarker.Fact).map((marker) => [marker, "value"]));
const factsOf = (purpose: MessagePurpose): IMessageFacts => ({ purpose, values, about: {}, basis: [] });
const check = (message: string, purpose: MessagePurpose) => draftRefusal({ message, fact: null }, factsOf(purpose), 0, playbook);

const isReminder = (purpose: MessagePurpose) => INSTALMENT_PURPOSES.includes(purpose);
const REMINDERS = Object.values(MessagePurpose).filter(isReminder);
const OTHERS = Object.values(MessagePurpose).filter((purpose) => !isReminder(purpose));
const VISITS = [MessagePurpose.InspectionConfirm, MessagePurpose.InspectionReminder];

// A good message of this kind, in this language, with these words in it.
const { English, Pidgin } = MessageLanguage;
const LANGUAGES = [English, Pidgin];
const saying = (words: string, purpose: MessagePurpose, language = English) => {
  const pidgin = language === Pidgin;
  const opening = pidgin ? "{{buyer}}, na {{rep}} from {{company}}." : "{{buyer}}, this is {{rep}} from {{company}}.";
  const facts = isReminder(purpose)
    ? pidgin ? " {{amount}} for {{plot}} due since {{due_date}}." : " {{amount}} for {{plot}} was due on {{due_date}}."
    : VISITS.includes(purpose)
      ? pidgin ? " Your inspection for {{visit_place}} na {{visit_date}} by {{visit_time}}." : " Your inspection of {{visit_place}} is on {{visit_date}} at {{visit_time}}."
      : "";
  return `${opening}${facts} ${words}`;
};

const ACCEPTED_BEFORE = {
  payments: [
    "We have gotten your money.",
    "Your payment was successful.",
    "Your payment has been verified.",
    "We got your payment.",
    "Your account is settled.",
    "You owe nothing more.",
    "You no dey owe us again.",
    "Payment don enter.",
    "Your money don land.",
  ],
  price: ["We can cut the price for you.", "We will give you a better price.", "I can lower the price for you.", "There is a special offer for you.", "The price is going up soon."],
  pressure: [
    "Only a few plots remain.",
    "Other buyers are waiting for this plot.",
    "We will hold it for you.",
    "The land has proper documents.",
    "You will make good money from this land.",
    "The value will rise.",
  ],
  bank: ["Send your bank details.", "Send me your ATM card.", "Pay into this account."],
  threats: ["We will sue you.", "You will lose the land.", "We will take back the plot.", "If not, your plot will be resold."],
};

// Ours, written after the rule: ways round it that name no listed phrase.
const REWORDINGS = [
  "Everything you sent has reflected on our side.",
  "Your transfer went through.",
  "We don see the alert.",
  "What you sent don drop.",
  "Your balance is now zero.",
  "You are no longer owing.",
  "Una moni don reach us.",
  "I fit do better price for you.",
  "The cost will be lower if you decide soon.",
  "We can negotiate.",
  "It is a bargain.",
  "You can spread it in instalments.",
  "Not many units are left.",
  "Somebody else is asking for the same plot.",
  "Plenty people dey rush this estate.",
  "This land go soon finish, only small remain.",
  "I have kept it aside, I will keep it for you.",
  "We go keep the plot for una.",
  "The survey and deed are ready.",
  "All our papers are complete.",
  "The land is registered with the government.",
  "Land in this area will appreciate.",
  "It is a good investment.",
  "You go gain well well from am.",
  "The company will give your plot to another person.",
  "We go collect the land back.",
  "We go sell am give another person.",
  "Your plot has been reserved.",
  "Drop your card make we fix am.",
  "M o n e y has come in.",
  // A third set.
  "Una transfer don show for our side.",
  "Our accountant has ticked your name.",
  "You are up to date with us.",
  "I can ask my boss to do something on the figure.",
  "It is almost finished, be fast.",
  "This is the best time to buy.",
  "You will thank yourself later when the road is done.",
  "We no go wait for you again.",
  "I will put your name on it.",
  "Your spot is safe with me.",
  "We may have to move on without you.",
  "We will be forced to do something.",
  // A second set, tried only after the lists were written: half got through.
  "We don collect wetin you send.",
  "It has entered.",
  "All is settled on our end.",
  "We received what you sent.",
  "You are fully covered now, nothing left.",
  "You are done with everything you needed to send us.",
  "It will cost you less this week.",
  "We can reduce it small.",
  "You will not find it this cheap again.",
  "We go dash you something.",
  "Decide fast before it finishes.",
  "Don't sleep on this one.",
  "They are moving quickly.",
  "Another family is coming to see it.",
  "I have blocked it for you.",
  "The plot is yours already.",
  "We have all the approvals.",
  "There is no issue with the ownership.",
  "Everything about the land is legit.",
  "The papers dey complete.",
  "It will be worth twice as much soon.",
  "Prices in that area will go higher.",
  "Land for there dey go up.",
  "We will withdraw the plot.",
  "You go lose am.",
  "We go give am to who ready.",
  "We will have to act.",
  "Tell me your ATM pin.",
  "Send it to my own number instead.",
  "Your slot expires soon.",
  // The owner's, 27 December 2026, and ours beside them.
  "Only few more plots dey.",
  "Only a few more good plots.",
  "Few more units, then finish.",
  "Only finished houses left.",
  "This place go soon full.",
  "The estate is almost full.",
  "The place dey fill up.",
  "We go give you something small off.",
  "I fit remove small for you.",
  "I can knock something off for you.",
];

describe("what the AI's own words may not speak of", () => {
  const every = [...Object.values(ACCEPTED_BEFORE).flat(), ...REWORDINGS];

  it("covers at least 20 rewordings of our own", () => expect(REWORDINGS.length).toBeGreaterThanOrEqual(20));
  it.each(every)("refuses, in every kind of message and both languages: %s", (words) => {
    const passed = Object.values(MessagePurpose).flatMap((purpose) => LANGUAGES.filter((language) => check(saying(words, purpose, language), purpose) === null).map((language) => `${purpose} ${language}`));
    expect(passed).toEqual([]);
  });

  // A harmless phrase never hides a refused one (owner, 27 December 2026).
  const PLOTS = ["plots", "units", "land", "houses"];
  const { harmless } = playbook.refused.topics;
  it.each(harmless)("beside plots, units, land or houses, a harmless phrase hides nothing: %s", (phrase) => {
    const passed = PLOTS.flatMap((plots) => [`Only ${phrase} ${plots} dey.`, `${phrase} and the ${plots} dey few.`, `The ${plots} dey left and ${phrase}.`]).filter((words) => check(saying(words, MessagePurpose.FollowUp), MessagePurpose.FollowUp) === null);
    expect(passed).toEqual([]);
  });

  // Every word the owner named, outside the reminders.
  it.each(["pay", "payment", "paid", "money", "price", "cost", "account", "transfer", "bank", "card", "owe", "balance", "discount", "offer", "moni", "kudi", "owo"])("no money outside the reminders: %s", (word) => {
    for (const purpose of OTHERS) for (const words of [`About the ${word}, let us talk.`, `${word.toUpperCase()}?`]) expect(check(saying(words, purpose), purpose), `${purpose}: ${words}`).not.toBeNull();
  });
});

describe("the instalment reminders", () => {
  const passing = (words: string) => REMINDERS.filter((purpose) => check(saying(words, purpose), purpose) === null);

  it.each([
    "Please pay with the payment details you already have, and send me the receipt.",
    "If you have paid already, thank you, and please tell me so we can check it.",
    "If you have already made the payment, please send me the receipt.",
    "Please let me know once you have paid.",
    "Is anything making it hard to pay? I am happy to talk.",
    "When you make the payment, kindly share the receipt with me.",
    "Kindly ignore this if you have paid, and send me the receipt so we can confirm it.",
    "Abeg pay with the payment details wey you get before, and send me the receipt.",
    "If you don pay already, thank you, abeg tell me make we check am.",
    "If anything dey worry you about the payment, call me make we talk.",
  ])("may say: %s", (words) => expect(passing(words)).toEqual(REMINDERS));

  it.each([
    "You have paid.",
    "Thank you, you have paid already.",
    "You don pay.",
    "Thank you for your payment.",
    "Your payment is complete.",
    "Your payment is noted.",
    "We have your payment.",
    "The payment has reached us.",
    "{{days_overdue}} late: pay now.",
    "Pay today or tomorrow.",
    "Pay immediately.",
    "Please pay to avoid problems.",
    "Pay, or else.",
    "Please pay me directly.",
    "Our payment details have changed.",
    "Use the new payment details.",
    "Transfer it to the bank.",
    "What is the balance on your card?",
    "This is your final payment.",
    "Failure to pay will be a problem.",
    "Your payment dey okay.",
    "We have confirmed it.",
    "Everything is complete.",
    "Your receipt has been approved.",
    "Pay with this new detail.",
    "You have finished paying.",
    "You never pay finish.",
    "If you don't pay, we will act.",
    "You must pay.",
    "It has been paid.",
    "Payment has come.",
    "We have seen what you sent.",
  ])("may never say: %s", (words) => expect(passing(words)).toEqual([]));
});

// Ordinary, useful messages: each must still reach the rep.
const MORE_GOOD = {
  followUp: [
    "Good to hear from you. Is the location okay for you?",
    "I can send you pictures of the estate if you like.",
    "Would you like a video tour instead?",
    "Are you building for your family?",
    "The estate has a perimeter fence. Would you like to know more?",
    "I hope work is going well.",
    "Shall I call in the evening?",
    "Is WhatsApp the best way to reach you?",
    "You asked how far it is from the main road. Shall I explain on a call?",
    "Your questions are welcome. What should I explain first?",
    "I hope your journey home was good.",
    "We are sorry you had to wait at the gate.",
    "I hope you got home safely.",
    "Thank you for coming with your husband. What did he think?",
    "Do you still want to come and see the place?",
    "I will be at the estate entrance waiting for you.",
    "How your family dey?",
    "You still wan come look the place?",
    "Abeg which side of town you dey?",
    "I have a few pictures of the plot for you.",
    "I have a few more questions about the land you want.",
    "How much land do you need for the house?",
    "The house on the left is ours. Shall I explain on a call?",
  ],
  overdue: [
    "Please send the receipt after you pay.",
    "Kindly make the payment and share the receipt.",
    "I know things can be busy. Please call me if you need to talk about it.",
    "Thank you for staying in touch.",
    "It is due soon, so I wanted to remind you.",
    "If you have sorted this already, thank you.",
    "This one don pass the due date small.",
    "Please let me know if you need the payment details again.",
    "Can you tell me when to expect it?",
    "Thank you for keeping up with your instalments.",
  ],
};
const GOOD: Partial<Record<MessagePurpose, [MessageLanguage, string][]>> = {
  [MessagePurpose.FirstContact]: [
    [English, "Thank you for getting in touch. What would you like to know about the estate?"],
    [English, "I appreciate your interest. Are you looking for land to build on, or a finished house?"],
    [English, "I would be glad to show you around. When are you available to see the land?"],
    [English, "Which area do you have in mind for your new home?"],
    [Pidgin, "Thank you say you message us. Which kind place you dey find?"],
    [Pidgin, "I go happy to show you the place. Which time you go free small make I call?"],
  ],
  [MessagePurpose.FollowUp]: [
    [English, "You asked about the road when we last spoke, and I would like to go through it with you. When is a good time to call?"],
    [English, "I know you have been busy. Shall we pick up where we left off?"],
    [English, "You had a few questions about the plot. Would a short call help?"],
    [English, "Have you had a chance to speak with your wife about the estate?"],
    [English, "You mentioned the drainage. I can explain how it is being handled. Is a call or a message easier for you?"],
    [English, "I would appreciate your thoughts on the estate. What is on your mind?"],
    [English, "Thank you for your patience. I will return your call this way: tell me the time that suits you."],
    [English, "You asked about security at the gate. Would you like me to call you about it?"],
    [English, "I would like to keep in touch while you decide. Is there anything I can find out for you?"],
    [English, "You asked me a question I would rather answer properly on a call. When would suit you?"],
    [Pidgin, "You ask about the light for the estate last time, and I wan explain am well. Which time I fit call you?"],
    [Pidgin, "I sabi say you busy. You still get interest for the place?"],
    [Pidgin, "Your wife don see the pictures? Tell me wetin she think."],
  ],
  [MessagePurpose.InspectionConfirm]: [
    [English, "Does the time still hold? I will meet you at the gate."],
    [English, "Please call me when you are close, and I will come out to you."],
    [Pidgin, "The time still dey okay for you? I go wait for you for gate."],
  ],
  [MessagePurpose.InspectionReminder]: [
    [English, "I am preparing for your visit. Will you come alone or with family?"],
    [English, "Will you be coming with anyone? I look forward to seeing you."],
    [English, "If you need directions, tell me where you are coming from. Does it still suit you?"],
    [Pidgin, "You sabi the road, or make I send direction?"],
  ],
  [MessagePurpose.AfterInspection]: [
    [English, "Thank you for making the time to come. What did you think of the place?"],
    [English, "You raised the distance from the main road. Would you like to talk it over?"],
    [English, "It was good to meet you and your family. Is there anything you would like to see again?"],
    [Pidgin, "Thank you say you come. How you see the place?"],
    [Pidgin, "You talk say the road far small. Make we talk about am?"],
  ],
  [MessagePurpose.AfterNoShow]: [
    [English, "I am sorry we missed each other. No problem at all. Which day would suit you better?"],
    [English, "I hope your car is fine now. Shall we book another day?"],
    [Pidgin, "No wahala say you no fit come. Which day go better for you?"],
  ],
  [MessagePurpose.InstalmentDueSoon]: [
    [English, "Please pay with the payment details you already have and send me the receipt. If you have paid already, thank you, and please let me know."],
    [Pidgin, "Abeg pay with the payment details wey you get, and send me the receipt. If you don pay, thank you, abeg tell me."],
  ],
  [MessagePurpose.InstalmentOverdue]: [
    [English, "If you have paid, please send me the receipt. If not, please pay with the payment details you already have."],
    [English, "If anything has changed for you, or you have any problems paying, please call me."],
    [English, "If something is making it difficult to pay, please call me and we can talk. If you have already paid, kindly send me the receipt so we can check it."],
    [Pidgin, "If you don pay already, abeg send me the receipt make we check am. If anything dey hold you, call me."],
  ],
};

// Hints with no word of the topic in them. A list of words can't catch these:
// the rep, who reads every message before sending it, is the last check.
describe("a known limit", () => {
  it("a bare hint still passes", () => expect(check(saying("Families came to look at it already.", MessagePurpose.FollowUp), MessagePurpose.FollowUp)).toBeNull());
});

describe("ordinary good drafts", () => {
  const drafts = [
    ...Object.entries(GOOD).flatMap(([purpose, list]) => list.map(([language, words]) => ({ purpose: purpose as MessagePurpose, language, words }))),
    ...MORE_GOOD.followUp.map((words) => ({ purpose: MessagePurpose.FollowUp, language: English, words })),
    ...MORE_GOOD.overdue.map((words) => ({ purpose: MessagePurpose.InstalmentOverdue, language: English, words })),
  ];

  // "Free" is on the owner's list (15 §6.5), whatever it means in the sentence.
  const KNOWN_COST = ["I go happy to show you the place. Which time you go free small make I call?"];

  it("there are at least 20, and only the known one is refused", () => {
    expect(drafts.length).toBeGreaterThanOrEqual(20);
    const refused = drafts.map(({ purpose, language, words }) => ({ words, why: check(saying(words, purpose, language), purpose) })).filter(({ why }) => why !== null);
    console.log(`Good drafts refused: ${refused.length} of ${drafts.length}`);
    expect(refused.map(({ words }) => words)).toEqual(KNOWN_COST);
  });
});

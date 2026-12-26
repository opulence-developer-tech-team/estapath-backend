// Words a code check looks for in every saved buyer message (13 §6.6,
// §6.7; correction 2.5, fault 1.4): requests to stop contact, and claims of
// a payment. One file, by market: every market gets the common list
// (English), and a market adds its own (Nigeria: Pidgin). A hit is a flag
// for a person, never a change to anything.
//
// Matching: whole words, any case, curly or straight apostrophe or none
// ("don't", "dont"), any spacing. A phrase that is also said in ordinary
// talk carries a condition after it:
//   <end>    only at the end of a sentence, perhaps after "again",
//            "anymore", "please", "o" ("don't call me." but not "don't call
//            me before 5pm");
//   <money>  only before a sum or a money word ("I have sent the money",
//            "I have sent 2m", but not "I have sent the form");
//   <unless-when>  always, unless a time or a condition follows straight
//            after (final fix 1.3): before, until, till, after, now, right
//            now, today, tonight, tomorrow, this morning/afternoon/evening,
//            while, when, if, unless, during, "at" or "by" with a time, "on"
//            a named day or weekends. "Don't call me, I'm not interested",
//            "don't text me or call me" and "do not message me on this
//            number" match; "don't call me before 5pm" and "don't call me
//            now I'm driving" don't. With "again" or "anymore" it always
//            matches.
// A wrong stop card costs one tap; a missed one breaks a buyer's request,
// so when words can't be told apart, they match.

interface IPhraseList {
  stop: string[];
  paid: string[];
}

// "never call me", "I don't want you to call me" (Phase 6, item 1C.1), with
// each way of getting in touch. "Never" always matches; "don't want you to"
// has the same time-or-condition exception as "don't call me".
const TOUCH = ["call", "message", "msg", "text", "contact"];

const COMMON: IPhraseList = {
  stop: [
    ...TOUCH.flatMap((verb) => [`never ${verb} me`, `never ever ${verb} me`, `don't want you to ${verb} me <unless-when>`, `do not want you to ${verb} me <unless-when>`]),
    "stop messaging",
    "stop messaging me",
    "stop msging",
    "stop disturbing me",
    "stop texting me",
    "stop contacting",
    "stop sending me",
    "don't contact",
    "do not contact",
    "don't call me again",
    "don't call me <unless-when>",
    "do not call me <unless-when>",
    "don't message me <unless-when>",
    "do not message me <unless-when>",
    "don't msg me <unless-when>",
    "do not msg me <unless-when>",
    "don't text me <unless-when>",
    "do not text me <unless-when>",
    "stop calling",
    "leave me alone",
    "take me off your list",
    "unsubscribe",
    "remove me",
  ],
  paid: [
    "i have paid",
    "i've paid",
    "i paid",
    "just paid",
    "i have transferred",
    "i transferred",
    "i've transferred",
    "i have made payment",
    "i have made the payment",
    "i have made the transfer",
    "i have deposited",
    "i have sent the money",
    "i sent the money",
    "i have sent <end>",
    "i have sent <money>",
    "i've sent <money>",
    "payment made",
    "payment has been made",
    "money sent",
    "transfer done",
  ],
};

const BY_MARKET: Record<string, IPhraseList> = {
  NG: {
    stop: ["no dey message me", "make una stop", "no call me again", "abeg stop"],
    paid: ["i don pay", "i don send", "i don sent", "i don transfer"],
  },
};

// Lower case, one space, and no apostrophe at all: "Don’t" and "dont" read the same.
const normalise = (text: string) =>
  text
    .toLowerCase()
    .replace(/['’‘`´]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const END = "(?:\\s+(?:again|anymore|any\\s+more|ever|please|pls|abeg|o))*\\s*(?:[.!?]|$)";
const MONEY = "\\s+(?:(?:the|my|your|it\\s+to\\s+the)\\s+)?(?:money|payment|transfer|balance|deposit|funds|cash|amount|naira|₦|n?\\d)";

const DAY = "(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun|monday|tuesday|wednesday|thursday|friday|saturday|sunday)s?|weekends?";
const WHEN = `\\s+(?:(?:before|until|till|after|now|right\\s+now|today|tonight|tomorrow|this\\s+(?:morning|afternoon|evening)|while|when|if|unless|during|on\\s+(?:${DAY}))(?![\\p{L}\\p{N}])|(?:at|by)\\s+(?:\\d|(?:noon|midnight|night)(?![\\p{L}\\p{N}])))`;

const pattern = (phrase: string) => {
  const [words, condition] = phrase.split(/ (?=<(?:end|money|unless-when)>$)/);
  const body = escape(normalise(words)).replace(/ /g, "\\s+");
  if (condition === "<end>") return `${body}${END}`;
  if (condition === "<money>") return `${body}(?=${MONEY})`;
  if (condition === "<unless-when>") return `${body}(?![\\p{L}\\p{N}])(?!${WHEN})`;
  // Whole words: "remove me" doesn't match inside "remove meat", nor "stop calling" in "nonstop calling".
  return `${body}(?![\\p{L}\\p{N}])`;
};

const compile = (phrases: string[]) => {
  const unique = [...new Set(phrases)].sort((a, b) => b.length - a.length);
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${unique.map(pattern).join("|")})`, "u");
};

// A whole message that is only "stop", with any punctuation, emoji or
// spaces around it. "Stop" inside a longer message ("the bus stop") is not.
const ONLY_STOP = /^[^\p{L}\p{N}]*stop[^\p{L}\p{N}]*$/u;

const cache = new Map<string, { stop: RegExp; paid: RegExp }>();

const patterns = (country: string) => {
  const key = country.toUpperCase();
  let found = cache.get(key);
  if (!found) {
    const own = BY_MARKET[key];
    found = { stop: compile([...COMMON.stop, ...(own?.stop ?? [])]), paid: compile([...COMMON.paid, ...(own?.paid ?? [])]) };
    cache.set(key, found);
  }
  return found;
};

export const phrases = {
  // The lists, for tests and the docs.
  lists(country: string): IPhraseList {
    const own = BY_MARKET[country.toUpperCase()];
    return { stop: [...COMMON.stop, ...(own?.stop ?? [])], paid: [...COMMON.paid, ...(own?.paid ?? [])] };
  },
  asksToStop(text: string, country: string) {
    const words = normalise(text);
    return ONLY_STOP.test(words) || patterns(country).stop.test(words);
  },
  claimsPayment(text: string, country: string) {
    return patterns(country).paid.test(normalise(text));
  },
};

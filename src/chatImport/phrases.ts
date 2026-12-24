// Words a code check looks for in every saved buyer message (13 §6.6,
// §6.7; correction 2.5): requests to stop contact, and claims of a payment.
// One file, by market: every market gets the common list (English), and a
// market adds its own (Nigeria: Pidgin). A hit is a flag for a person,
// never a change to anything.

interface IPhraseList {
  stop: string[];
  paid: string[];
}

const COMMON: IPhraseList = {
  stop: [
    "stop messaging",
    "stop messaging me",
    "stop disturbing me",
    "stop texting me",
    "don't contact",
    "do not contact",
    "don't call me again",
    "stop calling",
    "leave me alone",
    "unsubscribe",
    "remove me",
  ],
  paid: ["i have paid", "i've paid", "i paid", "i have transferred", "i transferred", "i've transferred", "i have sent the money", "i sent the money", "payment made", "transfer done"],
};

const BY_MARKET: Record<string, IPhraseList> = {
  NG: {
    stop: ["no dey message me", "make una stop", "no call me again", "abeg stop"],
    paid: ["i don pay", "i don send", "i don sent", "i don transfer"],
  },
};

const normalise = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/\s+/g, " ")
    .trim();

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const compile = (phrases: string[]) => {
  const unique = [...new Set(phrases.map(normalise))].sort((a, b) => b.length - a.length);
  // Whole words: "remove me" doesn't match inside "remove meat", nor "stop calling" in "nonstop calling".
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${unique.map((phrase) => escape(phrase).replace(/ /g, "\\s+")).join("|")})(?![\\p{L}\\p{N}])`, "u");
};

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
    return patterns(country).stop.test(normalise(text));
  },
  claimsPayment(text: string, country: string) {
    return patterns(country).paid.test(normalise(text));
  },
};

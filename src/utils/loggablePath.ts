// An address as a log line may hold it: never the query string, and no long
// random part of the path (an emailed link's token). Ids stay, to trace a
// problem: they are 24 or 36 characters.
const LONG_RANDOM = /\/[A-Za-z0-9_-]{40,}(?=\/|$)/g;

export const loggablePath = (address: string) => address.split("?")[0].replace(LONG_RANDOM, "/[hidden]");

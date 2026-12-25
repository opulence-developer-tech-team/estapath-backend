// A message without a connection string, a host name or an address
// (closing correction 2.5): what our scripts, the server, the worker and
// the connection code print when the database can't be reached. The
// database and collection names stay ("estapath-test.buyers"): they help,
// and they aren't secret.

const URI = /\b[a-z][a-z0-9+.-]*:\/\/\S+/gi;
const IPV6 = /(?<![\w:])\[?[0-9a-f]*::[0-9a-f:.]*\]?(?::\d+)?(?![\w:])/gi;
const IPV4 = /(?<![\w.])\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?![\w.])/g;
// Two dots or more ("cluster0.abcde.mongodb.net"), or a name with a port.
const HOST = /(?<![\w@.-])(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9])?\.){2,}[a-z]{2,}(?::\d+)?(?![\w-])/gi;
const HOST_PORT = /(?<![\w@.-])[a-z_][a-z0-9_-]*(?:\.[a-z0-9_-]+)*:\d{2,5}(?![\w.])/gi;

export const withoutAddresses = (message: string) =>
  String(message).replace(URI, "<uri>").replace(IPV6, "<address>").replace(IPV4, "<address>").replace(HOST, "<host>").replace(HOST_PORT, "<host>");

// Who made a request, as its User-Agent says. The web server names itself
// on every call it makes to the API (doc 10 §8): its server data and the
// public estate page.
export enum CallerAgent {
  WebServer = "estapath-web",
}

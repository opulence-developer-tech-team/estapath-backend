import crypto, { KeyObject } from "crypto";
import jwt, { JwtHeader } from "jsonwebtoken";
import config from "../config";
import { GOOGLE_ACCOUNTS, GOOGLE_ISSUERS, GOOGLE_LIMITS, GOOGLE_PATHS, GOOGLE_SCOPE, GOOGLE_SETTINGS_PATH } from "./constants";
import { GoogleRefusal } from "./enum";
import { GoogleNoAnswerError, GoogleRefusedError } from "./error";
import { IGooglePerson, IGoogleSettings } from "./interface";

interface IKept<T> {
  value: T;
  until: number;
}

type Claims = Record<string, unknown>;

// As long as Google says (Cache-Control: max-age).
const keptUntil = (response: Response) => {
  const seconds = Number(/max-age=(\d+)/.exec(response.headers.get("cache-control") ?? "")?.[1] ?? GOOGLE_LIMITS.cacheSeconds);
  return Date.now() + seconds * 1000;
};

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined);

// Everything we ask Google, and every check of what it answers (19 §D3).
// Nothing here logs or throws a code, a token, an email or an id.
class GoogleClient {
  private settings?: IKept<IGoogleSettings>;
  private keys?: IKept<Map<string, KeyObject>>;
  private keysAskedAgainAt = 0;
  private askingAgain?: Promise<void>;

  public redirectUri() {
    return `${config.app.apiUrl}${GOOGLE_PATHS.return}`;
  }

  public async signInUrl(input: { state: string; nonce: string; codeVerifier: string }): Promise<string> {
    const { authorizationEndpoint } = await this.readSettings(this.deadline());
    const url = new URL(authorizationEndpoint);
    url.search = new URLSearchParams({
      client_id: config.google.clientId,
      redirect_uri: this.redirectUri(),
      response_type: "code",
      scope: GOOGLE_SCOPE,
      state: input.state,
      nonce: input.nonce,
      code_challenge: crypto.createHash("sha256").update(input.codeVerifier).digest("base64url"),
      code_challenge_method: "S256",
      prompt: "select_account",
    }).toString();
    return url.toString();
  }

  // The code for a token, server to server, then every check. All of it
  // within one time limit.
  public async personFor(code: string, started: { nonce: string; codeVerifier: string }): Promise<IGooglePerson> {
    const signal = this.deadline();
    const { tokenEndpoint } = await this.readSettings(signal);
    const { body } = await this.ask("the token", tokenEndpoint, signal, {
      method: "POST",
      body: new URLSearchParams({
        code,
        client_id: config.google.clientId,
        client_secret: config.google.clientSecret,
        redirect_uri: this.redirectUri(),
        grant_type: "authorization_code",
        code_verifier: started.codeVerifier,
      }),
    });
    const token = text(body.id_token);
    if (!token) throw new GoogleNoAnswerError("no token in the answer");
    return this.check(await this.signedClaims(token, signal), started.nonce);
  }

  // For tests: as after a restart.
  public forget() {
    this.settings = undefined;
    this.keys = undefined;
    this.keysAskedAgainAt = 0;
  }

  private check(claims: Claims, nonce: string): IGooglePerson {
    const refuse = (refusal: GoogleRefusal): never => {
      throw new GoogleRefusedError(refusal);
    };
    if (!GOOGLE_ISSUERS.includes(claims.iss as string)) refuse(GoogleRefusal.Issuer);
    if (claims.aud !== config.google.clientId || (claims.azp !== undefined && claims.azp !== config.google.clientId)) refuse(GoogleRefusal.Audience);

    const now = Date.now() / 1000;
    const { exp, iat } = claims;
    if (typeof exp !== "number" || typeof iat !== "number") return refuse(GoogleRefusal.Time);
    const { clockSeconds, tokenAgeSeconds } = GOOGLE_LIMITS;
    if (exp <= now - clockSeconds || iat > now + clockSeconds || iat < now - tokenAgeSeconds - clockSeconds) refuse(GoogleRefusal.Time);

    if (typeof claims.nonce !== "string" || claims.nonce !== nonce) refuse(GoogleRefusal.Nonce);

    const { sub } = claims;
    if (typeof sub !== "string" || !sub || sub.length > GOOGLE_LIMITS.subject) return refuse(GoogleRefusal.Subject);

    // Google's page says true or false; its own example shows the text.
    if (claims.email_verified !== true && claims.email_verified !== "true") refuse(GoogleRefusal.NotConfirmed);
    const email = text(claims.email)?.toLowerCase();
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email)) return refuse(GoogleRefusal.Email);

    const fits = (name: unknown) => {
      const value = text(name);
      return value && value.length <= GOOGLE_LIMITS.name ? value : undefined;
    };
    return { sub, email, firstName: fits(claims.given_name), lastName: fits(claims.family_name) };
  }

  private async signedClaims(token: string, signal: AbortSignal): Promise<Claims> {
    let header: JwtHeader | undefined;
    try {
      header = jwt.decode(token, { complete: true })?.header;
    } catch {
      // Not a token at all: refused below.
    }
    if (header?.alg !== "RS256" || !header.kid) throw new GoogleRefusedError(GoogleRefusal.Signature);
    const key = await this.keyFor(header.kid, signal);
    try {
      // Only the signature here: the rest has its own checks, each named.
      return jwt.verify(token, key, { algorithms: ["RS256"], ignoreExpiration: true, ignoreNotBefore: true }) as Claims;
    } catch {
      throw new GoogleRefusedError(GoogleRefusal.Signature);
    }
  }

  // Google changes its keys. One we don't know makes us ask again, at most
  // once a minute for the whole server (correction 4).
  private async keyFor(kid: string, signal: AbortSignal): Promise<KeyObject> {
    if (!this.keys || this.keys.until <= Date.now()) await this.readKeys(signal);
    const known = this.keys!.value.get(kid);
    if (known) return known;
    if (Date.now() - this.keysAskedAgainAt >= GOOGLE_LIMITS.newKeysEveryMs) {
      this.keysAskedAgainAt = Date.now();
      this.askingAgain = this.readKeys(this.deadline()).finally(() => (this.askingAgain = undefined));
    }
    // Somebody else who came back in the same moment waits for the same answer.
    await this.askingAgain;
    const now = this.keys!.value.get(kid);
    if (!now) throw new GoogleRefusedError(GoogleRefusal.UnknownKey);
    return now;
  }

  private async readKeys(signal: AbortSignal) {
    const { keysAddress } = await this.readSettings(signal);
    const { body, until } = await this.ask("its keys", keysAddress, signal);
    const keys = new Map<string, KeyObject>();
    for (const jwk of Array.isArray(body.keys) ? (body.keys as Claims[]) : []) {
      if (jwk.kty !== "RSA" || typeof jwk.kid !== "string") continue;
      try {
        keys.set(jwk.kid, crypto.createPublicKey({ key: jwk as crypto.JsonWebKey, format: "jwk" }));
      } catch {
        // A key we can't read is one we don't know.
      }
    }
    if (!keys.size) throw new GoogleNoAnswerError("no keys in the answer");
    this.keys = { value: keys, until };
  }

  private async readSettings(signal: AbortSignal): Promise<IGoogleSettings> {
    if (this.settings && this.settings.until > Date.now()) return this.settings.value;
    const { body, until } = await this.ask("its settings", `${config.google.testServiceUrl || GOOGLE_ACCOUNTS}${GOOGLE_SETTINGS_PATH}`, signal);
    const address = (name: string) => {
      const value = text(body[name]);
      // Google's own are https; only the test service is not.
      if (!value || !(value.startsWith("https://") || config.google.testServiceUrl)) throw new GoogleNoAnswerError(`no ${name} in its settings`);
      return value;
    };
    const value = { authorizationEndpoint: address("authorization_endpoint"), tokenEndpoint: address("token_endpoint"), keysAddress: address("jwks_uri") };
    this.settings = { value, until };
    return value;
  }

  private async ask(what: string, url: string, signal: AbortSignal, init: RequestInit = {}): Promise<{ body: Claims; until: number }> {
    try {
      const response = await fetch(url, { ...init, signal, redirect: "error" });
      if (!response.ok) throw new GoogleNoAnswerError(`${what}, status ${response.status}`);
      const body: unknown = await response.json();
      if (!body || typeof body !== "object") throw new GoogleNoAnswerError(`${what}, not readable`);
      return { body: body as Claims, until: keptUntil(response) };
    } catch (error) {
      if (error instanceof GoogleNoAnswerError) throw error;
      // Never the cause's own words: they could hold an address or a body.
      throw new GoogleNoAnswerError(signal.aborted ? `${what}, too slow` : `${what}, unreachable or not readable`);
    }
  }

  private deadline() {
    return AbortSignal.timeout(config.google.timeoutMs);
  }
}

export const googleClient = new GoogleClient();

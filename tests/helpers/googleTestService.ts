import crypto, { KeyObject } from "crypto";
import http from "http";
import { AddressInfo } from "net";
import jwt from "jsonwebtoken";

// THE TEST GOOGLE SERVICE. It plays Google's part in tests (doc 19 §D7): its
// own keys, settings document, "choose an account" page and signed tokens,
// and every wrong answer we must refuse. It is never Google, and it lives
// outside src/, so it can't reach a server image.

export const TEST_CLIENT = { id: "test-client.apps.example", secret: "test-only-google-secret" };

export enum GoogleFault {
  BadSignature = "bad_signature",
  UnknownKey = "unknown_key",
  NotSigned = "not_signed",
  SharedSecret = "shared_secret",
  NoToken = "no_token",
  NotReadable = "not_readable",
  Down = "down",
  Slow = "slow",
  Hangs = "hangs",
}

export interface ITestPerson {
  email: string;
  // Google's own id for this account; made from the email when left out.
  sub?: string;
  firstName?: string;
  lastName?: string;
  // Put over the usual claims; undefined takes one away.
  claims?: Record<string, unknown>;
  fault?: GoogleFault;
}

interface IApproved {
  person: ITestPerson;
  nonce: string;
  challenge: string;
  redirectUri: string;
}

interface ITestKey {
  kid: string;
  privateKey: KeyObject;
  publicKey: KeyObject;
}

const makeKey = (): ITestKey => ({ kid: crypto.randomUUID(), ...crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }) });
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const escape = (value: string) => value.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);

export class GoogleTestService {
  private server?: http.Server;
  private key = makeKey();
  private readonly codes = new Map<string, IApproved>();
  // How often each address was asked, so a test can count.
  public readonly asked: Record<string, number> = {};
  public fault?: GoogleFault;
  public url = "";

  // `publicUrl`: where a browser finds it, when that isn't where the API does.
  constructor(private readonly publicUrl?: string) {}

  public async start(port = 0, host = "127.0.0.1") {
    this.server = http.createServer((req, res) => void this.answer(req, res).catch(() => res.destroy()));
    await new Promise<void>((resolve) => this.server!.listen(port, host, resolve));
    this.url = `http://localhost:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  public async stop() {
    this.server?.closeAllConnections();
    await new Promise((resolve) => this.server?.close(resolve));
  }

  // Google changes its keys: the old one is gone from its list.
  public changeKeys() {
    this.key = makeKey();
  }

  public subOf(person: ITestPerson) {
    return person.sub ?? BigInt(`0x${crypto.createHash("sha256").update(person.email.toLowerCase()).digest("hex").slice(0, 16)}`).toString();
  }

  // What the browser would be sent back with, after choosing this person.
  public approve(startUrl: string, person: ITestPerson): string {
    const asked = new URL(startUrl).searchParams;
    const code = crypto.randomUUID();
    this.codes.set(code, { person, nonce: asked.get("nonce")!, challenge: asked.get("code_challenge")!, redirectUri: asked.get("redirect_uri")! });
    return this.back(asked, { code });
  }

  public decline(startUrl: string): string {
    return this.back(new URL(startUrl).searchParams, { error: "access_denied" });
  }

  private back(asked: URLSearchParams, answer: Record<string, string>) {
    return `${asked.get("redirect_uri")}?${new URLSearchParams({ state: asked.get("state")!, iss: "https://accounts.google.com", ...answer })}`;
  }

  private token({ person, nonce }: IApproved, fault?: GoogleFault) {
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: "https://accounts.google.com",
      aud: TEST_CLIENT.id,
      azp: TEST_CLIENT.id,
      sub: this.subOf(person),
      email: person.email,
      email_verified: true,
      given_name: person.firstName,
      family_name: person.lastName,
      name: [person.firstName, person.lastName].filter(Boolean).join(" ") || undefined,
      nonce,
      iat: now,
      exp: now + 3600,
      ...person.claims,
    };
    const payload = JSON.parse(JSON.stringify(claims)) as object;
    if (fault === GoogleFault.NotSigned) return jwt.sign(payload, "", { algorithm: "none", keyid: this.key.kid });
    // The old trick: our public key used as if it were a shared secret.
    if (fault === GoogleFault.SharedSecret) return jwt.sign(payload, "anything-a-stranger-knows", { algorithm: "HS256", keyid: this.key.kid });
    const key = fault === GoogleFault.BadSignature || fault === GoogleFault.UnknownKey ? makeKey() : this.key;
    return jwt.sign(payload, key.privateKey, { algorithm: "RS256", keyid: fault === GoogleFault.UnknownKey ? key.kid : this.key.kid });
  }

  private async answer(req: http.IncomingMessage, res: http.ServerResponse) {
    const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
    this.asked[url.pathname] = (this.asked[url.pathname] ?? 0) + 1;
    const json = (status: number, body: unknown) => res.writeHead(status, { "content-type": "application/json", "cache-control": "public, max-age=3600" }).end(JSON.stringify(body));

    const faulty = async (fault?: GoogleFault) => {
      if (fault === GoogleFault.Down) return json(503, { error: "down" });
      if (fault === GoogleFault.NotReadable) return res.writeHead(200).end("<html>busy</html>");
      if (fault === GoogleFault.Hangs) return true;
      if (fault === GoogleFault.Slow) await wait(1_500);
      return false;
    };
    if (await faulty(this.fault)) return;

    if (url.pathname === "/.well-known/openid-configuration") {
      const here = `http://${req.headers.host}`;
      return json(200, { issuer: "https://accounts.google.com", authorization_endpoint: `${this.publicUrl ?? here}/choose`, token_endpoint: `${here}/token`, jwks_uri: `${here}/keys` });
    }
    if (url.pathname === "/keys") return json(200, { keys: [{ ...this.key.publicKey.export({ format: "jwk" }), kid: this.key.kid, use: "sig", alg: "RS256" }] });

    if (url.pathname === "/token" && req.method === "POST") {
      let sent = "";
      for await (const part of req) sent += part;
      const form = new URLSearchParams(sent);
      const approved = this.codes.get(form.get("code") ?? "");
      this.codes.delete(form.get("code") ?? "");
      const challenge = crypto.createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
      const right = approved && challenge === approved.challenge && form.get("redirect_uri") === approved.redirectUri && form.get("client_id") === TEST_CLIENT.id && form.get("client_secret") === TEST_CLIENT.secret && form.get("grant_type") === "authorization_code";
      if (!right) return json(400, { error: "invalid_grant" });
      const { fault } = approved.person;
      if (await faulty(fault)) return;
      return json(200, { access_token: "test-only-never-kept", token_type: "Bearer", expires_in: 3599, scope: "openid email profile", ...(fault !== GoogleFault.NoToken && { id_token: this.token(approved, fault) }) });
    }

    if (url.pathname === "/choose") return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(this.choosePage(url));
    if (url.pathname === "/chosen") {
      const field = (name: string) => url.searchParams.get(name) || undefined;
      const start = field("start") ?? "";
      const person: ITestPerson = {
        email: field("email") ?? "",
        firstName: field("firstName"),
        lastName: field("lastName"),
        ...(field("unconfirmed") && { claims: { email_verified: false } }),
      };
      const to = field("no") ? this.decline(start) : this.approve(start, person);
      return res.writeHead(302, { location: to }).end();
    }
    res.writeHead(404).end();
  }

  private choosePage(url: URL) {
    const start = `${this.publicUrl ?? url.origin}${url.pathname}${url.search}`;
    return `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Test Google service</title>
<h1>Test Google service</h1><p>This is not Google. It stands in for Google in our tests.</p>
<form action="/chosen"><input type="hidden" name="start" value="${escape(start)}">
<p><label>Email <input name="email" type="email"></label></p><p><label>First name <input name="firstName"></label></p><p><label>Last name <input name="lastName"></label></p>
<p><label><input type="checkbox" name="unconfirmed" value="1"> This email isn't confirmed</label></p>
<button>Continue</button> <button name="no" value="1" formnovalidate>No, go back</button></form></html>`;
  }
}

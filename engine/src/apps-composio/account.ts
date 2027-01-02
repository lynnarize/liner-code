/*
  The person's own Composio account (contracts/src/apps.ts), one for the whole app: signed in through their browser, or by a key they
  pasted. What opens it is kept as a Telegram token is (telegram/token.ts): in Vault's sealed piece on the person's computer, and on a
  server, which has no Vault, in a file only the person's account reads (<home>/composio-keys.json, 0600). It leaves here for one
  place, a header of a call to Composio (client.ts), and Vault's hiding knows every part of it, so it reads as its name in a chat, a log
  or an error should it ever come near one.

  The sign-in is OAuth from what Composio itself says of it, read when the person presses: where its sign-in is, then a registration of
  this app, a page in their browser, and back to an address of the engine's own on this computer with a code that is good once. That
  address (server.ts /apps/signed-in) is opened by a browser and so asks for no token of the app's: it answers only while a sign-in
  waits here, only for the exact word that sign-in was given (`state`), once, for ten minutes, and says one plain page.

  An access token is renewed a little before it ends, and once when Composio no longer takes it; ten calls at once wait for the one
  renewal. The new one is saved before it is used again, as the old one is good for nothing by then.

  So a sign-in is one computer's: two that renewed the same one would each take it from the other. A key is only ever sent as it is, with
  nothing to renew, so it opens the account from two computers at once, and may go along with a bot to a server that has none (given).
*/
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { plainError, writePrivate } from "../telegram/private-file.ts";
import { asRecord, asText } from "../telegram/tg-api.ts";
import type { Opens } from "./client.ts";
import { languageOf, type Language } from "../../../contracts/src/index.ts";
import { say } from "../say.ts";

/** On every list that keeps agents out of key files (providers/acp.ts, providers/codex-keys.ts). */
export const COMPOSIO_KEYS_FILE = "composio-keys.json";
/** Where the engine's own door takes the browser back (server.ts). */
export const BACK_PATH = "/apps/signed-in";
export const COMPOSIO_URL = "https://connect.composio.dev/mcp";

/**
  Composio's address. Another is taken only from the environment, and only on this computer (a stand-in for tests), so no setting can
  send a key elsewhere. One that is set and isn't on this computer is no address at all.
*/
export function composioUrl(env: NodeJS.ProcessEnv): string | undefined {
  const other = env.LINER_COMPOSIO_URL;
  if (!other) return COMPOSIO_URL;
  const u = URL.parse(other);
  return u && u.protocol === "http:" && u.hostname === "127.0.0.1" && !u.username && !u.password && !u.search && !u.hash ? u.href : undefined;
}
/** Whether an address is Composio's own: https at composio.dev or a name under it, or the stand-in's own. */
export function composios(url: string, base: string): boolean {
  const u = URL.parse(url);
  if (!u || u.username || u.password) return false;
  if (base !== COMPOSIO_URL) return u.origin === new URL(base).origin;
  return u.protocol === "https:" && !u.port && (u.hostname === "composio.dev" || u.hostname.endsWith(".composio.dev"));
}

/** What is kept, sealed. `who`: the account's address, where Composio said it; `id`: its own name for the account, which tells one from another. */
export type Kept = { how: "key"; key: string; /** The person's Mac gave it to this server with a bot that uses their apps: it goes again with the last of those. */ given?: true } | { how: "signin"; client: string; access: string; refresh?: string; until: number; token: string; who?: string; id?: string };
/** Every secret part of it, for the hiding. */
export const secretsIn = (k: Kept | undefined): string[] => (!k ? [] : k.how === "key" ? [k.key] : [k.access, ...(k.refresh ? [k.refresh] : [])]);
const keptAs = (x: unknown): Kept | undefined => {
  const r = asRecord(x);
  if (r?.how === "key" && keyOk(r.key)) return { how: "key", key: r.key, ...(r.given === true ? { given: true as const } : {}) };
  if (r?.how !== "signin" || typeof r.client !== "string" || typeof r.access !== "string" || typeof r.token !== "string") return undefined;
  return { how: "signin", client: r.client, access: r.access, ...(typeof r.refresh === "string" ? { refresh: r.refresh } : {}), until: Number(r.until) || 0, token: r.token, ...(typeof r.who === "string" ? { who: r.who } : {}), ...(typeof r.id === "string" ? { id: r.id } : {}) };
};

/** How a pasted key may look: one run of plain characters, as a header can carry. Whether it is one, Composio says. */
export const keyOk = (s: unknown): s is string => typeof s === "string" && /^[\x21-\x7e]{12,1000}$/.test(s);
/** A token as Composio gives it: the same, and longer. */
const tokenOk = (s: unknown): s is string => typeof s === "string" && /^[\x21-\x7e]{8,16000}$/.test(s);

/** What is needed of Vault: a place for it, and hiding one that is kept elsewhere. */
export type AppsVault = {
  /** Why it can't keep one here now, in words. */
  noApps(): string | undefined;
  /** Its key kept, before the first thing it ever holds. Fails with why. */
  ready?(): Promise<void>;
  appsKept(): unknown;
  /** Keeps it (undefined: forgets it). `mayBeSaid`: the person had it in hand, so a chat of before may hold it. */
  keepApps(kept: unknown, secrets: string[], mayBeSaid: boolean): void;
  /** Hides what Vault doesn't keep itself. */
  hideApps(secrets: string[]): void;
};

/** Something of the sign-in went wrong, in a sentence for the person. `out`: Composio takes this sign-in no more. */
export class SignError extends Error {
  readonly out: boolean;
  constructor(words: string, out = false) {
    super(words);
    this.out = out;
  }
}
const AWAY = "Composio can't be reached now. Look at your internet connection, then try again.";
const ODD = "Composio answered in a way Liner Code can't read, so nothing was signed in.";
export const SIGN_AGAIN = "Composio takes this sign-in no more. Sign in again in the bot's settings, under Apps and tools.";

/** How long a sign-in waits for the person's browser. */
export const SIGN_IN_MS = 10 * 60_000;
/** An access token is renewed this long before it ends. */
const EARLY_MS = 60_000;
/** How long the engine stays for a renewal as it goes down: a little less than the engine itself does (main.ts quit). */
const STOP_MS = 3500;
/** How long one step of the sign-in may take, and the most that is read of its answer. */
const STEP_MS = 30_000;
const STEP_BYTES = 256_000;

type Waiting = { state: string; verifier: string; client: string; redirect: string; token: string; issuer: string; url: string; at: number };
/** A page for the browser, as the engine's door sends it. */
export type Page = { status: number; headers: Record<string, string>; html: string };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (status: number, title: string, body: string, language: Language | undefined): Page => ({
  status,
  headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'", "x-frame-options": "DENY", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" },
  html: `<!doctype html><html lang="${languageOf(language)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(say(title, language))}</title><style>body{font:15px/1.5 -apple-system,system-ui,sans-serif;max-width:460px;margin:18vh auto;padding:0 20px;color:#333338;background:#fafafa}@media(prefers-color-scheme:dark){body{color:#d0d0d4;background:#111113}}h1{font-size:18px;font-weight:600;margin:0 0 8px}p{margin:0;opacity:.75}</style></head><body><h1>${esc(say(title, language))}</h1><p>${esc(say(body, language))}</p></body></html>`,
});
const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
const b64 = (b: Buffer) => b.toString("base64url");
/** The account an id token names, and its address, read and not checked: it came straight from Composio, and only says who on the person's own screen and whether it is the same one as before. */
function whoIn(idToken: unknown): { who?: string; id?: string } {
  try {
    const p = asRecord(JSON.parse(Buffer.from(String(idToken).split(".")[1] ?? "", "base64url").toString("utf8")));
    const who = asText(p?.email, 200).trim();
    const id = asText(p?.sub, 300).trim();
    return { ...(/^[^\s@<>]+@[^\s@<>]+$/.test(who) ? { who } : {}), ...(id ? { id } : {}) };
  } catch {
    return {};
  }
}
/** Whether two sign-ins are of two accounts: by Composio's name for each, else by their addresses. Undefined where it says neither, or the one before was a key. */
const apart = (a: Kept | undefined, b: Kept) => {
  if (a?.how !== "signin" || b.how !== "signin") return undefined;
  if (a.id && b.id) return a.id !== b.id;
  return a.who && b.who ? a.who.toLowerCase() !== b.who.toLowerCase() : undefined;
};

export class Account {
  private home: string;
  private env: NodeJS.ProcessEnv;
  private vault: () => AppsVault | undefined;
  private server: () => boolean;
  /** What the page in the browser is written in (Settings › General). */
  private language: () => Language | undefined;
  /** Told when it is signed in, out, or waits: the app draws it again. */
  private changed: () => void;
  /** Told when another account has taken the place of the one before, before anything is done with the new one. */
  private replaced: () => void;
  /** Whether what a sign-in opens is the account that is here, by what Composio has at its apps (service.ts sameAs); undefined where that can't be told. */
  private sameAs: (as: Opens) => Promise<boolean | undefined>;
  /** What opens the account that is here now (as). */
  private bound?: Opens;
  /** What is kept, once it was read: null before. */
  private had: Kept | undefined | null = null;
  private waiting?: Waiting;
  private timer?: NodeJS.Timeout;
  /** The one renewal going now. */
  private renewing?: Promise<string>;
  /** What was renewed and couldn't be saved yet: saved before anything else is done with it. */
  private unsaved = false;
  /** Composio took this sign-in no more. */
  out = false;
  /** Where the browser comes back to: the engine's own address, set once it listens (main.ts). */
  door = "";
  /** For tests. */
  now = () => Date.now();

  constructor(o: { home: string; env: NodeJS.ProcessEnv; vault: () => AppsVault | undefined; server: () => boolean; changed: () => void; replaced?: () => void; sameAs?: (as: Opens) => Promise<boolean | undefined>; language?: () => Language | undefined }) {
    this.home = o.home;
    this.env = o.env;
    this.vault = o.vault;
    this.server = o.server;
    this.changed = o.changed;
    this.replaced = () => ((this.bound = undefined), o.replaced?.());
    this.sameAs = o.sameAs ?? (async () => undefined);
    this.language = o.language ?? (() => undefined);
  }

  private get file() {
    return join(this.home, COMPOSIO_KEYS_FILE);
  }
  private get base() {
    const url = composioUrl(this.env);
    if (!url) throw new SignError("LINER_COMPOSIO_URL has to be an address on this computer, like http://127.0.0.1:7802/mcp.");
    return url;
  }

  /**
    What is kept, read as it is first asked for: a chat that opens before the bots start (one carried on after a restart) is offered the
    tools already. On a server it is hidden from chats and the log then, before anything is said. Nothing is asked of Composio.
  */
  private get kept(): Kept | undefined {
    if (this.had !== null) return this.had;
    this.had = undefined;
    try {
      this.had = keptAs(this.server() ? (existsSync(this.file) ? JSON.parse(readFileSync(this.file, "utf8")) : undefined) : this.vault()?.appsKept());
    } catch {
      // a file that doesn't read holds no account: the person signs in again
    }
    if (this.server()) this.vault()?.hideApps(secretsIn(this.had));
    return this.had;
  }
  private set kept(k: Kept | undefined) {
    this.had = k;
  }
  /**
    As the engine goes down. Ends once a renewal on its way is kept, or a few seconds later: Composio has taken the old one back by then,
    so an engine that left without the new one would have signed the person out.
  */
  async stop(): Promise<void> {
    this.letGo();
    if (!this.renewing) return;
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([this.renewing.catch(() => {}), new Promise((ok) => (timer = setTimeout(ok, STOP_MS)))]);
    clearTimeout(timer);
  }

  get on() {
    return this.kept !== undefined && !this.out;
  }
  /** Whether there is one at all, taken or not. */
  get there() {
    return this.kept !== undefined;
  }
  get how(): "signin" | "key" | undefined {
    return this.kept?.how;
  }
  get who(): string | undefined {
    return this.kept?.how === "signin" ? this.kept.who : undefined;
  }
  get waits() {
    return this.waiting !== undefined && this.now() - this.waiting.at < SIGN_IN_MS;
  }
  /** Whether this computer signs in with a browser: a server's isn't the person's. */
  get browser() {
    return !this.server();
  }

  private save(kept: Kept | undefined, mayBeSaid = false) {
    if (this.server()) {
      if (kept) writePrivate(this.file, `${JSON.stringify(kept)}\n`, { sync: true });
      else rmSync(this.file, { force: true });
      this.vault()?.hideApps(secretsIn(kept));
    } else {
      const v = this.vault();
      if (!v && kept) throw new SignError("There is no Vault here to keep the sign-in in, so apps can't be connected.");
      v?.keepApps(kept, secretsIn(kept), mayBeSaid);
    }
    this.kept = kept;
    this.unsaved = false;
  }
  /** Fails with why nothing can be kept here, before the person is sent anywhere: a sign-in that came back and couldn't be kept is lost. */
  private async mayKeep() {
    if (this.server()) return;
    const v = this.vault();
    const why = v ? v.noApps() : "There is no Vault here to keep the sign-in in, so apps can't be connected.";
    if (why) throw new SignError(why);
    await v!.ready?.().catch((e: unknown) => {
      throw new SignError(e instanceof Error ? e.message : String(e));
    });
  }

  /* What a call to Composio carries. */

  /**
    What a call goes by: the account that is here as it begins. Another's key or sign-in that goes in while it waits (for the line, for
    a renewal, for a second try) stops it there, or a card pressed for the first account would go out from the second one's mailbox.
  */
  get as(): Opens {
    if (this.bound) return this.bound;
    const mine = () => {
      if (this.bound !== me) throw new SignError("The Composio account was changed meanwhile, so nothing was done.");
    };
    const me: Opens = {
      header: async () => {
        mine();
        const h = await this.header();
        return mine(), h;
      },
      refused: async (sent) => {
        mine();
        const newer = await this.refused(sent);
        return mine(), newer;
      },
      ended: () => void (this.bound === me && this.ended()),
    };
    return (this.bound = me);
  }
  /** The one header that opens the account. Renews first where it is about to end. */
  async header(): Promise<Record<string, string>> {
    const k = this.kept;
    if (!k || this.out) throw new SignError(k ? SIGN_AGAIN : "No Composio account is connected.", true);
    if (k.how === "key") return { "x-consumer-api-key": k.key };
    return { authorization: `Bearer ${k.until - this.now() < EARLY_MS && k.refresh ? await this.renew(k.access) : k.access}` };
  }
  /** Composio didn't take what a call carried. True when there is something newer to try once; else the person has to sign in again. */
  async refused(sent: Record<string, string>): Promise<boolean> {
    const k = this.kept;
    if (!k || this.out) return false;
    if (k.how === "key") {
      if (sent["x-consumer-api-key"] === k.key) this.ended();
      return !this.out;
    }
    if (sent.authorization !== `Bearer ${k.access}`) return true;
    if (!k.refresh) return this.ended(), false;
    try {
      await this.renew(k.access);
      return true;
    } catch (e) {
      if (e instanceof SignError && e.out) return false;
      throw e;
    }
  }
  /** Taken no more: the person is asked to sign in again. What was kept stays until they do, so their apps and who may use them stay too. */
  ended() {
    if (this.out) return;
    this.out = true;
    this.changed();
  }

  /** A new access token for the one a call had, once however many ask at the same time. */
  private renew(had: string): Promise<string> {
    const k = this.kept;
    if (k?.how === "signin" && k.access !== had) return Promise.resolve(k.access);
    this.renewing ??= this.renewed().finally(() => (this.renewing = undefined));
    return this.renewing;
  }
  private async renewed(): Promise<string> {
    let k = this.kept;
    if (k?.how !== "signin" || !k.refresh) throw new SignError(SIGN_AGAIN, true);
    // The last one never reached the disk: a crash now would leave one that is good for nothing, so that is put right first.
    if (this.unsaved) this.save(k);
    const got = await this.form(k.token, { grant_type: "refresh_token", refresh_token: k.refresh, client_id: k.client });
    if (this.kept !== k) throw new SignError("The sign-in changed meanwhile.");
    const body = got.body;
    if (got.status === 400 || got.status === 401) {
      this.ended();
      throw new SignError(SIGN_AGAIN, true);
    }
    if (got.status !== 200 || !tokenOk(body?.access_token)) throw new SignError(AWAY);
    k = { ...k, access: body.access_token, ...(tokenOk(body.refresh_token) ? { refresh: body.refresh_token } : {}), until: this.ends(body.expires_in) };
    try {
      this.save(k);
    } catch (e) {
      // It works for as long as this engine runs; the next renewal saves it first.
      this.kept = k;
      this.unsaved = true;
      console.error("[apps] the renewed sign-in couldn't be saved:", plainError(e, "it can't be written"));
    }
    return k.access;
  }
  private ends(seconds: unknown) {
    const n = Number(seconds);
    return this.now() + (Number.isFinite(n) && n > 0 ? Math.min(n, 30 * 24 * 3600) : 3600) * 1000;
  }

  /* The key. */

  /** Takes a key once `works` ends well: Composio took it. It says whether the key is known to open the account that is here now; another string that isn't known to is another account's. */
  async key(raw: unknown, works: (key: string, another: boolean) => Promise<boolean | undefined>) {
    const key = typeof raw === "string" ? raw.trim() : "";
    if (!keyOk(key)) throw new Error("That isn't a Composio key. Copy it whole from your Composio page.");
    await this.mayKeep();
    const was = this.kept;
    const same = await works(key, !(was?.how === "key" && was.key === key));
    // Also where the one before can't be read any more, while its apps are still here (service.ts offered).
    const now = this.kept;
    const other = !(now?.how === "key" && now.key === key) && !(same && this.still(was));
    this.letGo();
    this.save({ how: "key", key }, true);
    this.out = false;
    if (other) this.replaced();
    this.changed();
  }

  /* Going along with a bot (service.ts). */

  /** The key, to go along with a bot; none for a sign-in, or one Composio takes no more. */
  get spare(): string | undefined {
    return this.kept?.how === "key" && !this.out ? this.kept.key : undefined;
  }
  /** What tells that key from another without saying it: a print of it and `salt`. */
  print(salt: string): string | undefined {
    const key = this.spare;
    return key && createHash("sha256").update(`${salt}\n${key}`).digest("hex");
  }
  /** Whether what is here came with a bot from the person's Mac. */
  get given() {
    return this.kept?.how === "key" && this.kept.given === true;
  }
  /** Takes the Mac's key where there is no account yet. Composio isn't asked: it took the key on the Mac, and a server that can't reach it just now is no reason to leave the bot behind. */
  give(key: unknown) {
    if (!keyOk(key)) throw new Error("The Composio key that came along isn't one.");
    if (this.spare === key) return;
    if (this.there) throw new Error("There is another Composio account here already, so its apps can't come along.");
    this.letGo();
    this.save({ how: "key", key, given: true });
    this.out = false;
    this.changed();
  }

  /** Whether the account is still the one that was here as something was compared with it: signed out of, or in to another, meanwhile, nothing is known of what comes now. A sign-in renewed meanwhile is the same one. */
  private still(was: Kept | undefined) {
    const now = this.kept;
    return now === was || (now?.how === "signin" && was?.how === "signin" && now.client === was.client);
  }

  /** Forgets the account here. Never fails for a sign-in that is there: a place that can't be written says so. */
  forget() {
    this.letGo();
    this.out = false;
    this.bound = undefined;
    this.save(undefined);
    this.changed();
  }

  /* Signing in. */

  private letGo() {
    clearTimeout(this.timer);
    this.waiting = undefined;
  }
  /** Stops waiting for the browser. */
  cancel() {
    if (!this.waiting) return;
    this.letGo();
    this.changed();
  }

  /** The address for the person's browser. Asked again while it waits, the same one. */
  async signIn(): Promise<string> {
    if (!this.browser) throw new Error("This computer has no browser of yours to sign in with. Paste a key instead.");
    if (this.waits) return this.waiting!.url;
    if (!this.door) throw new Error("Liner Code isn't ready yet. Try again in a moment.");
    await this.mayKeep();
    this.trouble = undefined;
    const base = this.base;
    const at = new URL(base);
    // What this server says of itself, then what its sign-in says. Every address it names is Composio's own, or nothing is sent there.
    const res = asRecord((await this.look(`${at.origin}/.well-known/oauth-protected-resource`)).body);
    const issuer = asText((Array.isArray(res?.authorization_servers) ? res.authorization_servers : [])[0], 500).replace(/\/+$/, "");
    const resource = asText(res?.resource, 500);
    if (!issuer || !composios(issuer, base) || (resource && URL.parse(resource)?.href !== at.href)) throw new SignError(ODD);
    const is = new URL(issuer);
    const as = asRecord((await this.look(`${is.origin}/.well-known/oauth-authorization-server${is.pathname === "/" ? "" : is.pathname}`)).body);
    const [authorize, token, register] = [as?.authorization_endpoint, as?.token_endpoint, as?.registration_endpoint].map((x) => asText(x, 500));
    if (asText(as?.issuer, 500).replace(/\/+$/, "") !== issuer || ![authorize, token, register].every((u) => u && composios(u, base))) throw new SignError(ODD);
    if (Array.isArray(as?.code_challenge_methods_supported) && !as.code_challenge_methods_supported.includes("S256")) throw new SignError(ODD);
    const redirect = `${this.door}${BACK_PATH}`;
    const made = await this.step(register, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Liner Code", redirect_uris: [redirect], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none", scope: SCOPE }) });
    const client = asText(asRecord(made.body)?.client_id, 2000);
    if ((made.status !== 200 && made.status !== 201) || !client) throw new SignError(made.status >= 500 || made.status === 429 ? AWAY : ODD);
    // Two presses at once: the first one's page is the one that waits.
    if (this.waits) return this.waiting!.url;
    const verifier = b64(randomBytes(48));
    const state = b64(randomBytes(32));
    const url = new URL(authorize);
    for (const [k, v] of Object.entries({ response_type: "code", client_id: client, redirect_uri: redirect, scope: SCOPE, state, code_challenge: b64(createHash("sha256").update(verifier).digest()), code_challenge_method: "S256", resource: at.href })) url.searchParams.set(k, v);
    this.waiting = { state, verifier, client, redirect, token, issuer, url: url.href, at: this.now() };
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.cancel(), SIGN_IN_MS);
    this.timer.unref?.();
    this.changed();
    return url.href;
  }

  /**
    The browser came back (server.ts). Undefined while no sign-in waits, as if there were no such address. A word that isn't the one
    this sign-in was given ends nothing: any page can open this address, and the person's own sign-in goes on.
  */
  async back(q: URLSearchParams): Promise<Page | undefined> {
    const w = this.waiting;
    if (!w || !this.waits) return undefined;
    if (!same(q.get("state") ?? "", w.state)) return page(400, "This page is of another sign-in", "Go back to Liner Code and open the sign-in from there.", this.language());
    // Used once, whatever comes of it.
    this.letGo();
    try {
      const iss = q.get("iss");
      if (iss !== null && iss.replace(/\/+$/, "") !== w.issuer) throw new SignError(ODD);
      const code = q.get("code");
      if (!code) throw new SignError(q.get("error") === "access_denied" ? "You said no to the sign-in at Composio, so nothing was connected." : "Composio didn't finish the sign-in. Try again.");
      const got = await this.form(w.token, { grant_type: "authorization_code", code, redirect_uri: w.redirect, client_id: w.client, code_verifier: w.verifier, resource: new URL(this.base).href });
      const b = got.body;
      if (got.status !== 200 || !tokenOk(b?.access_token)) throw new SignError(got.status >= 500 ? AWAY : "Composio didn't take the sign-in. Try again.");
      const next: Kept = { how: "signin", client: w.client, access: b.access_token, ...(tokenOk(b.refresh_token) ? { refresh: b.refresh_token } : {}), until: this.ends(b.expires_in), token: w.token, ...whoIn(b.id_token) };
      const was = this.kept;
      // Where Composio doesn't say whose it is, what it has at the apps does. Where that says nothing either, a sign-in after a sign-in is the same person's, as they were asked for it; after a key nobody knows.
      const other = apart(was, next) ?? !((await this.sameAs({ header: async () => ({ authorization: `Bearer ${next.access}` }), refused: async () => false, ended: () => {} }).catch(() => undefined)) ?? was?.how === "signin");
      const changed = !this.still(was);
      this.save(next);
      this.out = false;
      if (other || changed) this.replaced();
      this.trouble = undefined;
      return page(200, "You're signed in", "You can close this page and go back to Liner Code.", this.language());
    } catch (e) {
      this.trouble = plainError(e, "The sign-in didn't work. Try again.");
      return page(400, "The sign-in didn't finish", "Go back to Liner Code and try it again from there.", this.language());
    } finally {
      this.changed();
    }
  }
  /** Why the last sign-in didn't work, until the next try. */
  trouble?: string;

  /* The few calls of the sign-in itself. */

  private look = (url: string) => this.step(url, { headers: { accept: "application/json" } });
  private form = (url: string, fields: Record<string, string>) => this.step(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" }, body: new URLSearchParams(fields).toString() });
  /** One of them: never past a redirect, never longer or bigger than such an answer is. Its own errors name addresses, so none is passed on. */
  private async step(url: string, init: RequestInit): Promise<{ status: number; body: Record<string, unknown> | undefined }> {
    if (!composios(url, this.base)) throw new SignError(ODD);
    try {
      const res = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(STEP_MS) });
      const parts: Uint8Array[] = [];
      let size = 0;
      for await (const p of res.body ?? []) {
        if ((size += p.length) > STEP_BYTES) throw new Error("too long");
        parts.push(p);
      }
      let body: Record<string, unknown> | undefined;
      try {
        body = asRecord(JSON.parse(Buffer.concat(parts).toString("utf8")));
      } catch {
        // not an answer of a sign-in's: its status says enough
      }
      return { status: res.status, body };
    } catch {
      throw new SignError(AWAY);
    }
  }
}
const SCOPE = "openid offline_access";

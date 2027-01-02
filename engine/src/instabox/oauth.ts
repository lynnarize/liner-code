/*
  Sign in with Instabox: OAuth for an app with no secret (PKCE S256, a loopback address), as https://instabox.sh/docs says. The person's
  browser goes to Instabox and comes back to an address of this computer's own that is open only while a sign-in waits, on a port of the
  moment, for ten minutes at most, and only for the exact word it was given (`state`) and from Instabox itself (`iss`).

  The app has to be registered at Instabox once by Liner Code's owner, whose id for it goes into CLIENT_ID. Empty, there is no sign-in and
  a pasted key is the way.

  Before that id is filled in, one thing has to be settled with Instabox itself, as its description doesn't say it: the person picks a
  workspace on its page, and a token acts in that one. Liner Code goes by the workspace GET /v1/me names (`org`), for the plan it shows, the
  use it asks for (GET /v1/usage?org=) and the one a computer is made in and billed to (`orgId`). Of a key that is described as right. Of a
  token it isn't said whether `org` is the picked workspace or the person's own: were it their own, the wrong plan would be shown, and
  a computer would be made, and billed, somewhere they didn't pick.

  What comes back is kept as the Composio sign-in is: sealed in Vault, hidden wherever Liner Code shows or saves text. An access token is
  renewed a little before it ends; a refresh token works once, so the new pair is saved before it is used, and however many calls ask at
  the same time wait for the one renewal. Tokens go to Instabox's own address alone.
*/
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type Server } from "node:http";
import { languageOf, type Language } from "../../../contracts/src/index.ts";
import { say } from "../say.ts";
import { asRecord, AWAY, BoxError, instaboxUrl, readUpTo, SIGN_AGAIN, type Opens } from "./client.ts";

/** Liner Code's id at Instabox ("ibapp_…"). Empty until its owner has registered the app there, with the redirect address http://127.0.0.1/instabox/signed-in. */
const CLIENT_ID = "";
export const clientId = (env: NodeJS.ProcessEnv) => {
  const id = env.LINER_INSTABOX_CLIENT_ID || CLIENT_ID;
  return /^[A-Za-z0-9_-]{4,120}$/.test(id) ? id : "";
};
export const BACK_PATH = "/instabox/signed-in";
const SCOPES = "profile machines:read machines:write machines:delete";
const SIGN_IN_MS = 10 * 60_000;
/** An access token is renewed this long before it ends. */
const EARLY_MS = 60_000;
const STEP_MS = 30_000;
const STEP_BYTES = 256_000;

/** What is kept, sealed. `gone`: Instabox took it no more. */
export type Kept = { access: string; refresh: string; until: number };
export type Keeps = {
  /** Why it can't keep one here now, in words. */
  noBoxes(): string | undefined;
  ready?(): Promise<void>;
  boxesKept(): unknown;
  keepBoxes(kept: unknown, secrets: string[]): void;
};
const tokenOk = (s: unknown): s is string => typeof s === "string" && /^[\x21-\x7e]{8,4000}$/.test(s);
const keptAs = (x: unknown): Kept | undefined => {
  const r = asRecord(x);
  return r && tokenOk(r.access) && tokenOk(r.refresh) ? { access: r.access, refresh: r.refresh, until: Number(r.until) || 0 } : undefined;
};
const b64 = (b: Buffer) => b.toString("base64url");
const same = (a: string, b: string) => {
  // By their bytes: as many letters can be more of them, and timingSafeEqual throws at that.
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

const page = (title: string, body: string, language: Language | undefined) =>
  `<!doctype html><html lang="${languageOf(language)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${say(title, language)}</title><style>body{font:15px/1.5 -apple-system,system-ui,sans-serif;max-width:460px;margin:18vh auto;padding:0 20px;color:#333338;background:#fafafa}@media(prefers-color-scheme:dark){body{color:#dcdce0;background:#18181a}}h1{font-size:20px}</style></head><body><h1>${say(title, language)}</h1><p>${say(body, language)}</p></body></html>`;

type Waiting = { url: string; state: string; verifier: string; redirect: string; server: Server; timer: NodeJS.Timeout };

export class SignIn {
  private env: NodeJS.ProcessEnv;
  private keeps: () => Keeps | undefined;
  /** Told once it is over: signed in, or why not (undefined: let go of). */
  private ended: (o: { ok: true } | { error?: string }) => void;
  private now: () => number;
  /** What the page in the browser is written in (Settings › General). */
  private language: () => Language | undefined;
  private waiting?: Waiting;
  private had: Kept | undefined | null = null;
  private renewing?: Promise<string>;
  /** Renewed, and not on the disk yet: saved before anything else is done with it. */
  private unsaved = false;
  out = false;

  constructor(o: { env: NodeJS.ProcessEnv; keeps: () => Keeps | undefined; ended: SignIn["ended"]; now?: () => number; language?: () => Language | undefined }) {
    this.env = o.env;
    this.keeps = o.keeps;
    this.ended = o.ended;
    this.now = o.now ?? Date.now;
    this.language = o.language ?? (() => undefined);
  }

  /** Whether it can be offered at all. */
  get can() {
    return Boolean(clientId(this.env) && instaboxUrl(this.env));
  }
  get kept(): Kept | undefined {
    if (this.had === null) this.had = keptAs(this.keeps()?.boxesKept());
    return this.had;
  }
  private save(k: Kept | undefined) {
    const v = this.keeps();
    if (!v && k) throw new BoxError("other", "There is no Vault here to keep the sign-in in. Paste a key instead.");
    v?.keepBoxes(k, k ? [k.access, k.refresh] : []);
    this.had = k;
    this.unsaved = false;
  }

  /** What a call carries, for the client. */
  readonly opens: Opens = {
    signIn: true,
    header: async () => {
      const k = this.kept;
      if (!k || this.out) throw new BoxError("account", SIGN_AGAIN);
      return { authorization: `Bearer ${k.until - this.now() < EARLY_MS ? await this.renew(k.access) : k.access}` };
    },
    refused: async (sent) => {
      const k = this.kept;
      if (!k || this.out) return false;
      if (sent.authorization !== `Bearer ${k.access}`) return true;
      await this.renew(k.access);
      return true;
    },
  };

  private renew(had: string): Promise<string> {
    const k = this.kept;
    if (k && k.access !== had) return Promise.resolve(k.access);
    this.renewing ??= this.renewed().finally(() => (this.renewing = undefined));
    return this.renewing;
  }
  private async renewed(): Promise<string> {
    const k = this.kept;
    if (!k) throw new BoxError("account", SIGN_AGAIN);
    if (this.unsaved) this.save(k);
    const got = await this.token({ grant_type: "refresh_token", refresh_token: k.refresh });
    if (this.kept !== k) throw new BoxError("account", "The sign-in changed meanwhile.");
    if (got.status === 400 || got.status === 401) {
      this.out = true;
      throw new BoxError("account", SIGN_AGAIN, { status: 401 });
    }
    const next = this.pair(got);
    if (!next) throw new BoxError("busy", AWAY);
    try {
      this.save(next);
    } catch (e) {
      // It works for as long as this engine runs; the next renewal saves it first.
      this.had = next;
      this.unsaved = true;
      console.error("[instabox] the renewed sign-in couldn't be saved:", e instanceof Error ? e.message : e);
    }
    return next.access;
  }
  private pair(got: { status: number; body?: Record<string, unknown> }): Kept | undefined {
    const b = got.body;
    if (got.status !== 200 || !tokenOk(b?.access_token) || !tokenOk(b.refresh_token)) return undefined;
    const s = Number(b.expires_in);
    return { access: b.access_token, refresh: b.refresh_token, until: this.now() + (Number.isFinite(s) && s > 0 ? Math.min(s, 86_400) : 3600) * 1000 };
  }

  /** One call to the token endpoint, which takes a form and answers in its own shape. Only ever Instabox's address. */
  private async token(form: Record<string, string>): Promise<{ status: number; body?: Record<string, unknown> }> {
    const base = instaboxUrl(this.env);
    if (!base) throw new BoxError("other", "LINER_INSTABOX_URL has to be an address on this computer.");
    try {
      const r = await fetch(`${base}/oauth/token`, { method: "POST", headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ ...form, client_id: clientId(this.env) }).toString(), redirect: "manual", signal: AbortSignal.timeout(STEP_MS) });
      const text = await readUpTo(r, STEP_BYTES);
      let body: Record<string, unknown> | undefined;
      try {
        body = asRecord(JSON.parse(text));
      } catch {
        // no answer of its
      }
      return { status: r.status, body };
    } catch {
      throw new BoxError("busy", AWAY, { unclear: true });
    }
  }

  /** The page for the person's browser. Asked again while one waits, the same one. */
  async begin(): Promise<string> {
    const base = instaboxUrl(this.env);
    const id = clientId(this.env);
    if (!base || !id) throw new Error("This Liner Code can't sign in with Instabox. Paste a key instead.");
    if (this.waiting) return this.waiting.url;
    // Before the person is sent anywhere: one that came back and couldn't be kept would be lost.
    const v = this.keeps();
    const why = v ? v.noBoxes() : "There is no Vault here to keep the sign-in in. Paste a key instead.";
    if (why) throw new Error(why);
    await v!.ready?.();
    const state = b64(randomBytes(32));
    const verifier = b64(randomBytes(48));
    const server = createServer((req, res) => {
      const w = this.waiting;
      const url = URL.parse(req.url ?? "/", "http://127.0.0.1");
      const say = (status: number, title: string, body: string) => res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff", connection: "close" }).end(page(title, body, this.language()));
      if (!w || w.server !== server || !url || url.pathname !== BACK_PATH || req.method !== "GET" || !/^127\.0\.0\.1(:\d+)?$/.test(String(req.headers.host ?? ""))) return void say(404, "Not found", "There is nothing here.");
      const q = url.searchParams;
      // Another page's guess ends nothing: only the word this sign-in was given does.
      if (!same(q.get("state") ?? "", w.state)) return void say(400, "This isn't the sign-in Liner Code waits for", "Go back to Liner Code and press Sign in with Instabox again.");
      void this.back(w, q, base).then(
        () => say(200, "You're signed in", "You can close this page and go back to Liner Code."),
        (e: unknown) => {
          say(400, "You aren't signed in", "Go back to Liner Code and try again.");
          this.ended({ error: e instanceof BoxError ? e.message : e instanceof Error ? e.message : "The sign-in didn't work. Try again." });
        },
      );
    });
    const port = await new Promise<number>((ok, no) => {
      server.once("error", no);
      server.listen(0, "127.0.0.1", () => ok((server.address() as { port: number }).port));
    });
    if (this.waiting) {
      server.close();
      return (this.waiting as Waiting).url;
    }
    const redirect = `http://127.0.0.1:${port}${BACK_PATH}`;
    const url = `${base}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: id, redirect_uri: redirect, scope: SCOPES, state, code_challenge: b64(createHash("sha256").update(verifier).digest()), code_challenge_method: "S256" })}`;
    const timer = setTimeout(() => (this.letGo(), this.ended({ error: "The sign-in took too long. Press Sign in with Instabox again." })), SIGN_IN_MS);
    timer.unref?.();
    this.waiting = { url, state, verifier, redirect, server, timer };
    return url;
  }

  private async back(w: Waiting, q: URLSearchParams, base: string) {
    // Good once, whatever comes of it. The page is answered before its server closes.
    this.letGo();
    if (q.get("iss") !== base) throw new Error("That sign-in didn't come from Instabox, so it wasn't used.");
    if (q.get("error")) throw new Error(q.get("error") === "access_denied" ? "You didn't let Liner Code in at Instabox." : "Instabox didn't sign you in. Try again.");
    const code = q.get("code") ?? "";
    if (!/^[\x21-\x7e]{4,2000}$/.test(code)) throw new Error("Instabox didn't sign you in. Try again.");
    const kept = this.pair(await this.token({ grant_type: "authorization_code", code, code_verifier: w.verifier, redirect_uri: w.redirect }));
    if (!kept) throw new Error("Instabox didn't sign you in. Try again.");
    this.save(kept);
    this.out = false;
    this.ended({ ok: true });
  }

  private letGo() {
    const w = this.waiting;
    if (!w) return;
    this.waiting = undefined;
    clearTimeout(w.timer);
    w.server.close();
  }
  cancel() {
    this.letGo();
  }
  /** Forgets the sign-in here, and tells Instabox to end it, which it may not hear. */
  forget() {
    this.letGo();
    const k = this.kept;
    this.out = false;
    if (!k) return;
    this.save(undefined);
    const base = instaboxUrl(this.env);
    if (base) void fetch(`${base}/oauth/revoke`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: k.refresh, client_id: clientId(this.env) }).toString(), redirect: "manual", signal: AbortSignal.timeout(STEP_MS) }).then((r) => r.body?.cancel(), () => {});
  }
}

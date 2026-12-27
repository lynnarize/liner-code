/*
  Logins in Vault, and filling one on the page a session's Browser shows (contracts/src/vault.ts VaultLogin, LoginAsk).

  An agent that meets a sign-in page asks with browser_login. The person sees a card naming the login and the site, and each yes is for
  one fill: nothing here remembers one. Then Liner Code types the login into the page itself. The agent is told that it was filled, never
  the password.

  Where it can go. The page in the Browser is served by this engine's proxy for one local port (proxy.ts), so its origin is that port's.
  The password is held there under a ticket for one fetch, by the page of that port alone, and the window only carries the ticket: it
  never has the password. The page's probe checks, as it fills, that it is still the page the person said yes to, in the Browser's own
  frame and not a frame inside it. A page that moved on gets nothing.

  What stays closed after. While a field of the page holds the password, the page's text, its fields, its console and pictures of it are
  kept from the agent (agent-tools.ts told, kept). Every known password is taken out of whatever Liner Code's tools answer, shows or
  saves, and a picture is refused while the page shows one as text. What can't be closed: a page whose code an agent writes gets what
  is typed into it, as its server does. The card says so.
*/
import { randomBytes } from "node:crypto";
import type { Item, LoginAsk, Thread, VaultLogin, VaultUse } from "../../contracts/src/index.ts";
import { loginOrigin, passwordProblem, siteOf, VAULT_LOGINS_MAX, VAULT_USER_MAX } from "../../contracts/src/index.ts";
import type { VaultHost, VaultStore } from "./vault.ts";
import { Hider, type Known } from "./vault-hide.ts";

/** One as it is kept: the row the app sees, and its password. */
export type KeptLogin = VaultLogin & { password: string };

/** The sign-in form the Browser's page has, as its probe tells it: which page it is (`doc`, made new with each one loaded), and what there is to fill. */
export type FormSeen = { doc: string; path: string; port?: number; part: LoginAsk["part"] | null; why?: string };
/** One session's Browser, as filling needs it (agent-tools.ts). `readOnly`: the session's level as it is now. */
export type LoginPage = {
  form(): Promise<FormSeen>;
  fill(p: { doc: string; path: string; port: number; ticket: string }): Promise<{ user: boolean; password: boolean }>;
  readOnly(): boolean;
  /** The engine's own port: the app's own window, never a site. */
  ownPort?: number;
  /** The call's caller let go of it. */
  gone?: AbortSignal;
};
/** Holds what one fill types, for one fetch by the page of one port (proxy.ts). */
export type LoginHolds = { hold(port: number, what: { user?: string; password?: string }, taken?: () => void): string; drop(ticket: string): void };

/** What logins need of the vault they are kept in. */
export type LoginVault = {
  store: VaultStore;
  host(): VaultHost | undefined;
  /** Why this session gets nothing of Vault's, in words for its agent. */
  never(t: Thread): string | undefined;
  off(): boolean;
  /** A change of the person's, saved whole or taken back. */
  change(work: () => void): void;
  usedSoon(): void;
  hide(s: string): string;
  canHide(value: string): void;
};

type Said = { text: string; isError?: boolean };
const bad = (text: string): Said => ({ text, isError: true });
const USES_KEPT = 6;
const oneLine = (s: unknown, max: number) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "");
const ids = (x: unknown) => [...new Set((Array.isArray(x) ? x : []).filter((i): i is string => typeof i === "string" && i.length > 0 && i.length < 100))].slice(0, 500);
/** How a hidden password reads: in brackets, as a key kept elsewhere does, since there is no variable to say instead. */
const hiddenName = (origin: string) => `[password for ${siteOf(origin)}]`;

export class Logins {
  kept: KeptLogin[] = [];
  /** Where a fill waits for its page: the engine's proxies (main.ts). */
  holds: LoginHolds | undefined;
  private vault: LoginVault;
  /** Passwords replaced or removed while this engine runs: a page or a log may still show one. */
  private past: Known[] = [];
  /** The sites of those that had been filled. */
  private gone = new Set<string>();
  /** Every password, by itself: what a picture of a page must not show. */
  private own = new Hider();
  private asking = new Set<string>();
  /** Sites the person said no to, by thread, until its turn ends. */
  private refused = new Map<string, Set<string>>();
  /** The login picked on a card, from its yes until the fill that follows. */
  private picked = new Map<string, string>();

  constructor(vault: LoginVault) {
    this.vault = vault;
    vault.store.on((e) => {
      if (e.type === "item" && e.item?.kind === "turn" && e.item.status !== "running" && e.threadId) this.refused.delete(e.threadId);
    });
  }

  /** What was read back from the vault's file: only what is whole, field by field. */
  load(had: unknown) {
    this.kept = (Array.isArray(had) ? (had as KeptLogin[]) : []).filter((l) => l && typeof l.id === "string" && typeof l.origin === "string" && typeof l.user === "string" && typeof l.password === "string" && Array.isArray(l.projects) && Array.isArray(l.uses));
  }

  /** Every password, to be hidden wherever Liner Code shows or saves text. */
  known(): Known[] {
    const all = [...this.kept.map((l) => ({ name: hiddenName(l.origin), value: l.password })), ...this.past];
    this.own.set(all);
    return all;
  }
  /** Whether a login was ever filled: until then no page can show one, and nothing has to be looked through. */
  get used() {
    return this.past.length > 0 || this.kept.some((l) => l.uses.length > 0);
  }
  /** Whether a login was ever filled on the site of this port. */
  filledOn(port: number | undefined): boolean {
    return port !== undefined && (this.gone.has(`http://localhost:${port}`) || this.kept.some((l) => l.origin === `http://localhost:${port}` && l.uses.length > 0));
  }
  /** Whether a text shows a password whole, as it is or with white space between its letters. Never a part of one: that would tell its letters. */
  shows(text: string): boolean {
    return this.own.holds(text);
  }

  view(): VaultLogin[] {
    // Field by field, so a field added to what is kept never reaches the app by itself.
    const row = ({ id, origin, user, projects, bots, mine, createdAt, replacedAt, uses }: KeptLogin): VaultLogin => ({ id, origin, user, projects: [...projects], bots: bots === "all" ? "all" : [...bots], mine, createdAt, ...(replacedAt ? { replacedAt } : {}), uses: uses.map((u) => ({ ...u, title: this.vault.store.threads.find((t) => t.id === u.threadId)?.title ?? u.title })) });
    return this.kept.map(row).sort((a, b) => siteOf(a.origin).localeCompare(siteOf(b.origin)) || a.user.localeCompare(b.user));
  }

  /* -------------------------------------------------------------- the person's changes */

  private one(id: unknown): KeptLogin {
    const l = this.kept.find((x) => x.id === id);
    if (!l) throw new Error("That login isn't in Vault any more.");
    return l;
  }
  private user(u: unknown) {
    const user = typeof u === "string" ? u.trim() : "";
    if (!user) throw new Error("Type the user name or email you sign in with.");
    if (user.length > VAULT_USER_MAX || /[\r\n\0]/.test(user)) throw new Error("That user name is too long, or has a line break in it.");
    return user;
  }
  private password(p: unknown) {
    const password = typeof p === "string" ? p : "";
    const problem = passwordProblem(password);
    if (problem) throw new Error(problem);
    this.vault.canHide(password);
    return password;
  }
  private clash(origin: string, user: string, but?: string) {
    if (this.kept.some((l) => l.id !== but && l.origin === origin && l.user === user)) throw new Error(`${user} on ${siteOf(origin)} is in Vault already. Open it to replace its password.`);
  }

  add(p: { site: string; user: string; password: string; projects?: string[]; bots?: string[] | "all"; mine?: boolean }): string {
    const at = loginOrigin(String(p.site ?? ""));
    if ("problem" in at) throw new Error(at.problem);
    const user = this.user(p.user);
    const password = this.password(p.password);
    if (this.kept.length >= VAULT_LOGINS_MAX) throw new Error(`Vault holds ${VAULT_LOGINS_MAX} logins at most. Remove one you no longer use.`);
    this.clash(at.origin, user);
    const id = `log_${randomBytes(6).toString("hex")}`;
    this.vault.change(() => this.kept.push({ id, origin: at.origin, user, password, projects: ids(p.projects).filter((x) => this.vault.store.projects.some((y) => y.id === x)), bots: p.bots === "all" ? "all" : ids(p.bots), mine: p.mine !== false, createdAt: Date.now(), uses: [] }));
    return id;
  }

  /** The site isn't changed: another site is another login, so a yes and a list of who may use it never move to a new address. */
  update(p: { id: string; user?: string; password?: string; projects?: string[]; bots?: string[] | "all"; mine?: boolean }) {
    const was = this.one(p.id);
    const user = p.user === undefined ? undefined : this.user(p.user);
    const password = p.password === undefined ? undefined : this.password(p.password);
    if (user !== undefined) this.clash(was.origin, user, was.id);
    this.vault.change(() => {
      const l = this.one(p.id);
      if (user !== undefined) l.user = user;
      if (password !== undefined && password !== l.password) {
        this.over(l);
        Object.assign(l, { password, replacedAt: Date.now() });
      }
      if (p.projects !== undefined) l.projects = ids(p.projects);
      if (p.bots !== undefined) l.bots = p.bots === "all" ? "all" : ids(p.bots);
      if (p.mine !== undefined) l.mine = p.mine === true;
    });
  }

  remove(p: { id: string }) {
    this.vault.change(() => {
      const l = this.one(p.id);
      this.over(l);
      this.kept = this.kept.filter((x) => x.id !== l.id);
    });
  }

  /** Taken away or replaced: hidden as long as this engine runs. */
  private over(l: KeptLogin) {
    this.past.push({ name: hiddenName(l.origin), value: l.password });
    if (l.uses.length) this.gone.add(l.origin);
  }

  /* -------------------------------------------------------------- asking */

  /** Whether the person lets this session ask for it at all. A yes on the card comes on top, each time. */
  private allowed = (l: KeptLogin, t: Thread) => l.projects.includes(t.projectId) && (t.work ? l.bots === "all" || l.bots.includes(t.work.botId) : l.mine);

  /**
    browser_login, from an agent: the page its Browser shows is looked at, the person asked, and on a yes the same page filled. `user`
    narrows several logins of one site; the person picks on the card all the same.
  */
  async ask(threadId: string, args: Record<string, unknown>, page: LoginPage): Promise<Said> {
    const { store } = this.vault;
    const t = store.threads.find((x) => x.id === threadId);
    const host = this.vault.host();
    if (!t || !host || !this.holds) return bad("Signing in with a saved login isn't available in this session. The person can sign in themselves, in the Browser.");
    const no = this.vault.never(t);
    if (no) return bad(no);
    // The person's Settings say "Sessions you start": one an app outside started isn't theirs, and there is no card for it to put up.
    if (t.startedBy) return bad("An app outside Liner Code started this session, so it can't ask to sign in with the person's logins. They can sign in themselves, in the Browser.");
    if (page.readOnly()) return bad("This session only reads, so it can't ask to sign in.");
    if (this.vault.off()) return bad("The person's Vault can't be used here now. They can sign in themselves, in the Browser.");
    if (host.unwatched(threadId)) return bad("Nobody is here to answer now, and each sign-in needs the person's yes. Say in your report what needed one, and go on with the rest.");
    if (this.asking.has(threadId)) return bad("The person is still answering what you asked for before. Ask for one at a time.");
    this.asking.add(threadId);
    try {
      return await this.asked(t, args, page, host);
    } finally {
      this.asking.delete(threadId);
    }
  }

  private async asked(t: Thread, args: Record<string, unknown>, page: LoginPage, host: VaultHost): Promise<Said> {
    const seen = await page.form();
    if (seen.port === undefined) return bad("This page is a file of the folder, not a site, so no login belongs to it. A login is filled only on the site it is saved for: open the page from its server.");
    if (seen.port === page.ownPort) return bad("That is Liner Code's own page. Nothing is filled there.");
    if (!seen.part) return bad(`${seen.why || "There is no sign-in form on this page"}, so nothing was asked. Open the sign-in page in the Browser first. A form in a frame inside the page, a code, a captcha or a passkey is for the person to do.`);
    const origin = `http://localhost:${seen.port}`;
    const site = siteOf(origin);
    if (this.refused.get(t.id)?.has(origin)) return bad(`The person said no to signing in to ${site} this turn. Don't ask again: go on without it, or say what is left undone.`);
    const here = this.kept.filter((l) => l.origin === origin);
    const mine = here.filter((l) => this.allowed(l, t));
    if (here.length && !mine.length) return bad(`The person's login for ${site} isn't one ${t.work ? "you were given" : "this project's sessions may use"}. Tell them, so they can allow it in Settings › Vault, and go on without it.`);
    const wanted = oneLine(args.user, VAULT_USER_MAX).toLowerCase();
    const reason = oneLine(args.why, 200);
    const login: LoginAsk = {
      origin,
      logins: [...mine].sort((a, b) => Number(b.user.toLowerCase() === wanted) - Number(a.user.toLowerCase() === wanted)).map((l) => ({ id: l.id, user: l.user })),
      part: seen.part,
      project: this.vault.store.projects.find((p) => p.id === t.projectId)?.name ?? "this project",
      ...(t.work ? { botId: t.work.botId } : {}),
      ...(reason ? { reason: this.vault.hide(reason) } : {}),
    };
    const turn = host.runningTurn(t.id);
    const { id, answer } = host.askLiner(t.id, { tool: "browser_login", title: `Wants to sign in to ${site}`, risk: "medium", fields: [], login });
    const { allow, reason: said } = await answer;
    const chosen = this.picked.get(id);
    this.picked.delete(id);
    if (!allow) {
      this.refused.set(t.id, (this.refused.get(t.id) ?? new Set<string>()).add(origin));
      return bad(`The person said no to signing in to ${site}${said ? `: ${this.vault.hide(said)}` : "."} Nothing was filled. Go on without it, or say what is left undone.`);
    }
    // Everything the yes was for is looked at again: the login, who may use it, the session's level, the turn, and last the page itself.
    const l = this.kept.find((x) => x.id === chosen);
    const now = this.vault.store.threads.find((x) => x.id === t.id);
    if (!l || l.origin !== origin || !now || !this.allowed(l, now) || page.readOnly() || page.gone?.aborted || host.runningTurn(t.id) !== turn) return bad("Something changed before the login was filled (the login, who may use it, or the session), so nothing was.");
    // Used from the moment the page has it: what the page says after is its own word.
    let taken = false;
    const ticket = this.holds!.hold(seen.port, { ...(seen.part !== "password" ? { user: l.user } : {}), ...(seen.part !== "user" ? { password: l.password } : {}) }, () => ((taken = true), this.noteUse(l, now)));
    let did: { user: boolean; password: boolean };
    try {
      const typed = (await page.fill({ doc: seen.doc, path: seen.path, port: seen.port, ticket })) as typeof did | null | undefined;
      // The page went, for another or loaded again, before it said what it typed (ui/src/app/browser-page.ts): that is no word that it did.
      if (!typed) throw new Error("The page loaded again before it said that it was typed.");
      did = typed;
    } catch (e) {
      if (taken) return { text: `The login of ${l.user} went to the page on ${site}, but the page didn't say it was typed, so it may have been filled. Look with browser_read before you do anything else, and don't ask for it again: ask the person to look at the Browser if the form is still there. You aren't told the password.` };
      return bad(`The login wasn't filled: ${this.vault.hide(e instanceof Error ? e.message : String(e))}`);
    } finally {
      this.holds!.drop(ticket);
    }
    const what = did.user && did.password ? "user name and password" : did.password ? "password" : "user name";
    return {
      text: [
        `Liner Code filled the ${what} of ${l.user} into the form on ${site}. You aren't told the password.`,
        "It pressed nothing: press the form's own button with browser_click, by its number or its name in browser_read's list.",
        did.password ? "Until the page has moved on from the form, its text and pictures are kept from you; browser_read lists what can be pressed. On this page only what that list names is taken as a target." : "If the password is asked for on the next step, call browser_login again there.",
        "A code, a captcha or a passkey is for the person: ask them to do it in the Browser.",
      ].join(" "),
    };
  }

  /**
    The person's answer on the card: "once" fills the login they picked, "save" keeps the one they typed and fills it, "no" refuses. Only
    this gives a yes (runtime.ts answer refuses a plain Allow), and it is for this card's page alone.
  */
  answer(p: { threadId: string; itemId: string; how: "save" | "once" | "no"; login?: string; user?: string; password?: string }, item: Item): null {
    if (item.kind !== "approval" || !item.login || item.state !== "asking") throw new Error("That ask is over.");
    const host = this.vault.host()!;
    if (p.how === "no") return host.answerSecret(p.threadId, p.itemId, false), null;
    const { login: asked } = item;
    const t = this.vault.store.threads.find((x) => x.id === p.threadId);
    if (!t) throw new Error("That session is gone.");
    let id = p.login;
    if (p.how === "save") {
      if (asked.logins.length) throw new Error("Pick the login to fill.");
      id = this.add({ site: asked.origin, user: p.user ?? "", password: p.password ?? "", projects: [t.projectId], bots: t.work ? [t.work.botId] : [], mine: !t.work });
    } else if (p.how !== "once" || !asked.logins.some((l) => l.id === id)) throw new Error("Pick the login to fill.");
    const l = this.one(id);
    this.picked.set(p.itemId, l.id);
    this.vault.store.putItem?.(p.threadId, { ...item, login: { ...asked, as: l.user } });
    try {
      host.answerSecret(p.threadId, p.itemId, true, "once");
    } catch (e) {
      this.picked.delete(p.itemId);
      throw e;
    }
    return null;
  }

  private noteUse(l: KeptLogin, t: Thread) {
    const use: VaultUse = { at: Date.now(), threadId: t.id, title: this.vault.hide(t.title), ...(t.work ? { botId: t.work.botId } : {}), once: true };
    l.uses = [use, ...l.uses.filter((u) => u.threadId !== t.id)].slice(0, USES_KEPT);
    this.vault.usedSoon();
  }

  forgetThread(threadId: string) {
    this.refused.delete(threadId);
  }
}


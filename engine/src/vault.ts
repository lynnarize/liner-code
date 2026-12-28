/*
  Vault: the person's secrets for the commands their sessions run, by name (contracts/src/vault.ts has what the app sees of them,
  vault-box.ts how they are kept, vault-hide.ts how their values stay out of what Liner Code shows and saves).

  A value goes in through one of three presses in the app (add, replace, the ask card) and out in one way only: into the environment
  of the agent tool of a session that may have it (varsFor, which the runtime hands to the tool's driver, OpenOptions.secrets).
  Nothing here returns one, logs one or puts one in an error. An agent is told names.

  Who gets one: a session in a project the secret is allowed for, that the person started or that is the work of a bot it is allowed
  for; and with "Ask first", only after a yes. A session an outside app started never gets one by itself, only by a yes on the card,
  that once. A bot's chat, a side chat, a Security session and another computer's session never do.

  An agent asks by name through Liner Code's own tools (secret_ask). The person answers on a card in the session, where the value is
  typed if there is none yet; the call answers only that it is there. A tool that can take a variable into its running process has
  it at once (Claude Code, OpenCode); for one that can't (Codex, Hermes) the session is started again for its next turn, which Liner
  Code begins by itself.

  Logins (vault-login.ts) are kept in the same sealed piece and hidden the same way. A password's one way out is into the page of its
  own site, a yes at a time. So are the tokens of the person's Telegram bots (telegram/token.ts), by the bot each answers for: one's
  only way out is the address of the engine's own calls to Telegram, and the page shows a row that it is there. And so is what opens the
  person's Composio account (apps-composio/account.ts), whose only way out is a header of the engine's own calls to Composio.
*/
import { createHash, randomBytes } from "node:crypto";
import type { Bot, Item, LoginAsk, Project, Risk, SecretAsk, Settings, Thread, UserShown, VaultAskFirst, VaultEntry, VaultKeyRow, VaultUse, VaultView } from "../../contracts/src/index.ts";
import { HIDE_MIN, INSTABOX_KEY, isRemote, takesSecrets, VAULT_ALL_MAX, VAULT_ENTRIES_MAX, VAULT_NOTE_MAX, takesNamed, VAULT_VALUE_MAX, vaultNameProblem } from "../../contracts/src/index.ts";
import { webhookOk } from "./mcp-webhook.ts";
import { LINEAR_HOST } from "./worklists.ts";
import { Box, type HandedKey, NotKept } from "./vault-box.ts";
import { KeyUses } from "./vault-key-uses.ts";
import { type KeptLogin, Logins } from "./vault-login.ts";
import { Hider, KEY_HIDE_MIN, type Known, UNCHECKED } from "./vault-hide.ts";

/** What Liner Code keeps of one, sealed. `ok`: the project and bot (or "you") that had the person's yes, for "Ask first: First time". */
type Kept = Omit<VaultEntry, "bare"> & { value: string; ok: string[] };
/** The token of a Telegram bot, by the id of the person's bot that answers there. */
type KeptToken = { botId: string; value: string };
/** A yes for this once. It ends with the turn it was in, or with the next one where the tool had to start again to get it (`until`). */
type Once = { name: string; value: string; until: number };

const APPS_LABEL = "[Composio account]";
const BOXES_LABEL = "[Instabox sign-in]";

const USES_KEPT = 6;
/** Uses are saved a moment after a turn starts, together. */
const SAVE_LATER = 1500;
const okKey = (projectId: string, who: string) => `${projectId}|${who}`;
const oneLine = (s: unknown, max: number) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "");
const ids = (x: unknown) => [...new Set((Array.isArray(x) ? x : []).filter((i): i is string => typeof i === "string" && i.length > 0 && i.length < 100))].slice(0, 500);
const ASKS: VaultAskFirst[] = ["never", "first", "each"];

/** What the vault needs of the rest of the engine: the runtime is one, and a test can stand in for it. */
export type VaultHost = {
  askLiner(threadId: string, ask: { tool: string; title: string; risk: Risk; fields: { label: string; value: string }[]; secret?: SecretAsk; login?: LoginAsk }): { id: string; answer: Promise<{ allow: boolean; reason?: string }> };
  /** Answers the card with a yes, which only the vault may give (runtime.ts answer). */
  answerSecret(threadId: string, itemId: string, allow: boolean, how?: "save" | "once"): void;
  unwatched(threadId: string): boolean;
  whoIs(threadId: string): string;
  toolOf(threadId: string): { label: string; family: string };
  /** The turn going, or undefined between turns. */
  runningTurn(threadId: string): number | undefined;
  /** Hands the session's tool what it may have now, in its running process. False where it has to start again for that. */
  giveSecrets(threadId: string): Promise<boolean>;
  /** What sessions may have changed: idle ones that hold something they no longer may are closed, and open again as they next run. */
  secretsChanged(): void;
  /** Liner Code's own word to the agent, waiting its turn behind what the person queued; `shown` is what the person reads of it. */
  tell(threadId: string, text: string, shown: UserShown): Promise<unknown>;
};
export type VaultStore = {
  home: string;
  settings: Settings;
  projects: Project[];
  threads: Thread[];
  bots?: Bot[];
  hider?: Hider;
  emit(e: { type: "vault" }): void;
  on(fn: (e: { type: string; threadId?: string; item?: Item }) => void): unknown;
  putItem?(threadId: string, item: Item): void;
  /** Cleans what was saved before a value was known. */
  hideSaved?(): Promise<void>;
};

type Said = { text: string; isError?: boolean };
const bad = (text: string): Said => ({ text, isError: true });

export class Vault {
  readonly hider = new Hider();
  private box: Box;
  private kept: Kept[] = [];
  private once = new Map<string, Once[]>();
  private tokens: KeptToken[] = [];
  /** Tokens kept outside Vault, on a server that has none: only hidden here. */
  private tokensElsewhere: KeptToken[] = [];
  /** What opens the person's Composio account, whole as account.ts keeps it, and every secret part of it; on a server only the parts, to hide. */
  private apps: { kept?: unknown; secrets: string[] } = { secrets: [] };
  /** The person's sign-in at Instabox (instabox/oauth.ts), kept as the one above is. */
  private boxes: { kept?: unknown; secrets: string[] } = { secrets: [] };
  /** Values that were removed or replaced while this engine runs: a process may still print one. */
  private past: Known[] = [];
  private keys: Map<string, string> = new Map();
  /** When each of those keys was last used (vault-key-uses.ts): for their rows. */
  readonly keyUses: KeyUses;
  /** A name the person said no to, by thread, for the turn it was asked in. */
  private refused = new Map<string, Map<string, number>>();
  private asking = new Set<string>();
  /** Mixed into the prints, so one says nothing of a value to anything that sees it. */
  private salt = randomBytes(16);
  private saver: NodeJS.Timeout | undefined;
  private store: VaultStore;
  /** The logins it fills in the Browser. */
  readonly logins: Logins;
  host: VaultHost | undefined;
  /** An add-on's name and server, for its keys' rows. */
  addonOf: (id: string) => { name: string; host?: string } | undefined = () => undefined;

  constructor(store: VaultStore, o: { handed?: HandedKey; off?: string; keep?: () => Promise<HandedKey> } = {}) {
    this.store = store;
    this.box = new Box(store.home, o.handed, o.off, o.keep);
    this.keyUses = new KeyUses({ home: store.home, keys: () => this.keys, settings: () => store.settings, noted: () => store.emit({ type: "vault" }) });
    this.logins = new Logins({ store, host: () => this.host, never: (t) => this.never(t), off: () => this.box.keeper === "off" || Boolean(this.box.locked), change: (work) => this.change(work), usedSoon: () => this.saveSoon(), hide: (s) => this.hide(s), canHide: (v) => this.canHide(v) });
    const had = this.box.read() as { entries?: Kept[]; logins?: KeptLogin[]; tokens?: KeptToken[]; apps?: { kept?: unknown; secrets?: unknown }; boxes?: { kept?: unknown; secrets?: unknown } } | undefined;
    this.logins.load(had?.logins);
    this.tokens = (Array.isArray(had?.tokens) ? had.tokens : []).filter((t) => t && typeof t.botId === "string" && typeof t.value === "string");
    if (had?.apps?.kept) this.apps = { kept: had.apps.kept, secrets: (Array.isArray(had.apps.secrets) ? had.apps.secrets : []).filter((x): x is string => typeof x === "string") };
    if (had?.boxes?.kept) this.boxes = { kept: had.boxes.kept, secrets: (Array.isArray(had.boxes.secrets) ? had.boxes.secrets : []).filter((x): x is string => typeof x === "string") };
    // One whose name isn't allowed any more stays: no session gets it (usable), but it is hidden as before, and its value isn't lost.
    this.kept = (Array.isArray(had?.entries) ? had.entries : []).filter((e) => e && typeof e.value === "string" && typeof e.name === "string");
    store.hider = this.hider;
    store.on((e) => {
      if (e.type === "item" && e.item?.kind === "turn" && e.threadId) this.turnSaid(e.threadId, e.item);
    });
    this.refresh();
  }

  /** The API and service keys held in memory (runtime.keys): hidden as Vault's values are, now and as they change. */
  watch(keys: Map<string, string>) {
    this.keys = keys;
    const { set, delete: del } = keys;
    const over = (k: string) => {
      const had = keys.get(k);
      if (had && had.length >= KEY_HIDE_MIN) this.over(`[${this.labelOf(k)}]`, had);
    };
    keys.set = (k, v) => {
      if (keys.get(k) !== v) over(k), this.keyUses.forget(k);
      set.call(keys, k, v);
      this.refresh();
      this.store.emit({ type: "vault" });
      return keys;
    };
    keys.delete = (k) => {
      over(k);
      this.keyUses.forget(k);
      const r = del.call(keys, k);
      this.store.emit({ type: "vault" });
      return r;
    };
    this.refresh();
  }

  /* -------------------------------------------------------------- what is hidden */

  private known(): Known[] {
    return [
      ...this.kept.map((e) => ({ name: e.name, value: e.value })),
      ...this.logins.known(),
      ...[...this.tokens, ...this.tokensElsewhere].map((t) => ({ name: `[${this.tokenLabel(t.botId)}]`, value: t.value })),
      ...this.apps.secrets.map((value) => ({ name: APPS_LABEL, value })),
      ...this.boxes.secrets.map((value) => ({ name: BOXES_LABEL, value })),
      ...[...this.once.values()].flat().map((o) => ({ name: o.name, value: o.value })),
      ...this.past,
      ...[...this.keys].filter(([, v]) => v.length >= KEY_HIDE_MIN).map(([k, v]) => ({ name: `[${this.labelOf(k)}]`, value: v })),
    ];
  }
  private refresh() {
    return this.hider.set(this.known());
  }
  /** A value about to be kept or given has to be one Liner Code can hide: tried before, with nothing said of it if it can't be. */
  private canHide(value: string) {
    if (!Hider.ready([{ name: "A", value }])) throw new Error("Liner Code couldn't hide that value in chats, so it wasn't kept.");
  }
  /** Taken away or replaced: hidden as long as this engine runs. Once each, however often it is given again. */
  private over(name: string, value: string) {
    if (!this.past.some((p) => p.name === name && p.value === value)) this.past.push({ name, value });
  }

  /** Keys this engine was lent and holds outside runtime.keys (server-models.ts), by what they are of: hidden as long as it runs. */
  alsoHide(list: readonly Known[]) {
    for (const k of list) if (k.value.length >= KEY_HIDE_MIN) this.over(`[${k.name.replace(/[\]\n]/g, "")}]`, k.value);
    this.refresh();
  }

  /** Text as Liner Code may show or save it. */
  hide = (s: string) => this.hider.text(s);

  /* -------------------------------------------------------------- the page */

  view(): VaultView {
    const entries = this.kept.map((e): VaultEntry => {
      // Field by field, so a field added to what is kept never reaches the app by itself.
      const { id, name, note, projects, bots, mine, ask, createdAt, replacedAt, uses, value } = e;
      const titled = uses.map((u) => ({ ...u, title: this.store.threads.find((t) => t.id === u.threadId)?.title ?? u.title }));
      return { id, name, ...(note ? { note } : {}), projects: [...projects], bots: bots === "all" ? "all" : [...bots], mine, ask, createdAt, ...(replacedAt ? { replacedAt } : {}), uses: titled, ...(value.trim().length < HIDE_MIN ? { bare: true as const } : {}), ...(vaultNameProblem(name) ? { unusable: vaultNameProblem(name)! } : {}) };
    });
    return { keeper: this.box.keeper, ...(this.box.why ? { why: this.box.why } : {}), ...(this.box.locked ? { locked: true as const } : {}), entries: entries.sort((a, b) => a.name.localeCompare(b.name)), logins: this.logins.view(), keys: this.keyRows() };
  }

  private labelOf(k: string): string {
    if (k === "anthropic") return "Anthropic API key";
    if (k === "openai") return "OpenAI API key";
    const [kind, id] = k.split(".");
    if (kind === "endpoint") return `${this.store.settings.endpoints?.find((e) => e.id === id)?.label ?? "Endpoint"} key`.replace(/[\]\n]/g, "");
    if (kind === "addon") return `${this.addonOf(id)?.name ?? id} key`.replace(/[\]\n]/g, "");
    if (k === INSTABOX_KEY) return "Instabox key";
    if (k === "scm.linear") return "Linear key";
    if (k === "scm.bitbucket") return "Bitbucket app password";
    if (k === "mcp.webhook") return "Ping an app's secret";
    return "A key";
  }

  private tokenLabel = (botId: string) => `Telegram token of ${this.store.bots?.find((b) => b.id === botId)?.name ?? "a bot"}`.replace(/[\]\n]/g, "");

  /** The keys that live in other places of Settings, each a row that opens its place. */
  private keyRows(): VaultKeyRow[] {
    const tokens = this.tokens.map((t): VaultKeyRow => ({ id: `telegram.${t.botId}`, label: this.tokenLabel(t.botId), kind: "service", what: "Answers customers on Telegram · goes only to api.telegram.org", place: "bots" }));
    const apps: VaultKeyRow[] = this.apps.kept ? [{ id: "composio", label: "Composio account", kind: "service", what: "Your bots' apps · goes only to composio.dev", place: "bots" }] : [];
    const boxes: VaultKeyRow[] = this.boxes.kept ? [{ id: INSTABOX_KEY, label: "Instabox account", kind: "service", what: "Your computers there · goes only to api.instabox.sh", place: "computers" }] : [];
    return [...tokens, ...apps, ...boxes, ...[...this.keys.keys()].flatMap((k): VaultKeyRow[] => {
      const [kind, id] = k.split(".");
      const row = (r: Omit<VaultKeyRow, "id" | "label">) => [{ id: k, label: this.labelOf(k), ...r, ...(this.keyUses.of(k) ? { used: this.keyUses.of(k) } : {}) }];
      if (k === "anthropic") return row({ kind: "api", what: this.store.settings.claudeBilling === "key" ? "Claude Code" : "Claude Code, when you bill an API key", place: "tools" });
      if (k === "openai") return row({ kind: "api", what: "Codex", place: "tools" });
      if (kind === "endpoint") return this.store.settings.endpoints?.some((e) => e.id === id) ? row({ kind: "api", what: "API endpoint", place: "tools" }) : [];
      if (kind === "addon") {
        const a = this.addonOf(id);
        return a ? row({ kind: "service", what: `MCP server${a.host ? ` · for ${a.host}` : ""}`, place: "addons" }) : [];
      }
      if (k === INSTABOX_KEY) return row({ kind: "service", what: "Your computers there · goes only to api.instabox.sh", place: "computers" });
      if (k === "scm.linear") return row({ kind: "service", what: `Issues · goes only to ${LINEAR_HOST}`, place: "source" });
      // Bitbucket's isn't sent anywhere yet, so no address is named.
      if (kind === "scm") return row({ kind: "service", what: "Pull requests and issues", place: "source" });
      if (k === "mcp.webhook") {
        const to = webhookOk(this.store.settings.mcpWebhook)?.host;
        return row({ kind: "service", what: `Sent with each ping${to ? ` · goes only to ${to}` : ""}`, place: "mcp" });
      }
      return [];
    })];
  }

  private entry(id: unknown): Kept {
    const e = this.kept.find((x) => x.id === id);
    if (!e) throw new Error("That secret isn't in Vault any more.");
    return e;
  }

  private canSave() {
    if (this.box.keeper === "off" || this.box.locked) throw new Error(this.box.why ?? "Vault can't save here.");
  }

  private value(v: unknown): string {
    // One new line at the end is how a file or a copied line ends, never part of a key.
    const s = typeof v === "string" ? v.replace(/\r?\n$/, "") : "";
    if (!s.trim()) throw new Error("Type or paste its value.");
    if (Buffer.byteLength(s) > VAULT_VALUE_MAX) throw new Error(`That value is too long: ${VAULT_VALUE_MAX / 1024} KB at most.`);
    if (s.includes("\0")) throw new Error("That value has a character no variable can hold.");
    this.canHide(s);
    return s;
  }

  /** Two secrets may share a name only in different projects: one session can have just one of them. */
  private clash(name: string, projects: string[], but?: string) {
    const other = this.kept.find((e) => e.id !== but && e.name === name && (e.projects.some((p) => projects.includes(p)) || (!e.projects.length && !projects.length)));
    if (!other) return;
    const where = this.store.projects.find((p) => other.projects.includes(p.id) && projects.includes(p.id))?.name;
    throw new Error(`${name} is in Vault already${where ? ` for ${where}` : ""}. Open it to replace its value.`);
  }

  /** Vault's key kept, before something is saved that can't be done again after (a sign-in in the browser). Fails with why. */
  ready(): Promise<void> {
    return this.box.ready();
  }
  /** Does what saves something. Vault's very first save waits for its key to be kept, then is done again: a change that couldn't be saved left nothing behind. */
  async saving<T>(work: () => T): Promise<T> {
    try {
      return work();
    } catch (e) {
      if (!(e instanceof NotKept)) throw e;
    }
    await this.ready();
    return work();
  }

  private save() {
    clearTimeout(this.saver);
    this.saver = undefined;
    this.box.write({ entries: this.kept, logins: this.logins.kept, ...(this.tokens.length ? { tokens: this.tokens } : {}), ...(this.apps.kept ? { apps: this.apps } : {}), ...(this.boxes.kept ? { boxes: this.boxes } : {}) });
  }
  /** A change of the person's: saved first, and taken back whole when it can't be, so what the page says is what is on disk. */
  private change(work: () => void) {
    this.canSave();
    const was = structuredClone(this.kept);
    const logins = structuredClone(this.logins.kept);
    const tokens = structuredClone(this.tokens);
    try {
      work();
      if ([...this.kept.map((e) => e.value), ...this.logins.kept.map((l) => l.password), ...this.tokens.map((t) => t.value)].reduce((n, v) => n + Buffer.byteLength(v), 0) > VAULT_ALL_MAX) throw new Error("Vault holds 1 MB in all, and this would be more. Remove one you no longer use.");
      this.save();
    } catch (e) {
      this.kept = was;
      this.logins.kept = logins;
      this.tokens = tokens;
      this.refresh();
      throw e;
    }
    if (this.refresh()) void this.store.hideSaved?.().catch((e) => console.error("[vault] cleaning saved chats:", e));
    this.store.emit({ type: "vault" });
    this.host?.secretsChanged();
  }

  /**
    A new one. `threadId`: it was caught in that session's message box, so the session's project and its bot (or your own sessions)
    may use it from now on, with this press as the yes. `ok` says the same for a box with no session yet (Home). `free`: the name is
    only a wish, and the same value kept already is used as it is.
  */
  add(p: { name: string; value: string; note?: string; projects?: string[]; bots?: string[] | "all"; mine?: boolean; ask?: VaultAskFirst; threadId?: string; ok?: boolean; free?: boolean }): { name: string; view: VaultView } {
    this.canSave();
    const value = this.value(p.value);
    let name = String(p.name ?? "").trim();
    const problem = vaultNameProblem(name);
    if (problem) throw new Error(problem);
    const t = p.threadId ? this.store.threads.find((x) => x.id === p.threadId) : undefined;
    const bot = t ? (t.work?.botId ?? t.bot) : undefined;
    // A bot's own chat works in its projects, not in its home: the secret is kept for the bot, and the person picks the projects.
    const projects = ids(t ? (t.bot !== undefined ? [] : [t.projectId]) : p.projects).filter((id) => this.store.projects.some((x) => x.id === id));
    const who = bot ?? "you";
    const oks = t || p.ok ? projects.map((x) => okKey(x, who)) : [];
    const same = p.free ? this.kept.find((e) => e.value === value) : undefined;
    if (same) {
      this.change(() => {
        const e = this.entry(same.id);
        e.projects = [...new Set([...e.projects, ...projects])];
        if (bot && e.bots !== "all") e.bots = [...new Set([...e.bots, bot])];
        if (!bot) e.mine = true;
        e.ok = [...new Set([...e.ok, ...oks])];
      });
      return { name: same.name, view: this.view() };
    }
    if (this.kept.length >= VAULT_ENTRIES_MAX) throw new Error(`Vault holds ${VAULT_ENTRIES_MAX} secrets at most. Remove one you no longer use.`);
    if (p.free) for (let n = 2, was = name; this.kept.some((e) => e.name === name); n++) name = `${was}_${n}`;
    else this.clash(name, projects);
    this.change(() =>
      this.kept.push({
        id: `sec_${randomBytes(6).toString("hex")}`,
        name,
        ...(oneLine(p.note, VAULT_NOTE_MAX) ? { note: oneLine(p.note, VAULT_NOTE_MAX) } : {}),
        projects,
        bots: bot ? [bot] : p.bots === "all" ? "all" : ids(p.bots),
        mine: t ? !bot : p.mine !== false,
        ask: ASKS.includes(p.ask!) ? p.ask! : "first",
        createdAt: Date.now(),
        uses: [],
        value,
        ok: oks,
      }),
    );
    return { name, view: this.view() };
  }

  replace(p: { id: string; value: string }): VaultView {
    const value = this.value(p.value);
    const was = this.entry(p.id).value;
    this.change(() => {
      const e = this.entry(p.id);
      Object.assign(e, { value, replacedAt: Date.now() });
      if (was !== value) this.over(e.name, was);
    });
    return this.view();
  }

  update(p: { id: string; note?: string; projects?: string[]; bots?: string[] | "all"; mine?: boolean; ask?: VaultAskFirst }): VaultView {
    this.change(() => {
      const e = this.entry(p.id);
      if (p.note !== undefined) e.note = oneLine(p.note, VAULT_NOTE_MAX) || undefined;
      if (p.projects !== undefined) {
        const projects = ids(p.projects);
        this.clash(e.name, projects, e.id);
        e.projects = projects;
      }
      if (p.bots !== undefined) e.bots = p.bots === "all" ? "all" : ids(p.bots);
      if (p.mine !== undefined) e.mine = p.mine === true;
      if (p.ask !== undefined && ASKS.includes(p.ask)) e.ask = p.ask;
      // A yes given before ends with what it was for: picked again later, it asks again.
      e.ok = e.ask === "first" ? e.ok.filter((k) => e.projects.some((x) => k.startsWith(`${x}|`)) && (k.endsWith("|you") ? e.mine : e.bots === "all" || e.bots.includes(k.slice(k.indexOf("|") + 1)))) : [];
    });
    return this.view();
  }

  remove(p: { id: string }): VaultView {
    this.change(() => {
      const e = this.entry(p.id);
      this.over(e.name, e.value);
      this.kept = this.kept.filter((x) => x.id !== e.id);
    });
    return this.view();
  }

  startOver(): VaultView {
    this.box.startOver();
    this.store.emit({ type: "vault" });
    return this.view();
  }

  /* -------------------------------------------------------------- the tokens of Telegram bots (telegram/token.ts) */

  /** Why none can be kept here now, in words; undefined when one can. */
  noTokens(): string | undefined {
    if (this.box.locked) return "Vault can't be opened, so there is nowhere safe for the token. Look in Settings › Vault first.";
    return this.box.keeper === "off" ? `Vault can't keep the token on this computer. ${this.box.why ?? ""}`.trim() : undefined;
  }
  tokenOf(botId: string): string | undefined {
    return this.tokens.find((t) => t.botId === botId)?.value;
  }
  tokenBots(): string[] {
    return this.tokens.map((t) => t.botId);
  }
  keepToken(botId: string, value: string) {
    this.canHide(value);
    const was = this.tokenOf(botId);
    if (was === value) return;
    this.change(() => {
      if (was) this.over(`[${this.tokenLabel(botId)}]`, was);
      this.tokens = [...this.tokens.filter((t) => t.botId !== botId), { botId, value }];
    });
  }
  dropToken(botId: string) {
    const was = this.tokenOf(botId);
    if (!was) return;
    this.change(() => {
      this.over(`[${this.tokenLabel(botId)}]`, was);
      this.tokens = this.tokens.filter((t) => t.botId !== botId);
    });
  }
  hideTokens(list: KeptToken[]) {
    for (const t of this.tokensElsewhere) if (!list.some((x) => x.value === t.value)) this.over(`[${this.tokenLabel(t.botId)}]`, t.value);
    this.tokensElsewhere = list;
    if (this.refresh()) void this.store.hideSaved?.().catch((e) => console.error("[vault] cleaning saved chats:", e));
  }

  /* -------------------------------------------------------------- the person's Composio account (apps-composio/account.ts) */

  noApps(): string | undefined {
    if (this.box.locked) return "Vault can't be opened, so there is nowhere safe for the sign-in. Look in Settings › Vault first.";
    return this.box.keeper === "off" ? `Vault can't keep the sign-in on this computer. ${this.box.why ?? ""}`.trim() : undefined;
  }
  appsKept(): unknown {
    return this.apps.kept;
  }
  /**
    A sign-in is renewed every hour or so, so this is no change of the person's: no session is looked at again for it, and the chats are
    looked through only for a value they had in hand themselves (`mayBeSaid`). Of the ones it took the place of the last few stay hidden,
    as an old one opens nothing.
  */
  keepApps(kept: unknown, secrets: string[], mayBeSaid: boolean) {
    this.canSave();
    for (const s of secrets) this.canHide(s);
    const was = this.apps;
    this.apps = kept ? { kept, secrets } : { secrets: [] };
    try {
      // Forgetting one that was never there changes nothing kept.
      if (kept || was.kept) this.save();
    } catch (e) {
      this.apps = was;
      throw e;
    }
    this.appsOver(was.secrets, secrets);
    if (this.refresh() && mayBeSaid) void this.store.hideSaved?.().catch((e) => console.error("[vault] cleaning saved chats:", e));
    if (Boolean(was.kept) !== Boolean(kept)) this.store.emit({ type: "vault" });
  }
  hideApps(secrets: string[]) {
    this.appsOver(this.apps.secrets, secrets);
    this.apps = { secrets };
    this.refresh();
  }
  private appsOver(was: string[], now: string[]) {
    const mine = (p: Known) => p.name === APPS_LABEL;
    this.past = [...this.past.filter((p) => !mine(p)), ...[...this.past.filter(mine), ...was.filter((s) => !now.includes(s)).map((value) => ({ name: APPS_LABEL, value }))].slice(-4)];
  }

  /* -------------------------------------------------------------- the person's sign-in at Instabox (instabox/oauth.ts) */

  noBoxes(): string | undefined {
    if (this.box.locked) return "Vault can't be opened, so there is nowhere safe for the sign-in. Look in Settings › Vault first.";
    return this.box.keeper === "off" ? `Vault can't keep the sign-in on this computer. ${this.box.why ?? ""}`.trim() : undefined;
  }
  boxesKept(): unknown {
    return this.boxes.kept;
  }
  /** Renewed every hour, as the one above. The pair it took the place of opens nothing, and stays hidden as long as this engine runs. */
  keepBoxes(kept: unknown, secrets: string[]) {
    this.canSave();
    for (const s of secrets) this.canHide(s);
    const was = this.boxes;
    this.boxes = kept ? { kept, secrets } : { secrets: [] };
    try {
      if (kept || was.kept) this.save();
    } catch (e) {
      this.boxes = was;
      throw e;
    }
    const mine = (p: Known) => p.name === BOXES_LABEL;
    this.past = [...this.past.filter((p) => !mine(p)), ...[...this.past.filter(mine), ...was.secrets.filter((s) => !secrets.includes(s)).map((value) => ({ name: BOXES_LABEL, value }))].slice(-4)];
    this.refresh();
    if (Boolean(was.kept) !== Boolean(kept)) this.store.emit({ type: "vault" });
  }

  /* -------------------------------------------------------------- what a session gets */

  /** Why this session gets no secrets at all, in words for its agent; undefined when it may. */
  private never(t: Thread): string | undefined {
    if (t.bot !== undefined) return "Your chat runs no commands, so it gets no secrets. The work you start in a project asks for its own.";
    if (t.sideOf) return "A side chat gets no secrets.";
    if (t.security && t.security.kind !== "fix") return "A Liner Security session that only reads gets no secrets.";
    if (isRemote(t)) return "This session runs on another computer, and the person's Vault stays on theirs.";
    return undefined;
  }
  private whoOf = (t: Thread) => t.work?.botId ?? "you";
  /** Whether the person lets this session have it at all, a yes aside. An app's session is never one the person started. */
  private allowed(e: Kept, t: Thread) {
    if (vaultNameProblem(e.name) || t.startedBy || !e.projects.includes(t.projectId)) return false;
    return t.work ? e.bots === "all" || e.bots.includes(t.work.botId) : e.mine;
  }
  private agreed = (e: Kept, t: Thread) => e.ask === "never" || (e.ask === "first" && e.ok.includes(okKey(t.projectId, this.whoOf(t))));

  /**
    The variables a session's tool is given as it opens, and a print of them (which names, which values, saying neither): another
    print opens the session again. `ask`: names it may have after a yes, for what its agent is told.
  */
  varsFor(t: Thread, provider: string): { vars: Record<string, string>; print: string; ask: string[] } {
    const none = { vars: {}, print: "", ask: [] };
    if (this.never(t) || !takesSecrets(provider)) return none;
    const mine = this.kept.filter((e) => this.allowed(e, t) && takesNamed(provider, e.name));
    const vars: Record<string, string> = Object.fromEntries(mine.filter((e) => this.agreed(e, t)).map((e) => [e.name, e.value]));
    for (const o of this.once.get(t.id) ?? []) if (takesNamed(provider, o.name)) vars[o.name] = o.value;
    const names = Object.keys(vars).sort();
    const h = createHash("sha256").update(this.salt);
    for (const n of names) h.update(`${n}\0${vars[n]}\0`);
    return { vars, print: names.length ? h.digest("hex").slice(0, 16) : "", ask: mine.map((e) => e.name).filter((n) => !(n in vars)).sort() };
  }

  private noteOf = (name: string, t: Thread) => this.kept.find((e) => e.name === name && e.projects.includes(t.projectId))?.note;
  private listed = (names: string[], t: Thread) => names.map((n) => `$${n}${this.noteOf(n, t) ? ` (${this.noteOf(n, t)})` : ""}`).join(", ");

  /** What a session's agent is told of its secrets as it opens: names, and how to treat them. Empty when there are none. */
  soul(t: Thread, provider: string, tool: (name: string) => string): string {
    const { vars, ask } = this.varsFor(t, provider);
    const names = Object.keys(vars).sort();
    if (!names.length && !ask.length) return "";
    return [
      "Secrets from the person's Vault:",
      names.length ? `In your commands' environment: ${this.listed(names, t)}.` : "",
      ask.length ? `There if the person says yes, asked for by name with ${tool("secret_ask")} when a step needs it: ${this.listed(ask, t)}.` : "",
      "Use them by name ($NAME) in commands. Never print a value, write one into a file, a commit or a message, or send one anywhere but the service it is for.",
    ]
      .filter(Boolean)
      .join("\n");
  }

  /** A turn began or ended: who had which secret is noted, and a yes for one time ends with its turn. */
  private turnSaid(threadId: string, item: Extract<Item, { kind: "turn" }>) {
    if (item.status === "running") return this.used(threadId);
    const had = this.once.get(threadId);
    const left = had?.filter((o) => o.until > item.turn) ?? [];
    if (had && left.length !== had.length) {
      for (const o of had) if (!left.includes(o)) this.over(o.name, o.value);
      if (left.length) this.once.set(threadId, left);
      else this.once.delete(threadId);
      this.refresh();
      // Out of the tool's process too, before anything else runs in it: a turn it begins by itself would still have it.
      this.host?.secretsChanged();
    }
    this.refused.delete(threadId);
  }

  private used(threadId: string, only?: string) {
    const t = this.store.threads.find((x) => x.id === threadId);
    if (!t) return;
    let provider: string;
    try {
      provider = this.host?.toolOf(threadId).family ?? "";
    } catch {
      return;
    }
    const { vars } = this.varsFor(t, provider);
    const once = new Set((this.once.get(threadId) ?? []).map((o) => o.name));
    let noted = false;
    for (const e of this.kept) {
      if (!(e.name in vars) || (only && e.name !== only) || (vars[e.name] !== e.value && !once.has(e.name))) continue;
      const use: VaultUse = { at: Date.now(), threadId, title: this.hide(t.title), ...(t.work ? { botId: t.work.botId } : t.startedBy ? { app: t.startedBy.name } : {}), ...(once.has(e.name) ? { once: true as const } : {}) };
      e.uses = [use, ...e.uses.filter((u) => u.threadId !== threadId)].slice(0, USES_KEPT);
      noted = true;
    }
    if (noted) this.saveSoon();
  }

  /** Uses are saved together, a moment after. */
  private saveSoon() {
    this.saver ??= setTimeout(() => {
      this.saver = undefined;
      try {
        this.save();
        this.store.emit({ type: "vault" });
      } catch (e) {
        console.error("[vault] uses:", e instanceof Error ? e.message : e);
      }
    }, SAVE_LATER);
    this.saver.unref?.();
  }

  /* -------------------------------------------------------------- asking */

  /** secret_ask, from an agent: `name` and why, or nothing to hear which names there are. */
  async ask(threadId: string, args: Record<string, unknown>): Promise<Said> {
    const t = this.store.threads.find((x) => x.id === threadId);
    const host = this.host;
    if (!t || !host) return bad("Vault isn't available in this session.");
    const no = this.never(t);
    if (no) return bad(no);
    const tool = host.toolOf(threadId);
    if (!takesSecrets(tool.family)) return bad(`Liner Code doesn't hand secrets to ${tool.label} yet. Tell the person which variable you need, so they can set it themselves.`);
    if (this.box.keeper === "off" || this.box.locked) return bad("The person's Vault can't be used here now. Tell them which variable you need, so they can set it themselves.");
    const { vars, ask } = this.varsFor(t, tool.family);
    const name = oneLine(args.name, 200).replace(/^\$/, "");
    if (!name) {
      const have = Object.keys(vars).sort();
      return { text: [have.length ? `In your commands' environment: ${this.listed(have, t)}.` : "None in your environment.", ask.length ? `There if the person says yes: ${this.listed(ask, t)}.` : "", "Any other can be asked for by name."].filter(Boolean).join(" ") };
    }
    const problem = vaultNameProblem(name);
    if (problem) return bad(`That name can't be used: ${problem}`);
    if (name in vars) return { text: `$${name} is in your commands' environment already. A shell you opened before may not have it.` };
    if (!takesNamed(tool.family, name)) return bad(`${tool.label} keeps ${name} for itself and wouldn't pass it to a command. Ask for it under another name, like APP_${name}.`);
    if (host.unwatched(threadId)) return bad("Nobody is here to answer now. Say in your report which secret the work needs, and go on with what doesn't need it.");
    if (this.refused.get(threadId)?.has(name)) return bad(`The person said no to ${name} this turn. Don't ask again: go on without it, or say what is left undone.`);
    if (this.asking.has(threadId)) return bad("The person is still answering what you asked for before. Ask for one at a time.");
    const named = this.kept.filter((e) => e.name === name);
    const entry = named.find((e) => this.allowed(e, t)) ?? named.find((e) => e.projects.includes(t.projectId)) ?? (named.length === 1 ? named[0] : undefined);
    const reason = oneLine(args.why, 200);
    const secret: SecretAsk = {
      name,
      have: Boolean(entry),
      project: this.store.projects.find((p) => p.id === t.projectId)?.name ?? "this project",
      ...(t.work ? { botId: t.work.botId } : {}),
      ...(reason ? { reason: this.hide(reason) } : {}),
      ...(t.startedBy || entry?.ask === "each" ? { onceOnly: true as const } : {}),
    };
    this.asking.add(threadId);
    try {
      const { answer } = host.askLiner(threadId, { tool: "secret_ask", title: `Needs ${name}`, risk: "medium", fields: [], secret });
      const { allow, reason: said } = await answer;
      if (!allow) {
        this.refused.set(threadId, (this.refused.get(threadId) ?? new Map<string, number>()).set(name, Date.now()));
        return bad(`The person didn't give you ${name}${said ? `: ${this.hide(said)}` : "."} Go on without it, or say what is left undone. Don't look for it elsewhere.`);
      }
    } finally {
      this.asking.delete(threadId);
    }
    const now = await host.giveSecrets(threadId);
    const once = (this.once.get(threadId) ?? []).some((o) => o.name === name);
    // A yes for one time covers the turn that asked; where the tool has to start again first, the turn after.
    const turn = host.runningTurn(threadId) ?? t.turns;
    for (const o of this.once.get(threadId) ?? []) if (o.name === name) o.until = now ? turn : turn + 1;
    if (now) {
      this.used(threadId, name);
      return { text: `The person said yes: $${name} is in the environment of the commands you run from here on (not of a shell you opened before)${once ? ", for this turn only: what you leave running ends with it" : ""}. Use it by name, and never print its value.` };
    }
    await host.tell(threadId, `$${name} is in your commands' environment now. Go on with what needed it.`, { text: `You can use ${name} now` });
    return { text: `The person said yes. $${name} will be in your commands' environment from your next turn, which Liner Code starts by itself${once ? ", and for that turn only" : ""}. End this turn now, in a line, without running what needs it.` };
  }

  /**
    The person's answer on the card. "save" keeps it in Vault for this project (and this bot, or your own sessions), "once" gives it
    for this turn only and saves nothing new, "no" refuses. Only this gives a yes: a plain Allow on such a card is refused.
  */
  answer(p: { threadId: string; itemId: string; how: "save" | "once" | "no"; value?: string; login?: string; user?: string; password?: string }, item: Item): null {
    if (item.kind === "approval" && item.login) return this.logins.answer(p, item);
    if (item.kind !== "approval" || !item.secret || item.state !== "asking") throw new Error("That ask is over.");
    const host = this.host!;
    if (p.how === "no") return host.answerSecret(p.threadId, p.itemId, false), null;
    if (p.how !== "save" && p.how !== "once") throw new Error("How should it be used?");
    const { name, have, onceOnly } = item.secret;
    const t = this.store.threads.find((x) => x.id === p.threadId)!;
    const named = this.kept.filter((e) => e.name === name);
    const entry = have ? (named.find((e) => this.allowed(e, t)) ?? named.find((e) => e.projects.includes(t.projectId)) ?? named[0]) : undefined;
    if (have && !entry) throw new Error(`${name} isn't in Vault any more. Press Not now, and the agent can ask again.`);
    if (p.how === "save") {
      if (onceOnly) throw new Error("This one can only be allowed once.");
      if (entry) {
        this.clash(name, [...entry.projects, t.projectId], entry.id);
        this.change(() => {
          const e = this.entry(entry.id);
          e.projects = [...new Set([...e.projects, t.projectId])];
          if (!t.work) e.mine = true;
          else if (e.bots !== "all") e.bots = [...new Set([...e.bots, t.work.botId])];
          e.ok = [...new Set([...e.ok, okKey(t.projectId, this.whoOf(t))])];
        });
      } else this.add({ name, value: p.value ?? "", threadId: t.id });
    } else {
      const value = entry ? entry.value : this.value(p.value);
      const turn = host.runningTurn(t.id) ?? t.turns;
      this.once.set(t.id, [...(this.once.get(t.id) ?? []).filter((o) => o.name !== name), { name, value, until: turn + 1 }]);
      if (this.refresh()) void this.store.hideSaved?.().catch((e) => console.error("[vault] cleaning saved chats:", e));
    }
    host.answerSecret(p.threadId, p.itemId, true, p.how);
    return null;
  }

  /** Where a message holds a known value as it is, by name and place, for the message box before it is sent. */
  spot(p: { text: string }): { name: string; from: number; to: number }[] {
    return this.hider.spots(String(p.text ?? ""));
  }

  /** Drops what was only for a session that is gone. */
  forgetThread(threadId: string) {
    for (const o of this.once.get(threadId) ?? []) this.over(o.name, o.value);
    this.once.delete(threadId);
    this.refused.delete(threadId);
    this.logins.forgetThread(threadId);
    this.refresh();
  }

  /** On the way out: uses not saved yet. */
  stop() {
    this.keyUses.stop();
    if (!this.saver) return;
    try {
      this.save();
    } catch {
      // Nothing of the person's is lost: only when one was last handed out.
    }
  }
}

/** The engine's log, with every known value out of it: what a crash or a failed call prints may quote one. */
export function guardLog(hide: (s: string) => string, inspect: (x: unknown) => string, to: Pick<Console, "error" | "warn" | "log"> = console) {
  for (const k of ["error", "warn", "log"] as const) {
    const was = to[k].bind(to);
    to[k] = (...parts: unknown[]) =>
      was(
        ...parts.map((p) => {
          try {
            return hide(typeof p === "string" ? p : inspect(p));
          } catch {
            return UNCHECKED;
          }
        }),
      );
  }
}


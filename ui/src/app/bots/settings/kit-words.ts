/*
  What a bot's settings, New bot's role and Import bots say and work out, from plain data alone: no React and no alias imports, so
  plain Node can test it (engine/test/bots-kit-ui.test.ts).
*/
import type { Bot, BotFile, BotKnowledge, BotMemory, BotMemoryChange, BotSkill, ComputerTool, CustomerTry, Endpoint, ImportBot, ImportedBot, ImportPart, KitWhen, KnownFile, ServerMayUse, ServerTool, SkillDraft, VaultEntry, VaultLogin } from "../../../../../contracts/src/index.ts";
import { ENDPOINT_TOOL, GO_KEY, isEndpoint, LINER_CLI_PROVIDER } from "../../../../../contracts/src/index.ts";
import { siteOf } from "../../../../../contracts/src/vault.ts";
import { isGo } from "../../cloud-models.ts";
import { givesWords } from "../server-words.ts";
import { fromWords, whyWords } from "../telegram/customer-words.ts";
import { whenWords } from "../wake-words.ts";
import { locale, point } from "../../lang.ts";
import { projectSaid } from "../../no-project.ts";
import { onThisComputer } from "../../place.ts";
import { inShapes } from "../../shapes.ts";

const DAY = 86_400_000;
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "today", "yesterday", "3 days ago", "last week", else its date: a memory or a file is a day's thing, not a minute's. */
export function agoWords(at: number, now = Date.now()): string {
  const day = (x: number) => new Date(x).setHours(0, 0, 0, 0);
  const d = Math.round((day(now) - day(at)) / DAY);
  if (d <= 0) return "today";
  if (d === 1) return "yesterday";
  if (d < 7) return `${d} days ago`;
  if (d < 14) return "last week";
  return new Date(at).toLocaleDateString(locale("en-GB"), { day: "numeric", month: "long", ...(new Date(at).getFullYear() !== new Date(now).getFullYear() ? { year: "numeric" } : {}) });
}

/** A file's size as a person says it. */
export const sizeWords = (n: number) => (n < 1000 ? `${n} B` : n < 1_000_000 ? `${Math.round(n / 1000)} KB` : `${point((n / 1_000_000).toFixed(1).replace(/\.0$/, ""))} MB`);

/** Under one of its files: how big it is, and when the bot last read it or its work was given it, else when you added it. */
export const fileLine = (f: BotFile, now = Date.now()) => `${sizeWords(f.size)} · ${f.read ? `${f.read.by === "chat" ? "read" : "given to its work"} ${agoWords(f.read.at, now)}` : `added ${agoWords(f.at, now)}`}`;

/*
  Knowledge: what a bot that answers customers on Telegram answers them from (Knowledge.tsx).
*/
/** Under one of its files there: when you added it, that customers aren't told of it, or why a reply can't use it. */
export function knownLine(f: KnownFile, now = Date.now()): { text: string; tone?: "warn" } {
  const when = agoWords(f.at, now);
  if (f.customers === "no") return { text: `Not for customers · added ${when}` };
  // Each says the way on: a price list is a PDF as often as not, and nothing else here says what to do with one.
  if (f.customers === "closed") return { text: "Replies can’t read it. Save it as .txt or .csv and add that.", tone: "warn" };
  if (f.customers === "key") return { text: "It holds a password or a key, so it is never used in replies.", tone: "warn" };
  if (f.customers === "over") return { text: "Left out: all of it together is too long to read for each reply", tone: "warn" };
  return { text: `Added ${when}` };
}
/** The settings' own line for it: "2 files, 1 answer". */
export function knowledgeLine(k: Pick<BotKnowledge, "files" | "answers"> | undefined): string {
  if (!k) return "";
  return [k.files.length ? plural(k.files.length, "file") : "", k.answers.length ? plural(k.answers.length, "answer") : ""].filter(Boolean).join(", ") || "Nothing yet";
}
/** What the last step of connecting says of the files just added: those a reply can use, then why another can't be. `known`: how each stands for customers, once that is read. */
export function addedWords(names: readonly string[], known: readonly KnownFile[] = []): string {
  const as = (how: KnownFile["customers"]) => names.filter((n) => known.some((f) => f.name === n && f.customers === how));
  const [closed, key] = [as("closed"), as("key")];
  const good = names.filter((n) => !closed.includes(n) && !key.includes(n));
  const added = good.length ? (good.length === 1 ? `Added ${good[0]}` : `Added ${good.length} files`) : "";
  const bad = closed.length
    ? `Replies can’t read ${closed.length === 1 ? `${closed[0]}. Save it as .txt or .csv and add that.` : `${closed.length} of them. Save those as .txt or .csv and add that.`}`
    : key.length
      ? key.length === 1 ? `${key[0]} holds a password or a key, so it is never used in replies.` : `${key.length} of them hold a password or a key, so they are never used in replies.`
      : "";
  return [added, bad].filter(Boolean).join(". ");
}
/**
  What Try it as a customer shows: the reply as it would be sent, or that there would be none (`none`), and under it what it rests on
  and why it would come to you. One that could go by itself has no word about that: whether it does is the choice in Telegram's page.
*/
export function tryWords(t: CustomerTry): { text: string; none?: true; lines: string[] } {
  const why = whyWords({ ...t, name: "" });
  if (!t.draft) {
    if (t.why === "unknown") return { none: true, text: "It doesn’t know this one, so it would ask you.", lines: ["Not in its knowledge"] };
    return { none: true, text: "It would leave this one to you, with no reply written.", lines: why ? [why] : [] };
  }
  const from = fromWords(t.from);
  const held = t.alone ? undefined : t.odd?.length ? `Not in its knowledge: ${t.odd.join(", ")}. It would show you first.` : t.why === "unsure" ? "It isn’t sure of this one, so it would show you first." : why;
  return { text: t.draft, lines: [from, held].filter((x): x is string => Boolean(x)) };
}

/** Under a skill's name: whose words it is and which version. `project`: the name of the one it was copied from. */
export function skillFrom(s: Pick<BotSkill, "by" | "v">, bot: string, project?: string): string {
  const who = s.by === "project" ? `From ${projectSaid(project) ?? "a project"}` : s.by === "liner" ? "Comes with Liner" : s.by === "you" ? "Yours" : s.by === "bot" ? `${bot} wrote it, you saved it` : s.by === "role" ? "Came with its role" : "Came with the import";
  return s.v > 1 ? `${who} · v${s.v}` : who;
}
/** The settings' own line for its skills: "3 on", "2 on, 1 off", "None yet". */
export function skillsLine(list: readonly Pick<BotSkill, "on">[] | undefined): string {
  if (!list) return "";
  const on = list.filter((s) => s.on).length;
  return !list.length ? "None yet, all optional" : on === list.length ? `${on} on` : `${on} on, ${list.length - on} off`;
}

/** One of Vault's own on a bot's page: a secret or a login its work could get. `every`: every bot may use it. */
export type KeyRow = { id: string; kind: "secret" | "login"; name: string; on: boolean; every: boolean; line: string };
const ASKS_WHEN = { first: "Asks the first time", each: "Asks every time", never: "Never asks" } as const;
/**
  The keys and logins that are for a project this bot may work in, each with whether its work may use it and when it asks you. One for
  no project of its own is left out: it couldn't get it whatever its switch said. `projects`: the ones the bot may work in.
*/
export function keyRows(v: { entries: readonly VaultEntry[]; logins: readonly VaultLogin[] }, bot: Pick<Bot, "id">, projects: readonly { id: string; name: string }[]): KeyRow[] {
  const at = (ids: readonly string[]) => projects.filter((p) => ids.includes(p.id)).map((p) => p.name);
  const row = (x: Pick<VaultEntry, "id" | "projects" | "bots">, kind: KeyRow["kind"], name: string, asks: string): KeyRow[] => {
    const where = at(x.projects);
    if (!where.length) return [];
    const every = x.bots === "all";
    return [{ id: x.id, kind, name, every, on: every || (x.bots as string[]).includes(bot.id), line: `${asks} · ${where.length > 2 ? plural(where.length, "project") : where.join(", ")}` }];
  };
  return [...v.entries.filter((e) => !e.unusable).flatMap((e) => row(e, "secret", e.name, ASKS_WHEN[e.ask])), ...v.logins.flatMap((l) => row(l, "login", siteOf(l.origin), "Login · asks every time"))];
}
/** Who may use one once this bot's switch is turned: every other bot there is keeps one that every bot could use. */
export const botsWith = (bots: string[] | "all", id: string, on: boolean, all: readonly string[]): string[] | "all" => (bots === "all" ? (on ? "all" : all.filter((x) => x !== id)) : on ? [...bots.filter((x) => x !== id), id] : bots.filter((x) => x !== id));

/**
  Why a new bot can't think with this model on another computer of yours, or nothing: an account added here isn't there, and a tool may not be.
  A model of your API endpoints or of OpenCode Go runs there on the key you let that computer use; one it hasn't got yet goes to it with the bot,
  which is said (`gives`: the key, as ServerMayUse names it). `tools` and `models`: what it said it has (ServerFacts), unset while that isn't
  known. `may`: what it may use now, with a name for each endpoint. `noGo`: this Mac has no Go key to give. The press asks this Mac's engine for
  the same (servers.mayUse `bot`): a key goes there before the bot is made, and one whose tool failed there has no bot made on it (`detail`: that
  computer's own words for why), which the press has tried there again.
*/
export function modelThere(ref: string | undefined, name: string, tools: readonly ServerTool[] | undefined, o: { models?: readonly ComputerTool[]; may?: ServerMayUse; labels?: readonly Pick<Endpoint, "id" | "label" | "url">[]; noGo?: boolean } = {}): { words: string; stops: boolean; gives?: true; detail?: string } | undefined {
  if (!ref) return undefined;
  const provider = ref.split(":")[0];
  const [family] = provider.split(".");
  if (provider === LINER_CLI_PROVIDER) {
    // It runs on an endpoint, whose key goes there as for any bot on it, and is installed there itself.
    const its = ref.slice(provider.length + 1);
    const on = modelThere(`${ENDPOINT_TOOL.chat}.${its.slice(0, Math.max(0, its.indexOf("/")))}:${its.slice(its.indexOf("/") + 1)}`, name, tools, o);
    if (on?.stops) return on;
    const t = o.models?.find((x) => x.id === LINER_CLI_PROVIDER);
    if (t?.why === "failed") return { words: `${name} can’t run Liner Code Cli, so no bot is made on it there.`, stops: true, ...(t.detail ? { detail: t.detail } : {}) };
    if (on) return on;
    if (o.may && !o.may.linerCli) return { words: `Liner Code Cli is installed on ${name} with the bot.`, stops: false };
    if (t?.why === "fetching") return { words: `${name} is still installing Liner Code Cli. The bot is made, and starts once that is there.`, stops: false };
    return undefined;
  }
  const go = provider === "opencode" && isGo(ref);
  if (go || isEndpoint(provider)) {
    // An older Liner Code there answers with what it has, and no word of these.
    if (tools && !o.models) return { words: `Liner Code on ${name} is too old for a bot on ${go ? "OpenCode Go" : "your API endpoints"}. Update it there first.`, stops: true };
    const id = go ? GO_KEY : provider.slice(provider.indexOf(".") + 1);
    // One that isn't among your endpoints (a promo's) has no key to give away.
    if (!go && o.labels && !o.labels.some((e) => e.id === id)) return { words: `This model is only on this computer. Pick another for a bot on ${name}.`, stops: true };
    const own = go ? undefined : o.labels?.find((e) => e.id === id);
    const label = go ? "OpenCode Go" : (own?.label ?? id);
    if (own && onThisComputer(own.url)) return { words: `${label} runs on this computer itself, where ${name} can’t reach it. Pick another model for a bot there.`, stops: true };
    if (o.may && !(go ? o.may.opencodeGo : o.may.endpoints.includes(id))) {
      if (go && o.noGo) return { words: `There’s no OpenCode Go key here to give ${name}. Paste yours in Settings › Agent tools first, or pick another model.`, stops: true };
      // What runs it is the OpenCode that runs the others there: where one of them failed the engine looks before the key goes, so it isn't promised.
      if (o.models?.some((x) => x.why === "failed")) return { words: `${name} may not be able to run ${label} now. Your key goes there, and the bot is made, only if it can.`, stops: false };
      return { words: givesWords(name, [label], o.may.keepKeys), stops: false, gives: true };
    }
    const t = o.models?.find((x) => x.id === id);
    if (t?.why === "refused") return { words: `${label} refused ${name}’s key. The bot is made, and starts once a new one is in.`, stops: false };
    if (t?.why === "fetching") return { words: `${name} is still fetching what runs ${label}. The bot is made, and starts once that is there.`, stops: false };
    if (t?.why === "no-key") return { words: `${name} has no key for ${label} yet. The bot is made, and starts once it has one.`, stops: false };
    if (t?.why) return { words: `${name} can’t run ${label} now, so no bot is made on it there yet. Making one tries it there again.`, stops: false, ...(t.detail ? { detail: t.detail } : {}) };
    return undefined;
  }
  // OpenCode's other sign-ins and Antigravity CLI are set up on this computer alone.
  if (family === "opencode" || family === "antigravity") return { words: `${family === "antigravity" ? "Antigravity CLI is" : "This sign-in of OpenCode is"} set up only on this computer. Pick a model of Claude Code, Codex, OpenCode Go or an API endpoint for a bot on ${name}.`, stops: true };
  const label = family === "codex" ? "Codex" : "Claude Code";
  if (provider !== family) return { words: `This account of ${label} is only on this computer. Pick one without an account's name for a bot on ${name}.`, stops: true };
  const t = tools?.find((x) => x.id === family);
  if (t && !t.installed) return { words: `${label} isn't on ${name} yet. Install it there first.`, stops: true };
  // On a key you gave it there it needs no sign-in (server-words.ts toolWords).
  if (t?.signedIn === false && !t.key) return { words: `${label} isn't signed in on ${name}. The bot is made, and starts once you sign in there.`, stops: false };
  return undefined;
}

/** Whose line it is and since when, under a line of its memory. */
export function lineFrom(m: BotMemory, bot: string, now = Date.now()): string {
  return `${m.by === "you" ? "You said so" : m.from ? `From ${m.from}` : `${bot} learned it`} · ${agoWords(m.at, now)}`;
}
const recalled = inShapes([
  [/^you$/, () => "You"],
  [/^(.*)'s memory$/s, (bot) => `${bot}'s memory`],
  [/^the work “(.*)”$/s, (title) => `The work “${title}”`],
]);
/** Who said a line that it would find, as the engine names them (engine/src/bot-recall.ts): you, a bot, its memory, or a piece of its work. */
export const recalledWho = (who: string) => recalled(who).replace(/^./, (c) => c.toUpperCase());
/** The newest change to its memory still standing, of the last week, and the words for it: what Undo at the top takes back. */
export function lastChange(changes: readonly BotMemoryChange[], bot: string, now = Date.now()): { id: string; words: string; line?: string } | undefined {
  const c = changes.findLast((x) => !x.undone);
  if (!c || now - c.at > 7 * DAY) return undefined;
  const at = new Date(c.at).toLocaleTimeString(locale("en-GB"), { hour: "2-digit", minute: "2-digit" });
  const when = agoWords(c.at, now) === "today" ? at : agoWords(c.at, now);
  // A save of the file is one change, whatever it touched: its Undo puts every line back as it was.
  if (c.op === "save") return { id: c.id, words: `You changed the file · ${when}` };
  return { id: c.id, words: `${c.who === "you" ? "You" : bot} ${c.op === "add" ? "added" : "removed"} a line · ${when}`, line: c.line.text };
}

/** "1 line", "240 lines": said under words the person is asked about, so one that goes on out of sight is known to. */
export const linesWords = (n: number) => plural(n, "line");
export const linesIn = (...texts: string[]) => texts.reduce((n, t) => n + (t ? t.split("\n").length : 0), 0);

/** The most lines a bot keeps, as its page counts them (engine/src/bot-memory.ts BOT_MEMORY_MAX). */
export const MEMORY_SHOWN_MAX = 60;
/** Its memory as the file view shows it, and what is typed there as lines again. */
export const memoryText = (lines: readonly Pick<BotMemory, "text">[]) => lines.map((l) => `- ${l.text}`).join("\n");
export const memoryLines = (text: string) => text.split("\n").map((l) => l.replace(/^\s*[-*]\s+/, "").trim()).filter((l) => l && l !== "-");

/** One line of a changed text: as it was, taken out, or put in. */
export type DiffLine = { k: "same" | "out" | "in"; text: string };
/**
  A text against its older words, line by line, by the longest run of lines both have in order. A skill is at most a few hundred
  lines; past that the change is shown as all of the old and all of the new, never cut.
*/
export function lineChanges(was: string, now: string): DiffLine[] {
  const a = was.split("\n");
  const b = now.split("\n");
  if (a.length * b.length > 400_000) return [...a.map((text) => ({ k: "out" as const, text })), ...b.map((text) => ({ k: "in" as const, text }))];
  const t = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) (out.push({ k: "same", text: a[i] }), i++, j++);
    else if (i < a.length && (j >= b.length || t[i + 1][j] >= t[i][j + 1])) out.push({ k: "out", text: a[i++] });
    else out.push({ k: "in", text: b[j++] });
  }
  return out;
}
/** What an offered skill changes of the one it has: its name and its line too, when they differ. */
export function skillChanges(was: SkillDraft, now: SkillDraft): DiffLine[] {
  return [...(was.name !== now.name ? lineChanges(was.name, now.name) : []), ...(was.when !== now.when ? lineChanges(`For: ${was.when}`, `For: ${now.when}`) : []), ...lineChanges(was.text, now.text)];
}

/** When a routine that hasn't been made yet would run, in the words a made one uses. */
export const kitWhenWords = (w: KitWhen) => (w.kind === "event" ? (w.event === "build" ? "When a build fails" : "When a pull request opens") : whenWords(w));

/** The parts an import brings of one bot, as its chips say them; each opens what it names, whole. */
export type PartKey = "job" | ImportPart;
/** `fixed`: it always comes along. The job does, and skills that only hold what didn't fit in it. */
export function partsOf(b: ImportBot): { k: PartKey; label: string; fixed?: true }[] {
  return [
    { k: "job" as const, label: b.job.trim() ? "Its job" : "No job", fixed: true as const },
    ...(b.chat ? [{ k: "chat" as const, label: "Chat" }] : []),
    ...(b.skills.length ? [{ k: "skills" as const, label: plural(b.skills.length, "skill"), ...(b.skills.length === b.ofJob ? { fixed: true as const } : {}) }] : []),
    ...(b.memory.length ? [{ k: "memory" as const, label: plural(b.memory.length, "memory", "memories") }] : []),
    ...(b.routines.length ? [{ k: "routines" as const, label: plural(b.routines.length, "routine") }] : []),
    ...(b.files.length ? [{ k: "files" as const, label: plural(b.files.length, "file") }] : []),
    ...(b.connections?.length ? [{ k: "connections" as const, label: plural(b.connections.length, "connection") }] : []),
  ];
}
/** The bots ticked as a review opens: all of them, but where every app here was read at once not Claude Code's agents, which are helpers of its sessions and often many. */
export function firstPicks(bots: readonly Pick<ImportBot, "key" | "app">[], all: boolean): number[] {
  const own = all ? bots.filter((b) => b.app !== "claude") : bots;
  return (own.length ? own : bots).map((b) => b.key);
}
/** Under a bot that came in: what waits for you, in as few words as say it. The sentences are behind it (ImportedBot.check). */
export function todoLine({ job, off, keys, signIns }: ImportedBot["todo"]): string {
  return [job ? "Needs a job" : "", keys ? (keys === 1 ? "1 key to add" : `${keys} keys to add`) : "", off ? (off === 1 ? "1 routine off" : `${off} routines off`) : "", signIns ? (signIns === 1 ? "1 connection may not work" : `${signIns} connections may not work`) : ""].filter(Boolean).join(" · ") || "Ready";
}
/** What to know of one before it comes in, each a sentence in amber. */
export function warnsOf(b: Pick<ImportBot, "keys" | "was" | "name">): string[] {
  return [...(b.keys.length ? [`Its words name ${b.keys.join(", ")}. The value doesn't come along: add it in Settings › Vault.`] : []), ...(b.was ? [`You already have a ${b.was}: this one comes as ${b.name}.`] : [])];
}

/** A face other than the ones in use, picked by chance (`roll`, 0 to 1): a pair no bot has while there is one. */
export function shuffled<S extends string, T extends string>(shapes: readonly S[], tints: readonly T[], used: readonly { shape: string; tint: string }[], now: { shape: string; tint: string }, roll = Math.random()): { shape: S; tint: T } {
  const all = shapes.flatMap((shape) => tints.map((tint) => ({ shape, tint })));
  const other = all.filter((f) => f.shape !== now.shape && f.tint !== now.tint);
  const free = other.filter((f) => !used.some((u) => u.shape === f.shape && u.tint === f.tint));
  const from = free.length ? free : other.length ? other : all;
  return from[Math.min(from.length - 1, Math.floor(roll * from.length))];
}

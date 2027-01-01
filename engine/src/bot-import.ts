/*
  Bringing bots in from elsewhere: Hermes' folder on this Mac or a .zip of it, Claude Code's agent files, and a bot file (Liner's
  own, or the one Liner's export skill packs in Grok Bot). Each is read into the same review, whole, and nothing is made until the
  person presses Import (bot-kit.ts), which makes exactly what the review showed. OpenBot's and OpenClaw's bots, the chats and every
  app at once are read by bot-imports/here.ts, which ends in the same fit() as these.

  What is read are other programs' files and strangers' words. A folder is read by name, never followed: a link is passed over, a
  .env and a sign-in are never opened, and the number of files and bytes is limited as in an archive (bot-zip.ts), one count for
  everything read. The same goes for a .zip of Hermes' whole folder. Lines that hold a key are left out, and said, and so is a text file with one in it; names of keys the words
  mention are listed, so the person can add them. Routines always come off. A text is limited before it is looked through
  (IMPORT_TEXT_MAX, IMPORT_WORDS_MAX): the engine stands still while it reads, so no file may make it read for long. Everything a
  bot here checks is checked here (fit), so nothing is found wrong once bots are being made.
*/
import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import type { BotFace, BotLimit, BotParts, BotTint, ConnectionManifest, ImportApp, ImportBot, ImportFrom, ImportReview, KitRoutine, KitWhen, SkillDraft } from "../../contracts/src/index.ts";
import { BOT_FILES_MAX, BOT_JOB_MAX, BOT_NAME_MAX, BOT_ROUTINES_MAX, BOT_SHAPES, BOT_SKILLS_MAX, BOT_TINTS, botNamed, botNameOf, IMPORT_BYTES_MAX, IMPORT_FILES_MAX, IMPORT_LOOK_MAX, IMPORT_TEXT_MAX, IMPORT_WORDS_MAX, SKILL_NAME_MAX, SKILL_TEXT_MAX, SKILL_WHEN_MAX, skillKey } from "../../contracts/src/index.ts";
import { checkFileName, fileForChat, roomFor } from "./bot-files.ts";
import { BOT_LINE_MAX, BOT_MEMORY_MAX, holdsSecret } from "./bot-memory.ts";
import { chatFits, type ChatLine, type FoundChat } from "./bot-imports/chat.ts";
import { type RawServer, serverOf, wired } from "./bot-imports/connections.ts";
import { yamlPart } from "./bot-imports/loose.ts";
import { hasOpenBot } from "./bot-imports/openbot.ts";
import { hasOpenClaw } from "./bot-imports/openclaw.ts";
import { readBotDoc } from "./bot-share.ts";
import { checkSkill, secretLine } from "./bot-skills.ts";
import { isZip, pathProblem, readZip } from "./bot-zip.ts";
import { plainWords, tidyWords } from "./plain-words.ts";

/** A bot as it was found, before it is made to fit. `data`: its files' bytes. */
export type Found = Partial<Omit<BotParts, "name">> & { name: string; app?: ImportApp; /** The colour it had, where it had no face. */ tint?: BotFace["tint"]; memory?: string[]; files?: { name: string; data: Buffer }[]; chat?: FoundChat; servers?: RawServer[]; left?: string[]; /** The file's own words about it. */ said?: string[]; /** Hermes: the folder its database is in, below its home. */ at?: string };
/** `chat` and `wires`: what the review shows the end and the names of, whole, for Import. */
export type ReadBot = { bot: ImportBot; data: Map<string, Buffer>; chat?: ChatLine[]; wires?: { manifest: ConnectionManifest; signsIn: boolean }[] };
export type Read = { where: string; bots: ReadBot[]; left: string[] };

/* Files to read: a folder's, or an archive's. */

/** `passed`: what was too long to read, for the review to say. */
export type Tree = { has(path: string): boolean; read(path: string): string | undefined; dirs(path: string): string[]; files(path: string): string[]; passed: string[] };
/** One count for everything an import reads, however many folders it is in. */
export type Count = { files: number; bytes: number; words: number };
export const count = (): Count => ({ files: 0, bytes: 0, words: 0 });
/** Whether a text of this size is read: neither longer than one may be, nor past what one import may hold in all. */
function readable(c: Count, size: number) {
  if (size > IMPORT_TEXT_MAX || c.words + size > IMPORT_WORDS_MAX) return false;
  c.words += size;
  return true;
}

/** A folder read by name: plain files and folders only, never through a link, and no more than an import may be. */
export function folderTree(root: string, c: Count = count()): Tree {
  const passed: string[] = [];
  /** The path on disk, if each part of it below the root is a real folder or file. */
  const at = (path: string) => {
    let p = root;
    for (const part of path ? path.split("/") : []) {
      p = join(p, part);
      if (lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink()) return undefined;
    }
    return p;
  };
  const kind = (path: string) => {
    const p = at(path);
    return p ? lstatSync(p, { throwIfNoEntry: false }) : undefined;
  };
  const entries = (path: string) => {
    const p = at(path);
    return p && kind(path)?.isDirectory() ? readdirSync(p, { withFileTypes: true }).filter((d) => !d.name.startsWith(".")) : [];
  };
  return {
    passed,
    has: (path) => Boolean(kind(path)?.isFile()),
    read(path) {
      const p = at(path);
      if (!p || pathProblem(path) || !kind(path)?.isFile()) return undefined;
      const fd = openSync(p, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
      try {
        const s = fstatSync(fd);
        if (!s.isFile()) return undefined;
        if (++c.files > IMPORT_FILES_MAX) throw new Error(`There are more than ${IMPORT_FILES_MAX} files to read there. Nothing was made.`);
        if (!readable(c, s.size)) return void passed.push(basename(path));
        if ((c.bytes += s.size) > IMPORT_BYTES_MAX) throw new Error(`There is more than ${IMPORT_BYTES_MAX / 1_000_000} MB to read there. Nothing was made.`);
        return readFileSync(fd, "utf8");
      } finally {
        closeSync(fd);
      }
    },
    dirs: (path) => entries(path).filter((d) => d.isDirectory()).map((d) => d.name).sort(),
    files: (path) => entries(path).filter((d) => d.isFile()).map((d) => d.name).sort(),
  };
}
/**
  Hermes' folder in an archive as the same. It is somebody's whole folder, with the hundreds of files Hermes puts there itself and
  its keys, so only what a bot is read from is opened (bot-zip.ts `want`): first the lists of the skills that are Hermes' own, then
  the rest without those. What else is there is known by its name alone. `env`: a .env was among them, and wasn't opened.
*/
function hermesZip(b: Buffer): { tree: Tree; env: boolean } | undefined {
  const paths: string[] = [];
  const shipped = readZip(b, (p) => (paths.push(p), /(?:^|\/)skills\/\.bundled_manifest$/.test(p)));
  // The folder that is the one: the outermost with one of its files.
  const root = paths.filter((p) => HERMES_MARKS.includes(basename(p))).map((p) => p.slice(0, -basename(p).length)).sort((a, c) => a.length - c.length)[0];
  if (root === undefined) return undefined;
  const own = new Map([...shipped].map(([p, list]) => [p.slice(0, -"skills/.bundled_manifest".length), new Set(shippedIn(list.toString("utf8")))]));
  const files = readZip(b, (p) => {
    const m = p.startsWith(root) ? /^((?:profiles\/[^/]+\/)?)(?:SOUL\.md|profile\.yaml|memories\/(?:MEMORY|USER)\.md|cron\/jobs\.json|skills\/(?:\.bundled_manifest|(?:[^/.][^/]*\/){0,2}([^/.][^/]*)\/SKILL\.md))$/.exec(p.slice(root.length)) : null;
    return m !== null && !(m[2] !== undefined && own.get(root + m[1])?.has(m[2]));
  });
  const names = new Set(paths);
  // Each folder's own folders, as deep as a skill is looked for.
  const kids = new Map<string, Set<string>>();
  for (const p of paths) {
    if (!p.startsWith(root)) continue;
    const parts = p.slice(root.length).split("/", 8);
    for (let k = 0, dir = ""; k < parts.length - 1; dir += (dir ? "/" : "") + parts[k++]) if (!parts[k].startsWith(".")) kids.set(dir, (kids.get(dir) ?? new Set()).add(parts[k]));
  }
  const c = count();
  const passed: string[] = [];
  const tree: Tree = {
    passed,
    files: () => [],
    has: (p) => names.has(root + p),
    read(p) {
      const one = files.get(root + p);
      return one && !readable(c, one.length) ? void passed.push(basename(p)) : one?.toString("utf8");
    },
    dirs: (p) => [...(kids.get(p) ?? [])].sort(),
  };
  return { tree, env: paths.some((p) => p.startsWith(root) && basename(p) === ".env") };
}

/* The words at the top of a Markdown file. */

/**
  A Markdown file's head (name, description…) and its body. Only what these files use of YAML: one line a key, quotes, and a text
  over several lines (| and >); a list is read as its items. Anything else is left as words, never run or looked up.
*/
export function frontmatter(text: string): { head: Record<string, string>; body: string } {
  const s = text.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n");
  const m = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(s);
  if (!m) return { head: {}, body: s.trim() };
  const head: Record<string, string> = Object.create(null);
  const lines = m[1].split("\n");
  for (let i = 0; i < lines.length; i++) {
    const k = /^([A-Za-z][\w-]*):[ \t]*(.*)$/.exec(lines[i]);
    if (!k) continue;
    const more: string[] = [];
    while (i + 1 < lines.length && (/^[ \t]+/.test(lines[i + 1]) || (/^[|>]/.test(k[2]) && !lines[i + 1].trim()) || /^- /.test(lines[i + 1]))) more.push(lines[++i].replace(/^[ \t]+/, ""));
    const v = k[2].trim();
    head[k[1].toLowerCase()] = /^[|>]/.test(v) ? more.join(v[0] === "|" ? "\n" : " ").trim() : v ? [v.replace(/^(["'])([\s\S]*)\1$/, "$2"), ...more].join(" ").trim() : more.map((x) => x.replace(/^- +/, "")).join(", ");
  }
  return { head, body: s.slice(m[0].length).trim() };
}

/* Hermes. */

const HERMES_MARKS = ["SOUL.md", "config.yaml", "profile.yaml", "state.db"];
export const hermesDir = (env: NodeJS.ProcessEnv) => env.HERMES_HOME || join(homedir(), ".hermes");
/** The skills Hermes ships with, by its own list of them in a home. */
const shippedIn = (manifest: string) => manifest.split("\n").map((l) => l.split(":")[0].trim()).filter(Boolean);
const isHermes = (t: Tree, at: string) => HERMES_MARKS.some((m) => t.has(`${at}${m}`));

/** A schedule as Hermes keeps it, as one of ours, or nothing when ours can't say it. */
export function hermesWhen(raw: unknown): KitWhen | undefined {
  const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (s.kind === "interval") {
    const m = Number(s.minutes);
    return Number.isInteger(m) && m >= 60 && m <= 1440 ? { kind: "every", minutes: m } : undefined;
  }
  return s.kind === "cron" ? cronWhen(s.expr) : undefined;
}
/** A five-part cron line as one of ours: a time each day, or on some days of the week, or every so many hours. */
export function cronWhen(expr: unknown): KitWhen | undefined {
  const f = String(expr ?? "").trim().split(/\s+/);
  if (f.length !== 5 || f[2] !== "*" || f[3] !== "*") return undefined;
  const every = /^\*\/(\d{1,2})$/.exec(f[1]);
  if (every && /^\d{1,2}$/.test(f[0]) && f[4] === "*" && 24 % Number(every[1]) === 0) return { kind: "every", minutes: Number(every[1]) * 60 };
  if (!/^\d{1,2}$/.test(f[0]) || !/^\d{1,2}$/.test(f[1]) || Number(f[0]) > 59 || Number(f[1]) > 23) return undefined;
  const at = `${f[1].padStart(2, "0")}:${f[0].padStart(2, "0")}`;
  if (f[4] === "*") return { kind: "daily", at };
  const names = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  const days = new Set<number>();
  for (const part of f[4].toLowerCase().split(",")) {
    const [a, b] = part.split("-").map((d) => (names.includes(d) ? names.indexOf(d) : /^[0-7]$/.test(d) ? Number(d) : NaN));
    if (Number.isNaN(a) || (b !== undefined && Number.isNaN(b)) || (b !== undefined && b < a)) return undefined;
    for (let d = a; d <= (b ?? a); d++) days.add(d % 7);
  }
  return { kind: "daily", at, days: [...days].sort() };
}

function hermesBot(t: Tree, at: string, fallback: string): Found {
  const left: string[] = [];
  const profile = t.read(`${at}profile.yaml`) ?? "";
  // The name it shows under, where it has one, before the name of its folder.
  const said = profile.split("\n").map((l) => l.slice(0, 300).trim());
  const named = ["title", "display_name", "name"].map((k) => said.find((l) => l.startsWith(`${k}:`))?.slice(k.length + 1).trim().replace(/^(["'])(.*)\1$/, "$2")).find(Boolean);
  // One memory from a line that is a § to the next, read a line at a time.
  const lines = (f: string) => {
    const out: string[] = [""];
    for (const l of (t.read(`${at}memories/${f}`) ?? "").split("\n")) {
      const next = l.trimStart().startsWith("§");
      if (next) out.push("");
      out[out.length - 1] += `${next ? l.trimStart().slice(1) : l}\n`;
    }
    return out.map((x) => x.trim()).filter(Boolean);
  };
  // The skills Hermes ships with are its own: listed in its manifest, they stay there.
  const shipped = new Set(shippedIn(t.read(`${at}skills/.bundled_manifest`) ?? ""));
  const skills: SkillDraft[] = [];
  const walk = (dir: string, deep: number) => {
    if (t.has(`${at}${dir}/SKILL.md`)) {
      const name = basename(dir);
      if (shipped.has(name)) return;
      const { head, body } = frontmatter(t.read(`${at}${dir}/SKILL.md`) ?? "");
      if (shipped.has(head.name ?? "") || !body) return;
      skills.push({ name: head.name || name, when: head.description ?? "", text: body });
      if (t.dirs(`${at}${dir}`).length) left.push(`“${head.name || name}” comes as its instructions only: the scripts and files beside it stay in Hermes.`);
      return;
    }
    if (deep < 3) for (const d of t.dirs(`${at}${dir}`)) walk(`${dir}/${d}`, deep + 1);
  };
  if (t.dirs(`${at}skills`).length) for (const d of t.dirs(`${at}skills`)) walk(`skills/${d}`, 1);
  const routines: KitRoutine[] = [];
  let jobs: unknown[] = [];
  try {
    const raw = JSON.parse(t.read(`${at}cron/jobs.json`) ?? "[]") as unknown;
    const list = Array.isArray(raw) ? raw : (raw as { jobs?: unknown } | null)?.jobs;
    jobs = Array.isArray(list) ? list : [];
  } catch {
    left.push("Its routines couldn't be read.");
  }
  for (const j of jobs) {
    const job = (j && typeof j === "object" ? j : {}) as Record<string, unknown>;
    const what = String(job.prompt ?? "").trim();
    const title = String(job.name ?? "").trim() || what.split("\n")[0].slice(0, 48);
    if (!title) continue;
    const when = hermesWhen(job.schedule);
    if (when && what && !job.script) routines.push({ title, what, when });
    else left.push(`The routine “${title.slice(0, 60)}” can't move: ${job.script ? "it runs a script there" : "it doesn't run at a time Liner Code has"}. Set it up again on the bot's page.`);
  }
  // Its MCP servers, from its settings: that one part of them, and never a key's value (bot-imports/connections.ts).
  let servers: RawServer[] = [];
  try {
    const mcp = yamlPart(t.read(`${at}config.yaml`) ?? "", "mcp_servers");
    servers = Object.entries(mcp && typeof mcp === "object" ? mcp : {}).flatMap(([name, x]) => serverOf(name, x) ?? []);
  } catch {
    left.push("Its connections couldn't be read. Add them in Settings › MCP and add-ons.");
  }
  return { name: named || fallback, app: "hermes", at, job: t.read(`${at}SOUL.md`) ?? "", skills, memory: [...lines("MEMORY.md"), ...lines("USER.md")], routines, servers, left };
}
function hermes(t: Tree): Found[] {
  const out: Found[] = isHermes(t, "") ? [hermesBot(t, "", "Hermes")] : [];
  for (const p of t.dirs("profiles")) if (isHermes(t, `profiles/${p}/`)) out.push(hermesBot(t, `profiles/${p}/`, p));
  return out;
}

/* Claude Code's agents. */

const AGENT_COLOURS: Record<string, BotTint> = { red: "red", blue: "navy", green: "green", yellow: "amber", purple: "violet", orange: "rust", pink: "pink", cyan: "sky" };
const READS = new Set(["read", "grep", "glob", "ls", "notebookread", "websearch", "webfetch", "todowrite", "todoread"]);

/**
  The agent files Claude Code has: its own and each project's, each folder once, a folder or two deep. Read from the project's own
  folder down, so a `.claude` or an `agents` that is a link leads nowhere.
*/
function agentFiles(env: NodeJS.ProcessEnv, projects: string[], c: Count): { tree: Tree; path: string }[] {
  const out: { tree: Tree; path: string }[] = [];
  const walk = (tree: Tree, dir: string, deep: number) => {
    if (out.length > IMPORT_FILES_MAX) return;
    for (const n of tree.files(dir)) if (/\.md$/i.test(n) && !/^readme\.md$/i.test(n)) out.push({ tree, path: `${dir}/${n}` });
    if (deep < 2) for (const d of tree.dirs(dir)) walk(tree, `${dir}/${d}`, deep + 1);
  };
  walk(folderTree(env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), c), "agents", 0);
  for (const p of new Set(projects)) walk(folderTree(p, c), ".claude/agents", 0);
  return out;
}
/** One agent file as a bot. With no head, its file's name is its name and all of it is the job. */
export function agentBot(file: string, text: string): Found | undefined {
  const { head, body } = frontmatter(text);
  if (!body && !head.description) return undefined;
  const words = (head.name || file.replace(/\.md$/i, "")).replace(/[-_]+/g, " ").trim();
  const tools = (head.tools ?? "").split(",").map((x) => x.replace(/[[\]"']/g, "").trim().toLowerCase()).filter(Boolean);
  const tint = AGENT_COLOURS[(head.color ?? "").toLowerCase()];
  return {
    name: words.charAt(0).toUpperCase() + words.slice(1),
    job: body || head.description,
    // One that was only given tools that read, only reads here too.
    limit: tools.length && tools.every((x) => READS.has(x)) ? "reads" : "shows",
    ...(tint ? { tint } : {}),
    ...(tools.some((x) => x.startsWith("mcp__")) ? { left: ["The connections it used in Claude Code stay there: its work here gets the ones in Add-ons."] } : {}),
  };
}

/* Counting, before anyone asked to read. */

/** How many bots there are to bring in, told by names of files alone: nothing is opened. */
export function findBots(env: NodeJS.ProcessEnv, projects: string[]): { hermes: number; claude: number; openbot: boolean; openclaw: boolean } {
  const quiet = (f: () => number) => {
    try {
      return f();
    } catch {
      return 0;
    }
  };
  return {
    hermes: quiet(() => {
      const t = folderTree(hermesDir(env));
      return (isHermes(t, "") ? 1 : 0) + t.dirs("profiles").filter((p) => isHermes(t, `profiles/${p}/`)).length;
    }),
    claude: quiet(() => Math.min(agentFiles(env, projects, count()).length, IMPORT_FILES_MAX)),
    openbot: quiet(() => (hasOpenBot(env) ? 1 : 0)) > 0,
    openclaw: quiet(() => (hasOpenClaw(env) ? 1 : 0)) > 0,
  };
}

/* Making what was found fit a bot here. */

/** Names of keys a text mentions, as programs name them: "MARKET_API_KEY". */
export const keysNamed = (text: string) => [...new Set(text.match(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*_(?:KEY|TOKEN|SECRET|PASSWORD|PASS|CREDENTIALS?|PAT)\b/g) ?? [])].slice(0, 12);

/** A text with every line that holds a key left out, and how many went. */
function withoutKeys(text: string) {
  let gone = 0;
  let inKey = false;
  const lines = text.split("\n").filter((l) => {
    if (/-----BEGIN [A-Z ]*PRIVATE KEY/.test(l)) inKey = true;
    const drop = inKey || holdsSecret(l);
    if (/-----END [A-Z ]*PRIVATE KEY/.test(l)) inKey = false;
    if (drop) gone++;
    return !drop;
  });
  return { text: lines.join("\n").trim(), gone };
}

/** A long text in pieces no longer than a skill may be, cut between paragraphs where it can. */
function pieces(text: string, max: number): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > max) {
    const cut = [rest.lastIndexOf("\n\n", max), rest.lastIndexOf("\n", max), rest.lastIndexOf(" ", max)].find((i) => i > max / 2) ?? max;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  return rest ? [...out, rest] : out;
}

/** What a bot remembers, as lines it may keep: a longer one is cut into its sentences. Once it has all it keeps, the rest is only counted. */
export function memoryLines(list: string[]): { lines: string[]; keys: number; long: number; over: number } {
  const lines = new Map<string, string>();
  let keys = 0;
  let long = 0;
  let over = 0;
  for (const raw of list) {
    if (lines.size >= BOT_MEMORY_MAX) {
      over++;
      continue;
    }
    const s = plainWords(raw).replace(/\s+/g, " ").trim();
    for (const part of s.length <= BOT_LINE_MAX ? [s] : s.split(/(?<=[.!?]) /)) {
      const k = part.toLowerCase();
      if (!part || lines.has(k)) continue;
      if (part.length > BOT_LINE_MAX) long++;
      else if (holdsSecret(part)) keys++;
      else if (lines.size >= BOT_MEMORY_MAX) over++;
      else lines.set(k, part);
    }
  }
  return { lines: [...lines.values()], keys, long, over };
}

/** A name nobody here has: "Pilot 2" when there is a Pilot. */
export function freeName(taken: { id: string; name: string }[], name: string): string {
  if (!botNamed(taken, name)) return name;
  for (let i = 2; ; i++) {
    const next = `${name.slice(0, BOT_NAME_MAX - String(i).length - 1).trim()} ${i}`;
    if (!botNamed(taken, next)) return next;
  }
}

/** Faces for bots that came with none: a body no other has, in the colour it came with, else in a bright one none has. The circle comes last, since the main bot is one. */
function freshFaces(have: BotFace[], theirs: BotFace["tint"][]) {
  const used = [...have];
  return (came?: BotFace["tint"]): BotFace => {
    const tint = came ?? BOT_TINTS.find((t) => t !== "ink" && t !== "slate" && t !== "olive" && !theirs.includes(t) && !used.some((f) => f.tint === t)) ?? BOT_TINTS[1 + (used.length % (BOT_TINTS.length - 1))];
    const shape = [...BOT_SHAPES].reverse().find((s) => !used.some((f) => f.shape === s)) ?? BOT_SHAPES[used.length % BOT_SHAPES.length];
    const face = { shape, tint };
    used.push(face);
    return face;
  };
}

/** The longest what a routine does (bot-wakes.ts checkWords). */
const ROUTINE_MAX = 4000;
const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;

/** The most sentences of what couldn't come that one bot's review says one by one. */
const LEFT_MAX = 20;
const few = (list: string[]) => (list.length > LEFT_MAX ? [...list.slice(0, LEFT_MAX), `And ${n(list.length - LEFT_MAX, "more thing")} like these.`] : list);

/** What is left to look through of an import's text files, all its bots' together. */
type Look = { left: number };

/** The apps by the names people know them under. */
export const APP_NAMES: Record<ImportApp, string> = { openbot: "OpenBot", hermes: "Hermes", openclaw: "OpenClaw", grok: "Grok Bot", claude: "Claude Code", file: "its bot file" };

/** One bot made to fit: every limit and every check a bot here has kept, so making it finds nothing new, and what had to be left out or changed said in a sentence each. */
function fit(f: Found, app: ImportApp, key: number, taken: { id: string; name: string }[], face: (tint?: BotFace["tint"]) => BotFace, look: Look): ReadBot {
  const left = [...(f.left ?? [])];
  const called = botNameOf(plainWords(f.name)).slice(0, BOT_NAME_MAX).trim();
  const name = called && !holdsSecret(called) ? called : "Bot";
  const now = freeName(taken, name);
  taken.push({ id: `new-${key}`, name: now });
  let gone = 0;
  const clean = (s: string) => {
    const r = withoutKeys(tidyWords(s));
    gone += r.gone;
    return tidyWords(r.text);
  };
  let job = clean(f.job ?? "");
  const skills: SkillDraft[] = [];
  let skillsOver = 0;
  const add = (s: SkillDraft) => {
    if (skills.length >= BOT_SKILLS_MAX) return void skillsOver++;
    const words = plainWords(s.name).replace(/\s+/g, " ").trim();
    const keyed = holdsSecret(words);
    if (keyed) left.push("A skill's name held a key or a password: it comes as “Skill”.");
    const base = (keyed ? "" : words.slice(0, SKILL_NAME_MAX).trim()) || "Skill";
    if (!keyed && words.length > SKILL_NAME_MAX) left.push(`The name of the skill “${base}” was cut to fit.`);
    let own = base;
    for (let i = 2; skills.some((x) => skillKey(x.name) === skillKey(own)); i++) own = `${base.slice(0, SKILL_NAME_MAX - 4).trim()} ${i}`;
    const line = plainWords(s.when).replace(/\s+/g, " ").trim();
    if (line.length > SKILL_WHEN_MAX) left.push(`The line on when “${own}” is for was cut to ${SKILL_WHEN_MAX} characters.`);
    const when = holdsSecret(line) ? "" : line.slice(0, SKILL_WHEN_MAX).trim();
    try {
      skills.push(checkSkill({ name: own, when: when || "it fits what is asked", text: s.text }));
    } catch (e) {
      // Whatever a skill here is refused for, this one is: said now, never found once bots are being made.
      left.push(`The skill “${own}” stayed behind. ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  // A job longer than a bot's may be keeps its words: they become a skill the job points at.
  if (job.length > BOT_JOB_MAX) {
    const parts = pieces(job, SKILL_TEXT_MAX);
    const about = `How ${now} works`.slice(0, SKILL_NAME_MAX - 9).trim();
    const first = job.split("\n\n").map((x) => x.replace(/^#+\s*/gm, "").trim()).find((x) => x.length > 30) ?? "";
    parts.forEach((text, i) => add({ name: parts.length > 1 ? `${about}, ${i + 1} of ${parts.length}` : about, when: "you start any piece of work: read it first", text }));
    job = `${first.length > 1200 ? `${first.slice(0, 1199).trimEnd()}…` : first}\n\nHow you work is in your skill${parts.length > 1 ? "s" : ""} “${about}”${parts.length > 1 ? " (each part)" : ""}: read ${parts.length > 1 ? "them" : "it"} before you start a piece of work, and name ${parts.length > 1 ? "them" : "it"} in the skills of that work.`.trim();
    left.push(`Its job was longer than a bot's here: the whole of it came as ${parts.length > 1 ? `${parts.length} skills` : "a skill"}.`);
  }
  const ofJob = skills.length;
  for (const s of f.skills ?? []) {
    const text = clean(s.text);
    if (!text) continue;
    const parts = pieces(text, SKILL_TEXT_MAX);
    parts.forEach((t, i) => add({ name: parts.length > 1 ? `${s.name.slice(0, SKILL_NAME_MAX - 9)}, ${i + 1} of ${parts.length}` : s.name, when: s.when, text: t }));
  }
  if (skillsOver) left.push(`${n(skillsOver, "skill")} stayed behind: a bot has ${BOT_SKILLS_MAX} at most.`);
  const mem = memoryLines(f.memory ?? []);
  if (mem.over + mem.long) left.push(`${n(mem.over + mem.long, "memory", "memories")} stayed behind: ${mem.over ? `a bot keeps ${BOT_MEMORY_MAX} at most` : "too long for one line"}.`);
  gone += mem.keys;
  const routines = (f.routines ?? []).slice(0, BOT_ROUTINES_MAX).flatMap((r) => {
    const own = plainWords(r.title).replace(/\s+/g, " ").trim();
    const title = (holdsSecret(own) ? "" : own.length > 80 ? `${own.slice(0, 79).trimEnd()}…` : own) || "Routine";
    const what = clean(r.what);
    // Never cut: what a routine must not do may well be its last words.
    if (what.length > ROUTINE_MAX) return left.push(`The routine “${title}” stayed behind: what it does is longer than ${ROUTINE_MAX.toLocaleString("en-US")} characters.`), [];
    return what ? [{ ...r, title, what }] : [];
  });
  if ((f.routines?.length ?? 0) > BOT_ROUTINES_MAX) left.push(`${n(f.routines!.length - BOT_ROUTINES_MAX, "routine")} stayed behind: ${BOT_ROUTINES_MAX} come at most.`);
  const quick = [...new Set((f.quick ?? []).map((q) => plainWords(q).replace(/\s+/g, " ").trim()).filter((q) => q && !holdsSecret(q)))];
  if (gone) left.push(`${n(gone, "line")} that ${gone === 1 ? "held" : "hold"} a key or a password ${gone === 1 ? "was" : "were"} left out.`);
  const data = new Map<string, Buffer>();
  const files: ImportBot["files"] = [];
  for (const x of f.files ?? []) {
    try {
      const own = checkFileName(plainWords(x.name));
      // One file however often it is named, whatever its capitals: a Mac's disk holds one of them.
      if (files.some((y) => y.name.toLowerCase() === own.toLowerCase())) continue;
      roomFor(files, own, x.data.length);
      const text = fileForChat(own, x.data).kind === "text" ? x.data.toString("utf8") : undefined;
      if (text !== undefined) {
        if (x.data.length > look.left) throw new Error(`“${own}” is too long to look through for keys.`);
        look.left -= x.data.length;
        const at = secretLine(text);
        if (at >= 0) throw new Error(`“${own}” holds a key or a password on line ${at + 1}.`);
      }
      files.push({ name: own, size: x.data.length, look: text === undefined ? "closed" : "text" });
      data.set(own, x.data);
    } catch (e) {
      left.push(`${e instanceof Error ? e.message : String(e)} It stayed behind.`);
    }
  }
  const chat = f.chat && chatFits(f.chat);
  left.push(...(chat?.left ?? []));
  const wires: { manifest: ConnectionManifest; signsIn: boolean }[] = [];
  const connections: NonNullable<ImportBot["connections"]> = [];
  for (const raw of f.servers ?? []) {
    const w = wired(raw);
    if ("why" in w) left.push(w.why);
    else {
      wires.push({ manifest: w.wire.manifest, signsIn: w.wire.signsIn });
      connections.push(w.wire.shown);
      if (raw.folder) left.push(`“${w.wire.shown.name}” ran in a folder of its own there. Here it runs in the folder of the work.`);
    }
  }
  const said = (f.said ?? []).map((x) => plainWords(x).replace(/\s+/g, " ").trim()).filter((x) => x && !holdsSecret(x));
  const bot: ImportBot = { key, app: f.app ?? app, ...(ofJob ? { ofJob } : {}), ...(chat ? { chat: chat.shown } : {}), ...(connections.length ? { connections } : {}), name: now, ...(now !== name ? { was: name } : {}), face: f.face ?? face(f.tint), job, limit: (f.limit ?? "shows") as BotLimit, ...(f.talk ? { talk: f.talk } : {}), ...(quick.length ? { quick } : {}), skills, routines, memory: mem.lines, files, said, keys: keysNamed([job, ...skills.map((s) => s.text), ...routines.map((r) => r.what), ...mem.lines].join("\n")), left: few(left) };
  return { bot, data, ...(chat ? { chat: chat.lines } : {}), ...(wires.length ? { wires } : {}) };
}

/* The one way in. */

export type ReadFrom = { from: ImportFrom; name?: string; data?: Buffer; env: NodeJS.ProcessEnv; projects: string[]; have: { id: string; name: string; face: BotFace }[]; /** What the person calls this computer: "this Mac", or a server's name. */ here?: string };

/** What one source holds, before it is made to fit. */
export type Gathered = Pick<ImportReview, "where" | "left"> & { found: Found[]; passed: string[] };

/** Reads what a source holds, of those that are files alone. Throws in the person's words when there is nothing to read, or it may not be read. */
export function gather(o: ReadFrom): Gathered {
  const left: string[] = [];
  const here = o.here ?? "this Mac";
  let where = plainWords(basename(String(o.name ?? "the file"))).slice(0, 120);
  let found: Found[] = [];
  let passed: string[] = [];
  if (o.data && o.data.length > IMPORT_BYTES_MAX) throw new Error(`That file is too big: ${IMPORT_BYTES_MAX / 1_000_000} MB at most.`);
  if (o.from === "hermes" && !o.data) {
    where = o.env.HERMES_HOME ? `its folder on ${here}` : `~/.hermes on ${here}`;
    const t = folderTree(hermesDir(o.env));
    found = hermes(t);
    passed = t.passed;
    if (!found.length) throw new Error(`There is no Hermes folder on ${here}. Choose a .zip of it instead.`);
    left.push("Hermes's own sign-ins and keys stay in Hermes, and so do its chats on Telegram and other messengers.");
  } else if (o.from === "hermes") {
    const z = hermesZip(o.data!);
    found = z ? hermes(z.tree) : [];
    passed = z?.tree.passed ?? [];
    if (!found.length) throw new Error("There is no Hermes bot in that file. Nothing was made.");
    if (z?.env) left.push("Its .env was passed over: keys stay in Hermes.");
    left.push("Hermes's own sign-ins, keys and chats stay in Hermes, and its connections aren't read from a .zip.");
  } else if (o.from === "claude") {
    where = `Claude Code's agents on ${here}`;
    const files = agentFiles(o.env, o.projects, count());
    if (files.length > IMPORT_FILES_MAX) throw new Error(`There are more than ${IMPORT_FILES_MAX} agent files. Nothing was made.`);
    found = files.flatMap((f) => {
      const text = f.tree.read(f.path);
      const bot = text === undefined ? undefined : agentBot(basename(f.path), text);
      return bot ? [bot] : [];
    });
    passed = [...new Set(files.map((f) => f.tree))].flatMap((t) => t.passed);
    if (!found.length) throw new Error(`Claude Code has no agents on ${here} or in your projects.`);
  } else {
    if (!o.data?.length) throw new Error("Choose a file first.");
    const files = isZip(o.data) ? readZip(o.data) : new Map([["liner-bots.json", o.data]]);
    const at = [...files.keys()].filter((p) => p.split("/").at(-1) === "liner-bots.json").sort((a, b) => a.length - b.length)[0];
    if (at === undefined) throw new Error("There is no bot in that file: it needs the one Share a copy or Liner's export skill makes. Nothing was made.");
    const root = at.slice(0, -"liner-bots.json".length);
    if (files.get(at)!.length > IMPORT_WORDS_MAX) throw new Error(`This bot file is too long: ${IMPORT_WORDS_MAX.toLocaleString("en-US")} characters at most. Nothing was made.`);
    const doc = readBotDoc(files.get(at)!.toString("utf8"));
    found = doc.bots.map(({ notes, ...b }, i) => ({
      ...b,
      said: notes ?? [],
      files: [...new Set(b.files ?? [])].slice(0, BOT_FILES_MAX).flatMap((name) => {
        const data = files.get(`${root}files/${i + 1}/${name}`);
        if (!data) left.push(`“${name.slice(0, 80)}” of ${b.name} isn't in the file.`);
        return data ? [{ name, data }] : [];
      }),
    }));
  }
  return { where, found, left, passed };
}

/** Everything a review shows, made to fit: what was gathered, whatever it was gathered from. */
export function finish(o: ReadFrom, { where, found, left, passed }: Gathered): Read {
  if (passed.length) left.push(`Too long to read, so left where ${passed.length === 1 ? "it is" : "they are"}: ${passed.slice(0, 5).map((x) => `“${plainWords(x).slice(0, 60)}”`).join(", ")}${passed.length > 5 ? ` and ${passed.length - 5} more` : ""}.`);
  const look: Look = { left: IMPORT_LOOK_MAX };
  const taken = o.have.map(({ id, name }) => ({ id, name }));
  const face = freshFaces([...o.have.map((b) => b.face), ...found.flatMap((f) => (f.face ? [f.face] : []))], found.flatMap((f) => (f.tint ? [f.tint] : [])));
  return { where, bots: found.map((f, i) => fit(f, o.from === "here" ? "file" : o.from, i, taken, face, look)), left: few(left) };
}

/** A source that is files alone, read into what the review shows. */
export const readBots = (o: ReadFrom): Read => finish(o, gather(o));

/*
  OpenBot's bots (the desktop app by nightly-labs), from the database it keeps on this computer and the skills in each bot's folder. The
  database is only read, and only what it says of a bot: its job, memories, routines, the servers it connects to and its last
  conversation. Its sign-ins are kept elsewhere and never looked for. Tables and columns come and go between its versions, so each is
  asked for before it is read. A skill OpenBot put there itself (its own mark is beside it) stays: it speaks of OpenBot's tools.
*/
import { join } from "node:path";
import { existsSync } from "node:fs";
import type { KitWhen, SkillDraft } from "../../../contracts/src/index.ts";
import { type Count, cronWhen, folderTree, type Found, frontmatter } from "../bot-import.ts";
import { knownZone } from "../bot-wakes.ts";
import { type Reading, reading } from "../imports/db.ts";
import { homeOf, parse, timeOf } from "../imports/shared.ts";
import type { ChatLine, FoundChat } from "./chat.ts";
import { pairsOf, type RawServer } from "./connections.ts";

function openbotDb(env: NodeJS.ProcessEnv) {
  const home = homeOf(env);
  const at = process.platform === "darwin" ? join(home, "Library", "Application Support") : process.platform === "win32" ? env.APPDATA || join(home, "AppData", "Roaming") : env.XDG_CONFIG_HOME || join(home, ".config");
  return join(at, "OpenBot", "openbot.db");
}
/** Whether it is there, told by its database's name alone. */
export const hasOpenBot = (env: NodeJS.ProcessEnv) => existsSync(openbotDb(env));

const words = (v: unknown) => (typeof v === "string" ? v : "");
const json = (v: unknown): unknown => {
  try {
    return JSON.parse(words(v));
  } catch {
    return undefined;
  }
};
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** A schedule as OpenBot keeps it, as one of ours, or nothing when ours can't say it. */
export function openbotWhen(raw: unknown, zone?: unknown): KitWhen | undefined {
  const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const own = knownZone(zone) ? { zone } : {};
  const daily = (at: unknown, days?: unknown[]): KitWhen | undefined => (typeof at === "string" && CLOCK.test(at) && (!days || days.every((d) => Number.isInteger(d) && Number(d) >= 0 && Number(d) <= 6)) ? { kind: "daily", at, ...(days ? { days: [...new Set(days.map(Number))].sort() } : {}), ...own } : undefined);
  const every = (minutes: number): KitWhen | undefined => (Number.isInteger(minutes) && minutes >= 60 && minutes <= 1440 ? { kind: "every", minutes } : undefined);
  const unit = { minutes: 1, hours: 60, days: 1440 }[words(s.unit)] ?? NaN;
  if (s.kind === "hourly") return every(60);
  if (s.kind === "daily") return daily(s.time);
  if (s.kind === "weekdays") return daily(s.time, [1, 2, 3, 4, 5]);
  if (s.kind === "weekly") return daily(s.time, [s.weekday]);
  if (s.kind === "interval") return every(Number(s.amount) * unit);
  if (s.kind === "custom") {
    const w = cronWhen(s.expression);
    return w?.kind === "daily" ? { ...w, ...own } : w;
  }
  if (s.kind !== "advanced" || !Array.isArray(s.months) || new Set(s.months).size !== 12) return undefined;
  const days = s.days as { kind?: unknown; days?: unknown[] } | undefined;
  const time = s.time as { kind?: unknown; time?: unknown; amount?: unknown; unit?: unknown } | undefined;
  if (time?.kind === "at-time") return days?.kind === "every-day" ? daily(time.time) : days?.kind === "days-of-week" && days.days?.length ? daily(time.time, days.days) : undefined;
  return days?.kind === "every-day" && time?.kind === "every" ? every(Number(time.amount) * ({ minutes: 1, hours: 60 }[words(time.unit)] ?? NaN)) : undefined;
}

/** What isn't said to the other: a step told as it goes, a plan, a notice, a call, a picture made. */
const ASIDE = /commentary|plan|notice|call|routine|attachment|generation|question|summary|exchange|agents?_|subagent|workflow/i;

/** The bot's newest conversation: its own chat, or a side one still open, whichever was last written in. */
function chatOf(db: Reading, agent: string, main: string): FoundChat | undefined {
  const has = db.columns("projection_thread_messages");
  if (!has.has("message_json")) return undefined;
  const sides = db.columns("projection_agent_threads").has("archived_at") ? db.all("SELECT thread_id AS id, title FROM projection_agent_threads WHERE agent_id = ? AND archived_at IS NULL AND origin = 'user' ORDER BY updated_at DESC LIMIT 20", agent) : [];
  const threads = [...(main ? [{ id: main, title: "" }] : []), ...sides.map((r) => ({ id: words(r.id), title: words(r.title) }))];
  let best: FoundChat | undefined;
  for (const t of threads) {
    const lines: ChatLine[] = [];
    for (const r of db.all("SELECT author, item_type AS type, created_at AS at, message_json AS json FROM projection_thread_messages WHERE thread_id = ? AND author IN ('user', 'assistant') ORDER BY created_at DESC, ordinal DESC LIMIT 4000", t.id)) {
      const m = parse(words(r.json));
      // What a routine or another bot put there isn't the person's, whatever it is filed under.
      if (!m || !words(m.text).trim() || (words(r.type) && ASIDE.test(words(r.type))) || (words(m.source) && m.source !== r.author) || m.senderAgentId || m.senderMember || m.deleted) continue;
      lines.push({ who: r.author === "user" ? "you" : "bot", text: words(m.text), at: timeOf(r.at) });
    }
    if (lines.length && lines[0].at > (best?.lines.at(-1)?.at ?? -1)) best = { title: t.title, lines: lines.reverse() };
  }
  return best;
}

/** OpenBot's servers are for all its bots, so each of them comes with every one that is on. */
function serversOf(db: Reading): RawServer[] {
  if (!db.columns("projection_mcp_servers").has("env_passthrough_json")) return [];
  return db.all("SELECT * FROM projection_mcp_servers WHERE enabled = 1 ORDER BY position LIMIT 40").map((r) => {
    const list = (v: unknown) => (Array.isArray(json(v)) ? (json(v) as unknown[]).filter((x): x is string => typeof x === "string") : []);
    return r.transport === "http"
      ? { name: words(r.name), url: words(r.url), headers: pairsOf(json(r.headers_json)) }
      : { name: words(r.name), command: words(r.command), args: list(r.args_json), env: pairsOf(json(r.env_json)), passes: list(r.env_passthrough_json), ...(words(r.working_directory).trim() ? { folder: words(r.working_directory) } : {}) };
  });
}

/** The skills in a bot's folder that are the person's or the bot's own. */
function skillsOf(folder: string, c: Count, passed: string[]): { skills: SkillDraft[]; left: string[] } {
  const t = folderTree(folder, c);
  const skills: SkillDraft[] = [];
  const left: string[] = [];
  const seen = new Set<string>();
  try {
    for (const at of [".agents/skills", ".claude/skills"])
      for (const d of t.dirs(at)) {
        if (seen.has(d) || t.has(`${at}/${d}/.openbot-managed.json`) || !t.has(`${at}/${d}/SKILL.md`)) continue;
        seen.add(d);
        const { head, body } = frontmatter(t.read(`${at}/${d}/SKILL.md`) ?? "");
        if (!body) continue;
        skills.push({ name: head.name || d, when: head.description ?? "", text: body });
        if (t.dirs(`${at}/${d}`).length) left.push(`“${head.name || d}” comes as its instructions only: the scripts and files beside it stay in OpenBot.`);
      }
  } catch {
    // More than an import reads, or a file that can't be: the bot comes with the skills read by then. Thrown on, it would read as a database that can't be opened.
    left.push("Some of its skills stayed behind: there are more files than one import reads. Add them on the bot's page.");
  }
  passed.push(...t.passed);
  return { skills, left };
}

/** Every bot OpenBot has here. Null: its database can't be read now. */
export async function openbotBots(env: NodeJS.ProcessEnv, c: Count): Promise<{ found: Found[]; passed: string[] } | null | undefined> {
  const passed: string[] = [];
  const found = await reading(openbotDb(env), (db) => {
    if (!db.columns("projection_agents").has("agent_json")) throw new Error("not the shape we know");
    const servers = serversOf(db);
    const mem = db.columns("projection_agent_memories");
    const zone = db.columns("projection_agent_routines").has("timezone");
    return db.all("SELECT agent_id AS id, thread_id AS thread, agent_json AS json FROM projection_agents ORDER BY sort_order, agent_id LIMIT 60").flatMap((r): Found[] => {
      const a = parse(words(r.json));
      const id = words(r.id);
      if (!a || !words(a.name).trim()) return [];
      const left: string[] = [];
      // What the person wrote down themselves first, then the newest: a bot here keeps sixty.
      const memory = mem.has("text") ? db.all(`SELECT text FROM projection_agent_memories WHERE agent_id = ?${mem.has("archived_at") ? " AND archived_at IS NULL" : ""} ORDER BY origin = 'manual' DESC, updated_at DESC LIMIT 1000`, id).map((m) => words(m.text)) : [];
      const routines: NonNullable<Found["routines"]> = [];
      for (const x of zone ? db.all("SELECT r.*, t.schedule_json AS schedule FROM projection_agent_routines r LEFT JOIN projection_routine_triggers t ON t.routine_id = r.routine_id WHERE r.agent_id = ? ORDER BY r.created_at LIMIT 200", id) : []) {
        const what = words(x.instruction).trim();
        const title = words(x.name).trim() || what.split("\n")[0].slice(0, 48);
        if (!title) continue;
        const when = openbotWhen(json(x.schedule), x.timezone);
        const script = Boolean(words(x.check_script).trim());
        if (when && what && !script) routines.push({ title, what, when });
        else left.push(`The routine “${title.slice(0, 60)}” can't move: ${script ? "it runs a script there" : "it doesn't run at a time Liner Code has"}. Set it up again on the bot's page.`);
      }
      const folder = words(a.workspacePath) || join(homeOf(env), "OpenBot", "Agents", id);
      const own = skillsOf(folder, c, passed);
      return [{ app: "openbot", name: words(a.name), job: [words(a.title).trim(), words(a.description).trim()].filter(Boolean).join("\n\n"), skills: own.skills, memory, routines, servers, chat: chatOf(db, id, words(r.thread) || words(a.threadId)), left: [...left, ...own.left] }];
    });
  });
  return found && { found, passed };
}

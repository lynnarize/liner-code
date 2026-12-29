/*
  OpenClaw's agents, from its folder on this computer (~/.openclaw): the words in each agent's workspace, its scheduled jobs, the servers
  it connects to and its main conversation. The newest versions keep jobs and chats in SQLite, older ones in files; both are read, and
  neither is written to. Its credentials, and the keys in its settings, stay where they are: of the settings only the agents and the
  servers are looked at, and a server's keys only by name (connections.ts).
*/
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { zstdDecompressSync } from "node:zlib";
import type { KitRoutine, KitWhen, SkillDraft } from "../../../contracts/src/index.ts";
import { IMPORT_TEXT_MAX } from "../../../contracts/src/index.ts";
import { type Count, cronWhen, folderTree, type Found, frontmatter, type Tree } from "../bot-import.ts";
import { knownZone } from "../bot-wakes.ts";
import { reading } from "../imports/db.ts";
import { homeOf, type Json, linesOf, parse, plainId, textIn, timeOf } from "../imports/shared.ts";
import type { ChatLine, FoundChat } from "./chat.ts";
import { serverOf } from "./connections.ts";
import { json5 } from "./loose.ts";

const stateDir = (env: NodeJS.ProcessEnv) => env.OPENCLAW_STATE_DIR || join(homeOf(env), env.OPENCLAW_PROFILE && env.OPENCLAW_PROFILE !== "default" ? `.openclaw-${env.OPENCLAW_PROFILE}` : ".openclaw");
/** Whether it is there and was used: its settings, or a workspace, by their names alone. An empty folder is none. */
export const hasOpenClaw = (env: NodeJS.ProcessEnv) => existsSync(join(stateDir(env), "openclaw.json")) || existsSync(join(stateDir(env), "workspace", "SOUL.md"));

const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const words = (v: unknown) => (typeof v === "string" ? v : "");
const MARKS = ["SOUL.md", "AGENTS.md", "IDENTITY.md", "MEMORY.md", "USER.md"];

/** A job's time as one of ours, or nothing when ours can't say it. */
export function openclawWhen(raw: unknown): KitWhen | undefined {
  const s = obj(raw);
  if (s.kind === "every") {
    const m = Number(s.everyMs) / 60_000;
    return Number.isInteger(m) && m >= 60 && m <= 1440 ? { kind: "every", minutes: m } : undefined;
  }
  if (s.kind !== "cron") return undefined;
  // Six parts begin with the second: on the minute it is the same time in five.
  const w = cronWhen(words(s.expr).trim().replace(/^0\s+(?=(?:\S+\s+){4}\S+$)/, ""));
  return w?.kind === "daily" && knownZone(s.tz) ? { ...w, zone: s.tz } : w;
}

/** The facts in one of its Markdown files, a line each: its headings, notes to the writer and names with nothing after them are none. */
function facts(text: string): string[] {
  const { body } = frontmatter(text);
  return body
    .replace(/<!--[\s\S]*?-->/g, "")
    .split("\n")
    .map((l) => l.replace(/^\s*(?:[-*+]|\d+\.)\s+/, "").replace(/\*\*|__/g, "").trim())
    .filter((l) => l && !/^(?:#|---|```|_.*_$|\(.*\)$)/.test(l) && !/^[^:]{1,40}:$/.test(l));
}

/** The words of a message as the person wrote them, without what OpenClaw put before them ("[WhatsApp +1555 Mon 2026-01-05 16:26:34 PST]"), or "" for one that is its own. */
export function openclawSaid(who: "you" | "bot", text: string): string {
  if (who === "bot") return /^\s*(?:NO_REPLY|HEARTBEAT_OK)\s*$/.test(text) ? "" : text;
  const own = text.replace(/^(?:[^\n]*\(untrusted[^\n]*\):?\s*```[a-z]*\n[\s\S]*?\n```\s*)+/i, "").replace(/^\[[^\]\n]*\b\d{4}-\d{2}-\d{2}[^\]\n]*\]\s*/, "");
  return /^\s*(?:System:|\[cron:|Read HEARTBEAT\.md|<[a-z_-]+>)/i.test(own) ? "" : own;
}

function lineOf(e: Json | null): ChatLine | undefined {
  const m = obj(e?.message);
  const who = m.role === "user" ? "you" : m.role === "assistant" ? "bot" : undefined;
  if (e?.type !== "message" || !who) return undefined;
  const text = openclawSaid(who, textIn(m.content)).trim();
  return text ? { who, text, at: timeOf(m.timestamp ?? e.timestamp) || timeOf(e.timestamp) } : undefined;
}

/** What each packed event may come to, by OpenClaw's own limit on it. */
const EVENT_MAX = 4_194_304;
/** What the list of an agent's conversations may come to. */
const LIST_MAX = 32 * 1024 * 1024;
/** The agent's main conversation: the one it has with its owner. A group's, a scheduled run's and a sub-agent's are none of it. */
async function chatOf(dir: string, id: string): Promise<FoundChat | null | undefined> {
  const kept = await reading(join(dir, "agents", id, "agent", "openclaw-agent.sqlite"), (db) => {
    if (!db.columns("session_nodes").has("current_session_id") || !db.columns("transcript_events").has("event_json")) throw new Error("not the shape we know");
    const at = db.get("SELECT current_session_id AS id FROM session_nodes WHERE session_key = ?", `agent:${id}:main`);
    if (!at) return undefined;
    const packed = db.columns("transcript_events").has("event_zstd") ? "e.event_zstd" : "NULL";
    // The way the conversation really went, where it was taken back and said again; else as it was written.
    const active = db.columns("session_transcript_active_events").has("event_seq") ? db.all(`SELECT e.event_json AS json, ${packed} AS zstd FROM session_transcript_active_events a JOIN transcript_events e ON e.session_id = a.session_id AND e.seq = a.event_seq WHERE a.session_id = ? ORDER BY a.active_position DESC LIMIT 6000`, words(at.id)) : [];
    const rows = active.length ? active : db.all(`SELECT e.event_json AS json, ${packed} AS zstd FROM transcript_events e WHERE e.session_id = ? ORDER BY e.seq DESC LIMIT 6000`, words(at.id));
    return rows.reverse().flatMap((r) => {
      try {
        return lineOf(parse(typeof r.json === "string" ? r.json : r.zstd instanceof Uint8Array ? zstdDecompressSync(r.zstd, { maxOutputLength: EVENT_MAX }).toString("utf8") : "")) ?? [];
      } catch {
        return [];
      }
    });
  });
  if (kept === null) return null;
  if (kept?.length) return { title: "", lines: kept };
  // Before SQLite: a list of the conversations, and a file for each.
  const t = folderTree(join(dir, "agents", id, "sessions"));
  // The list keeps a record of every conversation it ever had, so it outgrows what a file of words here may be.
  const list = join(dir, "agents", id, "sessions", "sessions.json");
  const main = t.has("sessions.json") && statSync(list).size <= LIST_MAX ? obj(obj(parse(readFileSync(list, "utf8")))[`agent:${id}:main`]).sessionId : undefined;
  if (!plainId(main) || !t.has(`${main}.jsonl`)) return undefined;
  const lines: ChatLine[] = [];
  for await (const l of linesOf(join(dir, "agents", id, "sessions", `${main}.jsonl`), 64 * 1024 * 1024)) {
    const one = lineOf(parse(l));
    if (one) lines.push(one);
  }
  return lines.length ? { title: "", lines } : undefined;
}

type Job = { agent: string; job: Json };
async function jobsOf(dir: string, t: Tree): Promise<Job[] | null> {
  const kept = await reading(join(dir, "state", "openclaw.sqlite"), (db) => {
    const has = db.columns("cron_jobs");
    if (!has.has("job_json")) return [];
    return db.all(`SELECT job_json AS json, name, agent_id AS agent${has.has("owner_agent_id") ? ", owner_agent_id AS owner" : ""} FROM cron_jobs ORDER BY sort_order LIMIT 400`).map((r) => {
      const job = obj(parse(words(r.json)));
      return { agent: words(r.agent) || words(r.owner) || words(job.agentId), job: { name: r.name, ...job } };
    });
  });
  if (kept === null) return null;
  if (kept?.length) return kept;
  const raw = parse(t.read("cron/jobs.json") ?? "") as Json | unknown[] | null;
  const list = Array.isArray(raw) ? raw : raw?.jobs;
  return (Array.isArray(list) ? list : []).slice(0, 400).map((j) => ({ agent: words(obj(j).agentId), job: obj(j) }));
}

function routineOf(job: Json): KitRoutine | string | undefined {
  const p = obj(job.payload);
  const what = (words(p.message) || words(p.text)).trim();
  const title = words(job.name).trim() || what.split("\n")[0].slice(0, 48);
  if (!title) return undefined;
  const runs = p.kind === "command" || p.kind === "script" || Boolean(obj(job.trigger).script);
  const when = openclawWhen(job.schedule);
  if (when && what && !runs) return { title, what, when };
  return `The routine “${title.slice(0, 60)}” can't move: ${runs ? "it runs a script there" : "it doesn't run at a time Liner Code has"}. Set it up again on the bot's page.`;
}

/** Every agent OpenClaw has here. */
export async function openclawBots(env: NodeJS.ProcessEnv, c: Count): Promise<{ found: Found[]; left: string[]; passed: string[] }> {
  const dir = stateDir(env);
  const t = folderTree(dir, c);
  const left: string[] = [];
  const passed: string[] = [];
  let config: Json = {};
  const own = env.OPENCLAW_CONFIG_PATH || join(dir, "openclaw.json");
  try {
    const size = statSync(own, { throwIfNoEntry: false })?.size ?? 0;
    if (size > IMPORT_TEXT_MAX) throw new Error("too long");
    if (size) config = obj(json5(folderTree(join(own, ".."), c).read(basename(own)) ?? "{}"));
  } catch {
    left.push("OpenClaw's settings couldn't be read, so its connections and any agents it keeps elsewhere aren't here.");
  }
  const agents = obj(config.agents);
  const list: { id: string; a: Json }[] = Array.isArray(agents.list) ? agents.list.map((a) => ({ id: words(obj(a).id), a: obj(a) })) : Object.entries(obj(agents.entries)).map(([id, a]) => ({ id, a: obj(a) }));
  const all = list.filter((x) => /^[a-z0-9][\w-]{0,63}$/i.test(x.id)).slice(0, 60);
  const main = all.find((x) => x.a.default === true)?.id ?? (all.some((x) => x.id === "main") || !all.length ? "main" : all[0].id);
  if (!all.length) all.push({ id: "main", a: {} });
  const mcp = obj(obj(config.mcp).servers);
  const servers = Object.entries(mcp).slice(0, 40).flatMap(([name, x]) => serverOf(name, x) ?? []);
  const jobs = await jobsOf(dir, t);
  if (jobs === null) left.push("OpenClaw's routines can't be read right now. Quit OpenClaw and read the bots in again to bring them.");
  const at = (p: string) => (p.startsWith("~/") ? join(homeOf(env), p.slice(2)) : p);
  const found: Found[] = [];
  for (const { id, a } of all) {
    const folder = at(words(a.workspace)) || (id === main ? at(words(obj(agents.defaults).workspace)) || join(dir, "workspace") : join(dir, `workspace-${id}`));
    const w = folderTree(folder, c);
    if (!MARKS.some((m) => w.has(m))) continue;
    const said: string[] = [];
    const named = /^[-*\s]*(?:\*\*)?name(?:\*\*)?\s*:(?:\*\*)?[ \t]*(\S[^\n]*)$/im.exec(w.read("IDENTITY.md") ?? "")?.[1].replace(/[*_`]/g, "").trim();
    const soul = frontmatter(w.read("SOUL.md") ?? "").body;
    const rules = frontmatter(w.read("AGENTS.md") ?? "").body;
    const skills: SkillDraft[] = [];
    // The rules of a workspace are half about OpenClaw's own files, so beside a job of its own they come as a skill, read only when they are wanted.
    if (soul && rules) skills.push({ name: "How it worked in OpenClaw", when: "a piece of work is one you did in OpenClaw before, and you need the rules you had there", text: rules });
    const seen = new Set<string>();
    for (const [tree, under] of [[w, "skills"], [t, "skills"]] as const)
      for (const d of tree.dirs(under)) {
        if (seen.has(d) || !tree.has(`${under}/${d}/SKILL.md`)) continue;
        seen.add(d);
        const { head, body } = frontmatter(tree.read(`${under}/${d}/SKILL.md`) ?? "");
        if (!body) continue;
        skills.push({ name: head.name || d, when: head.description ?? "", text: body });
        if (tree.dirs(`${under}/${d}`).length) said.push(`“${head.name || d}” comes as its instructions only: the scripts and files beside it stay in OpenClaw.`);
      }
    const routines: KitRoutine[] = [];
    for (const j of (jobs ?? []).filter((x) => (x.agent || main) === id)) {
      const r = routineOf(j.job);
      if (typeof r === "string") said.push(r);
      else if (r) routines.push(r);
    }
    if (w.files("memory").some((f) => f.endsWith(".md"))) said.push("Its daily notes stay in OpenClaw. What it keeps for good came as memories.");
    const chat = await chatOf(dir, id);
    if (chat === null) said.push("Its chat can't be read right now. Quit OpenClaw and read the bots in again to bring it.");
    found.push({ app: "openclaw", name: words(a.name) || words(obj(a.identity).name) || (named && !/^\(/.test(named) ? named : "") || (id === "main" ? "OpenClaw" : id), job: soul || rules, skills, memory: [...facts(w.read("MEMORY.md") ?? ""), ...facts(w.read("USER.md") ?? "").map((x) => `About the person: ${x}`)], routines, servers, ...(chat ? { chat } : {}), left: said });
    passed.push(...w.passed);
  }
  return { found, left, passed: [...passed, ...t.passed] };
}

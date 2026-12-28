/*
  Hermes's sessions: its database (<home>/state.db), and from before it JSON files in <home>/sessions. Offered are the ones the person
  had with it at a desk: a scheduled run, a sub-agent and a chat on a messenger are none of these. A session Hermes compressed goes
  on in a new one that names it as its parent: the new one is the session.
*/
import { basename, join } from "node:path";
import { reading, type Reading, type Row } from "./db.ts";
import { tellPlain } from "./opencode.ts";
import { cachedHead, each, homeOf, linerOwn, linesOf, newest, parse, plainId, reals, textIn, timeOf, titleOf, under, yours, type Ask, type Dated, type Json, type Past, type Read, type Telling } from "./shared.ts";
import { stepOf } from "./tool-steps.ts";

const homeOfHermes = (env: NodeJS.ProcessEnv) => env.HERMES_HOME || join(homeOf(env), ".hermes");
/** Where a session was had. "acp" is another app that ran Hermes: only what Liner Code doesn't know as its own is left of those. */
const SOURCES = ["desktop", "local", "gui", "oneshot", "cli", "tui", "acp"];

/** A message's words: Hermes marks a list of parts (words and pictures) as JSON with a prefix no text starts with. */
const words = (content: unknown) => (typeof content !== "string" ? "" : content.startsWith("\0json:") ? textIn(parse(content.slice(6))) : content);
/** Rows Hermes wrote as yours that you didn't: a background job's end, a switch of model. Its own mark says which. */
const theirs = (kind: unknown) => typeof kind === "string" && kind !== "" && kind !== "steer";

/** Only what still stands: compacted away from the model it was still said, taken back by a rewind it wasn't. */
const stands = (has: Set<string>) => (has.has("active") ? ` AND (coalesce(active, 1) = 1${has.has("compacted") ? " OR coalesce(compacted, 0) = 1" : ""})` : "");

async function inDatabase(db: Reading): Promise<Past[]> {
  const has = db.columns("sessions");
  const says = db.columns("messages");
  if (!has.has("source") || !says.has("role")) throw new Error("not the shape we know");
  const where = [`s.source IN (${SOURCES.map(() => "?").join(", ")})`, ...["hidden", "archived"].filter((c) => has.has(c)).map((c) => `coalesce(s.${c}, 0) = 0`)];
  if (has.has("parent_session_id") && has.has("end_reason")) {
    where.push("(s.parent_session_id IS NULL OR (SELECT p.end_reason FROM sessions p WHERE p.id = s.parent_session_id) IN ('compression', 'branched'))");
    where.push("NOT (s.end_reason IS 'compression' AND EXISTS (SELECT 1 FROM sessions c WHERE c.parent_session_id = s.id))");
  }
  const at = [...(has.has("last_activity_at") ? ["s.last_activity_at"] : []), "s.started_at"].join(", ");
  const rows: Row[] = [];
  await db.each(
    `SELECT s.id AS id, ${has.has("cwd") ? "s.cwd" : "NULL"} AS cwd, ${has.has("title") ? "s.title" : "NULL"} AS title, ${has.has("last_activity_at") ? `coalesce(${at})` : at} AS at FROM sessions s WHERE ${where.join(" AND ")} AND EXISTS (SELECT 1 FROM messages m WHERE m.session_id = s.id AND m.role = 'user')`,
    SOURCES,
    (r) => void rows.push(r),
  );
  const kind = says.has("display_kind") ? "display_kind" : "NULL";
  const onDisk = reals();
  const out: Past[] = [];
  for (const [i, r] of rows.entries()) {
    if (i % 50 === 49) await new Promise((go) => setImmediate(go));
    if (!plainId(r.id)) continue;
    const first = db.all(`SELECT content, ${kind} AS kind FROM messages WHERE session_id = ? AND role = 'user'${stands(says)} ORDER BY id LIMIT 8`, r.id).filter((m) => !theirs(m.kind)).map((m) => words(m.content)).find(yours);
    if (!first || linerOwn(first)) continue;
    out.push({ tool: "hermes", id: r.id, title: titleOf(typeof r.title === "string" && r.title.trim() ? r.title : first), at: timeOf(r.at), cwd: await onDisk(typeof r.cwd === "string" ? r.cwd : "") });
  }
  return out;
}

const isFile = (n: string) => n.endsWith(".jsonl") || n.endsWith(".json");
async function inFiles(env: NodeJS.ProcessEnv, latest?: number): Promise<Past[]> {
  const onDisk = reals();
  const found = await each(await newest(await under(join(homeOfHermes(env), "sessions"), isFile), latest), 8, async (d: Dated): Promise<Past | null> => {
    const h = await cachedHead(d, async () => {
      const head = { id: basename(d.f).replace(/\.(jsonl|json)$/i, ""), cwd: "", first: "" };
      const see = (o: Json) => {
        if (typeof o.session_id === "string" && o.session_id) head.id = o.session_id;
        else if (typeof o.id === "string" && o.id && !head.cwd) head.id = o.id;
        if (!head.cwd) head.cwd = typeof o.cwd === "string" ? o.cwd : typeof o.directory === "string" ? o.directory : "";
        for (const m of Array.isArray(o.messages) ? (o.messages as Json[]) : [o]) if (!head.first && m?.role === "user" && yours(textIn(m.content ?? m.text))) head.first = textIn(m.content ?? m.text);
      };
      if (d.f.endsWith(".json")) {
        let text = "";
        for await (const line of linesOf(d.f, 64 * 1024 * 1024)) text += `${line}\n`;
        const o = parse(text);
        if (o) see(o);
      } else
        for await (const line of linesOf(d.f, 1024 * 1024)) {
          const o = parse(line);
          if (o) see(o);
          if (head.first && head.cwd) break;
        }
      return head;
    });
    return plainId(h.id) && h.first && !linerOwn(h.first) ? { tool: "hermes", id: h.id, title: titleOf(h.first), at: d.at, cwd: await onDisk(h.cwd) } : null;
  });
  return found.filter((x): x is Past => x !== null);
}

export async function hermesPast({ env, folders, latest }: Ask): Promise<Read> {
  const kept = await reading(join(homeOfHermes(env), "state.db"), inDatabase);
  if (kept === null) return null;
  const have = new Set((kept ?? []).map((x) => x.id));
  // Beside a database the files are its own logs, scheduled runs among them: only a Hermes from before it is read by them.
  const all = [...(kept ?? []), ...(kept ? [] : await inFiles(env, latest)).filter((x) => !have.has(x.id))];
  return folders ? all.filter((x) => folders.has(x.cwd)) : all;
}

/** The transcript of the session `id`; false when it isn't there. */
export async function hermesTold(env: NodeJS.ProcessEnv, id: string, cwd: string, t: Telling): Promise<boolean> {
  const told = await reading(join(homeOfHermes(env), "state.db"), async (db) => {
    const s = db.get("SELECT * FROM sessions WHERE id = ?", id);
    if (!s) return false;
    if (typeof s.title === "string") t.named(s.title);
    if (typeof s.model === "string") t.on(s.model);
    const has = db.columns("messages");
    const col = (c: string, or: string) => (has.has(c) ? c : or);
    // A summary is Hermes's own.
    const where = `session_id = ? AND role IN ('user', 'assistant')${stands(has)}${has.has("_compressed_summary") ? " AND coalesce(_compressed_summary, 0) = 0" : ""}`;
    await db.each(`SELECT role, content, tool_calls, timestamp, ${col("display_kind", "NULL")} AS kind FROM messages WHERE ${where} ORDER BY id`, [id], (m) => {
      if (!t.took(String(m.content ?? "").length + String(m.tool_calls ?? "").length)) return false;
      const at = t.when(m.timestamp);
      const text = words(m.content);
      if (m.role === "user") {
        if (!theirs(m.kind) && yours(text)) t.you(text, at);
        return;
      }
      t.says(text, at);
      const calls = typeof m.tool_calls === "string" ? parse(m.tool_calls) : null;
      for (const c of Array.isArray(calls) ? (calls as (Json | null)[]) : []) {
        const f = c?.function as Json | undefined;
        if (typeof f?.name !== "string") continue;
        const { title, kind } = stepOf(f.name, f.arguments, cwd);
        t.did(f.name, kind, title, at);
      }
    });
    return true;
  });
  if (told) return true;
  const [d] = await newest(await under(join(homeOfHermes(env), "sessions"), (n) => isFile(n) && n.includes(id)), 1);
  if (!d) return false;
  if (d.f.endsWith(".json")) {
    let text = "";
    for await (const line of linesOf(d.f, 64 * 1024 * 1024)) text += `${line}\n`;
    const o = parse(text);
    if (o) tellPlain(o, t);
  } else
    for await (const line of linesOf(d.f, Infinity, t.took)) {
      const o = parse(line);
      if (o) tellPlain(o, t);
    }
  return true;
}

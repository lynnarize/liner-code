/*
  OpenCode's sessions: its database (<data>/opencode.db), which has them in two shapes since OpenCode 2: session_v2 with
  session_message (and session_part since 2.6), and session with message and part before it. The same session can be in both. From
  before the database there are JSON files (<data>/storage/session), still read where they hold the conversation themselves.
*/
import { basename, join, resolve } from "node:path";
import { reading, type Reading, type Row } from "./db.ts";
import { cachedHead, each, homeOf, linerOwn, linesOf, newest, parse, plainId, reals, textIn, timeOf, titleOf, under, yours, type Ask, type Dated, type Json, type Past, type Read, type Telling } from "./shared.ts";
import { stepOf } from "./tool-steps.ts";

const dataOf = (env: NodeJS.ProcessEnv) => env.OPENCODE_DATA_DIR || join(env.XDG_DATA_HOME || join(homeOf(env), ".local", "share"), "opencode");
const dbOf = (env: NodeJS.ProcessEnv) => resolve(dataOf(env), env.OPENCODE_DB && env.OPENCODE_DB !== ":memory:" ? env.OPENCODE_DB : "opencode.db");
/** The name a session has until OpenCode or you give it one. */
const UNNAMED = /^(New|Child) session - \d{4}-/;

/** Whether Liner Code ran a session: its rules name Liner's own tools, which nothing else writes. */
function linersRules(permission: unknown) {
  if (typeof permission !== "string" || !permission.includes("liner_")) return false;
  const rules = parse(permission);
  return Array.isArray(rules) && (rules as (Json | null)[]).some((r) => typeof r?.action === "string" && r.action.startsWith("liner_"));
}

const nameOf = (title: unknown, first: string) => (typeof title === "string" && title.trim() && !UNNAMED.test(title) ? titleOf(title) : first ? titleOf(first) : "");

/** The first words you wrote in a session of OpenCode 2's, or of the one before it; "" when you wrote none. */
function firstSaid(db: Reading, two: boolean, id: string): string {
  const texts = two
    ? db.all("SELECT json_extract(data, '$.text') AS text FROM session_message WHERE session_id = ? AND type = 'user' ORDER BY seq LIMIT 5", id)
    : db.all("SELECT json_extract(p.data, '$.text') AS text FROM message m JOIN part p ON p.message_id = m.id WHERE m.session_id = ? AND json_extract(m.data, '$.role') = 'user' AND json_extract(p.data, '$.type') = 'text' AND json_extract(p.data, '$.synthetic') IS NOT 1 ORDER BY m.time_created, m.id, p.id LIMIT 5", id);
  return texts.map((r) => (typeof r.text === "string" ? r.text : "")).find(yours) ?? "";
}

async function inDatabase(db: Reading): Promise<Past[]> {
  const out = new Map<string, Past>();
  const onDisk = reals();
  for (const two of [true, false]) {
    const [sessions, messages] = two ? ["session_v2", "session_message"] : ["session", "message"];
    const has = db.columns(sessions);
    if (!has.has("directory") || !db.columns(messages).size) continue;
    // Only names written here go into the SQL; what a version doesn't have is left out of it.
    const where = [...(has.has("parent_id") ? ["s.parent_id IS NULL"] : []), ...(has.has("time_archived") ? ["s.time_archived IS NULL"] : [])];
    const rows: Row[] = [];
    await db.each(
      `SELECT s.id AS id, s.directory AS directory, s.title AS title, ${has.has("permission") ? "s.permission" : "NULL"} AS permission, coalesce((SELECT max(m.time_created) FROM ${messages} m WHERE m.session_id = s.id), s.time_updated) AS at FROM ${sessions} s WHERE ${[...where, `EXISTS (SELECT 1 FROM ${messages} m WHERE m.session_id = s.id${two ? " AND m.type = 'user'" : ""})`].join(" AND ")}`,
      [],
      (r) => void rows.push(r),
    );
    for (const [i, r] of rows.entries()) {
      if (i % 50 === 49) await new Promise((go) => setImmediate(go));
      if (!plainId(r.id) || out.has(r.id) || linersRules(r.permission)) continue;
      const first = firstSaid(db, two, r.id);
      if (!first || linerOwn(first)) continue;
      out.set(r.id, { tool: "opencode", id: r.id, title: nameOf(r.title, first), at: timeOf(r.at), cwd: await onDisk(typeof r.directory === "string" ? r.directory : "") });
    }
  }
  return [...out.values()];
}

/** One JSON file of the old kind, whole: only what the file itself says is read, so an info file with no messages of its own isn't offered as an empty session. */
const whole = async (f: string) => {
  let text = "";
  for await (const line of linesOf(f, 64 * 1024 * 1024)) text += `${line}\n`;
  return parse(text);
};
async function inFiles(env: NodeJS.ProcessEnv, latest?: number): Promise<Past[]> {
  const onDisk = reals();
  const found = await each(await newest(await under(join(dataOf(env), "storage", "session"), (n) => n.endsWith(".json")), latest), 8, async (d: Dated): Promise<Past | null> => {
    const h = await cachedHead(d, async () => {
      const o = await whole(d.f);
      const first = Array.isArray(o?.messages) ? (o.messages as Json[]).filter((m) => m?.role === "user").map((m) => textIn(m.content ?? m.parts ?? m.text)).find(yours) : undefined;
      return { id: typeof o?.id === "string" ? o.id : basename(d.f, ".json"), cwd: typeof o?.directory === "string" ? o.directory : typeof o?.cwd === "string" ? o.cwd : "", first: first ?? "" };
    });
    return plainId(h.id) && h.first && !linerOwn(h.first) ? { tool: "opencode", id: h.id, title: titleOf(h.first), at: d.at, cwd: await onDisk(h.cwd) } : null;
  });
  return found.filter((x): x is Past => x !== null);
}

export async function opencodePast({ env, folders, latest }: Ask): Promise<Read> {
  const kept = await reading(dbOf(env), inDatabase);
  if (kept === null) return null;
  const have = new Set((kept ?? []).map((x) => x.id));
  const all = [...(kept ?? []), ...(await inFiles(env, latest)).filter((x) => !have.has(x.id))];
  return folders ? all.filter((x) => folders.has(x.cwd)) : all;
}

const modelOf = (m: Json | undefined) => (typeof m?.providerID === "string" && typeof (m.id ?? m.modelID) === "string" ? `${m.providerID}/${m.id ?? m.modelID}` : "");

/** The transcript of the session `id`; false when it isn't there. */
export async function opencodeTold(env: NodeJS.ProcessEnv, id: string, cwd: string, t: Telling): Promise<boolean> {
  const part = (p: Json | null, at: number) => {
    if (!p) return;
    if (p.type === "text" && typeof p.text === "string") t.says(p.text, at);
    else if (p.type === "tool") {
      const name = typeof p.name === "string" ? p.name : typeof p.tool === "string" ? p.tool : "tool";
      const { title, kind } = stepOf(name, (p.state as Json | undefined)?.input, cwd);
      t.did(name, kind, title, at);
    }
  };
  const told = await reading(dbOf(env), async (db) => {
    if (db.columns("session_v2").size && db.get("SELECT 1 AS one FROM session_v2 WHERE id = ?", id)) {
      const apart = db.columns("session_part").has("ordinal");
      const title = db.get("SELECT title FROM session_v2 WHERE id = ?", id)?.title;
      if (typeof title === "string" && !UNNAMED.test(title)) t.named(title);
      await db.each("SELECT id, type, time_created, data FROM session_message WHERE session_id = ? AND type IN ('user', 'assistant') ORDER BY seq", [id], (r) => {
        if (!t.took(String(r.data).length)) return false;
        const o = parse(String(r.data));
        if (!o) return;
        const at = t.when(r.time_created);
        if (r.type === "user") {
          if (typeof o.text === "string" && yours(o.text)) t.you(o.text, at);
          return;
        }
        t.on(modelOf(o.model as Json | undefined));
        const own = Array.isArray(o.content) ? (o.content as Json[]) : [];
        // Its parts are in a table of their own in the newer shape, and in the message itself in the older.
        if (own.length || !apart) for (const p of own) part(p, at);
        else for (const x of db.all("SELECT data FROM session_part WHERE session_id = ? AND message_id = ? ORDER BY ordinal", id, String(r.id))) if (t.took(String(x.data).length)) part(parse(String(x.data)), at);
      });
      return true;
    }
    if (!db.columns("session").size || !db.columns("part").size) return false;
    const s = db.get("SELECT title FROM session WHERE id = ?", id);
    if (!s) return false;
    if (typeof s.title === "string" && !UNNAMED.test(s.title)) t.named(s.title);
    await db.each("SELECT id, time_created, data FROM message WHERE session_id = ? ORDER BY time_created, id", [id], (r) => {
      const o = parse(String(r.data));
      if (!o) return;
      const at = t.when(r.time_created);
      const held = db.all("SELECT data FROM part WHERE message_id = ? ORDER BY id", String(r.id)).map((x) => String(x.data));
      if (!t.took(held.reduce((n, x) => n + x.length, 0))) return false;
      const parts = held.map(parse);
      if (o.role === "user") {
        const text = parts.filter((p) => p?.type === "text" && !p.synthetic && typeof p.text === "string").map((p) => String(p!.text)).join("\n");
        if (yours(text)) t.you(text, at);
      } else if (o.role === "assistant") {
        t.on(modelOf(o));
        for (const p of parts) part(p, at);
      }
    });
    return true;
  });
  if (told) return true;
  const [d] = await newest(await under(join(dataOf(env), "storage", "session"), (n) => n.endsWith(".json") && n.includes(id)), 1);
  const o = d && (await whole(d.f));
  if (!o) return false;
  tellPlain(o, t);
  return true;
}

/** A conversation saved as one object, or one of its messages: what a JSON file of OpenCode's or Hermes's holds. */
export function tellPlain(o: Json, t: Telling) {
  if (typeof o.title === "string") t.named(o.title);
  if (typeof o.model === "string") t.on(o.model);
  for (const m of Array.isArray(o.messages) ? (o.messages as Json[]) : [o]) {
    if (!m || typeof m !== "object") continue;
    if (typeof m.model === "string") t.on(m.model);
    const at = t.when(m.timestamp ?? m.createdAt);
    const text = textIn(m.content ?? m.parts ?? m.text);
    if (m.role === "user" && yours(text)) t.you(text, at);
    else if (m.role === "assistant") t.says(text, at);
  }
}

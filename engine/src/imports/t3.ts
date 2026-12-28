/*
  T3 Code's sessions: its database (<home>/userdata/statev2.sqlite). T3 Code runs the other tools, so each of its sessions names the
  tool that ran it and that tool's own id, and carries on there. Its transcript is read from that tool, and from T3 Code's own copy
  only where the tool has let go of it.
*/
import { join } from "node:path";
import type { ImportTool } from "../../../contracts/src/index.ts";
import { reading, type Row } from "./db.ts";
import { homeOf, linerOwn, plainId, reals, timeOf, titleOf, yours, type Past, type Telling } from "./shared.ts";

const dbOf = (env: NodeJS.ProcessEnv) => join(env.T3CODE_HOME || join(homeOf(env), ".t3"), "userdata", "statev2.sqlite");
/** The tools it runs that Liner Code carries a session on in; another one's is left out. */
const TOOLS: Record<string, ImportTool> = { claudeAgent: "claude", codex: "codex", opencode: "opencode", hermes: "hermes" };

export type T3Past = {
  sessions: Past[];
  /** Every tool session T3 Code ever ran ("<tool>:<id>"), its archived and deleted ones too: none of them is offered again as the tool's own. */
  ran: Set<string>;
};

/** Undefined with no T3 Code here, null when its database can't be read now. */
export async function t3Past(env: NodeJS.ProcessEnv): Promise<T3Past | null | undefined> {
  return reading(dbOf(env), async (db) => {
    const ran = new Set<string>();
    const native = new Map<string, { tool: ImportTool; id: string }>();
    await db.each("SELECT provider_thread_id AS own, json_extract(payload_json, '$.nativeThreadRef.driver') AS driver, json_extract(payload_json, '$.nativeThreadRef.nativeId') AS id FROM orchestration_v2_projection_provider_threads", [], (r) => {
      const tool = Object.hasOwn(TOOLS, String(r.driver)) ? TOOLS[String(r.driver)] : undefined;
      if (!tool || !plainId(r.id)) return;
      ran.add(`${tool}:${r.id}`);
      native.set(String(r.own), { tool, id: r.id });
    });
    const rows: Row[] = [];
    await db.each(
      `SELECT t.thread_id AS own, t.title AS title, t.active_provider_thread_id AS active, coalesce(json_extract(t.payload_json, '$.worktreePath'), p.workspace_root) AS cwd,
        coalesce((SELECT max(m.created_at) FROM orchestration_v2_projection_messages m WHERE m.thread_id = t.thread_id), t.updated_at) AS at,
        (SELECT json_extract(m.payload_json, '$.text') FROM orchestration_v2_projection_messages m WHERE m.thread_id = t.thread_id AND m.role = 'user' ORDER BY m.created_at LIMIT 1) AS first
        FROM orchestration_v2_projection_threads t LEFT JOIN projection_projects p ON p.project_id = t.project_id WHERE t.deleted_at IS NULL AND t.archived_at IS NULL`,
      [],
      (r) => void rows.push(r),
    );
    const onDisk = reals();
    const sessions: Past[] = [];
    for (const r of rows) {
      const n = native.get(String(r.active));
      const first = typeof r.first === "string" ? r.first : "";
      if (!n || !first.trim() || linerOwn(first)) continue;
      sessions.push({ ...n, title: titleOf(typeof r.title === "string" && r.title.trim() ? r.title : first), at: timeOf(r.at), cwd: await onDisk(typeof r.cwd === "string" ? r.cwd : "") });
    }
    return { sessions, ran };
  });
}

/** What T3 Code kept of the session that a tool has under `id`: its messages alone. False when it isn't there. */
export async function t3Told(env: NodeJS.ProcessEnv, tool: ImportTool, id: string, t: Telling): Promise<boolean> {
  const told = await reading(dbOf(env), async (db) => {
    const drivers = Object.keys(TOOLS).filter((d) => TOOLS[d] === tool);
    const own = db.get("SELECT t.thread_id AS own, t.title AS title FROM orchestration_v2_projection_threads t JOIN orchestration_v2_projection_provider_threads q ON q.provider_thread_id = t.active_provider_thread_id WHERE json_extract(q.payload_json, '$.nativeThreadRef.nativeId') = ? AND json_extract(q.payload_json, '$.nativeThreadRef.driver') = ?", id, drivers[0]);
    if (!own) return false;
    if (typeof own.title === "string") t.named(own.title);
    await db.each("SELECT role, created_at, json_extract(payload_json, '$.text') AS text FROM orchestration_v2_projection_messages WHERE thread_id = ? ORDER BY created_at, message_id", [String(own.own)], (m) => {
      if (!t.took(String(m.text ?? "").length)) return false;
      const at = t.when(m.created_at);
      if (typeof m.text !== "string") return;
      if (m.role === "user" && yours(m.text)) t.you(m.text, at);
      else if (m.role === "assistant") t.says(m.text, at);
    });
    return true;
  });
  return told === true;
}

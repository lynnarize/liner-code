/*
  Codex's sessions: <home>/sessions/YYYY/MM/DD/rollout-*.jsonl, or .jsonl.zst once Codex packed an older one, each starting with its
  id and folder. Archived ones are in a folder beside it, so they are never seen here.
*/
import { join } from "node:path";
import { cachedHead, each, homeOf, linerOwn, linesOf, newest, parse, plainId, ran, reals, titleOf, under, yours, type Ask, type Dated, type Json, type Past, type Telling } from "./shared.ts";

const homeOfCodex = (env: NodeJS.ProcessEnv) => env.CODEX_HOME || join(homeOf(env), ".codex");
const ROLLOUT = /^rollout-.*\.jsonl(\.zst)?$/;
/** How far into a rollout its first message is looked for, unpacked: its instructions and tools come first, whole. */
const HEAD_MAX = 8 * 1024 * 1024;

/** What a message says. What the editor or the desktop app put over your words (the open file, the files you named) comes off, as they put your words under a heading of their own. */
function said(p: Json) {
  const text = Array.isArray(p.content) ? (p.content as Json[]).flatMap((b) => (typeof b?.text === "string" ? [b.text] : [])).join("\n") : "";
  if (p.role !== "user" || !/^\s*# (Context from my IDE setup|Files mentioned by the user):/.test(text)) return text;
  const at = text.search(/^## My request for Codex:\s*$/m);
  return at < 0 ? text : text.slice(text.indexOf("\n", at) + 1).trim();
}

type Head = { id: string; cwd: string; first: string; by: string; aside: boolean };
async function headOf(d: Dated): Promise<Head> {
  const h: Head = { id: "", cwd: "", first: "", by: "", aside: false };
  for await (const line of linesOf(d.f, HEAD_MAX)) {
    const o = parse(line);
    const p = o?.payload as Json | undefined;
    if (o?.type === "session_meta" && p && !h.id) {
      if (plainId(p.id)) h.id = p.id;
      if (typeof p.cwd === "string") h.cwd = p.cwd;
      if (typeof p.originator === "string") h.by = p.originator;
      // A sub-agent's or the approver's own (its source says so), or a script's `codex exec`: no session you had.
      h.aside = (p.source !== null && typeof p.source === "object") || p.source === "exec" || p.thread_source === "subagent";
      if (h.aside) break;
    } else if (o?.type === "response_item" && p?.type === "message" && p.role === "user" && yours(said(p))) {
      h.first = said(p);
      break;
    }
  }
  return h;
}

/** The names you or Codex gave its sessions, by id. */
async function names(home: string) {
  const out = new Map<string, string>();
  for await (const line of linesOf(join(home, "session_index.jsonl"), HEAD_MAX)) {
    const o = parse(line);
    if (typeof o?.id === "string" && typeof o.thread_name === "string" && o.thread_name.trim()) out.set(o.id, o.thread_name.trim());
  }
  return out;
}

/** Codex's sessions, with who started each (`by`), so the ones another app ran can be told apart. Its tree is walked once, whatever the number of folders. */
export async function codexPast({ env, folders, latest }: Ask): Promise<(Past & { by: string })[]> {
  const home = homeOfCodex(env);
  const files = await newest(await under(join(home, "sessions"), (n) => ROLLOUT.test(n)), latest);
  if (!files.length) return [];
  const called = await names(home);
  const onDisk = reals();
  const found = await each(files, 8, async (d) => {
    const h = await cachedHead(d, () => headOf(d));
    // Liner Code's own, whatever became of the session here: what you deleted, a check, a helper.
    if (!h.id || h.aside || h.by === "liner-code" || !h.first || linerOwn(h.first)) return null;
    const cwd = await onDisk(h.cwd);
    if (folders && !folders.has(cwd)) return null;
    return { tool: "codex" as const, id: h.id, title: titleOf(called.get(h.id) ?? h.first), at: d.at, cwd, by: h.by };
  });
  // A session carried on in a rollout of its own has the same id twice: the newest is it.
  const seen = new Set<string>();
  return found.filter((x) => x !== null).filter((x) => !seen.has(x.id) && seen.add(x.id));
}

/** The transcript of the session `id`, told line by line; false when it isn't there. */
export async function codexTold(env: NodeJS.ProcessEnv, id: string, t: Telling): Promise<boolean> {
  const [d] = await newest(await under(join(homeOfCodex(env), "sessions"), (n) => ROLLOUT.test(n) && n.includes(id)), 1);
  if (!d) return false;
  for await (const line of linesOf(d.f, Infinity, t.took)) {
    const o = parse(line);
    if (!o) continue;
    const at = t.when(o.timestamp);
    const p = (o.payload as Json | undefined) ?? {};
    if (o.type === "turn_context" && typeof p.model === "string") t.on(p.model);
    if (o.type !== "response_item") continue;
    if (p.type === "message" && p.role === "user") {
      if (yours(said(p))) t.you(said(p), at);
    } else if (p.type === "message" && p.role === "assistant") t.says(said(p), at);
    else if (p.type === "function_call" || p.type === "custom_tool_call" || p.type === "local_shell_call") {
      const args = parse(typeof p.arguments === "string" ? p.arguments : "") ?? (p.action as Json | undefined) ?? {};
      const last = Array.isArray(args.command) ? (args.command as unknown[]).at(-1) : (args.cmd ?? args.command);
      const cmd = typeof last === "string" ? last : "";
      const name = typeof p.name === "string" ? p.name : "shell";
      const edits = name === "apply_patch";
      t.did(name, edits ? "edit" : cmd ? "exec" : "other", edits ? "Edit files" : cmd ? ran(cmd) : name, at);
    }
  }
  return true;
}

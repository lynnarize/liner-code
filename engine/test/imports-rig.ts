/*
  A made-up Mac for the imports' tests: a home with every tool's own store in the shape it had on 2026-12-28 (Claude Code's and
  Codex's files, OpenCode's, Hermes's and T3 Code's databases), and an engine that reads them. Nothing in it is anyone's.
*/
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { zstdCompressSync } from "node:zlib";
import type { EngineEvent, ProviderInfo } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { temporary } from "../src/imports.ts";
import { providers, Runtime } from "../src/runtime.ts";
import type { OpenOptions, Provider } from "../src/providers/types.ts";
import { Store } from "../src/store.ts";
import { tmpdir } from "./temp.ts";

// Every folder of a test is a temporary one, which an import leaves out: here only the ones named so are.
temporary.has = (p) => p.includes("/throwaway");

export const MIN = 60_000;
export const T0 = Date.parse("2026-12-20T10:00:00.000Z");
const iso = (at: number) => new Date(at).toISOString();

export function mac() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-imports-")));
  const env = { HOME: home, PATH: "/usr/bin:/bin", GIT_CONFIG_GLOBAL: "/dev/null" } as NodeJS.ProcessEnv;
  const folder = (name: string) => {
    const d = join(home, name);
    mkdirSync(d, { recursive: true });
    return d;
  };
  const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, stdio: "pipe", env: { ...env, GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@b.c", GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@b.c" } }).toString();
  const repo = (name: string) => {
    const d = folder(name);
    git(d, "init", "-q", "-b", "main");
    writeFileSync(join(d, "a.txt"), "a\n");
    git(d, "add", "-A");
    git(d, "commit", "-q", "-m", "one");
    return d;
  };
  /** A Claude Code transcript; its file's own time is `touched`, long after what is in it. */
  const claude = (id: string, cwd: string, text: string, at: number, o: { more?: object[]; entrypoint?: string; touched?: number; answer?: string } = {}) => {
    const dir = join(home, ".claude", "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"));
    mkdirSync(dir, { recursive: true });
    const f = join(dir, `${id}.jsonl`);
    const base = { cwd, sessionId: id, entrypoint: o.entrypoint ?? "cli" };
    writeFileSync(f, [{ type: "user", ...base, timestamp: iso(at - MIN), message: { role: "user", content: text } }, { type: "assistant", ...base, timestamp: iso(at), message: { role: "assistant", model: "claude-opus-5-5", content: [{ type: "text", text: o.answer ?? "Done." }] } }, ...(o.more ?? [])].map((x) => `${JSON.stringify(x)}\n`).join(""));
    if (o.touched) utimesSync(f, new Date(o.touched), new Date(o.touched));
    return f;
  };
  const codex = (id: string, cwd: string, text: string, at: number, o: { zst?: boolean; source?: unknown; by?: string; turns?: number } = {}) => {
    const dir = join(home, ".codex", "sessions", "2026", "12", "20");
    mkdirSync(dir, { recursive: true });
    const f = join(dir, `rollout-2026-12-20-${id}.jsonl${o.zst ? ".zst" : ""}`);
    const lines: object[] = [{ timestamp: iso(at - MIN), type: "session_meta", payload: { id, cwd, originator: o.by ?? "Codex Desktop", source: o.source ?? "vscode", base_instructions: { text: "i".repeat(5000) } } }, { timestamp: iso(at - MIN), type: "turn_context", payload: { model: "gpt-5.5" } }];
    for (let i = 0; i < (o.turns ?? 1); i++) lines.push({ timestamp: iso(at - MIN), type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: i ? `More ${i}` : text }] } }, { timestamp: iso(at), type: "response_item", payload: { type: "function_call", name: "shell", arguments: JSON.stringify({ command: "npm test" }) } }, { timestamp: iso(at), type: "response_item", payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "Passed." }] } });
    const raw = Buffer.from(lines.map((x) => `${JSON.stringify(x)}\n`).join(""));
    writeFileSync(f, o.zst ? zstdCompressSync(raw) : raw);
    utimesSync(f, new Date(at), new Date(at));
    return f;
  };
  const db = (path: string, sql: string) => {
    mkdirSync(join(path, ".."), { recursive: true });
    const d = new DatabaseSync(path);
    d.exec(`PRAGMA journal_mode = WAL; ${sql}`);
    return d;
  };
  let opencodeDb: DatabaseSync | undefined;
  const opencodePath = join(home, ".local", "share", "opencode", "opencode.db");
  const opencode = () =>
    (opencodeDb ??= db(opencodePath, `CREATE TABLE session (id TEXT PRIMARY KEY, parent_id TEXT, directory TEXT, title TEXT, permission TEXT, time_updated INTEGER, time_archived INTEGER);
      CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, data TEXT); CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT, session_id TEXT, data TEXT);
      CREATE TABLE session_v2 (id TEXT PRIMARY KEY, parent_id TEXT, directory TEXT, title TEXT, permission TEXT, time_updated INTEGER, time_archived INTEGER);
      CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, data TEXT);
      CREATE TABLE session_part (message_id TEXT, session_id TEXT, ordinal INTEGER, type TEXT, data TEXT);`));
  /** A session of OpenCode 2's: `apart` keeps its parts in their own table, as from 2.6 on. */
  const open2 = (id: string, cwd: string, text: string, at: number, o: { title?: string; parent?: string; archived?: number; permission?: string; apart?: boolean } = {}) => {
    const d = opencode();
    d.prepare("INSERT INTO session_v2 VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, o.parent ?? null, cwd, o.title ?? null, o.permission ?? null, at + 5 * MIN, o.archived ?? null);
    const say = d.prepare("INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)");
    const parts = [{ type: "reasoning", text: "Hm" }, { type: "tool", name: "read", state: { status: "completed", input: { path: join(cwd, "src/a.ts") } } }, { type: "text", text: "It works." }];
    say.run(`${id}m1`, id, "user", 1, at - MIN, JSON.stringify({ text }));
    say.run(`${id}m2`, id, "assistant", 2, at, JSON.stringify({ model: { id: "glm-5", providerID: "zai" }, content: o.apart ? [] : parts }));
    if (o.apart) for (const [i, p] of parts.entries()) d.prepare("INSERT INTO session_part VALUES (?, ?, ?, ?, ?)").run(`${id}m2`, id, i, p.type, JSON.stringify(p));
  };
  const open1 = (id: string, cwd: string, text: string, at: number) => {
    const d = opencode();
    d.prepare("INSERT INTO session VALUES (?, NULL, ?, ?, NULL, ?, NULL)").run(id, cwd, "New session - 2026-12-20T10:00:00.000Z", at);
    d.prepare("INSERT INTO message VALUES (?, ?, ?, ?)").run(`${id}a`, id, at - MIN, JSON.stringify({ role: "user" }));
    d.prepare("INSERT INTO part VALUES (?, ?, ?, ?)").run(`${id}a1`, `${id}a`, id, JSON.stringify({ type: "text", text }));
    d.prepare("INSERT INTO message VALUES (?, ?, ?, ?)").run(`${id}b`, id, at, JSON.stringify({ role: "assistant", providerID: "zai", modelID: "glm-4" }));
    d.prepare("INSERT INTO part VALUES (?, ?, ?, ?)").run(`${id}b1`, `${id}b`, id, JSON.stringify({ type: "tool", tool: "bash", state: { input: { command: "ls" } } }));
    d.prepare("INSERT INTO part VALUES (?, ?, ?, ?)").run(`${id}b2`, `${id}b`, id, JSON.stringify({ type: "text", text: "Listed." }));
  };
  let hermesDb: DatabaseSync | undefined;
  const hermesPath = join(home, ".hermes", "state.db");
  const hermes = (id: string, cwd: string | null, text: string, at: number, o: { source?: string; title?: string; parent?: string; ended?: string; hidden?: number; archived?: number; kind?: string } = {}) => {
    hermesDb ??= db(hermesPath, `CREATE TABLE sessions (id TEXT PRIMARY KEY, source TEXT, cwd TEXT, title TEXT, model TEXT, started_at REAL, last_activity_at REAL, message_count INTEGER, hidden INTEGER, archived INTEGER, parent_session_id TEXT, end_reason TEXT);
      CREATE TABLE messages (id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT, tool_calls TEXT, tool_name TEXT, timestamp REAL, active INTEGER, compacted INTEGER, _compressed_summary INTEGER, display_kind TEXT);`);
    hermesDb.prepare("INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?, ?, 2, ?, ?, ?, ?)").run(id, o.source ?? "desktop", cwd, o.title ?? null, "nous/hermes-5", at / 1000 - 60, at / 1000, o.hidden ?? 0, o.archived ?? 0, o.parent ?? null, o.ended ?? null);
    const say = hermesDb.prepare("INSERT INTO messages (session_id, role, content, tool_calls, timestamp, active, compacted, _compressed_summary, display_kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
    say.run(id, "user", text, null, at / 1000 - 60, 1, 0, 0, o.kind ?? null);
    say.run(id, "assistant", "Looked.", JSON.stringify([{ function: { name: "terminal", arguments: JSON.stringify({ command: "git status" }) } }]), at / 1000, 1, 0, 0, null);
    say.run(id, "assistant", "A summary Hermes made for itself", null, at / 1000, 1, 0, 1, null);
    say.run(id, "user", "Taken back", null, at / 1000, 0, 0, 0, null);
  };
  let t3Db: DatabaseSync | undefined;
  const t3Path = join(home, ".t3", "userdata", "statev2.sqlite");
  const t3 = (own: string, cwd: string, title: string, at: number, native: { driver: string; id: string }, o: { archived?: boolean; worktree?: string } = {}) => {
    t3Db ??= db(t3Path, `CREATE TABLE projection_projects (project_id TEXT PRIMARY KEY, workspace_root TEXT);
      CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT PRIMARY KEY, project_id TEXT, title TEXT, active_provider_thread_id TEXT, updated_at TEXT, archived_at TEXT, deleted_at TEXT, payload_json TEXT);
      CREATE TABLE orchestration_v2_projection_provider_threads (provider_thread_id TEXT PRIMARY KEY, thread_id TEXT, payload_json TEXT);
      CREATE TABLE orchestration_v2_projection_messages (message_id TEXT PRIMARY KEY, thread_id TEXT, role TEXT, created_at TEXT, payload_json TEXT);`);
    t3Db.prepare("INSERT OR IGNORE INTO projection_projects VALUES (?, ?)").run(cwd, cwd);
    t3Db.prepare("INSERT INTO orchestration_v2_projection_threads VALUES (?, ?, ?, ?, ?, ?, NULL, ?)").run(own, cwd, title, `${own}p`, iso(at + 9 * MIN), o.archived ? iso(at) : null, JSON.stringify({ worktreePath: o.worktree ?? null }));
    t3Db.prepare("INSERT INTO orchestration_v2_projection_provider_threads VALUES (?, ?, ?)").run(`${own}p`, own, JSON.stringify({ nativeThreadRef: { driver: native.driver, nativeId: native.id } }));
    const say = t3Db.prepare("INSERT INTO orchestration_v2_projection_messages VALUES (?, ?, ?, ?, ?)");
    say.run(`${own}1`, own, "user", iso(at - MIN), JSON.stringify({ text: "Asked in T3 Code" }));
    say.run(`${own}2`, own, "assistant", iso(at), JSON.stringify({ text: "Kept by T3 Code." }));
  };
  /** The tools quit: their databases are closed, which takes the logs beside them away. */
  const quit = () => {
    for (const d of [opencodeDb, hermesDb, t3Db]) if (d?.isOpen) d.close();
  };
  return { home, env, folder, git, repo, claude, codex, open1, open2, opencode, opencodePath, hermes, hermesPath, t3, t3Path, quit };
}

/** An engine on that Mac, with every tool it could carry a session on with faked: what each was opened with is in `opened`. */
export function engine(m: ReturnType<typeof mac>, at = join(m.home, ".liner-code")) {
  mkdirSync(at, { recursive: true });
  const store = new Store(at);
  const runtime = new Runtime(store, m.env);
  const opened: { tool: string; o: OpenOptions }[] = [];
  /** What each turn was sent, as the tool got it. */
  const told: string[] = [];
  const saved = { ...providers };
  for (const id of ["claude", "codex", "opencode", "hermes"] as const) {
    const info: ProviderInfo = { id, label: id, available: true, adapter: true, login: "", models: [{ id: "zai/glm-5", label: "GLM", description: "" }], supports: { approvals: true, resume: true, effort: true, plan: true } };
    const fake: Provider = {
      id,
      detect: async () => info,
      open: (o) => {
        opened.push({ tool: id, o });
        return { turn: async (text, sink) => (told.push(text), sink.session(o.resume ?? "new-one"), void sink.text("Carried on.")), close: () => {} };
      },
    };
    providers[id] = fake;
  }
  const events: EngineEvent[] = [];
  store.on((e) => void events.push(e));
  const api = createApi(store, runtime, m.env, { library: false, routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {} } as never);
  const call = <T = unknown>(method: string, params: object = {}) => api.call(method as never, params as never) as Promise<T>;
  return { store, runtime, api, call, events, opened, told, restore: () => Object.assign(providers, saved) };
}

export async function until(ok: () => boolean, what: string, ms = 5000) {
  for (const end = Date.now() + ms; !ok(); ) {
    if (Date.now() > end) throw new Error(`waited for: ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

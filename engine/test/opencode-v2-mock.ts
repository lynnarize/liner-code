/*
  A small in-process OpenCode 2 server (`opencode serve`'s /api/* and its /api/event stream) for the OpenCode server driver tests that use it:
  commands, the inbox and history are its state, and each test says what a prompt, a command or an interrupt does.
*/
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { OpenOptions, TurnSink } from "../src/providers/types.ts";

export type Json = Record<string, unknown>;
export type MockReq = { method: string; path: string; query: string; body?: Json };
/** What a test does with a request: true when it answered it itself. */
type Hook = (sid: string, body: Json, res: ServerResponse) => boolean | void;

export const tick = (ms = 15) => new Promise((r) => setTimeout(r, ms));
export async function until(ok: () => boolean, what: string, ms = 3000) {
  for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await tick();
  assert.ok(ok(), what);
}
/** Within `ms`, or says it hung. */
export const settled = (p: Promise<unknown>, ms = 3000) => Promise.race([p.then(() => "ok", (e: Error) => `rejected: ${e.message}`), tick(ms).then(() => "hung")]);

export async function mockOpenCode(password = "pw-secret") {
  const requests: MockReq[] = [];
  const sse = new Set<ServerResponse>();
  let n = 1;
  const auth = `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}`;
  const state = {
    commands: [] as { name: string; description?: string }[],
    active: {} as Record<string, unknown>,
    inbox: {} as Record<string, { id: string }[]>,
    /** Each session's history, newest first. */
    messages: {} as Record<string, { id: string; type: string }[]>,
    /** How long after an interrupt's answer the run it stopped says it is over, in ms. */
    lateMs: 40,
    /** How long the command list takes to come, in ms. */
    commandsMs: 0,
    /** How many times the command list comes empty first, as a server just started gives it. */
    emptyLists: 0,
    /** Lists the command list gives first, in turn, before `commands`. */
    firstLists: [] as { name: string }[][],
  };
  /** `any` sees every request first, answered by the rest when it doesn't. */
  const hooks: { any?: (r: MockReq, res: ServerResponse) => boolean | void; prompt?: Hook; steer?: Hook; command?: Hook; interrupt?: Hook } = {};
  /** The sessions with a run under way, by the events a test sends. */
  const running = new Set<unknown>();
  const emit = (type: string, data: Json) => {
    if (type === "session.execution.started") running.add(data.sessionID);
    else if (/^session\.execution\.(?:succeeded|failed|interrupted)$/.test(type)) running.delete(data.sessionID);
    const line = `data: ${JSON.stringify({ id: `evt_${n++}`, type, data })}\n\n`;
    for (const res of sse) res.write(line);
  };
  const json = (res: ServerResponse, status: number, body?: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(body === undefined ? undefined : JSON.stringify(body));
  };
  const read = (req: IncomingMessage) =>
    new Promise<Json | undefined>((ok) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        try {
          ok(raw ? (JSON.parse(raw) as Json) : undefined);
        } catch {
          ok(undefined);
        }
      });
    });
  /** A prompt OpenCode takes and runs at once: queued, delivered, an answer, done. */
  const answer = (sid: string, id: string, words = "ok") => {
    emit("session.inbox.enqueued", { sessionID: sid, inboxID: id, item: { id } });
    emit("session.inbox.delivered", { sessionID: sid, inboxID: id });
    emit("session.execution.started", { sessionID: sid });
    emit("session.text.delta", { sessionID: sid, assistantMessageID: `a_${id}`, ordinal: 0, delta: words });
    emit("session.execution.succeeded", { sessionID: sid });
  };

  /** An interrupt as 2.6.6 answers one (seen): whether a run was under way, at once, and that run's own word of its end only after it. */
  const stop = (sid: string, res: ServerResponse) => {
    const interrupted = running.delete(sid);
    json(res, 200, { interrupted });
    if (interrupted) setTimeout(() => emit("session.execution.interrupted", { sessionID: sid }), state.lateMs);
  };

  const server = createServer(async (req, res) => {
    if (req.headers.authorization !== auth) return json(res, 401, { error: "unauthorized" });
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const path = url.pathname;
    if (req.method === "GET" && path === "/api/event") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
      res.write(`data: ${JSON.stringify({ id: `evt_${n++}`, type: "server.connected", data: {} })}\n\n`);
      sse.add(res);
      req.on("close", () => sse.delete(res));
      return;
    }
    const body = await read(req);
    requests.push({ method: req.method ?? "GET", path, query: url.search, ...(body !== undefined ? { body } : {}) });
    if (hooks.any?.(requests.at(-1)!, res)) return;
    const at = /^\/api\/session\/([^/]+)(\/.*)?$/.exec(path);
    const sid = at ? decodeURIComponent(at[1]) : "";
    const rest = at?.[2] ?? "";
    if (req.method === "GET" && path === "/api/info") return json(res, 200, { version: "2.4.2", pid: process.pid });
    if (req.method === "GET" && path === "/api/command" && state.commandsMs) await tick(state.commandsMs);
    if (req.method === "GET" && path === "/api/command" && state.firstLists.length) return json(res, 200, { location: { directory: url.searchParams.get("location[directory]") }, data: state.firstLists.shift() });
    if (req.method === "GET" && path === "/api/command" && state.emptyLists > 0) return (state.emptyLists--, json(res, 200, { location: { directory: url.searchParams.get("location[directory]") }, data: [] }));
    if (req.method === "GET" && path === "/api/command") return json(res, 200, { location: { directory: url.searchParams.get("location[directory]") }, data: state.commands });
    if (req.method === "GET" && path === "/api/session/active") return json(res, 200, { data: state.active });
    if (req.method === "GET" && (path === "/api/permission/request" || path === "/api/form" || path === "/api/experimental/job")) return json(res, 200, { data: [] });
    if (req.method === "POST" && path === "/api/session") return json(res, 200, { data: { id: `ses_${n++}`, permissions: body?.permissions ?? [] } });
    if (req.method === "GET" && rest === "/inbox") return json(res, 200, { data: state.inbox[sid] ?? [] });
    const gone = /^\/inbox\/([^/]+)$/.exec(rest);
    if (req.method === "DELETE" && gone) {
      const id = decodeURIComponent(gone[1]);
      const had = (state.inbox[sid] ?? []).some((x) => x.id === id);
      state.inbox[sid] = (state.inbox[sid] ?? []).filter((x) => x.id !== id);
      json(res, 204);
      if (had) emit("session.inbox.cancelled", { sessionID: sid, inboxID: id });
      return;
    }
    if (req.method === "GET" && rest === "/message") return json(res, 200, { data: state.messages[sid] ?? [], cursor: { previous: null, next: null } });
    if (req.method === "POST" && rest === "/prompt") {
      if (body?.delivery === "steer") return hooks.steer?.(sid, body, res) ? undefined : json(res, 200, { data: { id: `msg_${n++}` } });
      if (hooks.prompt?.(sid, body ?? {}, res)) return;
      const id = `msg_${n++}`;
      json(res, 200, { data: { id } });
      answer(sid, id);
      return;
    }
    if (req.method === "POST" && rest === "/command") {
      if (hooks.command?.(sid, body ?? {}, res)) return;
      json(res, 204);
      answer(sid, `msg_${n++}`, `ran /${String(body?.name)}`);
      return;
    }
    if (req.method === "POST" && rest === "/interrupt") {
      if (hooks.interrupt?.(sid, body ?? {}, res)) return;
      stop(sid, res);
      return;
    }
    json(res, 204);
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    password,
    requests,
    state,
    hooks,
    emit,
    answer,
    json,
    /** The text of each prompt sent as a message (not a steer). */
    prompts: () => requests.filter((r) => r.method === "POST" && r.path.endsWith("/prompt") && r.body?.delivery !== "steer").map((r) => String(r.body?.text)),
    close: () => {
      for (const res of sse) res.end();
      sse.clear();
      return new Promise<void>((ok) => server.close(() => ok()));
    },
  };
}

export function recorder() {
  const texts: string[] = [];
  const notices: string[] = [];
  const sink = {
    text: (d: string) => void texts.push(d),
    reasoning: () => {},
    tool: () => {},
    plan: () => {},
    approve: async () => ({ allow: true }),
    ask: async () => null,
    propose: async () => ({ approve: true }),
    usage: () => {},
    session: () => {},
    notice: (m: string) => void notices.push(m),
    error: (m: string) => void notices.push(`ERR:${m}`),
    limited: (m: string) => void notices.push(`LIM:${m}`),
  } as unknown as TurnSink;
  return { sink, texts, notices };
}

export const baseOpts = (cwd: string, extra: Partial<OpenOptions> = {}): OpenOptions => ({ cwd, model: "opencode-go/deepseek-v4.1-flash", effort: "high", access: "auto", soul: "", guard: true, env: { ...process.env }, ...extra }) as OpenOptions;

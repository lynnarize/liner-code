/*
  A small ACP agent for the ACP driver tests that use it: a Node script that answers the handshake, logs every line it gets, and runs the
  test's own lines at the points a test needs. In them: `up(update)` sends a session update, `note(v)` puts a line of its own in the log, `ask(method, params)` asks the
  client and waits for its answer, `wait(ms)`, and `turn`, the number of the prompt under way (1 for the first).
*/
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { acpProvider, type AcpSpec } from "../src/providers/acp.ts";
import type { ApprovalRequest, OpenOptions, ToolUpdate, TurnSink } from "../src/providers/types.ts";
import type { PlanEntry, ProviderInfo, Usage } from "../../contracts/src/index.ts";

export type FakeAgent = {
  /** Its modes, and the one it starts in. */
  modes?: string[];
  start?: string;
  /** More for session/new's answer (configOptions, say). */
  opened?: Record<string, unknown>;
  /** Run once session/new has answered. */
  onNew?: string;
  /** Run as a prompt's work; its answer goes after it. */
  prompt?: string;
  /** Run once a prompt has answered. */
  after?: string;
  /** Run for each request it gets, `m`, before it's answered, with `calls[method]` its count so far: `continue` leaves it unanswered. */
  onRequest?: string;
  /** Reads what it's sent and answers nothing at all. */
  silent?: boolean;
};

export function fakeAgent(f: FakeAgent) {
  const dir = mkdtempSync(join(tmpdir(), "lc-acp-agent-"));
  const file = join(dir, "agent");
  const log = join(dir, "log.jsonl");
  writeFileSync(log, "");
  const modes = f.modes ?? [];
  writeFileSync(
    file,
    f.silent
      ? `#!/usr/bin/env node\nprocess.stdin.on("data", (d) => require("fs").appendFileSync(${JSON.stringify(log)}, d));\n`
      : `#!/usr/bin/env node
const fs = require("fs");
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\\n");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const note = (v) => fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ note: v }) + "\\n");
const up = (u) => send({ method: "session/update", params: { sessionId: "s-1", update: u } });
let seq = 1000;
const waiting = new Map();
const ask = (method, params) => new Promise((r) => { const id = seq++; waiting.set(id, r); send({ id, method, params: { sessionId: "s-1", ...params } }); });
const modes = ${JSON.stringify(modes)};
const modeList = modes.length ? { modes: { currentModeId: ${JSON.stringify(f.start ?? modes[0] ?? "")}, availableModes: modes.map((id) => ({ id, name: id })) } } : {};
let turn = 0;
const calls = {};
let buf = "";
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    fs.appendFileSync(${JSON.stringify(log)}, line + "\\n");
    if (m.id !== undefined && !m.method) { const r = waiting.get(m.id); if (r) { waiting.delete(m.id); r(m.result ?? m.error); } continue; }
    calls[m.method] = (calls[m.method] || 0) + 1;
    ${f.onRequest ?? ""}
    if (m.method === "initialize") send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true } } });
    else if (m.method === "session/new") { send({ id: m.id, result: { sessionId: "s-1", ...modeList, ...${JSON.stringify(f.opened ?? {})} } }); (async () => { ${f.onNew ?? ""} })(); }
    else if (m.method === "session/load") send({ id: m.id, result: { ...modeList } });
    else if (m.method === "session/prompt") { turn++; (async () => { ${f.prompt ?? ""}; send({ id: m.id, result: { stopReason: "end_turn" } }); ${f.after ?? ""} })(); }
    else if (m.id !== undefined && m.method) send({ id: m.id, result: {} });
  }
});
`,
    { mode: 0o755 },
  );
  const read = () =>
    readFileSync(log, "utf8")
      .split("\n")
      .filter(Boolean)
      .flatMap((l) => {
        try {
          return [JSON.parse(l) as { id?: number; method?: string; params?: Record<string, unknown>; result?: Record<string, unknown> }];
        } catch {
          return [];
        }
      });
  /** A session of this agent, as the tool `id` (its spec's knowledge of the agent, if any). */
  const open = (o: Partial<OpenOptions> = {}, spec: Partial<AcpSpec> = {}, id = "acp.fake") => acpProvider(id as ProviderInfo["id"], { label: "Fake", cmd: [file], login: "", ...spec }).open(opts(o));
  return { file, read, open };
}

export const opts = (extra: Partial<OpenOptions> = {}) => ({ cwd: mkdtempSync(join(tmpdir(), "lc-acp-cwd-")), model: "default", effort: "medium", access: "edits", soul: "", guard: true, env: { ...process.env }, ...extra }) as OpenOptions;
export const live = () => new AbortController().signal;
export const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));

/** A turn's sink that keeps what it's given; `allow` answers each card. */
export function recorder(allow = false) {
  const tools: ToolUpdate[] = [];
  const cards: ApprovalRequest[] = [];
  const notices: string[] = [];
  const plans: PlanEntry[][] = [];
  const usages: Partial<Usage>[] = [];
  const sink = {
    text: () => {},
    reasoning: () => {},
    tool: (u: ToolUpdate) => void tools.push(u),
    plan: (e: PlanEntry[]) => void plans.push(e),
    approve: async (r: ApprovalRequest) => (cards.push(r), { allow }),
    ask: async () => null,
    propose: async () => ({ approve: true }),
    usage: (u: Partial<Usage>) => void usages.push(u),
    session: () => {},
    notice: (t: string) => void notices.push(t),
    error: () => {},
    limited: () => {},
  } as unknown as TurnSink;
  return { tools, cards, notices, plans, usages, sink };
}

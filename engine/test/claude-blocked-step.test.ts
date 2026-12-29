/*
  A step Claude Code itself blocks, with nobody asked (auto mode, or a rule): a turn that ends on one asks for the person, and one that found
  another way doesn't. The frames are the SDK's own (system / permission_denied), said by a stand-in for its query()
  (claude-sdk-stand-in.ts). Run with `node --test engine/test/claude-blocked-step.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { blockedOn, emptyUsage } from "../../contracts/src/index.ts";
import { claude } from "../src/providers/claude.ts";
import type { TurnSink } from "../src/providers/types.ts";
import { Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { askWords, markStateOf, statusKind } from "../../ui/src/app/session-state.ts";
import { opts, recorder, result, standIn, tick, until, type Stand } from "./claude-sdk-stand-in.ts";

const call = (id: string, name: string, input: Record<string, unknown>) => ({ type: "assistant", parent_tool_use_id: null, uuid: `a-${id}`, session_id: "s", message: { id: `m-${id}`, role: "assistant", content: [{ type: "tool_use", id, name, input }] } });
const back = (id: string, bad = false) => ({ type: "user", parent_tool_use_id: null, uuid: `r-${id}`, session_id: "s", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "Said.", is_error: bad }] } });
const denied = (id: string, extra: Record<string, unknown> = {}) => ({ type: "system", subtype: "permission_denied", tool_name: "Bash", tool_use_id: id, decision_reason_type: "classifier", decision_reason: "It pushes to production", message: "Permission denied: npm run deploy", uuid: `d-${id}`, session_id: "s", ...extra });
const deploy = (id: string) => [call(id, "Bash", { command: "npm run deploy" }), denied(id), back(id, true)];
const WORDS = "Claude Code blocked “npm run deploy”: It pushes to production";

/** What a turn of these frames is told it ended on. */
async function endsOn(made: Stand[], frames: unknown[], midway?: (s: ReturnType<typeof claude.open>) => void, after: unknown[] = []) {
  const s = claude.open(opts({ access: "auto" }));
  const at = made.length;
  const told: string[] = [];
  const sink: TurnSink = { ...recorder().sink, blocked: (words) => void told.push(words) };
  const over = s.turn("Deploy it", sink, new AbortController().signal);
  await until(() => Boolean(made[at]?.sent.length), "the message went");
  for (const f of frames) made[at].emit(f);
  await tick(20);
  midway?.(s);
  for (const f of after) made[at].emit(f);
  await tick(20);
  made[at].emit(result({ user_message_uuids: made[at].sent.map((x) => x.uuid) }));
  await over;
  await s.close();
  return told;
}

test("A turn that ends on a step Claude Code blocked says which and why; one that got past it, or that you steered on, doesn't", async () => {
  const { made, restore } = standIn();
  try {
    assert.deepEqual(await endsOn(made, deploy("a")), [WORDS]);
    assert.deepEqual(await endsOn(made, [...deploy("a"), call("b", "Read", { file_path: "/tmp/x" }), back("b")]), [WORDS], "looking at a file is no way past it");
    assert.deepEqual(await endsOn(made, [...deploy("a"), call("b", "Bash", { command: "npm run preview" }), back("b", true)]), [WORDS], "nor is a step that failed");
    assert.deepEqual(await endsOn(made, [...deploy("a"), call("b", "Bash", { command: "npm run preview" }), back("b")]), [], "another step went through");
    assert.deepEqual(await endsOn(made, [call("b", "Bash", { command: "ls" }), ...deploy("a"), back("b")]), [WORDS], "one that ran beside it is no way past it");
    assert.deepEqual(await endsOn(made, [denied("x", { agent_id: "agent-1" })]), [], "an agent's goes to whoever sent it");
    assert.deepEqual(await endsOn(made, deploy("a"), (s) => void s.steer!("Skip the deploy")), [], "your words answer it");
    assert.deepEqual(await endsOn(made, deploy("a"), (s) => void s.steer!("Try again"), deploy("c")), [WORDS], "but not one blocked after them");
    assert.deepEqual(await endsOn(made, [call("a", "Bash", { command: "npm run deploy" }), denied("a", { decision_reason: undefined }), back("a", true)]), ["Claude Code blocked “npm run deploy”: Permission denied: npm run deploy"]);
  } finally {
    restore();
  }
});

test("A session whose turn ended on a blocked step needs you until you open it, says what was blocked, and its next turn starts clean", async () => {
  const { made, restore } = standIn();
  try {
    const store = new Store(mkdtempSync(join(tmpdir(), "lc-blocked-")));
    store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-blocked-dir-")), git: false, createdAt: Date.now() });
    store.putThread({ id: "t", projectId: "p", title: "Deploy", agent: "forge", status: "idle", access: "auto", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() } as Thread);
    const runtime = new Runtime(store, process.env);
    runtime.providerInfo = [{ id: "claude", label: "claude", available: true, adapter: true, login: "", models: [{ id: "claude-opus-5-5", label: "Opus", description: "" }], supports: { approvals: true, resume: true } } as unknown as ProviderInfo];
    const told: { kind: string; body: string }[] = [];
    store.on((e) => void (e.type === "notify" && told.push({ kind: e.kind, body: e.body })));
    const turn = async (text: string, frames: unknown[]) => {
      const sent = () => made.reduce((n, m) => n + m.sent.length, 0);
      const was = sent();
      const over = runtime.send("t", text);
      await until(() => sent() > was, "the message went");
      const s = made.at(-1)!;
      for (const f of frames) s.emit(f);
      s.emit(result({ user_message_uuids: [s.sent.at(-1)!.uuid] }));
      await over;
    };
    await turn("Deploy it", deploy("a"));
    let t = store.thread("t");
    assert.equal(t.status, "done", "its turn did end");
    assert.ok(blockedOn(t));
    assert.deepEqual([markStateOf(t), statusKind(t), askWords(t)], ["needs", "needs", WORDS]);
    assert.ok(store.timeline("t").some((x) => x.kind === "notice" && x.text === `${WORDS}.`));
    assert.deepEqual(told.filter((x) => x.kind === "waiting"), [{ kind: "waiting", body: `${t.title}: ${WORDS}` }]);
    t = store.patchThread("t", { unread: false });
    assert.deepEqual([markStateOf(t), statusKind(t)], ["done", "done"], "opened: there is nothing to answer");
    await turn("Leave it", []);
    assert.equal(store.thread("t").blocked, undefined);
  } finally {
    restore();
  }
});

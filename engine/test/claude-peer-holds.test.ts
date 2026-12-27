/*
  Messages from other Claude sessions on this computer: at Full they wait and nothing is done about them, at every other level Claude Code's
  own rule and the person's setting stand, and one that waits or runs out is said on the timeline, with no turn opened for it. The frames
  are Claude Code 2.1.358's own (system / peer_message_hold), as two real sessions had them on a made-up service; here a stand-in for the
  SDK's query() (claude-sdk-stand-in.ts) says them. Run with `npm test -w engine`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { claude, peerHeld } from "../src/providers/claude.ts";
import { Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { opts, recorder, result, standIn, tick, until, type Stand } from "./claude-sdk-stand-in.ts";

const frame = (extra: Record<string, unknown>) => ({ type: "system", subtype: "peer_message_hold", hold_id: "h1", state: "held", lane: "socket", from: "uds:/tmp/cc-socks/1.sock", from_name: "proj-d1", uuid: "u", session_id: "s", ...extra });
/** The person's own Claude settings, in a folder of the test's. */
const own = (settings?: Record<string, unknown>) => {
  const dir = mkdtempSync(join(tmpdir(), "lc-peers-"));
  if (settings) writeFileSync(join(dir, "settings.json"), JSON.stringify(settings));
  return { PATH: "", CLAUDE_CONFIG_DIR: dir };
};
const waiting = (s: Stand) => s.flags.filter((f) => "crossSessionInbound" in f).map((f) => f.crossSessionInbound);
/** One turn on the stand-in's newest query, from your message to its result. */
async function turn(made: Stand[], s: ReturnType<typeof claude.open>, sink = recorder().sink) {
  const over = s.turn("go", sink, new AbortController().signal);
  await until(() => Boolean(made.at(-1)?.sent.length), "the message went");
  made.at(-1)!.emit(result({ user_message_uuids: [made.at(-1)!.sent.at(-1)!.uuid] }));
  await over;
}

test("At Full a message from another Claude session waits, from the start and from the moment the level goes up, and no longer once it goes down", async () => {
  const { made, restore } = standIn(async () => true, async () => {});
  const cwd = mkdtempSync(join(tmpdir(), "lc-peers-cwd-"));
  try {
    const full = claude.open(opts({ access: "full", env: own(), cwd }));
    await turn(made, full);
    assert.deepEqual(waiting(made[0]), ["hold"]);
    assert.equal("crossSessionInbound" in (made[0].options.settings as object), false, "what is given at the start can't be taken back in a running process");
    await full.close();

    for (const access of ["read", "ask", "edits", "auto", "review"] as const) {
      const s = claude.open(opts({ access, env: own(), cwd }));
      await turn(made, s);
      assert.deepEqual(waiting(made.at(-1)!), [], `${access}: Claude Code's own rule and your setting stand`);
      await s.close();
    }

    const s = claude.open(opts({ access: "ask", env: own(), cwd }));
    await turn(made, s);
    const q = made.at(-1)!;
    const seen: string[] = [];
    Object.assign((s as unknown as { q: object }).q, { setPermissionMode: async (mode: string) => void seen.push(`${mode} with ${JSON.stringify(waiting(q))}`) });
    assert.equal(await s.setAccess!("full"), true);
    // Down again with its process going on, as in a folder you trust.
    (s as unknown as { without: boolean }).without = true;
    assert.equal(await s.setAccess!("ask"), true);
    assert.deepEqual(waiting(q), ["hold", null]);
    assert.deepEqual(seen, ['acceptEdits with ["hold"]', 'default with ["hold"]'], "held before the level is Full, and until it isn't");
    await s.close();
  } finally {
    restore();
  }
});

test("Where you refuse messages from other sessions outright, Full leaves that as it is, and it is stricter than what you accept or left unset", async () => {
  const { made, restore } = standIn(async () => true, async () => {});
  try {
    for (const [set, told] of [["refuse", []], ["hold", ["hold"]], ["accept", ["hold"]]] as const) {
      const s = claude.open(opts({ access: "full", env: own({ crossSessionInbound: set }), cwd: mkdtempSync(join(tmpdir(), "lc-peers-cwd-")) }));
      await turn(made, s);
      assert.deepEqual(waiting(made.at(-1)!), told, set);
      await s.close();
    }
  } finally {
    restore();
  }
});

test("A Claude Code that won't have messages wait doesn't go up to Full in the process it runs", async () => {
  const { made, restore } = standIn(async () => true, async (f) => {
    if (f.crossSessionInbound === "hold") throw new Error("unknown setting");
  });
  try {
    const s = claude.open(opts({ access: "ask", env: own(), cwd: mkdtempSync(join(tmpdir(), "lc-peers-cwd-")) }));
    await turn(made, s);
    assert.equal(await s.update!({ model: "claude-opus-5-5", effort: "medium", access: "full" }), false);
    assert.deepEqual(made[0].modes, [], "its level wasn't raised");
    await s.close();
  } finally {
    restore();
  }
});

test("A message that waits is said with who sent it and why, and one that ran out too; one that only waits its turn isn't", () => {
  const said = (extra: Record<string, unknown>, full = false) => peerHeld(frame(extra) as unknown as Parameters<typeof peerHeld>[0], full);
  const who = "Another Claude session on this computer, proj-d1, sent this session a message. It wasn't delivered";
  assert.equal(said({ cause: "explicit-setting" }, true), `${who}: this session has Full access.`);
  assert.equal(said({ cause: "mode-mismatch" }), `${who}: that session runs without asking, and this one asks.`);
  assert.equal(said({ cause: "no-mode-asserted" }), `${who}: that session didn't say whether it asks before it acts.`);
  for (const cause of ["explicit-setting", "invalid-setting"]) assert.equal(said({ cause }), `${who}: Claude Code's setting crossSessionInbound holds such messages back.`);
  assert.equal(said({ cause: "something-new" }), `${who}.`);
  assert.equal(said({ cause: "mode-mismatch", from_name: undefined }), "Another Claude session on this computer sent this session a message. It wasn't delivered: that session runs without asking, and this one asks.");
  assert.equal(said({ state: "dropped", outcome: "expired" }), "The message that another Claude session on this computer, proj-d1, sent this session was never delivered, and has expired.");
  for (const extra of [{}, { state: "released" }, { state: "dropped", outcome: "shutdown" }]) assert.equal(said(extra), undefined, JSON.stringify(extra));
});

test("The line about a message that waits comes with no turn open and opens none, once for each hold and state, and in a turn it is that turn's", async () => {
  const { made, restore } = standIn(async () => true, async () => {});
  const idle: string[] = [];
  let wakes = 0;
  try {
    const s = claude.open(opts({ access: "full", env: own(), cwd: mkdtempSync(join(tmpdir(), "lc-peers-cwd-")), onNotice: (text) => void idle.push(text), wake: () => void wakes++ }));
    const { r, sink } = recorder();
    await turn(made, s, sink);
    for (const x of [{ cause: "explicit-setting" }, { cause: "explicit-setting" }, { state: "dropped", outcome: "expired" }, { hold_id: "h2" }]) made[0].emit(frame(x));
    await tick(30);
    assert.equal(idle.length, 2);
    assert.match(idle[0], /It wasn't delivered: this session has Full access\.$/);
    assert.match(idle[1], /has expired\.$/);
    assert.equal(wakes, 0);
    const over = s.turn("next", sink, new AbortController().signal);
    await until(() => made[0].sent.length === 2, "the next message went");
    made[0].emit(frame({ hold_id: "h3", cause: "explicit-setting" }));
    await tick(30);
    assert.deepEqual([r.notices.length, idle.length], [1, 2]);
    made[0].emit(result({ user_message_uuids: [made[0].sent[1].uuid] }));
    await over;
    await s.close();
  } finally {
    restore();
  }
});

test("The session such a message was sent to shows the line under its last turn and stays as it was", async () => {
  const { made, restore } = standIn(async () => true, async () => {});
  try {
    const store = new Store(mkdtempSync(join(tmpdir(), "lc-peers-home-")));
    store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-peers-dir-")), git: false, createdAt: Date.now() });
    store.putThread({ id: "t", projectId: "p", title: "New session", agent: "forge", status: "idle", access: "full", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() } as Thread);
    const runtime = new Runtime(store, own());
    runtime.providerInfo = [{ id: "claude", label: "Claude Code", available: true, models: [], supports: { approvals: true, resume: true, effort: true, plan: true } }] as unknown as ProviderInfo[];
    const working = runtime.send("t", "hello");
    await until(() => made[0]?.sent.length === 1, "the message went");
    made[0].emit(result({ result: "Hello.", user_message_uuids: [made[0].sent[0].uuid] }));
    await working;
    const before = { ...store.thread("t") };
    made[0].emit(frame({ cause: "explicit-setting" }));
    await until(() => store.timeline("t").some((x) => x.kind === "notice" && x.text.includes("proj-d1")), "the line");
    assert.equal(store.timeline("t").at(-1)?.turn, before.turns);
    assert.deepEqual([store.thread("t").status, store.thread("t").turns], [before.status, before.turns]);
    await runtime.shutdown();
  } finally {
    restore();
  }
});

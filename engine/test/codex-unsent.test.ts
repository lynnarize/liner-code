/*
  A message lost to a very early Stop on Codex's app server: Codex can answer turn/start before it records
  the message, so a Stop then leaves the timeline showing words Codex never had. The driver keeps them and puts them in
  front of the next message, once. Codex is a small Node script speaking its app server. Run with `npm test -w engine`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";

import { CodexServerSession } from "../src/providers/codex-server.ts";
import type { OpenOptions, TurnSink } from "../src/providers/types.ts";
import { besides } from "../src/providers/unsent.ts";
import { noLeaks } from "./leaks.ts";

// Every test ends with no process of its own still running (leaks.ts).
noLeaks();

const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
async function until(ok: () => boolean, what: string) {
  for (let i = 0; i < 400 && !ok(); i++) await tick();
  assert.ok(ok(), what);
}

const sink = () => ({ text: () => {}, reasoning: () => {}, tool: () => {}, plan: () => {}, approve: async () => ({ allow: true }), ask: async () => null, propose: async () => ({ approve: true }), usage: () => {}, session: () => {}, notice: () => {}, error: () => {}, limited: () => {} }) as unknown as TurnSink;

/** A Codex app server: `on` runs first on each message, and `continue` ends it there. */
function codex(on: string) {
  const dir = mkdtempSync(join(tmpdir(), "lc-codex-unsent-"));
  const file = join(dir, "codex");
  writeFileSync(file, `#!/usr/bin/env node
const fs = require("fs");
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
const seen = (word) => fs.readFileSync(process.env.FAKE_LOG, "utf8").split("\\n").filter((l) => l.includes(word)).length;
const said = (turn) => send({ method: "item/started", params: { threadId: "root", turnId: turn, item: { type: "userMessage", id: "u-" + turn, content: [] } } });
const ended = (turn, status) => send({ method: "turn/completed", params: { threadId: "root", turn: { id: turn, status, items: [] } } });
let buf = "";
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    fs.appendFileSync(process.env.FAKE_LOG, line + "\\n");
    ${on}
    if (m.method === "initialize") send({ id: m.id, result: {} });
    else if (m.method === "thread/start") send({ id: m.id, result: { thread: { id: "root" } } });
    else if (m.method === "turn/start") { const n = seen("turn/start"); const t = "turn-" + n; send({ id: m.id, result: { turn: { id: t } } }); said(t); ended(t, "completed"); }
    else if (m.method === "turn/interrupt") { ended(m.params.turnId, "interrupted"); send({ id: m.id, result: {} }); }
    else if (m.id !== undefined && m.method) send({ id: m.id, result: {} });
  }
});
`, { mode: 0o755 });
  const log = join(dir, "log.jsonl");
  writeFileSync(log, "");
  const read = () => readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const o = { cwd: mkdtempSync(join(tmpdir(), "lc-codex-unsent-cwd-")), model: "default", effort: "medium", access: "edits", soul: "", guard: true, env: { ...process.env, LINER_BIN_CODEX: file, FAKE_LOG: log } } as OpenOptions;
  const said = () => read().filter((m) => m.method === "turn/start").map((m) => String(m.params.input[0].text));
  return { s: new CodexServerSession(o), read, said };
}

test("codex: a message Stop cut off before Codex recorded it goes in front of the next message, once", async () => {
  // Codex answers the first turn/start and records nothing before the Stop.
  const { s, read, said } = codex(`if (m.method === "turn/start" && seen("turn/start") === 1) { send({ id: m.id, result: { turn: { id: "turn-1" } } }); continue; }`);
  const stop = new AbortController();
  const first = s.turn("Fix the tide chart", sink(), stop.signal, [], { own: "Fix the tide chart" });
  await until(() => read().some((m) => m.method === "turn/start"), "the turn started");
  await tick(40);
  stop.abort();
  await first;
  await s.turn("and the tests too", sink(), new AbortController().signal, [], { own: "and the tests too" });
  await s.turn("thanks", sink(), new AbortController().signal, [], { own: "thanks" });
  s.close();
  const [, second, third] = said();
  assert.match(second, /Stop came before it reached you/);
  assert.match(second, /<earlier>\nFix the tide chart\n<\/earlier>\n\nand the tests too$/);
  assert.equal(third, "thanks", "carried once");
});

test("codex: a message given again after a Stop kept it from Codex is said once, and what was kept beside it still goes in front", async () => {
  const { s, read, said } = codex(`if (m.method === "turn/start" && seen("turn/start") < 3) { send({ id: m.id, result: { turn: { id: "turn-" + seen("turn/start") } } }); continue; }`);
  for (const [i, words] of ["Fix the tide chart", "Is it Friday?"].entries()) {
    const stop = new AbortController();
    const turn = s.turn(words, sink(), stop.signal, [], { own: words });
    await until(() => read().filter((m) => m.method === "turn/start").length === i + 1, "the turn started");
    await tick(40);
    stop.abort();
    await turn;
  }
  await s.turn("Is it Friday?\n\n(From Liner Code: it was paused.)", sink(), new AbortController().signal, [], { own: "Is it Friday?" });
  s.close();
  assert.match(said()[2], /<earlier>\nFix the tide chart\n<\/earlier>\n\nIs it Friday\?/);
  assert.equal(said()[2].split("Is it Friday?").length, 2, "once");
});

test("What a Stop kept is carried beside other words only: not beside the same message, nor one that ends with it", () => {
  assert.equal(besides("Fix it", "Fix it"), undefined);
  assert.equal(besides("Look first\n\nFix it", "Fix it"), "Look first");
  assert.equal(besides("Fix it", "Look first\n\nFix it"), undefined);
  for (const [had, now] of [["Fix it", "Fix it all"], ["Do fix it", "fix it"], ["Fix it", undefined], [undefined, "Fix it"]] as const) assert.equal(besides(had, now), had);
});

test("codex: a message Codex recorded before the Stop isn't sent again", async () => {
  const { s, read, said } = codex(`if (m.method === "turn/start" && seen("turn/start") === 1) { send({ id: m.id, result: { turn: { id: "turn-1" } } }); said("turn-1"); continue; }`);
  const stop = new AbortController();
  const first = s.turn("Fix the tide chart", sink(), stop.signal, [], { own: "Fix the tide chart" });
  await until(() => read().some((m) => m.method === "turn/start"), "the turn started");
  await tick(40);
  stop.abort();
  await first;
  await s.turn("and the tests too", sink(), new AbortController().signal, [], { own: "and the tests too" });
  s.close();
  assert.deepEqual(said(), ["Fix the tide chart", "and the tests too"]);
});

test("codex: a message stopped while Codex's thread was still opening goes with the next message", async () => {
  const { s, read, said } = codex(`if (m.method === "thread/start") { setTimeout(() => send({ id: m.id, result: { thread: { id: "root" } } }), 150); continue; }`);
  const stop = new AbortController();
  const first = s.turn("Fix the tide chart", sink(), stop.signal, [], { own: "Fix the tide chart" });
  await until(() => read().some((m) => m.method === "thread/start"), "the thread opens");
  stop.abort();
  await first;
  assert.equal(said().length, 0, "nothing was asked of Codex yet");
  await s.turn("and the tests too", sink(), new AbortController().signal, [], { own: "and the tests too" });
  s.close();
  assert.equal(said().length, 1);
  assert.match(said()[0], /<earlier>\nFix the tide chart\n<\/earlier>\n\nand the tests too$/);
});

test("codex: a message stopped before Codex answered its start, and never recorded, goes with the next message", async () => {
  const { s, read, said } = codex(`if (m.method === "turn/start" && seen("turn/start") === 1) { setTimeout(() => send({ id: m.id, result: { turn: { id: "turn-1" } } }), 80); continue; }`);
  const stop = new AbortController();
  const first = s.turn("Fix the tide chart", sink(), stop.signal, [], { own: "Fix the tide chart" });
  await until(() => read().some((m) => m.method === "turn/start"), "the turn started");
  stop.abort();
  await first;
  await until(() => read().some((m) => m.method === "turn/interrupt"), "the late turn is interrupted");
  await s.turn("and the tests too", sink(), new AbortController().signal, [], { own: "and the tests too" });
  s.close();
  assert.match(said()[1], /<earlier>\nFix the tide chart\n<\/earlier>\n\nand the tests too$/);
});

test("codex: a /compact stopped early isn't carried as words", async () => {
  const { s, read, said } = codex(`if (m.method === "thread/compact/start") { send({ id: m.id, result: {} }); continue; }`);
  const stop = new AbortController();
  const first = s.turn("/compact", sink(), stop.signal, [], { own: "/compact" });
  await until(() => read().some((m) => m.method === "thread/compact/start"), "it compacts");
  stop.abort();
  await first;
  await s.turn("and the tests too", sink(), new AbortController().signal, [], { own: "and the tests too" });
  s.close();
  assert.deepEqual(said(), ["and the tests too"]);
});

/** Stops a first turn Codex answers and never records, then sends a second. */
async function lostThenNext(first: string, firstSaid: { own?: string }, next: string, nextSaid: { own?: string }) {
  const { s, read, said } = codex(`if (m.method === "turn/start" && seen("turn/start") === 1) { send({ id: m.id, result: { turn: { id: "turn-1" } } }); continue; }`);
  const stop = new AbortController();
  const turn = s.turn(first, sink(), stop.signal, [], firstSaid);
  await until(() => read().some((m) => m.method === "turn/start"), "the turn started");
  await tick(40);
  stop.abort();
  await turn;
  await s.turn(next, sink(), new AbortController().signal, [], nextSaid);
  s.close();
  return said();
}

test("codex: a message the runtime put a handoff note in front of carries only the person's own words", async () => {
  const [, second] = await lostThenNext("You're taking over this conversation…\n\n<earlier>\nthe summary\n</earlier>\n\nFix the tide chart", { own: "Fix the tide chart" }, "and the tests too", { own: "and the tests too" });
  assert.match(second, /<earlier>\nFix the tide chart\n<\/earlier>\n\nand the tests too$/);
  assert.doesNotMatch(second, /taking over|the summary/);
});

test("codex: a turn the runtime wrote itself, such as a Reviewer's fix round, is never carried", async () => {
  const [, second] = await lostThenNext("The Reviewer found these to fix: …", {}, "and the tests too", { own: "and the tests too" });
  assert.equal(second, "and the tests too");
});

test("codex: a lost message waits for your next message, not a turn Liner Code wrote", async () => {
  const { s, read, said } = codex(`if (m.method === "turn/start" && seen("turn/start") === 1) { send({ id: m.id, result: { turn: { id: "turn-1" } } }); continue; }`);
  const stop = new AbortController();
  const first = s.turn("Fix the tide chart", sink(), stop.signal, [], { own: "Fix the tide chart" });
  await until(() => read().some((m) => m.method === "turn/start"), "the turn started");
  await tick(40);
  stop.abort();
  await first;
  await s.turn("The Reviewer found these to fix: …", sink(), new AbortController().signal);
  await s.turn("and the tests too", sink(), new AbortController().signal, [], { own: "and the tests too" });
  s.close();
  const [, reviewer, third] = said();
  assert.equal(reviewer, "The Reviewer found these to fix: …");
  assert.match(third, /<earlier>\nFix the tide chart\n<\/earlier>\n\nand the tests too$/);
});

test("codex: a message whose start Codex answers slowly after a Stop isn't sent twice", async () => {
  // Codex is slow to answer the start (its MCP servers starting), then records the message after all.
  const { s, read, said } = codex(`if (m.method === "turn/start" && seen("turn/start") === 1) { setTimeout(() => { send({ id: m.id, result: { turn: { id: "turn-1" } } }); said("turn-1"); }, 2200); continue; }`);
  const stop = new AbortController();
  const first = s.turn("Fix the tide chart", sink(), stop.signal, [], { own: "Fix the tide chart" });
  await until(() => read().some((m) => m.method === "turn/start"), "the turn started");
  stop.abort();
  await first;
  await s.turn("and the tests too", sink(), new AbortController().signal, [], { own: "and the tests too" });
  s.close();
  assert.equal(said()[1], "and the tests too");
});

/*
  A Stop a few ms after sending (codex-cli 0.172.0, seen): Codex answers turn/start before the turn starts, refuses an
  interrupt until turn/started ("no active turn to interrupt"), and folds the next message into a turn still running,
  answering its turn/start with that turn's id.
*/
const QUEUED = (refuseAlways: boolean) => `
const g = globalThis;
if (m.method === "turn/start" && seen("turn/start") === 1) {
  setTimeout(() => { send({ id: m.id, result: { turn: { id: "turn-1" } } }); g.running = "turn-1"; setTimeout(() => { g.started = true; send({ method: "turn/started", params: { threadId: "root", turn: { id: "turn-1" } } }); said("turn-1"); }, 30); }, 10);
  continue;
}
if (m.method === "turn/interrupt") {
  if (${refuseAlways} || !g.started) { send({ id: m.id, error: { code: -32600, message: "no active turn to interrupt" } }); continue; }
  ended(g.running, "interrupted"); g.running = null; send({ id: m.id, result: {} }); continue;
}
if (m.method === "turn/start" && g.running) {
  const t = g.running;
  send({ id: m.id, result: { turn: { id: t } } });
  setTimeout(() => { send({ method: "item/agentMessage/delta", params: { threadId: "root", turnId: t, itemId: "a", delta: "both done" } }); ended(t, "completed"); g.running = null; }, 50);
  continue;
}`;

test("codex: a Stop before Codex has started its turn interrupts it once it starts", async () => {
  const { s, read } = codex(QUEUED(false));
  const stop = new AbortController();
  const first = s.turn("Fix the tide chart", sink(), stop.signal, [], { own: "Fix the tide chart" });
  await until(() => read().some((m) => m.method === "turn/start"), "the turn started");
  stop.abort();
  await first;
  await until(() => read().filter((m) => m.method === "turn/interrupt").length === 2, "asked again once the turn started");
  const r = await Promise.race([s.turn("and the tests too", sink(), new AbortController().signal, [], { own: "and the tests too" }).then(() => "ok"), tick(3000).then(() => "hung")]);
  s.close();
  assert.equal(r, "ok");
  assert.equal(read().filter((m) => m.method === "turn/start").length, 2);
});

test("codex: a message Codex folds into a stopped turn still running is that turn's to the end", async () => {
  // Codex never takes the interrupt, so the first turn runs on and the next message joins it.
  const { s, read } = codex(QUEUED(true));
  const stop = new AbortController();
  const first = s.turn("Fix the tide chart", sink(), stop.signal, [], { own: "Fix the tide chart" });
  await until(() => read().some((m) => m.method === "turn/start"), "the turn started");
  stop.abort();
  await first;
  await until(() => read().filter((m) => m.method === "turn/interrupt").length === 2, "asked again once the turn started");
  let text = "";
  const k = { ...sink(), text: (d: string) => void (text += d) } as unknown as TurnSink;
  const r = await Promise.race([s.turn("and the tests too", k, new AbortController().signal, [], { own: "and the tests too" }).then(() => "ok"), tick(3000).then(() => "hung")]);
  s.close();
  assert.equal(r, "ok");
  assert.equal(text, "both done");
});

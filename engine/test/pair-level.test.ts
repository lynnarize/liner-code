/*
  The level a session's lead works at alone, Ultracode too, through Fusion: kept once as a pair begins and back however the pair ends.
  One function decides it (contracts' throughPair), and both ways out of the window and into the engine go through it. Run with
  `node --test engine/test/pair-level.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Thread } from "../../contracts/src/index.ts";
import { emptyUsage, throughPair } from "../../contracts/src/index.ts";
import { ownRuns, pickOnce, shownRuns, type Runs } from "../../ui/src/app/once.ts";
import { createApi } from "../src/api.ts";
import { Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";

type Who = Runs & { effortAlone?: string; tuning?: unknown; sidekickEffort?: string };
const SOL = "codex:sol";
/** The window's changes one after another, each through the composer's way out, as Home keeps them itself. */
const after = (start: Who, ...changes: Partial<Who>[]) => changes.reduce<Who>((now, c) => ({ ...now, ...throughPair(now, c) }), start);
const alone = (effort: string): Who => ({ agent: "@claude:opus", effort });
/** What Fusion's switch sends on, at the pair's effort, and off. */
const ON = { sidekick: SOL, tuning: undefined, effort: "medium" };
const OFF = { sidekick: undefined, tuning: undefined };

test("Fusion turned on and off gives the lead back the level it had alone, Ultracode and the tool's own default too", () => {
  for (const had of ["high", "ultracode", ""]) {
    const pair = after(alone(had), ON);
    assert.deepEqual([pair.effort, pair.effortAlone], ["medium", had]);
    const back = after(pair, OFF);
    assert.deepEqual([back.effort, back.effortAlone, back.sidekick], [had, undefined, undefined], `${had || "its own default"} didn't come back`);
  }
});

test("A model picked to compare over Fusion ends the pair, and the lead goes on at its own level and not the pair's", () => {
  // Shift-click sends nothing but this.
  assert.equal(after(alone("ultracode"), ON, { sidekick: undefined }).effort, "ultracode");
});

test("Fusion turned on while a pick is for one message keeps the session's own level, never that message's", () => {
  const own = alone("high");
  const once = { ref: "claude:opus", effort: "low" };
  assert.equal(shownRuns(own, once).effort, "low", "the card shows the message's level, which is what was saved as the lead's");
  const sent = pickOnce(once, ON);
  assert.equal(sent.once, null, "the pair is the session's, so the pick for one message is over");
  const pair = after(own, sent.rest!);
  assert.equal(pair.effortAlone, "high");
  assert.equal(after(pair, OFF).effort, "high");
  // And while such a message is running, what the session goes back to counts, not what it runs now.
  assert.equal(after(ownRuns({ agent: "@claude:opus", model: "claude:opus", effort: "low" }, { once: "claude:opus", effort: "high", onceEffort: "low" }), ON).effortAlone, "high");
});

test("The Demo run picked over a pair and then a model leaves the lead at its own level, and so does the Demo picked by a lead alone", () => {
  const demo = { agent: "demo", sidekick: "demo:demo", model: undefined };
  const model = { agent: "@claude:sonnet", sidekick: undefined, model: undefined };
  assert.equal(after(alone("ultracode"), ON, demo, model).effort, "ultracode");
  assert.equal(after(alone("high"), demo, model).effort, "high");
});

test("Whatever the pair's own level became, by Settings, by hand or under another lead, the level from before it comes back", () => {
  // The pair is ended without a word on levels, so nothing that is compared with Settings can lose it.
  assert.equal(after(alone("max"), ON, { effort: "low" }, OFF).effort, "max");
  assert.equal(after(alone("max"), ON, { agent: "@claude:haiku", model: undefined }, OFF).effort, "max");
  // Kept once: another sidekick doesn't keep the pair's level as the lead's own.
  assert.equal(after(alone("max"), ON, { sidekick: "claude:haiku" }, OFF).effort, "max");
});

test("A level picked by hand alone afterwards is the person's again, and is what the next pair keeps", () => {
  const again = after(alone("max"), ON, OFF, { effort: "low" });
  assert.deepEqual([again.effort, again.effortAlone], ["low", undefined]);
  assert.equal(after(again, ON, OFF).effort, "low");
  // A pair that never had a lead alone (a session started as one) makes no level up, and a change that says a level is taken at its word.
  assert.equal(after({ ...alone("medium"), sidekick: SOL }, OFF).effort, "medium");
  assert.equal(after(alone("max"), ON, { ...OFF, effort: "high" }).effort, "high");
});

test("The engine does the same for whoever ends or begins a pair, and what the window already decided stands", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-pair-level-"));
  const env = { PATH: "/nonexistent", HOME: dir } as NodeJS.ProcessEnv;
  const store = new Store(join(dir, "home"));
  const runtime = new Runtime(store, env);
  const api = createApi(store, runtime, env, { routines: { routines: [], recent: [], put: () => undefined, remove: () => undefined }, terms: {}, logs: {}, proxies: {} } as never);
  const put = (o: Partial<Thread>) => store.putThread({ id: "t", projectId: "p", title: "Work", agent: "@claude:opus", effort: "ultracode", status: "idle", access: "edits", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now(), ...o } as Thread);
  const now = () => [store.thread("t").effort, store.thread("t").effortAlone];
  try {
    store.putProject({ id: "p", name: "p", path: dir, git: false, createdAt: Date.now() });
    put({});
    await api.call("thread.update", { id: "t", sidekick: SOL, effort: "medium" });
    assert.deepEqual(now(), ["medium", "ultracode"]);
    await api.call("thread.update", { id: "t", sidekick: null });
    assert.deepEqual(now(), ["ultracode", undefined]);
    // As the window sends it, decided already: nothing is decided twice.
    await api.call("thread.update", { id: "t", ...throughPair({ effort: "ultracode" }, { sidekick: SOL, effort: "medium" }) });
    await api.call("thread.update", { id: "t", sidekick: null, effort: "ultracode", effortAlone: null });
    assert.deepEqual(now(), ["ultracode", undefined]);
    // One message running at another level: the session's own is kept.
    put({ effort: "low", onceFrom: { once: "claude:opus", effort: "high", onceEffort: "low" } });
    await api.call("thread.update", { id: "t", sidekick: SOL, effort: "medium" });
    assert.equal(now()[1], "high");
  } finally {
    api.updates.stop();
    await runtime.shutdown();
  }
});

test("Every change the composer sends goes out through the one rule, and no place of the card decides a level of its own as a pair begins or ends", () => {
  const composer = readFileSync(new URL("../../ui/src/app/Composer.tsx", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  // From what the session runs (`own`), never what the card shows for one message (`settings`).
  assert.match(composer, /const out = \(patch: Partial<RunSettings>\) => change\(throughPair\(own, patch\)\);/);
  assert.match(composer, /const onSettings = \(patch: Partial<RunSettings>\) => \{\s*if \(!once\) return out\(patch\);[\s\S]*?if \(p\.rest\) out\(p\.rest\);\s*\};/);
  // The only changes past it are the switch for one message's, which never touch who helps.
  const past = [...composer.matchAll(/\bchange\(([^\n]*)/g)].map((m) => m[1]).filter((x) => !x.startsWith("throughPair("));
  assert.equal(past.length, 2);
  for (const x of past) assert.doesNotMatch(x, /sidekick/);
  assert.match(composer, /onSettings\(\{ sidekick: undefined, tuning: undefined \}\);/, "Fusion's switch decides a level as it goes off");
  assert.doesNotMatch(composer, /effortAlone:/, "a place of the card keeps the lead's level by itself");
});

test("The sidekick's own level goes with that sidekick: another one, or Fusion off, starts without it, and nothing of it touches the lead's", () => {
  const pair = after(alone("high"), ON, { sidekickEffort: "max" });
  assert.deepEqual([pair.effort, pair.effortAlone, pair.sidekickEffort], ["medium", "high", "max"]);
  assert.equal(after(pair, { effort: "low" }).sidekickEffort, "max", "the lead's level says nothing of the sidekick's");
  assert.equal(after(pair, { agent: "@claude:haiku", model: undefined }).sidekickEffort, "max", "another lead keeps it");
  assert.equal(after(pair, { sidekick: SOL }).sidekickEffort, "max", "the same sidekick again keeps it");
  const other = after(pair, { sidekick: "claude:haiku" });
  assert.deepEqual([other.sidekickEffort, other.effort], [undefined, "medium"], "a level picked for one model was sent to another");
  assert.equal(after(pair, { sidekick: "claude:haiku", sidekickEffort: "low" }).sidekickEffort, "low", "a change that says one for the new sidekick is taken at its word");
  const off = after(pair, OFF);
  assert.deepEqual([off.sidekickEffort, off.effort], [undefined, "high"]);
  assert.equal(after(pair, { ...OFF, sidekickEffort: "low" }).sidekickEffort, undefined, "a level with nobody it is for");
  assert.equal(after(off, ON).sidekickEffort, undefined);
});

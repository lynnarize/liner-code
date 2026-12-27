/*
  What a big team takes of the computer, as the row over it in the session's list says it (ui/src/app/team-load.ts, TeamLoad.tsx): its
  figures, why agents wait, and when it asks. Run with `node --test engine/test/team-load.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { MachineLoad } from "../../contracts/src/index.ts";
import type { SwarmMember, SwarmSnapshot } from "../../contracts/src/swarm.ts";
import { loadWarn } from "../src/machine.ts";
import { loadOf, loadTip, loadWatch, LOOK_EVERY_MS, waitSaid, type LoadSaid } from "../../ui/src/app/team-load.ts";

const GB = 1024 ** 3;
const app = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const load = (free: number, o: Partial<MachineLoad> = {}): MachineLoad => {
  const l = { memFreeBytes: free * GB, memTotalBytes: 16 * GB, diskFreeBytes: 100 * GB, diskTotalBytes: 500 * GB, load1: 2, cpus: 10, cpuUse: 72, ...o };
  return { ...l, warn: loadWarn(l) };
};

test("The row says how much of the processors and of the memory is in use, and memory is short only by the engine's own rule", () => {
  assert.deepEqual(loadOf(load(2.56)), { cpu: 72, ram: 84, short: false });
  assert.deepEqual(loadOf(load(0.96)), { cpu: 72, ram: 94, short: true });
  // A disk that is short, or processors with more to do than they can, is not the memory's red.
  assert.equal(loadOf(load(2.56, { diskFreeBytes: GB }))!.short, false);
  assert.equal(loadOf(load(2.56, { load1: 40 }))!.short, false);
});

test("An engine too old to say how much of the processors is in use has no row", () => {
  assert.equal(loadOf(load(2, { cpuUse: undefined })), null);
  assert.equal(loadOf({ ...load(2), memTotalBytes: 0 }), null);
  assert.equal(loadOf(null), null, "one that turns the question down has an empty row for good");
  assert.match(app("TeamLoad.tsx"), /if \(load === null\) return null;/);
});

const m = (name: string, o: Partial<SwarmMember> = {}): SwarmMember => ({ name, role: "Writer", model: "claude:opus", state: "queued", workspace: "share", mode: "write", channels: [], brief: "", lastReadSeq: 0, tokens: 0, costUsd: 0, ...o });
const team = (n: number, wait: Partial<SwarmMember>, o: Partial<SwarmSnapshot> = {}) => ({ members: Array.from({ length: n }, (_, i) => m(`a${i}`, wait)), auto: true as const, maxActive: 12, activeSlots: 12, ...o });

test("Why agents wait is said only when that is really why: free memory on Auto, as the engine says of each, or the number set once that many work", () => {
  const memory = { short: true as const };
  const slot = {};
  assert.equal(waitSaid(team(60, memory)), "60 agents wait for free memory");
  assert.equal(waitSaid(team(1, memory)), "1 agent waits for free memory");
  // On Auto one that waits for another to be done waits for no memory.
  assert.equal(waitSaid(team(3, slot)), "");
  assert.equal(waitSaid({ ...team(3, slot), members: [...team(3, slot).members, m("b", memory)] }), "1 agent waits for free memory");
  // A number of the person's own is the reason then, and only while that many work.
  assert.equal(waitSaid(team(18, slot, { auto: undefined, maxActive: 2, activeSlots: 2 })), "18 agents wait: at most 2 at once");
  assert.equal(waitSaid(team(18, slot, { auto: undefined, maxActive: 2, activeSlots: 1 })), "");
  assert.equal(waitSaid(team(60, memory, { paused: { reason: "stopped", at: 0 } })), "", "a paused team waits for the person");
});

test("The row's tooltip names the computer, both figures, that memory is short, and why agents wait", () => {
  assert.equal(loadTip({ cpu: 72, ram: 84, short: false }, "This Mac", ""), "This Mac: CPU 72%, RAM 84%");
  assert.equal(loadTip({ cpu: 61, ram: 94, short: true }, "devbox", "64 agents wait for free memory"), "devbox: CPU 61%, RAM 94%. Little memory is free\n64 agents wait for free memory");
});

/** A watch over a made-up engine and clock. */
function watched(answer: () => Promise<MachineLoad>) {
  const at = { asks: 0, hidden: false, told: [] as (LoadSaid | null)[], timers: new Map<number, { run: () => void; ms: number }>() };
  let id = 0;
  const watch = loadWatch({ ask: () => (at.asks++, answer()), tell: (l) => void at.told.push(l), hidden: () => at.hidden, set: (run, ms) => (at.timers.set(++id, { run, ms }), id), clear: (t) => void at.timers.delete(t as number) });
  const settle = () => new Promise((r) => setImmediate(r));
  const next = () => {
    const [[key, t]] = at.timers;
    at.timers.delete(key);
    t.run();
    return t.ms;
  };
  return { at, watch, settle, next };
}

test("The load is asked for every few seconds while the row is in sight and the window shows, and not once otherwise", async () => {
  const { at, watch, settle, next } = watched(async () => load(2.56));
  await settle();
  assert.equal(at.asks, 0, "it asks before the row is seen");
  watch.seen(true);
  await settle();
  assert.deepEqual([at.asks, at.told.length, at.timers.size], [1, 1, 1]);
  assert.equal(next(), LOOK_EVERY_MS);
  await settle();
  assert.equal(at.asks, 2);
  assert.ok(LOOK_EVERY_MS >= 3000);
  // Scrolled away, or behind a hidden window, nothing is asked and no timer is left.
  watch.seen(false);
  assert.equal(at.timers.size, 0);
  watch.seen(true);
  await settle();
  at.hidden = true;
  watch.wake();
  assert.equal(at.timers.size, 0, "it goes on behind a hidden window");
  const before = at.asks;
  watch.seen(false);
  watch.seen(true);
  await settle();
  assert.equal(at.asks, before, "a row that comes into sight behind a hidden window asks");
  at.hidden = false;
  watch.wake();
  await settle();
  assert.equal(at.asks, before + 1, "the figures stay old as the window comes back");
  watch.stop();
  assert.equal(at.timers.size, 0);
  watch.wake();
  assert.equal(at.asks, before + 1, "a row that went still asks");
});

test("One question is out at a time, one that isn't answered leaves the last figures, and an engine that can't say is asked once", async () => {
  let answer = () => Promise.reject<MachineLoad>(new Error("gone"));
  const { at, watch, settle } = watched(() => answer());
  watch.seen(true);
  watch.wake();
  watch.wake();
  assert.equal(at.asks, 1, "it asks again while the first is on its way");
  await settle();
  assert.deepEqual(at.told, [], "an engine that restarts empties the row");
  assert.equal(at.timers.size, 1, "and it is asked no more");
  const old = watched(async () => load(2, { cpuUse: undefined }));
  old.watch.seen(true);
  await old.settle();
  assert.deepEqual([old.at.told, old.at.timers.size], [[null], 0]);
  old.watch.wake();
  assert.equal(old.at.asks, 1);
});

test("The row is there for a team of 20 or more at work and not for a smaller one, one that rests, one on a server, or on the small rail", () => {
  const list = app("TeamList.tsx");
  assert.match(list, /\{works && isCrowd\(team\) && !thread\.lives && <TeamLoad thread=\{thread\} \/>\}\s*<TeamPart /, "it isn't right over the team's row");
  assert.equal(list.match(/<TeamLoad /g)?.length, 1);
  assert.match(app("OnSession.tsx"), /<TeamRows thread=\{thread\} team=\{team\} works=\{aside\} \/>/);
  // Watched where it is drawn: out of sight in a scrolled list, nothing is asked.
  assert.match(app("TeamLoad.tsx"), /new IntersectionObserver\(\(all\) => watch\.seen\(all\.at\(-1\)!\.isIntersecting\)\)/);
  assert.match(app("TeamLoad.tsx"), /document\.addEventListener\("visibilitychange", watch\.wake\)/);
  const css = app("team-list.css");
  assert.match(css, /\.lc-squad-half\[data-bad\] > i > b \{\s*background: var\(--l-danger\);/);
  assert.equal(css.match(/--l-danger\)/g)?.length, 1, "something else of a team is a red bar");
});

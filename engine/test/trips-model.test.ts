/*
  Every order of events a trip can meet, tried in a small model: messages lost, late, doubled and out of order, both engines crashing,
  the Mac falling asleep at any step. What each side does with a message is the engine's own rule (contracts/src/trips.ts hearGo,
  hearRecall, hearDisown, awaits), so a change to one of those that lets a session run on both computers is found here. Each rule is
  then broken once, and the model has to find what goes wrong. Pressed twice, from two windows, is in it: a second press that was looked at
  before the first one's freeze, and writes after it. So is a second Mac with a copy of the first one's home, made at any moment. Not in
  it: several sessions, several servers, and a home put back from a backup on its own Mac (trips-sleep.test.ts, trips-attack.test.ts).
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { awaits, hearDisown, hearGo, hearRecall, type GuestState, type TripStep } from "../../contracts/src/trips.ts";

/** A rule broken on purpose. */
type Bug = "send-before-stop" | "send-before-save" | "timeout-takes-back" | "silence-starts" | "no-tomb" | "bundle-while-running" | "refusal-unnoted" | "press-unlooked";
type Mac = { step: TripStep; e: number; w: number; run: boolean; awake: boolean; owes: boolean };
type Server = { st: GuestState | "none"; e: number; seen: number; w: number; run: boolean; ran: boolean };
/** `press`: a second press that found the session here, and hasn't acted yet. */
type State = { m: Mac; s: Server; net: string[]; forced: boolean; press: boolean };
type Most = { epochs: number; work: number; messages: number };

const start: State = { m: { step: "home", e: 0, w: 0, run: true, awake: true, owes: false }, s: { st: "none", e: 0, seen: 0, w: 0, run: false, ran: false }, net: [], forced: false, press: false };
const keyOf = (x: State) => JSON.stringify([x.m, x.s, [...x.net].sort(), x.forced, x.press]);
const here = (m: Mac) => m.step === "home";
/** What the server holds, as the engine's rules read it: one trip a number, so its id is the number. */
const held = (s: Server) => (s.st === "none" ? undefined : { id: String(s.e), epoch: s.e, state: s.st });

function* next(x: State, most: Most, bug?: Bug): Generator<[string, State]> {
  const step = (name: string, f: (y: State) => void): [string, State][] => {
    const y = structuredClone(x);
    f(y);
    return y.net.length > most.messages ? [] : [[name, y]];
  };
  const send = (y: State, ...msg: (string | number)[]) => {
    const t = JSON.stringify(msg);
    if (!y.net.includes(t)) y.net.push(t);
  };
  const { m, s } = x;
  if (m.awake) {
    if (here(m) && !m.run) yield* step("the Mac goes on", (y) => void (y.m.run = true));
    if (m.run && m.w < most.work) yield* step("the Mac works", (y) => void y.m.w++);
    if (here(m) && m.e < most.epochs)
      yield* step("the session leaves", (y) => {
        if (bug !== "send-before-stop") y.m.run = false;
        if (bug === "send-before-save") return send(y, "go", y.m.e + 1, y.m.w);
        y.m.step = "leaving";
        y.m.owes = false;
        y.m.e++;
        send(y, "go", y.m.e, y.m.w);
      });
    // The second press: what it looked at may be over by the time it acts (Trips.inHand, Store.putTrip).
    if (here(m) && !x.press) yield* step("another window's press looks", (y) => void (y.press = true));
    if (x.press && (here(m) || bug === "press-unlooked"))
      yield* step("that press acts", (y) => {
        y.press = false;
        if (here(m)) return;
        // Not looked at again, it takes the first one's place: refused there, it lets go of a session that is away.
        y.m.step = "home";
      });
    if (x.press && !here(m) && bug !== "press-unlooked") yield* step("that press finds it gone", (y) => void (y.press = false));
    if (m.step === "leaving") {
      yield* step("the Mac calls it back", (y) => send(y, "recall", y.m.e));
      if (!x.forced && m.e < most.epochs) yield* step("the person goes on without the server", (y) => ((y.m.step = "home"), y.m.e++, (y.forced = true)));
      if (bug === "timeout-takes-back") yield* step("the Mac gives up waiting", (y) => void (y.m.step = "home"));
    }
    if (x.forced && here(m)) yield* step("the Mac disowns", (y) => send(y, "disown", y.m.e));
    if (m.owes) yield* step("the Mac says it has it", (y) => send(y, "done", y.m.e));
  }
  yield* step(m.awake ? "the Mac sleeps" : "the Mac wakes", (y) => void (y.m.awake = !y.m.awake));
  if (m.run || !m.awake) yield* step("the Mac crashes", (y) => ((y.m.run = false), (y.m.awake = true)));
  if (s.st === "hold") yield* step("the server's wait is over", (y) => ((y.s.st = "live"), (y.s.run = true), (y.s.ran = true)));
  if (s.st === "live" && !s.run) yield* step("the server goes on", (y) => void (y.s.run = true));
  if (s.run && s.w < most.work) yield* step("the server works", (y) => void y.s.w++);
  if (s.run) yield* step("the server crashes", (y) => void (y.s.run = false));
  if (s.st === "winding") yield* step("the server's turn has ended", (y) => ((y.s.st = "back"), (y.s.run = false)));
  if (bug === "silence-starts" && s.st === "none") yield* step("the server hears nothing", (y) => ((y.s.st = "live"), (y.s.run = true), (y.s.ran = true)));
  for (let i = 0; i < x.net.length; i++) {
    const [what, e, w] = JSON.parse(x.net[i]) as [string, number, number];
    yield* step(`${what} ${e} is lost`, (y) => void y.net.splice(i, 1));
    // Heard once, or heard and still on its way.
    for (const again of [false, true]) {
      const took = (y: State) => void (again || y.net.splice(y.net.indexOf(x.net[i]), 1));
      if (what === "go") {
        const does = hearGo(s.seen, held(s), { id: String(e), epoch: e });
        yield* step(`the server hears go ${e}`, (y) => {
          took(y);
          if (does === "take") y.s = { st: "hold", e, seen: e, w, run: false, ran: false };
          else if (does !== "same") ((y.s.seen = Math.max(y.s.seen, e)), send(y, "refused", e));
        });
        // It can't take it: a full disk, a tree that isn't the one named.
        if (does === "take") yield* step(`the server refuses go ${e}`, (y) => (took(y), bug === "refusal-unnoted" || (y.s.seen = e), send(y, "refused", e)));
      }
      if (what === "recall")
        yield* step(`the server hears recall ${e}`, (y) => {
          took(y);
          const is = hearRecall(held(s), s.ran, { id: String(e), epoch: e });
          if (is === "old") return;
          if (is === "never") {
            if (bug !== "no-tomb") y.s.seen = Math.max(y.s.seen, e);
            return send(y, "never", e);
          }
          if (is === "wind") {
            if (bug === "bundle-while-running") return send(y, "back", e, s.w);
            return void (y.s.st = "winding");
          }
          if (is === "unstarted") y.s.st = "back";
          send(y, is, e, s.w);
        });
      if ((what === "back" || what === "unstarted" || what === "never" || what === "refused") && m.awake)
        yield* step(`the Mac hears ${what} ${e}`, (y) => {
          took(y);
          if (!awaits({ step: m.step, epoch: m.e }, e)) return;
          if (what === "back") y.m.w = w;
          y.m.step = "home";
          y.m.owes = what === "back" || what === "unstarted";
        });
      if (what === "done") yield* step(`the server hears done ${e}`, (y) => (took(y), s.e === e && s.st === "back" && (y.s.st = "done")));
      if (what === "disown") yield* step(`the server hears disown ${e}`, (y) => (took(y), (y.s.seen = Math.max(y.s.seen, e)), hearDisown(held(s), e) && ((y.s.st = "aside"), (y.s.run = false))));
    }
  }
}

/** Every state there is within `most`: how many, what went wrong first and how it came to that, and how many have no way home. */
function explore(most: Most, bug?: Bug) {
  const seen = new Map<string, { from: string; name: string } | null>([[keyOf(start), null]]);
  const back = new Map<string, Set<string>>();
  const queue = [start];
  for (let i = 0; i < queue.length; i++) {
    const x = queue[i];
    const k = keyOf(x);
    // While the person took it back without the server, both may run until it hears so: they were told, and it is the one time.
    const wrong = x.m.run && x.s.run && !x.forced ? "runs twice" : here(x.m) && !x.forced && x.s.ran && x.s.e === x.m.e && x.s.w > x.m.w ? "work left behind" : "";
    if (wrong) {
      const how: string[] = [];
      for (let c = seen.get(k); c; c = seen.get(c.from)) how.unshift(c.name);
      return { states: seen.size, wrong, how: how.join(" > "), stuck: 0 };
    }
    for (const [name, y] of next(x, most, bug)) {
      const j = keyOf(y);
      let from = back.get(j);
      if (!from) back.set(j, (from = new Set()));
      from.add(k);
      if (seen.has(j)) continue;
      seen.set(j, { from: k, name });
      queue.push(y);
    }
  }
  const home = queue.filter((x) => here(x.m)).map(keyOf);
  const ok = new Set(home);
  while (home.length) for (const p of back.get(home.pop()!) ?? []) if (!ok.has(p)) (ok.add(p), home.push(p));
  return { states: seen.size, wrong: "", how: "", stuck: seen.size - ok.size };
}

const MOST: Most = { epochs: 3, work: 3, messages: 2 };

test("In every order of events a session runs on one computer at a time, nothing done is left behind, and there is always a way home", () => {
  const r = explore(MOST);
  assert.equal(r.wrong, "", `${r.wrong} after: ${r.how}`);
  assert.equal(r.stuck, 0);
  // Not a model that stopped early.
  assert.ok(r.states > 50_000, `${r.states} states`);
});

for (const [bug, what] of [
  ["send-before-stop", "the Mac's own tool is still at work as “go” is sent"],
  ["send-before-save", "“go” is sent before the freeze is on disk"],
  ["timeout-takes-back", "the Mac takes a session back because no answer came"],
  ["silence-starts", "a server starts a session because it hears nothing"],
  ["no-tomb", "a server doesn't note the number of a trip it says it never had"],
  ["bundle-while-running", "a server gives the work back while its turn still runs"],
  ["refusal-unnoted", "a server refuses a “go” and doesn't note its number"],
  ["press-unlooked", "a second press acts on what it saw before the first one's freeze"],
] as const)
  test(`The model finds the fault when ${what}`, () => {
    const r = explore(MOST, bug);
    assert.ok(r.wrong, `${bug} broke nothing in ${r.states} states`);
  });

/* ---------- Two Macs ---------- */

/** Two Macs, the second with a copy of the first one's home as it was at some moment. Each has the trip as its home has it; what either says is heard by the server at once, in any order. */
type Two = { macs: { trip: "none" | "away" | "home"; e: number; w: number; run: boolean; own: boolean; called: boolean }[]; s: { st: "none" | "live" | "back" | "gone"; e: number; w: number; mac: 0 | 1 }; copied: boolean };
/** `sameHome`: the copy goes by the first one's id, as before it had one of its own. Whether the first Mac can lose what the server did, and whether the second ever calls home what isn't its own without being told to. */
function twoMacs(sameHome: boolean): string {
  const first: Two = { macs: [{ trip: "none", e: 0, w: 0, run: true, own: true, called: false }], s: { st: "none", e: 0, w: 0, mac: 0 }, copied: false };
  const seen = new Set([JSON.stringify(first)]);
  const queue = [first];
  for (let i = 0; i < queue.length; i++) {
    const x = queue[i];
    const next: Two[] = [];
    const step = (f: (y: Two) => void) => {
      const y = structuredClone(x);
      f(y);
      next.push(y);
    };
    if (!x.copied) step((y) => ((y.copied = true), y.macs.push({ ...structuredClone(y.macs[0]), run: false, own: false, called: false })));
    x.macs.forEach((m, n) => {
      const k = (sameHome ? 0 : n) as 0 | 1;
      // Whose trip it is, as the server hears it: a copy's own id has none of the first one's.
      const mine = x.s.mac === k;
      if (m.trip === "none" && x.s.st === "none" && m.e < 1) step((y) => ((y.macs[n] = { ...m, trip: "away", e: m.e + 1, run: false, own: true }), (y.s = { st: "live", e: m.e + 1, w: m.w, mac: k })));
      // Calls it back by itself where it is its own, or where the person pressed.
      if (m.trip === "away" && !m.called && !m.own) step((y) => void (y.macs[n].called = true));
      if (m.trip === "away" && (m.own || sameHome || m.called) && x.s.e === m.e && x.s.st !== "none" && x.s.st !== "gone") {
        const theirs = !m.own && !m.called;
        if (theirs && x.s.st === "live") return void step((y) => void (y.s.st = "back"));
        step((y) => {
          y.macs[n] = { ...m, trip: "home", w: x.s.w, run: true };
          y.s.st = "gone";
        });
      }
      // A home from before the session left finds it there: only by its own id is it told of it at all.
      if (m.trip === "none" && n === 1 && mine && sameHome && x.s.st === "live") step((y) => ((y.macs[n] = { ...m, trip: "home", e: x.s.e, w: x.s.w, run: true }), (y.s.st = "gone")));
    });
    if (x.s.st === "live" && x.s.w < 2) step((y) => void y.s.w++);
    for (const y of next) {
      // The first Mac still waits for work the server has let go of to somebody nobody told to take it.
      if (y.macs[0].trip === "away" && y.s.st === "gone" && !y.macs[1]?.called) return "the second Mac took the first one's work";
      const j = JSON.stringify(y);
      if (!seen.has(j)) (seen.add(j), queue.push(y));
    }
  }
  return "";
}
test("A home copied to another Mac takes nothing the first one sent unless the person says so there, and going by the first one's id it would", () => {
  assert.equal(twoMacs(false), "");
  assert.notEqual(twoMacs(true), "");
});

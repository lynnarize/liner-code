/*
  Regenerate titles (titles.look, titles.regenerate, engine/src/titles.ts): which sessions it names, one after another, whose names stay,
  and how Undo puts the old ones back. A stand-in for Claude Code answers in every model's place. Run with
  `node --test engine/test/titles.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Item, ProviderInfo, Thread, TitlesLook, TitlesRun } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { titleBefore, titleFrom } from "../src/memory.ts";
import type { Provider, TurnSink } from "../src/providers/types.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { mayName, nameIs } from "../src/titles.ts";
import { retitleShows } from "../../ui/src/app/row-menu.ts";

const LONG = "hey can u make the pricing page look less empty, the cards are far apart and the button is too low";
const VERY_LONG = `${LONG}. ${"And more of it. ".repeat(12)}`;
const temp = (name: string) => realpathSync(mkdtempSync(join(tmpdir(), `lc-titles-${name}-`)));
const until = async (is: () => unknown) => {
  for (let i = 0; i < 400 && !is(); i++) await new Promise((ok) => setTimeout(ok, 5));
  assert.ok(is(), "it never came");
};

test("A name says little when it is the start of a long first message or none at all, and one that isn't Liner's own is yours", () => {
  assert.equal(nameIs({ title: titleFrom(VERY_LONG) }, [VERY_LONG]), "unclear", "cut at 120");
  assert.equal(nameIs({ title: titleBefore(LONG) }, [LONG]), "unclear", "cut at 44, as it was before");
  assert.equal(nameIs({ title: titleFrom(LONG) }, [LONG]), "unclear", "whole now, and still a message the list has no room for");
  assert.equal(nameIs({ title: "Fix the tide" }, ["Fix  the\ntide"]), "clear");
  assert.equal(nameIs({ title: "New session" }, []), "unclear");
  assert.equal(nameIs({ title: "New thread" }, [LONG]), "unclear");
  // From before Liner kept who named it: any name it wouldn't give by itself is the person's.
  assert.equal(nameIs({ title: "Pricing" }, [LONG]), "yours");
  assert.equal(nameIs({ title: "Pricing" }, []), "yours");
  // By the line the person read, or by what the agent was told.
  assert.equal(nameIs({ title: "Build the plan" }, ["Something", "Build the plan"]), "clear");
  // Since: the mark says, whatever the words are.
  assert.equal(nameIs({ title: titleFrom(LONG), named: "you" }, [LONG]), "yours");
  assert.equal(nameIs({ title: "Emptier pricing page", named: "model" }, [LONG]), "clear");
});

test("Liner names many sessions by the rule the menu names one by, and none that is put away", () => {
  const t = { turns: 1 } as Thread;
  assert.equal(mayName(t), true);
  assert.equal(mayName({ ...t, archived: true }), false);
  for (const more of [{ turns: 0 }, { imported: { source: "claude" } }, { security: { kind: "scan" } }, { remote: { computerId: "c" } }, { lives: { serverId: "s" } }, { guest: {} }, { bot: "b" }, { sideOf: "t" }]) {
    const one = { ...t, ...more } as unknown as Thread;
    assert.equal(mayName(one), false, JSON.stringify(more));
    assert.equal(retitleShows(one), false, `${JSON.stringify(more)} is offered in the menu`);
  }
});

const info = (id: ProviderInfo["id"], models: string[]) => ({ id, label: id, available: true, adapter: true, login: "", models: models.map((m) => ({ id: m, label: m === "claude-haiku-5-5" ? "Haiku 5.5" : m, description: "" })), supports: { approvals: true, resume: true, effort: true, plan: true } }) as unknown as ProviderInfo;

type Made = Partial<Thread> & { id: string; said?: string };
/** An engine whose Claude Code is a stand-in, with these sessions, each at its own time. */
async function rig(answer: (prompt: string) => string | Promise<string>, sessions: Made[], home = temp("home")) {
  const asked: string[] = [];
  const saved = providers.claude;
  providers.claude = {
    id: "claude",
    detect: async () => info("claude", ["claude-opus-5-5", "claude-haiku-5-5"]),
    open: () => ({
      close: () => {},
      turn: async (prompt: string, sink: TurnSink) => {
        asked.push(/PERSON:\n(.*)/.exec(prompt)?.[1] ?? "");
        sink.text(await answer(prompt));
      },
    }),
  } as Provider;
  const store = new Store(home);
  if (!store.projects.some((p) => p.id === "p")) store.putProject({ id: "p", name: "Foreshore", path: temp("dir"), git: false, createdAt: 1 });
  sessions.forEach(({ said, ...t }, i) => {
    const text = said ?? `ask of ${t.id}`;
    store.putThread({ projectId: "p", title: titleFrom(text), agent: "@claude:claude-opus-5-5", status: "done", access: "full", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...t } as Thread);
    store.putItem(t.id, { kind: "user", id: `u-${t.id}`, turn: 1, at: 1, text } as Item);
    // Its own time, which a change to a session would set to now: the first is the newest.
    store.thread(t.id).updatedAt = 1000 - i;
  });
  const env = { PATH: "/usr/bin:/bin", HOME: store.home };
  const runtime = new Runtime(store, env);
  const api = createApi(store, runtime, env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {}, vault: { hide: (s: string) => s } } as never);
  const runs: TitlesRun[] = [];
  store.on((e) => void (e.type === "titles" && runs.push(e.run)));
  const call = (m: string, p: unknown = {}) => api.call(m, p);
  return {
    store,
    asked,
    runs,
    call,
    look: () => call("titles.look") as Promise<TitlesLook>,
    /** Runs to its end, and gives how it ended. */
    whole: async (which: "unclear" | "all") => {
      await call("titles.regenerate", { which });
      await until(() => runs.length && runs.at(-1)!.state !== "running");
      return runs.at(-1)!;
    },
    names: () => Object.fromEntries(store.threads.map((t) => [t.id, t.title])),
    done: () => (api.updates.stop(), runtime.shutdown(), void (providers.claude = saved)),
  };
}
const nameFor = (prompt: string) => `<title>About ${/ask of (\w+)/.exec(prompt)?.[1] ?? "pricing"}</title>`;

test("The card counts the sessions a model may name, how many of them have an unclear name, and says which model reads them", async () => {
  const r = await rig(nameFor, [
    { id: "a", said: LONG },
    { id: "b" },
    { id: "c", title: "New session" },
    { id: "mine", title: "Pricing" },
    { id: "typed", said: LONG, named: "you" },
    { id: "gone", said: LONG, archived: true },
    { id: "bot", said: LONG, bot: "x" },
    { id: "side", said: LONG, sideOf: "a" },
    { id: "demo", said: LONG, agent: "@demo:default" },
  ]);
  try {
    // The quick model reads the Demo's session too, as thread.retitle has it.
    assert.deepEqual(await r.look(), { unclear: 3, all: 4, by: "Haiku 5.5" });
  } finally {
    r.done();
  }
});

test("Regenerate titles names the unclear ones one after another, the newest first, and moves nothing in the list", async () => {
  const r = await rig(nameFor, [{ id: "new", said: `ask of new ${LONG}` }, { id: "clear" }, { id: "old", said: `ask of old ${LONG}`, unread: true }]);
  try {
    const before = r.store.threads.map((t) => [t.id, t.updatedAt, t.unread, t.status]);
    const end = await r.whole("unclear");
    assert.deepEqual(end, { which: "unclear", state: "done", done: 2, of: 2, renamed: 2 });
    assert.deepEqual(r.runs.filter((x) => x.state === "running").map((x) => [x.id, x.done]), [["new", 0], ["old", 1]]);
    assert.deepEqual(r.names(), { new: "About new", clear: "ask of clear", old: "About old" });
    assert.deepEqual(r.store.threads.map((t) => [t.id, t.updatedAt, t.unread, t.status]), before, "naming a session moved it, or marked it");
    assert.equal(r.store.thread("new").named, "model");
    assert.equal((await r.look()).unclear, 0);
  } finally {
    r.done();
  }
});

test("A name you type is yours for good, before a run, while it asks, and after a model named the session on your word", async () => {
  let say = (_: string) => {};
  const r = await rig(() => new Promise<string>((ok) => (say = ok)), [{ id: "a", said: `ask of a ${LONG}` }, { id: "b", said: `ask of b ${LONG}` }, { id: "c", said: `ask of c ${LONG}` }]);
  try {
    await r.call("thread.update", { id: "c", title: "Mine" });
    await r.call("titles.regenerate", { which: "all" });
    await until(() => r.asked.length === 1);
    // The one being named, and the one after it.
    await r.call("thread.update", { id: "a", title: "Typed meanwhile" });
    await r.call("thread.update", { id: "b", title: "Typed ahead" });
    say("<title>From the model</title>");
    await until(() => r.runs.at(-1)?.state === "done");
    assert.deepEqual(r.names(), { a: "Typed meanwhile", b: "Typed ahead", c: "Mine" });
    assert.equal(r.asked.length, 1, "a model was asked for a name you had typed");
    // Asked for by hand, a model names it; along with others it still doesn't.
    const one = r.call("thread.retitle", { id: "c" });
    await until(() => r.asked.length === 2);
    say("<title>Tide times</title>");
    await one;
    assert.equal(r.store.thread("c").title, "Tide times");
    assert.equal((await r.look()).all, 0);
    // Undo of that one puts your name back, still yours.
    assert.deepEqual(await r.call("titles.undo", { id: "c" }), { undone: 1 });
    assert.deepEqual([r.store.thread("c").title, r.store.thread("c").named], ["Mine", "you"]);
  } finally {
    r.done();
  }
});

test("Undo of one Regenerate title leaves the session among those Liner may name, as it was", async () => {
  const r = await rig(nameFor, [{ id: "a", said: `ask of a ${LONG}` }]);
  try {
    const was = r.store.thread("a").title;
    await r.call("thread.retitle", { id: "a" });
    assert.equal(r.store.thread("a").updatedAt, 1000, "naming it moved it in the list");
    await r.call("titles.undo", { id: "a" });
    assert.equal(r.store.thread("a").title, was);
    assert.deepEqual(await r.look(), { unclear: 1, all: 1, by: "Haiku 5.5" });
  } finally {
    r.done();
  }
});

test("Undo puts back every name of the last run but one you typed since, and a second Undo has nothing left", async () => {
  const r = await rig(nameFor, [{ id: "a", said: `ask of a ${LONG}` }, { id: "b", said: `ask of b ${LONG}` }]);
  try {
    const was = r.names();
    await r.whole("unclear");
    await r.call("thread.update", { id: "b", title: "Mine now" });
    assert.deepEqual(await r.call("titles.undo"), { undone: 1 });
    assert.deepEqual(r.names(), { a: was.a, b: "Mine now" });
    assert.equal(r.store.thread("a").named, undefined);
    assert.equal(r.store.thread("a").updatedAt, 1000);
    assert.deepEqual(await r.call("titles.undo"), { undone: 0 });
  } finally {
    r.done();
  }
});

test("The old names of the last run are offered back once it is over, after a restart too, until they are put back", async () => {
  const home = temp("later");
  const r = await rig(nameFor, [{ id: "a", said: `ask of a ${LONG}` }, { id: "b", said: `ask of b ${LONG}` }], home);
  const was = r.names();
  try {
    await r.whole("unclear");
    const { back } = await r.look();
    assert.deepEqual([back?.names, back?.cut, Date.now() - back!.at < 60_000], [2, undefined, true]);
    r.store.flush();
  } finally {
    r.done();
  }
  const next = await rig(nameFor, [], home);
  try {
    assert.equal((await next.look()).back?.names, 2);
    await next.call("titles.undo");
    assert.deepEqual(next.names(), was);
    assert.equal((await next.look()).back, undefined);
  } finally {
    next.done();
  }
});

test("Regenerate title on the session a run is naming has its own Undo, and the run no longer counts that name as its own", async () => {
  const says: ((s: string) => void)[] = [];
  const r = await rig(() => new Promise<string>((ok) => void says.push(ok)), [{ id: "a", said: `ask of a ${LONG}` }, { id: "b", said: `ask of b ${LONG}` }]);
  const was = r.names();
  try {
    await r.call("titles.regenerate", { which: "all" });
    await until(() => says.length === 1);
    const one = r.call("thread.retitle", { id: "a" });
    says[0]("<title>From the run</title>");
    assert.deepEqual(await one, { title: "From the run", state: "renamed" });
    await until(() => says.length === 2);
    assert.deepEqual(await r.call("titles.undo", { id: "a" }), { undone: 1 });
    assert.equal(r.store.thread("a").title, was.a);
    says[1]("<title>The second</title>");
    await until(() => r.runs.at(-1)?.state === "done");
    assert.equal(r.runs.at(-1)!.renamed, 1);
    assert.equal((await r.look()).back?.names, 1);
    assert.deepEqual(await r.call("titles.undo"), { undone: 1 });
    assert.deepEqual(r.names(), was);
  } finally {
    r.done();
  }
});

test("Stop ends the run where it is, the one being named keeps its old name, and asking twice is one run", async () => {
  let held = false;
  const r = await rig((p) => (held ? new Promise<string>(() => {}) : ((held = true), nameFor(p))), [{ id: "a", said: `ask of a ${LONG}` }, { id: "b", said: `ask of b ${LONG}` }, { id: "c" }]);
  try {
    const both = await Promise.all([r.call("titles.regenerate", { which: "all" }), r.call("titles.regenerate", { which: "unclear" })]) as TitlesRun[];
    assert.deepEqual(both.map((x) => [x.which, x.of]), [["all", 3], ["all", 3]]);
    await until(() => r.asked.length === 2);
    assert.equal((await r.look()).run?.id, "b", "a window opened now sees how far it is");
    await r.call("titles.stop");
    assert.deepEqual(r.runs.at(-1), { which: "all", state: "stopped", done: 1, of: 3, renamed: 1 });
    assert.deepEqual(r.names(), { a: "About a", b: titleFrom(`ask of b ${LONG}`), c: "ask of c" });
    assert.equal((await r.look()).run, undefined);
  } finally {
    r.done();
  }
});

test("Three failures in a row end the run with the last one's words, and one that failed between others doesn't", async () => {
  const limit = "You've hit your limit · resets 3am";
  const all = ["a", "b", "c", "d", "e"].map((id) => ({ id }));
  const r = await rig(() => limit, all);
  try {
    const end = await r.whole("all");
    assert.equal(end.state, "failed");
    assert.match(end.why!, /Haiku 5\.5 didn't give a title\. You've hit your limit/);
    assert.equal(r.asked.length, 3);
  } finally {
    r.done();
  }
  const some = await rig((p) => (/ask of [bd]/.test(p) ? limit : nameFor(p)), all);
  try {
    assert.deepEqual(await some.whole("all"), { which: "all", state: "done", done: 5, of: 5, renamed: 3 });
  } finally {
    some.done();
  }
  // Too few for three in a row, and none of them named: it still says why.
  const two = await rig(() => limit, all.slice(0, 2));
  try {
    assert.equal((await two.whole("all")).state, "failed");
  } finally {
    two.done();
  }
});

test("A name a model finds good is kept, no longer counts as unclear and isn't counted as regenerated", async () => {
  const r = await rig(() => `<title>${LONG}</title>`, [{ id: "a", said: LONG }]);
  try {
    assert.equal((await r.whole("unclear")).renamed, 0);
    assert.deepEqual([r.store.thread("a").title, r.store.thread("a").named], [LONG, "model"]);
    assert.equal((await r.look()).unclear, 0);
  } finally {
    r.done();
  }
});

test("Closed in the middle of a run, Liner Code still has the old names it had taken, and offers them back", async () => {
  const home = temp("cut");
  let held = false;
  const r = await rig((p) => (held ? new Promise<string>(() => {}) : ((held = true), nameFor(p))), [{ id: "a", said: `ask of a ${LONG}` }, { id: "b", said: `ask of b ${LONG}` }], home);
  const was = r.names();
  await r.call("titles.regenerate", { which: "all" });
  await until(() => r.asked.length === 2);
  r.store.flush();
  const kept = JSON.parse(readFileSync(join(home, "titles-run.json"), "utf8"));
  assert.deepEqual(kept.took, [{ id: "a", was: was.a, now: "About a" }]);
  // The next start, on the same home, with nothing said to the first run.
  const next = await rig(nameFor, [], home);
  try {
    assert.equal(next.store.thread("a").title, "About a");
    assert.equal((await next.look()).back?.cut, true);
    assert.equal((await next.look()).back?.names, 1);
    assert.deepEqual(await next.call("titles.undo"), { undone: 1 });
    assert.deepEqual(next.names(), was);
    assert.equal((await next.look()).back, undefined);
  } finally {
    // Lets go of the ask nobody answers, or its minute would hold this file open.
    await r.call("titles.stop");
    next.done();
    r.done();
  }
});

test("The card's line on who reads them is true of a plan, a key and an endpoint alike", () => {
  const card = readFileSync(new URL("../../ui/src/app/RegenerateTitles.tsx", import.meta.url), "utf8");
  assert.ok(card.includes("`Read by ${l.by}, and counts as usage` : \"Read by its own model, and counts as usage\""));
  assert.doesNotMatch(card, /your plan/);
});

test("With 300 sessions on disk the card has its counts in under a second, and the engine is never held for more than a moment", async () => {
  const home = temp("many");
  const first = new Store(home);
  first.putProject({ id: "p", name: "Foreshore", path: temp("dir"), git: false, createdAt: 1 });
  // Long ones, as they are after weeks of work: about 2 MB each, nearly all of it after the first message.
  const long = Array.from({ length: 20 }, (_, i) => JSON.stringify({ kind: "text", id: `x${i}`, turn: 1, at: 1, text: "words ".repeat(17_000), streaming: false })).join("\n");
  for (let i = 0; i < 300; i++) {
    const text = `ask of s${i} ${LONG}`;
    first.putThread({ id: `s${i}`, projectId: "p", title: titleFrom(text), agent: "@claude:claude-opus-5-5", status: "done", access: "full", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1 } as Thread);
    first.putItem(`s${i}`, { kind: "user", id: "u", turn: 1, at: 1, text } as Item);
  }
  first.flush();
  for (let i = 0; i < 300; i++) appendFileSync(join(home, "threads", `s${i}.jsonl`), `${long}\n`);
  // Read anew, so nothing is in memory.
  const r = await rig(nameFor, [], home);
  try {
    // The first ask waits for the tools' own look: only the look at the sessions is timed.
    await r.call("providers.refresh", {});
    await new Promise((ok) => setTimeout(ok, 50));
    let held = 0;
    let last = performance.now();
    const beat = setInterval(() => {
      held = Math.max(held, performance.now() - last);
      last = performance.now();
    }, 1);
    const from = performance.now();
    const look = await r.look();
    const took = performance.now() - from;
    await new Promise((ok) => setTimeout(ok, 5));
    clearInterval(beat);
    assert.deepEqual(look, { unclear: 300, all: 300, by: "Haiku 5.5" });
    assert.ok(took < 1000, `${took} ms`);
    assert.ok(held < 50, `the engine was held for ${held} ms`);
  } finally {
    r.done();
    rmSync(home, { recursive: true, force: true });
  }
});

test("With no model but the Demo the card says so, and a run names nothing", async () => {
  const r = await rig(nameFor, [{ id: "a", said: LONG, agent: "@demo:default" }]);
  try {
    providers.claude = { ...providers.claude, detect: async () => ({ ...info("claude", []), available: false }) } as Provider;
    await r.call("providers.refresh", {});
    assert.deepEqual(await r.look(), { unclear: 0, all: 0, demo: true });
    assert.deepEqual(await r.whole("all"), { which: "all", state: "done", done: 0, of: 0, renamed: 0 });
  } finally {
    r.done();
  }
});

test("A first message is found in a log without reading past it, across the pieces it is read in, and none where there is none", () => {
  const store = new Store(temp("first"));
  store.putProject({ id: "p", name: "p", path: temp("dir"), git: false, createdAt: 1 });
  const thread = (id: string) => store.putThread({ id, projectId: "p", title: "x", agent: "demo", status: "done", access: "full", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1 } as Thread);
  thread("t"), thread("none"), thread("empty");
  const say = (id: string, item: object) => store.putItem(id, { turn: 1, at: 1, ...item } as Item);
  // A step's long output before it, and a message longer than one piece itself.
  say("t", { kind: "text", id: "x", text: `says "kind":"user" in its words ${"é".repeat(90_000)}`, streaming: false });
  const long = `${"🌊 tide ".repeat(20_000)}end`;
  say("t", { kind: "user", id: "u1", text: long });
  say("t", { kind: "user", id: "u2", text: "second" });
  say("none", { kind: "text", id: "x", text: "only the agent", streaming: false });
  store.flush();
  const again = new Store(store.home);
  assert.equal(again.firstMessage("t")?.text, long);
  assert.equal(again.firstMessage("none"), undefined);
  assert.equal(again.firstMessage("empty"), undefined);
  assert.equal(store.firstMessage("t")?.id, "u1", "from memory, the same");
});

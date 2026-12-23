/*
  What the session page and a bot's chat say of each other, as the app works it out before it draws: the foot of Changes
  (review-ask.ts), the pick for one message (once.ts), @ and a bot's name (at-bots.ts), the cards of a tool that is signed out and of
  no internet (stop-card.ts), what a bot's work asks in its chat, and every bot's part of a plan in its lead's profile. Run with
  `node --test engine/test/session-and-bots-ui.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Bot, BotPlan, BotTask, Item, Thread } from "../../contracts/src/index.ts";
import { BOT_ROLES, readsChanges } from "../../contracts/src/index.ts";
import { botsFor, botsNamed, canName, handOut, handWords, wordsFor } from "../../ui/src/app/at-bots.ts";
import { mentionAt } from "../../ui/src/app/composer-rules.ts";
import { onceNow, onceSent, ownRuns, pickOnce, shownRuns, takesOnce, turnOnce } from "../../ui/src/app/once.ts";
import { reviewersFor, reviewFoot } from "../../ui/src/app/review-ask.ts";
import { alsoOut, alsoWords, stopWords, whenWords } from "../../ui/src/app/stop-card.ts";
import { rowAskOf } from "../../ui/src/app/inbox-list.ts";
import { profileParts, workAskWords } from "../../ui/src/app/bots/page-words.ts";
import { botLine, workAsks } from "../../ui/src/app/bots/words.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const bot = (id: string, name: string, o: Partial<Bot> = {}) => ({ id, name, face: { shape: "round", tint: "teal" }, job: "", version: 1, agent: "@claude:x", limit: "shows", projectId: `p_${id}`, threadId: `t_${id}`, createdAt: 1, updatedAt: 1, ...o }) as Bot;
const session = (id: string, o: Partial<Thread> = {}) => ({ id, projectId: "pr", title: id, status: "done", turns: 2, ...o }) as Thread;
const keel = bot("keel", "Keel", { job: "Reviews changes before they land." });
const quill = bot("quill", "Quill", { job: "Writes the release notes." });

/* ---------- The foot of Changes ---------- */

test("The foot of Changes offers a bot whose job is reviewing by name, else any of yours to choose, else nothing", () => {
  const t = session("s");
  assert.deepEqual(reviewFoot(t, [quill, keel], [], []), { kind: "one", bot: keel, label: "Ask Keel to review" });
  assert.deepEqual(reviewFoot(t, [quill], [], []), { kind: "pick", bots: [quill], label: "Ask a bot to review" });
  assert.equal(reviewFoot(t, [], [], []), undefined);
  // It waits for the turn, as Commit does.
  assert.match(ui("AskReview.tsx"), /const off = busy \|\| held \|\| turning;/);
  // Not the one that did the work, one kept out of the project, one that lives elsewhere, a deleted or a paused one.
  assert.deepEqual(reviewersFor(session("s", { work: { botId: "keel", taskId: "k" } }), [keel, quill]).map((b) => b.name), ["Quill"]);
  assert.equal(reviewFoot(t, [{ ...keel, folders: ["other"] }, { ...keel, id: "a", retired: 1 }, { ...keel, id: "b", paused: true }, { ...keel, id: "c", lives: { at: 1 } as never }], [], []), undefined);
  assert.equal(reviewFoot(session("s", { sideOf: "x" }), [keel], [], []), undefined);
});

test("Of the roles a bot can start from, only the Reviewer's job reads as reviewing", () => {
  assert.deepEqual(BOT_ROLES.filter((r) => readsChanges(r)).map((r) => r.id), ["reviewer"]);
});

test("Once asked, the foot says how the review stands and opens it, and asks again only after the session has changed since", () => {
  const t = session("s", { turns: 3 });
  const task = (o: Partial<BotTask>) => ({ id: "k", botId: "keel", key: "review-k", title: "Review", brief: "", projectId: "pr", state: "working", threadId: "r", reads: true, reviews: { threadId: "s", turns: 3 }, createdAt: 5, ...o }) as BotTask;
  const see = (o: Partial<BotTask>, at: Thread["status"] = "running", turns = 3) => {
    const f = reviewFoot({ ...t, turns }, [keel], [task(o)], [{ id: "r", status: at }])!;
    return [f.kind, f.label, "open" in f ? f.open : ""];
  };
  assert.deepEqual(see({ state: "line", threadId: undefined }), ["going", "Keel reviews it next", "t_keel"]);
  assert.deepEqual(see({ state: "line", ask: { why: "first", want: { agent: "@claude:x" }, usual: { agent: "@claude:x" } } }), ["going", "Keel asks which model to use", "t_keel"]);
  assert.deepEqual(see({}), ["going", "Keel is reviewing", "r"]);
  assert.deepEqual(see({}, "waiting"), ["going", "Keel asks you", "r"]);
  assert.deepEqual(see({ state: "done" }, "done"), ["read", "Keel reviewed it", "r"]);
  assert.deepEqual(see({ state: "done" }, "done", 4), ["one", "Ask Keel again", ""], "a review from before the last change still reads as one of it");
  assert.deepEqual(see({ state: "failed" }, "error"), ["one", "Ask Keel to review", ""]);
});

/* ---------- Only for the next message ---------- */

const SONNET = "claude:sonnet";
const OPUS = "claude:opus";
const own = { agent: `@${SONNET}`, effort: "high" };

test("Turned on after a pick, the switch gives the session its own model back and keeps the pick for the message", () => {
  const was = { ...own, runs: SONNET };
  const t = turnOnce(was, { agent: `@${OPUS}`, model: undefined, effort: "max", runs: OPUS });
  assert.deepEqual(t, { once: { ref: OPUS, effort: "max" }, back: { agent: `@${SONNET}`, model: undefined, effort: "high" } });
  assert.deepEqual(turnOnce(was, was), { once: { ref: SONNET, effort: "high" } }, "with nothing picked it changes the session");
  // The card moved the session to another tool: that isn't taken back, as its conversation went along.
  assert.equal(turnOnce(was, { agent: "@codex:gpt", effort: "high", runs: "codex:gpt" }).back, undefined);
});

test("While the switch is on a pick changes the message's model and never the session, and another tool's is refused", () => {
  const on = { ref: SONNET, effort: "high" };
  assert.deepEqual(pickOnce(on, { agent: `@${OPUS}`, sidekick: undefined, model: undefined }), { once: { ref: OPUS, effort: "high" } });
  assert.deepEqual(pickOnce(on, { effort: "max" }), { once: { ref: SONNET, effort: "max" } });
  assert.deepEqual(pickOnce(on, { agent: "@codex:gpt" }), { once: on, refused: true });
  assert.deepEqual(pickOnce(on, { access: "read" }), { once: on, rest: { access: "read" } }, "the permissions wait for one message too");
  // Fusion and an agent of yours are the session's.
  assert.equal(pickOnce(on, { sidekick: "claude:haiku" }).once, null);
  assert.equal(pickOnce(on, { agent: "frontend" }).once, null);
});

test("The box shows the pick, sends it only where it differs, and shows the session's own again while that message runs", () => {
  const once = { ref: OPUS, effort: "max" };
  assert.deepEqual(shownRuns(own, once), { agent: `@${OPUS}`, model: undefined, effort: "max" });
  assert.deepEqual(onceSent(own, SONNET, once), { model: OPUS, effort: "max" });
  assert.equal(onceSent(own, SONNET, { ref: SONNET, effort: "high" }), undefined);
  assert.equal(onceNow({ ...own, sidekick: "claude:haiku" }, SONNET, once), undefined, "a pair's lead is swapped for one message");
  assert.equal(onceNow(own, "codex:gpt", once), undefined, "it outlives a move to another tool");
  assert.deepEqual(ownRuns({ agent: `@${SONNET}`, model: OPUS, effort: "max" }, { once: OPUS, effort: "high", onceEffort: "max" }), { agent: `@${SONNET}`, model: undefined, effort: "high" });
  // After the send, and only once it went, the pick is let go.
  assert.match(ui("Composer.tsx"), /: onSend\(payload\)\);\s*if \(waits\)[^\n]*\n\s*\/\/[^\n]*\n\s*setOnce\(undefined\);/);
});

/* ---------- @ and a bot's name ---------- */

test("A message goes to the bots its words name, by their whole names, and a path, a file or a longer word names none", () => {
  const two = bot("two", "Keel two");
  const all = [keel, two, quill];
  const named = (text: string) => botsNamed(text, all).map((b) => b.name);
  assert.deepEqual(named("@Keel is this right?"), ["Keel"]);
  assert.deepEqual(named("ask @keel, and @Quill."), ["Keel", "Quill"]);
  assert.deepEqual(named("@Keel two, look"), ["Keel two"]);
  for (const t of ["@Keel/notes", "@keel.md", "@Keels", "mail me@Keel", "Keel", "/goal @Keel"]) assert.deepEqual(named(t), [], t);
  assert.equal(wordsFor("@Keel, is this right?", "Keel"), "is this right?");
  assert.equal(wordsFor("Is this right, @Keel?", "Keel"), "Is this right, @Keel?");
  assert.equal(wordsFor("@Keel", "Keel"), "@Keel");
  assert.deepEqual(botsFor(all, "tw").map((b) => b.name), ["Keel two"]);
  assert.deepEqual(canName([keel, bot("x", "X", { retired: 1 }), bot("y", "Y", { lives: { at: 1 } as never })]).map((b) => b.name), ["Keel"]);
});

test("A name is whole in any script, and may stand in a bracket or a quote", () => {
  const all = [bot("ana", "Ana"), bot("anais", "Anaïs"), bot("med", "Media")];
  const named = (text: string) => botsNamed(text, all).map((b) => b.name);
  assert.deepEqual(named("@Anaïs wrote it"), ["Anaïs"]);
  assert.deepEqual(named("@Anai\u0308s wrote it"), ["Anaïs"], "an accent typed as a mark of its own names another bot");
  assert.deepEqual(botsNamed("@Anaïs wrote it", [all[0]]), [], "Ana gets what was for Anaïs");
  assert.deepEqual(named("look (@Ana) and “@Media”"), ["Ana", "Media"]);
  assert.equal(wordsFor("(@Ana) look", "Ana"), "(@Ana) look");
  assert.deepEqual([mentionAt("@Anaï"), mentionAt("see (@An")], [{ start: 0, query: "Anaï", kind: "@" }, { start: 5, query: "An", kind: "@" }]);
  assert.equal(mentionAt("($a"), null);
});

test("When the second of two bots doesn't get a message, the same words sent again go only to it", async () => {
  const sent: string[] = [];
  let away = true;
  const send = async (b: Bot) => {
    if (b.id === "quill" && away) throw new Error("no");
    sent.push(b.name);
  };
  const first = await handOut([keel, quill], send);
  assert.deepEqual([first.got.map((b) => b.name), Boolean(first.failed)], [["Keel"], true]);
  away = false;
  await handOut([keel, quill].filter((b) => !first.got.includes(b)), send);
  assert.deepEqual(sent, ["Keel", "Quill"]);
  assert.equal(handWords([quill], false, [keel]), "Keel has it already. Goes to Quill when you send it. This session doesn't get it");
  const c = ui("Composer.tsx");
  assert.match(c, /const handed = keepHere \? NO_BOTS : named\.filter\(\(b\) => !has\(b\)\);/);
  assert.match(c, /if \(r\.got\.length\) setHad\(\{ text: said,/);
});

test("A command of Liner Code's leaves the pick for the next message, and says so", () => {
  assert.deepEqual(["/goal all tests pass", "/reviewer", "/compact", "Fix it", "/teamwork build it"].map(takesOnce), [false, false, false, true, true]);
  assert.match(ui("Composer.tsx"), /if \(waits\) return void toast\(KEPT_WORDS\.title/);
});

test("The box says whose chat the words go to before they go, and with bots hidden or none it offers none", () => {
  assert.equal(handWords([keel], false), "Goes to Keel when you send it. This session doesn't get it");
  assert.equal(handWords([keel, quill], true), "Goes to Keel and Quill when you send it. No session starts");
  assert.equal(handWords([{ ...keel, paused: true }], false), "Keel is paused, so this can't go there now");
  const c = ui("Composer.tsx");
  assert.match(c, /mates && botsShown\(s\.settings\) \? s\.bots : NO_BOTS/);
  assert.match(c, /const named = editing \|\| ask \? NO_BOTS/, "words that answer an ask go to a bot instead");
  // Sent from the one place that sends, after the check for keys, and nothing of it to the session.
  assert.match(c, /if \(to\.length && !edit && !way\.to\) \{[\s\S]{0,400}?if \(!r\.failed\) return void mates\?\.onHanded\?\.\(to\);/);
  assert.match(ui("Session.tsx"), /mates=\{slot \|\| thread\.security \|\| thread\.remote \? undefined/);
});

/* ---------- Signed out, and offline ---------- */

test("The signed-out card says when the session stopped, and names the bots the same sign-in holds up", () => {
  const refused = (id: string, o: Partial<Thread> = {}) => session(id, { status: "error", problem: { kind: "auth", message: "no", at: 1, tool: "claude" }, ...o });
  const c = { kind: "signin", provider: "claude", label: "Claude Code", login: "x", known: true, key: false } as const;
  const at = new Date(2026, 11, 23, 10, 46).getTime();
  assert.equal(whenWords(at, at + 3600_000), "10:46");
  assert.equal(whenWords(at, at + 86_400_000), "10:46 on 23 December");
  assert.match(stopWords(c, "this Mac", "10:46").line, /^Its sign-in ended, and this stopped at 10:46\. Your work is saved/);
  assert.match(stopWords({ ...c, known: false }, "this Mac", "10:46").line, /^It refused at 10:46\./);
  const bots = [keel, quill, bot("gull", "Gull", { paused: true })];
  const me = refused("s", { work: { botId: "keel", taskId: "k" } });
  const threads = [me, refused("w", { work: { botId: "keel", taskId: "k2" } }), refused("t_quill", { bot: "quill" }), refused("t_gull", { bot: "gull" }), refused("mine"), refused("other", { bot: "quill", problem: { kind: "auth", message: "", at: 1, tool: "codex" } })];
  assert.deepEqual(alsoOut("claude", me, { threads, bots }), { bots: ["Quill"], threads: ["t_quill"] });
  assert.equal(alsoWords(["Quill"]), "Quill waits for this too");
  assert.equal(alsoWords(["A", "B"]), "A and B wait for this too");
  assert.equal(alsoWords(["A", "B", "C", "D"]), "A, B and 2 more bots wait for this too");
  // A bot's chat is in no list of sessions, so the card looks through the chats as well.
  assert.match(ui("StopCard.tsx"), /threads: \[\.\.\.threads, \.\.\.chats\]/);
  // What it says is so: the same press has them go on once the tool is in.
  assert.match(ui("StopCard.tsx"), /for \(const id of also\.threads\) waits\.ask\(id, card\.provider\);/);
});

test("The offline card says since when only where this window saw the line go", () => {
  assert.match(ui("StopCard.tsx"), /since !== undefined && <span className="lc-dask-by">Since \{whenWords\(since\)\}<\/span>/);
  const o = ui("online.ts");
  assert.match(o, /if \(now\(\)\) markSince\(\);\s*window\.addEventListener\("online", markSince\);\s*window\.addEventListener\("offline", markSince\);/, "a window that opens offline says it went as it opened");
  assert.match(o, /sessionStorage, SINCE/, "an old time from another day comes back");
});

/* ---------- What a bot's work asks ---------- */

test("Work that waits on you asks in its bot's chat too, with what it would run in full and only the answers its session has", () => {
  const work = { id: "k", botId: "keel", key: "k", title: "Make the chart faster", brief: "", projectId: "pr", state: "working", threadId: "s", createdAt: 1 } as BotTask;
  const waits = session("s", { status: "waiting", asking: { text: "Run npm install?" }, work: { botId: "keel", taskId: "k" } });
  assert.deepEqual(workAsks(keel, [work], [waits]).map((x) => x.thread.id), ["s"]);
  assert.deepEqual(workAsks(keel, [{ ...work, held: true }], [waits]), []);
  assert.deepEqual(workAsks(quill, [work], [waits]), []);
  // A plain helper's work has no chat of its own: the bot that leads the plan asks for it.
  assert.equal(workAsks(quill, [{ ...work, helper: true, planIn: "quill" }], [waits]).length, 1);
  assert.deepEqual(botLine(keel, undefined, [work], { threads: [waits] }), { text: "Asks: Run npm install?", tone: "warn" });
  const ask = { kind: "approval", id: "a", turn: 1, at: 1, tool: "Bash", title: "Run", risk: "low", fields: [{ label: "Command", value: "npm install d3" }, { label: "Where", value: "/x" }], state: "asking" } as unknown as Item;
  const row = rowAskOf(waits, [{ kind: "turn", id: "t", turn: 1, at: 1, status: "running" } as unknown as Item, ask])!;
  assert.equal(row.command, "npm install d3");
  assert.deepEqual(workAskWords(work.title, row, waits.asking!.text), { question: "“Make the chart faster” wants to run a command. Is that OK?", see: "See exactly what it runs" });
  assert.equal(workAskWords(work.title, { ...row, command: undefined }, "Edit tides.js?").question, "“Make the chart faster” asks: Edit tides.js?");
  assert.equal(workAskWords(work.title, { kind: "question", question: "Monday or Sunday?" }, undefined).see, undefined);
  const card = ui("bots/BotCards.tsx");
  // Open by itself where it can't be undone, and a yes only from the row's own gate.
  assert.match(card, /seen\?\.id === ask\.itemId \? seen\.open : Boolean\(ask\.high\)/);
  assert.match(card, /ask\.kind === "approval" \? \[\.\.\.ask\.choices, \{ label: NO_WORD, call: no \}\] : ask\.choices/);
  assert.match(ui("bots/BotChat.tsx"), /\{loaded && !bot\.lives && <WorkAsks bot=\{bot\} \/>\}/);
});

/* ---------- The lead's profile during a plan ---------- */

test("A bot that leads a plan lists every bot's part under Sessions, before Start, while it goes and once it is ready to land", () => {
  const cove = bot("cove", "Cove");
  const bots = [cove, keel, quill];
  const rows = [
    { who: "bot" as const, botId: "quill", title: "Write the notes", brief: "b" },
    { who: "bot" as const, botId: "keel", title: "Check the notes", brief: "b", after: "quill" },
    { who: "bot" as const, botId: "cove", title: "Tidy up", brief: "b" },
    { who: "helper" as const, title: "Draw it", brief: "b", out: true as const },
  ];
  const plan = (o: Partial<BotPlan>): BotPlan => ({ id: "p1", botId: "cove", projectId: "pr", rows, state: "asking", at: 1, updatedAt: 1, ...o });
  const task = (who: string, o: Partial<BotTask> = {}): BotTask => ({ id: `k_${who}`, botId: who, key: `g-p1-${who}`, title: rows.find((r) => r.botId === who)!.title, brief: "b", projectId: "pr", state: "working", threadId: `s_${who}`, planIn: "cove", planId: "p1", createdAt: 1, ...o });
  const see = (p: BotPlan, tasks: BotTask[], threads: Thread[] = []) => profileParts(cove, { bots, plans: [p], tasks, threads }).map((x) => [x.title, x.by, x.line?.text]);
  const START = "Starts when you press Start";
  assert.deepEqual(see(plan({}), []), [["Write the notes", "Quill", START], ["Check the notes", "Keel", START], ["Tidy up", undefined, START]]);
  assert.deepEqual(see(plan({ state: "later" }), []), [], "a plan you said not now to reads as work on its way");
  const running = (who: string) => session(`s_${who}`, { status: "running" });
  assert.deepEqual(see(plan({ state: "started", started: 2 }), [task("quill"), task("keel", { state: "line", threadId: undefined, createdAt: 2 }), task("cove", { createdAt: 3 })], [running("quill"), running("cove")]), [["Write the notes", "Quill", undefined], ["Tidy up", undefined, undefined], ["Check the notes", "Keel", "Waits for Quill"]]);
  const ready = session("s_quill", { toReview: 2, worktree: { path: "/x", branch: "b" } });
  const done = profileParts(cove, { bots, plans: [plan({ state: "started", started: 2, ended: 9 })], tasks: [task("quill", { state: "done", endedAt: 8 }), task("quill", { id: "old", state: "failed", createdAt: 0, endedAt: 3 })], threads: [ready] });
  assert.deepEqual(done.map((x) => [x.title, x.by, x.line, x.thread]), [["Write the notes", "Quill", { text: "Ready to land", tone: "warn" }, "s_quill"]], "a part tried again is there twice");
  // Its own work beside the plan stays, and another bot's plan isn't its.
  assert.deepEqual(profileParts(quill, { bots, plans: [plan({ state: "started" })], tasks: [task("quill")], threads: [running("quill")] }).map((x) => [x.title, x.by]), [["Write the notes", undefined]]);
});

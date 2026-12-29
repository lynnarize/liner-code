/*
  The Bots list beside the rail (step 2b): pins, your folders, No folder and Hidden, what a row says, its right-click menu, what an
  answer that streams redraws, group chats left out while they are off, and a bot's own window. The rules run under plain Node
  (bots/list-rules.ts, bots/bot-window.ts, bots/away-time.ts); how they are wired is read from the source. The shell's half of the
  window is desktop/test/window-state.test.ts. Run with `node --test engine/test/bots-list.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Bot, BotFolder, BotPlan, BotTask, Thread } from "../../contracts/src/index.ts";
import { GROUPS_ON } from "../../contracts/src/index.ts";
import { AWAY_MS, hereNow, setEngineUp, watchHere } from "../../ui/src/app/bots/away-time.ts";
import { askMain, botOf } from "../../ui/src/app/bots/bot-window.ts";
import { botList, botMenu, folderMoves, HIDDEN, letterRow, newFolderName, NO_FOLDER, rowSays, rowUnread } from "../../ui/src/app/bots/list-rules.ts";
import { botLine, botState, botWaits } from "../../ui/src/app/bots/words.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const list = ui("bots/BotList.tsx");
const app = ui("App.tsx");
const side = ui("Sidebar.tsx");
const bot = (id: string, o: Partial<Bot> = {}) => ({ id, name: id, threadId: `th_${id}`, projectId: `p_${id}`, job: "", ...o }) as Bot;
const chat = (id: string, o: Partial<Thread> = {}) => ({ id: `th_${id}`, bot: id, status: "idle", ...o }) as Thread;
const folder = (id: string, bots: string[], o: Partial<BotFolder> = {}): BotFolder => ({ id, name: id, bots, ...o });
const open = { none: false, hidden: true };
const parts = (l: ReturnType<typeof botList>) => l.parts.map((p) => [p.id, p.bots.map((b) => b.id).join()]);

/* ---------- The order ---------- */

test("Pinned bots come first with the main one before the others, then your folders in your order, then No folder, then the ones you hid", () => {
  const bots = [bot("quill"), bot("cove", { main: true }), bot("pilot"), bot("keel"), bot("orbit"), bot("gull", { hidden: true }), bot("gone", { retired: 1 })];
  const chats = bots.map((b) => chat(b.id, ["quill", "cove"].includes(b.id) ? { pinned: true } : {}));
  const l = botList({ bots, chats, folders: [folder("website", ["orbit"]), folder("foreshore", ["keel", "gone"])], tasks: [], plans: [], threads: [], talks: [], routines: [] }, open);
  assert.deepEqual(l.pins.map((b) => b.id), ["cove", "quill"]);
  assert.deepEqual(parts(l), [["website", "orbit"], ["foreshore", "keel"], [NO_FOLDER, "pilot"], [HIDDEN, "gull"]]);
  assert.deepEqual(l.parts.map((p) => [p.name, p.headed, p.folded]), [["website", true, false], ["foreshore", true, false], ["No folder", true, false], ["Hidden", true, true]]);
});

test("Every bot you haven't deleted is in the list once, whatever its marks say, and never behind a name that isn't drawn", () => {
  const bots = Array.from({ length: 40 }, (_, i) => bot(`b${i}`, { ...(i % 7 === 0 ? { hidden: true as const } : {}), ...(i % 13 === 0 ? { retired: 1 } : {}), ...(i === 3 ? { main: true as const } : {}) }));
  // A bot in two folders, one pinned and in a folder, a folder naming a bot that is gone: none is a reason to lose or double one.
  const folders = Array.from({ length: 8 }, (_, i) => folder(`f${i}`, [`b${i}`, `b${i + 1}`, `b${i + 20}`, "nobody"], i % 2 ? { folded: true } : {}));
  const chats = bots.filter((_, i) => i !== 5).map((b, i) => chat(b.id, i % 5 === 0 ? { pinned: true } : {}));
  for (const shut of [open, { none: true, hidden: false }]) {
    const l = botList({ bots, chats, folders, tasks: [], plans: [], threads: [], talks: [], routines: [] }, shut);
    const all = [...l.pins, ...l.parts.flatMap((p) => p.bots)].map((b) => b.id);
    assert.deepEqual([...all].sort(), bots.filter((b) => !b.retired).map((b) => b.id).sort());
    assert.ok(l.parts.every((p) => p.headed || !p.folded));
  }
  // With no folder of yours there is no "No folder" either, and what you folded of it before hides nothing.
  const bare = botList({ bots: [bot("a"), bot("b")], chats: [], folders: [], tasks: [], plans: [], threads: [], talks: [], routines: [] }, { none: true, hidden: true });
  assert.deepEqual(bare.parts.map((p) => [p.id, p.headed, p.folded, p.bots.length]), [[NO_FOLDER, false, false, 2]]);
});

test("A saved set of bots from before folders opens with all of them in one list, in their order", () => {
  const l = botList({ bots: [bot("cove"), bot("pilot"), bot("keel")], chats: [chat("cove"), chat("pilot"), chat("keel")], folders: [], tasks: [], plans: [], threads: [], talks: [], routines: [] }, open);
  assert.deepEqual([l.pins.length, parts(l)], [0, [[NO_FOLDER, "cove,pilot,keel"]]]);
});

test("A folder says that a bot in it asks you only while it is folded, and Hidden never does", () => {
  const bots = [bot("pilot"), bot("keel", { skillAsk: "Release" }), bot("gull", { hidden: true, teamAsk: true }), bot("orbit")];
  const ask = [{ id: "t", botId: "orbit", state: "line", ask: { why: "stronger" } }] as unknown as BotTask[];
  const chats = [chat("pilot", { status: "waiting" }), chat("keel"), chat("gull"), chat("orbit")];
  const asks = (folded: boolean) => botList({ bots, chats, folders: [folder("a", ["pilot"], folded ? { folded } : {}), folder("b", ["keel"], { folded: true })], tasks: ask, plans: [], threads: [], talks: [], routines: [] }, { none: folded, hidden: true }).parts.map((p) => [p.id, p.asks]);
  assert.deepEqual(asks(true), [["a", true], ["b", true], [NO_FOLDER, true], [HIDDEN, false]]);
  assert.deepEqual(asks(false), [["a", false], ["b", true], [NO_FOLDER, false], [HIDDEN, false]]);
});

test("A folded folder says to a screen reader that a bot in it wrote, also beside one that asks, draws no dot for it, and Hidden never says it", () => {
  const bots = [bot("pilot"), bot("keel"), bot("orbit"), bot("gull", { hidden: true }), bot("away", { lives: { on: "s", name: "harbor", state: "gone" } as unknown as Bot["lives"] })];
  const s = { bots, tasks: [], plans: [], threads: [], talks: [], routines: [], wrote: new Set(["away"]) };
  const wrote = (folded: boolean, chats: Thread[]) => botList({ ...s, chats, folders: [folder("a", ["pilot", "keel"], folded ? { folded } : {}), folder("b", ["away"], { folded: true })] }, { none: folded, hidden: true }).parts.map((p) => [p.id, p.asks, p.wrote]);
  const news = (id: string, o: Partial<Thread> = {}) => chat(id, { unread: true, ...o });
  assert.deepEqual(wrote(true, [news("pilot"), chat("keel"), news("orbit", { status: "running" }), news("gull")]), [["a", false, true], ["b", false, true], [NO_FOLDER, false, false], [HIDDEN, false, false]]);
  assert.deepEqual(wrote(false, [news("pilot"), chat("keel"), news("orbit"), news("gull")]), [["a", false, false], ["b", false, true], [NO_FOLDER, false, false], [HIDDEN, false, false]], "open, its rows say it themselves");
  assert.deepEqual(wrote(true, [news("pilot"), chat("keel", { status: "waiting" }), news("orbit")])[0], ["a", true, true], "one that wrote is out of sight behind the one that asks");
  assert.deepEqual(wrote(true, [chat("pilot"), news("keel", { status: "waiting" }), news("orbit")])[0], ["a", true, false], "the one that wrote is the one that asks");
  const list = ui("bots/BotList.tsx");
  assert.match(list, /\$\{part\.asks \? ", one of them asks you" : ""\}\$\{part\.wrote \? ", one of them wrote" : ""\}/);
  assert.doesNotMatch(list, /part\.wrote && </);
});

/* ---------- A plan ---------- */

const plan = (botId: string, o: Partial<BotPlan> = {}) => ({ id: "p1", botId, projectId: "p", rows: [{ who: "bot", botId: "pilot", title: "Add a week view", brief: "" }], state: "asking", at: 1, updatedAt: 1, ...o }) as BotPlan;
const piece = (o: Partial<BotTask> = {}) => ({ id: "t1", botId: "pilot", key: "g-p1-pilot", planId: "p1", planIn: "cove", title: "Add a week view", state: "done", threadId: "w1", createdAt: 1, endedAt: 1, ...o }) as BotTask;
const work = { id: "w1", status: "idle", toReview: 2, worktree: { path: "/w", branch: "b" } } as unknown as Thread;

test("A bot whose plan waits for Start asks as one with a question does, and one with something to land says so with its face as it was", () => {
  const cove = bot("cove");
  const start = botLine(cove, chat("cove"), [], { plans: [plan("cove")] });
  assert.deepEqual(start, { text: "Start like this?", plan: "start", asks: true });
  assert.equal(rowSays(start), "Start like this?", "a plan's words say it themselves");
  assert.equal(botState(cove, chat("cove"), [], [], false, [plan("cove")]), "awake");
  const done = plan("cove", { state: "started", started: 1, ended: 2 });
  assert.deepEqual(botLine(cove, chat("cove"), [piece()], { plans: [done], threads: [work] }), { text: "Done, ready to land", plan: "land" });
  assert.equal(botState(cove, chat("cove"), [piece()], [work], false, [done]), "awake");
  assert.equal(botWaits(cove, chat("cove"), [piece()], [done], { talks: [], routines: [] }), false, "it is under Ready already");
  assert.equal(botLine(cove, chat("cove"), [piece({ landed: { at: 3 } } as Partial<BotTask>)], { plans: [done], threads: [work] }).plan, undefined);
  // Its own question goes first, and nothing is asked for a bot that lives elsewhere or once you said Not now.
  assert.deepEqual(botLine(cove, chat("cove", { status: "waiting", asking: { text: "Which day?" } } as Partial<Thread>), [], { plans: [plan("cove")] }), { text: "Which day?", asks: true });
  assert.equal(botWaits(cove, chat("cove"), [], [plan("cove", { state: "later" })], { talks: [], routines: [] }), false);
  assert.equal(botWaits(bot("cove", { lives: { on: "s", name: "harbor", state: "gone" } as unknown as Bot["lives"] }), undefined, [], [plan("cove")], { talks: [], routines: [] }), false);
});

test("A folded folder says that a bot in it asks for a plan that waits for Start and for work to land", () => {
  const s = { bots: [bot("cove")], chats: [chat("cove")], folders: [folder("a", ["cove"], { folded: true })], tasks: [piece()], threads: [work], talks: [], routines: [] };
  assert.equal(botList({ ...s, plans: [plan("cove")] }, open).parts[0].asks, true);
  assert.equal(botList({ ...s, plans: [plan("cove", { state: "started", ended: 2 })] }, open).parts[0].asks, true);
  assert.equal(botList({ ...s, plans: [] }, open).parts[0].asks, false);
  assert.equal(botList({ ...s, plans: [], tasks: [], talks: [{ botId: "cove", between: 20, heldBy: "count" }] }, open).parts[0].asks, true, "a bot stopped at the message limit is out of sight in its folder");
});

test("Stopped, the bot that began it says so quietly and no bot of the plan reads as working, but work of its own goes on", () => {
  const going = plan("cove", { state: "started", started: 1 });
  const held = piece({ state: "working", held: true, endedAt: undefined });
  const say = (id: string, tasks: BotTask[], heldBy?: "you" | "count") => botLine(bot(id), chat(id), tasks, { plans: [going], threads: [{ ...work, status: "idle" } as Thread], talks: [{ botId: "cove", between: 20, ...(heldBy ? { heldBy } : {}) }] });
  assert.deepEqual(say("cove", [held], "you"), { text: "Stopped until you press Go on" });
  // The limit's stop waits for your press, so it is said as one: only your own Stop is quiet.
  assert.deepEqual(say("cove", [held], "count"), { text: "Stopped after 20 messages between bots. Go on when you're ready.", asks: true, stop: "limit" });
  assert.deepEqual(say("pilot", [held], "you"), { text: "On hold: Add a week view" });
  assert.equal(botState(bot("pilot"), chat("pilot"), [held], [work]), "awake", "a stopped piece kept its face at work");
  const own = { ...piece({ id: "t2", botId: "cove", state: "working", endedAt: undefined }), planIn: undefined, planId: undefined, key: "own", title: "Sort the desk" } as BotTask;
  assert.deepEqual(say("cove", [held, own], "you"), { text: "Working on Sort the desk" });
  assert.deepEqual(say("pilot", [piece({ state: "working", endedAt: undefined })]), { text: "Working on Add a week view" });
});

test("Every place that draws a bot's face hands its plans and what stops it on, so one bot never wears two faces", () => {
  for (const f of ["bots/BotList.tsx", "bots/BotChat.tsx", "bots/BotPage.tsx", "bots/StartBots.tsx", "InboxWaits.tsx"]) for (const [call] of ui(f).matchAll(/botState\([^\n]*?plans, (?:stops|\{ talks, routines, now \})\)|botState\([^\n]*/g)) assert.match(call, /plans, (?:stops|\{ talks, routines, now \})\)$/, f);
});

/* ---------- A row ---------- */

test("Nothing in the list marks a bot that asks or wrote: no dot on a face, a pinned one or a folder, and its line is as grey as any other's", () => {
  const css = ui("bots/bot-list.css");
  assert.doesNotMatch(list + css, /lc-bl-dot|lc-bl-new|--lc-amber/, "the blue dot is back (the owner, 2026-12-29)");
  // Its name is heavier when it wrote and you haven't looked, pinned or not, and one that asks hasn't even that.
  assert.match(css, /\.lc-sb-bot\[data-new\] \.lc-sb-bot-n,\s*\.lc-bl-pin\[data-new\] \.lc-bl-pn \{\s*font-weight: 600;/);
  assert.deepEqual([rowUnread({}, true), rowUnread({ asks: true }, true), rowUnread({ plan: "start" }, true), rowUnread({ plan: "land" }, true), rowUnread({}, false), rowUnread({}, undefined)], [true, false, false, false, false, false]);
  assert.equal(list.match(/\bunread: rowUnread\(line, /g)?.length, 2, "a bot here and one on a server go by one rule");
  assert.equal(list.match(/<i className="lc-bl-/g)?.length, 1, "the main one's star is the only mark");
  assert.match(list, /data-tone=\{v\.tone\}/);
  // No question comes with a colour, whichever it is, nor does work that asks in its own session; trouble keeps its own.
  const waits = (o: Partial<Bot>, c: Partial<Thread> = {}, tasks: BotTask[] = [], more: object = {}) => botLine(bot("cove", o), chat("cove", c), tasks, more);
  const asks = [waits({}, { status: "waiting", asking: { text: "What do you sell?" } } as Partial<Thread>), waits({ skillAsk: "Release" }), waits({ makeAsk: "Quill" }), waits({ teamAsk: true }), waits({}, {}, [{ id: "t", botId: "cove", state: "line", ask: { why: "stronger" } } as unknown as BotTask]), waits({}, {}, [], { talks: [{ botId: "cove", between: 20, heldBy: "count" }] })];
  for (const l of asks) assert.deepEqual([l.asks, l.tone], [true, undefined], l.text);
  const session = { id: "w1", status: "waiting", asking: { text: "Run npm test?" } } as unknown as Thread;
  assert.deepEqual(waits({}, {}, [piece({ botId: "cove", planIn: undefined, planId: undefined, state: "working", endedAt: undefined })], { threads: [session] }), { text: "Asks: Run npm test?" });
  assert.equal(waits({}, { status: "error" }).tone, "danger");
  // What a screen reader hears stays: it has no other way to tell.
  assert.match(list, /v\.asks \? ", asks you" : v\.unread \? ", unread" : ""/);
});

test("A row says that it asks in a word, and other lines as they are", () => {
  assert.equal(rowSays({ text: "A stronger model?", asks: true }), "Asks: A stronger model?");
  assert.equal(rowSays({ text: "Waits for your answer", asks: true }), "Waits for your answer");
  assert.equal(rowSays({ text: "Shall I?" }), "Shall I?");
});

test("A row takes plain words, so an answer that streams in one bot's chat redraws that bot's row alone", () => {
  // The state's own lists (tasks, threads, chats) are new objects at every step of any session: a row given one is drawn each time.
  const view = list.match(/type View = \{[^\n]*\};/)![0];
  assert.doesNotMatch(view, /Thread|BotTask|\[\]/);
  assert.match(list, /const BotRow = memo\(function BotRow\(\{ held, ctl, worded, compact, \.\.\.v \}: View & \{ held: boolean; ctl: CtlRef; worded: boolean; compact: boolean \}\)/);
  assert.match(list, /const BotPin = memo\(/);
  assert.match(list, /<BotRow key=\{b\.id\} \{\.\.\.viewOf\(b\)\} worded=\{shows\(look, "doing"\) && !look\.compact\} compact=\{look\.compact\} held=\{menu\?\.id === b\.id\} ctl=\{ctl\} \/>/, "a row is handed something made anew at each draw");
  const row = list.slice(list.indexOf("const BotRow = memo("), list.indexOf("/** Your main bot's mark"));
  assert.doesNotMatch(row, /useEngine/);
});

/* ---------- The menu ---------- */

test("A bot's menu says Unpin, Mark as read and Show in sidebar when that is what a press would do, and a bot that lives elsewhere is only moved about here", () => {
  const o = { inFolder: false, windows: true };
  assert.deepEqual(botMenu({}, {}, o), { pin: "Pin", noFolder: false, unread: "Mark as unread", window: true, hide: "Hide from sidebar", remove: true });
  assert.deepEqual(botMenu({ hidden: true }, { pinned: true, unread: true }, { inFolder: true, windows: false }), { pin: "Pin", noFolder: true, unread: "Mark as read", window: false, hide: "Show in sidebar", remove: true }, "hidden, a pin isn't seen: Pin brings it back");
  assert.equal(botMenu({}, { pinned: true }, o).pin, "Unpin");
  assert.deepEqual(botMenu({ lives: { on: "s", name: "harbor", state: "gone" } as unknown as Bot["lives"] }, {}, o), { pin: "Pin", noFolder: false, unread: undefined, window: false, hide: "Hide from sidebar", remove: false });
});

test("The menu holds what the drawing has, in its order, and each row calls the engine's own press", () => {
  const rows = list.slice(list.indexOf("function BotMenuRows("), list.indexOf("/** A part's name"));
  const order = ["m.pin}", 'title="Move to"', 'title="New folder"', 'title="No folder"', "m.unread}", 'title="New window"', 'title="Copy conversation ID"', "m.hide}", 'title="Delete"'].map((x) => rows.indexOf(x));
  assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])), order.join());
  assert.match(rows, /rpc\("bots\.folder\.put", \{ botId: bot\.id, folder \}\)/);
  assert.match(rows, /rpc\("bots\.hide", \{ id: bot\.id, hidden: !bot\.hidden \}\)/);
  // Marked by hand, the open chat stays unread until you leave it, as a session does.
  assert.match(rows, /markUnread\(bot\.threadId, !chat\?\.unread\), rpc\("thread\.update", \{ id: bot\.threadId, unread: !chat\?\.unread \}\)/);
});

test("A folder moves up or down one place among your folders, with every folder named once, and the first and last have no way past the end", () => {
  const f = ["a", "b", "c"].map((id) => ({ id }));
  assert.deepEqual(folderMoves(f, "b"), { up: ["b", "a", "c"], down: ["a", "c", "b"] });
  assert.deepEqual(folderMoves(f, "a"), { up: undefined, down: ["b", "a", "c"] });
  assert.deepEqual(folderMoves(f, "c"), { up: ["a", "c", "b"], down: undefined });
  assert.deepEqual(folderMoves([{ id: "a" }], "a"), { up: undefined, down: undefined });
  assert.deepEqual(folderMoves(f, "gone"), {});
  assert.match(list, /rpc\("bots\.folder\.order", \{ ids \}\)/);
});

test("While all bots are paused the list says so on top with Resume, a stop of its arrows, and in the list that floats too", () => {
  assert.match(list, /\{pause && \(\s*<div className="lc-bl-paused">/);
  assert.match(list, /className="lc-sb-stop l-focus" aria-label="Resume all bots"[^\n]*pauseAllBots\(false\)/);
  assert.doesNotMatch(list, /pause && !floating/);
});

test("Deleting a bot asks first in one dialog with one set of words, from its list row and from its chat's menu", () => {
  assert.match(list, /<DeleteBot bot=\{asking\}/);
  assert.match(ui("bots/BotChat.tsx"), /\{deleting && <DeleteBot bot=\{bot\}/);
  const calls = [list, ui("bots/BotChat.tsx"), ui("bots/BotSettings.tsx"), ui("bots/DeleteBot.tsx")].filter((x) => x.includes('rpc("bots.remove"')).length;
  assert.equal(calls, 1, "a second place deletes with words of its own");
  assert.match(ui("bots/DeleteBot.tsx"), /Its chat, job, memory, skills, files and routines go\. The work it did stays under Sessions, with its name\./);
});

test("A letter goes to the next row that begins with it, round to the top, and to none when no row does", () => {
  const rows = ["Pin", "Move to", "Mark as unread", "New window", "Copy conversation ID", "Hide from sidebar", "Delete"];
  assert.equal(letterRow(rows, 0, "m"), 1);
  assert.equal(letterRow(rows, 1, "M"), 2);
  assert.equal(letterRow(rows, 2, "m"), 1);
  assert.equal(letterRow(rows, -1, "p"), 0);
  assert.equal(letterRow(rows, 0, "x"), -1);
  assert.equal(letterRow([], 0, "x"), -1);
});

test("The menu opens by a right-click, by the menu key or Shift F10 and by a press that rests, which doesn't open the bot as well", () => {
  const m = list.slice(list.indexOf("function useRowMenu("), list.indexOf("/** One of the two parts that are no folder"));
  assert.match(m, /onContextMenu:[\s\S]*e\.preventDefault\(\);/);
  assert.match(m, /e\.key === "ContextMenu" \|\| \(e\.shiftKey && e\.key === "F10"\)/);
  assert.match(m, /window\.setTimeout\(\(\) => \(\(p\.done = true\), ctl\.current\.menu\(kind, id, row, at\)\), LONG_PRESS\)/);
  assert.match(list, /onClick=\{\(\) => !m\.spent\(\) && ctl\.current\.open\(v\.id\)\}/);
});

test("A new folder has a name no other has, and an empty one or Escape leaves a name as it was", () => {
  assert.equal(newFolderName([]), "New folder");
  assert.equal(newFolderName([{ name: "new folder" }]), "New folder 2");
  assert.equal(newFolderName([{ name: "New folder" }, { name: "New folder 2" }]), "New folder 3");
  assert.match(list, /if \(name && name !== f\.name\) void rpc\("bots\.folder\.update"/);
  assert.match(list, /done\(e\.key === "Enter" \? e\.currentTarget\.value\.trim\(\) : null\);/);
  assert.match(list, /onBlur=\{\(e\) => done\(e\.currentTarget\.value\.trim\(\)\)\}/);
});

/* ---------- Group chats off ---------- */

test("Switched off, a group chat is in no list, count, search or page, and a page kept from one opens Home", () => {
  assert.equal(GROUPS_ON, false);
  assert.match(side, /\{GROUPS_ON && <GroupList /);
  // App reads them in one place, so its rows in Search, its counts, its pages and its keys have none.
  assert.equal(app.split("s.botGroups").length - 1, 2);
  assert.match(app, /useEngine\(\(s\) => \(GROUPS_ON \? s\.botGroups : NO_GROUPS\)\)/);
  assert.match(app, /if \(v\.kind === "group"\) return GROUPS_ON && s\.botGroups/);
  assert.match(app, /if \(old\.kind === "group" && !GROUPS_ON\) return \{ kind: "home" \};/);
  assert.match(app, /if \(\(chat\?\.room \|\| chat\?\.seat\) && !GROUPS_ON\) return go\(\{ kind: "home" \}\);/);
  assert.match(ui("rail-rules.ts"), /groupsOn = GROUPS_ON\) \{[\s\S]*const talks = groupsOn \? s\.chats : s\.chats\.filter\(\(t\) => !t\.room && !t\.seat\);/, "a saved group that asked holds up every quit");
  assert.match(ui("bots/StartBots.tsx"), /const canGroup = GROUPS_ON && Boolean\(groupProject && onGroup\);/);
  assert.match(ui("Home.tsx"), /const WITH_BOTS = GROUPS_ON \? "With bots" : "With a bot";/);
});

test("New session's chip asks your main bot, else the first, of those that live here", () => {
  const home = ui("Home.tsx");
  assert.match(home, /const bots = useMemo\(\(\) => canName\(allBots\), \[allBots\]\);/);
  assert.match(home, /const askBot = useMemo\(\(\) => mainBot\(bots\) \?\? bots\[0\], \[bots\]\);/);
});

/* ---------- A bot's own window ---------- */

test("A window's address names its bot by an id alone, and any other address is the app", () => {
  assert.equal(botOf("?bot=bot_cove"), "bot_cove");
  for (const s of ["", "?bot=", "?bot=../x", "?bot=a%20b", "?thread=x"]) assert.equal(botOf(s), undefined, s);
});

test("What a bot's own window has no page for is asked of the app's window, and its own chat is not", () => {
  assert.equal(askMain("lc:open-session", { id: "th_work" }, "th_cove"), "open:th_work");
  assert.equal(askMain("lc:open-session", { id: "th_cove" }, "th_cove"), undefined);
  assert.equal(askMain("lc:open-settings", "tools", "th_cove"), "settings:tools");
  assert.equal(askMain("lc:bot-places", { add: true }, "th_cove"), "places-add");
  assert.equal(askMain("lc:bot-places", {}, "th_cove"), "places");
  assert.equal(askMain("lc:new-bot", undefined, "th_cove"), "new-bot");
  // Edit beside its name is this bot's, not a new one's.
  assert.equal(askMain("lc:new-bot", { edit: "b_cove" }, "th_cove"), "edit-bot:b_cove");
  for (const edit of ["../x", "", 7, "a b", "x".repeat(81)]) assert.equal(askMain("lc:new-bot", { edit }, "th_cove"), "new-bot", String(edit));
  const run = app.slice(app.indexOf('else if (name.startsWith("edit-bot:"))')).split("\n")[0].replace("else ", "");
  const edits = (bots: { id: string; retired?: number }[]) => { const got: unknown[] = []; new Function("name", "getState", "setBotDialog", run)("edit-bot:b_cove", () => ({ bots }), (d: unknown) => got.push(d)); return got; };
  assert.deepEqual(edits([{ id: "b_cove" }]), [{ edit: "b_cove" }]);
  assert.deepEqual([edits([]), edits([{ id: "b_cove", retired: 1 }])], [[], []], "a bot deleted meanwhile opens New bot");
  // The app's window knows each of those words.
  for (const word of ['name.startsWith("open:")', 'name.startsWith("settings:")', 'name === "new-bot"', 'name === "places"', 'name === "usage"']) assert.ok(app.includes(word), word);
});

test("A bot's own window writes over none of the app window's choices, and leaves the Dock, the menu bar and notices to it", () => {
  const w = ui("bots/BotWindow.tsx");
  assert.doesNotMatch(w, /localStorage|sessionStorage|bridge\.(?:badge|status|notify|setMenuFace)|setFace|setPlace|wordWrite|keptWrite/);
  assert.match(ui("bots/BotChat.tsx"), /const store = botInWindow\(\) \? sessionStorage : localStorage;/);
  // New window is offered only where there is a shell to open one, on this Mac's engine.
  assert.match(ui("bridge.ts"), /opensWindows: \(\) => Boolean\(shell\(\)\) && !PLACE,/);
});

test("Time spent in one window of the app is no time away in another", () => {
  // Two windows on one storage. The first was left 40 minutes ago; the person has been in the other since.
  const store = new Map<string, string>();
  const kept = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
  let focus = true;
  const heard: Record<string, () => void> = {};
  const win = { localStorage: kept, document: { visibilityState: "visible", hasFocus: () => focus, addEventListener() {}, removeEventListener() {} }, setInterval: () => 0, clearInterval() {}, addEventListener: (t: string, f: () => void) => void (heard[t] = f), removeEventListener() {} };
  const real = Date.now;
  let now = 1_800_000_000_000;
  Date.now = () => now;
  setEngineUp(true);
  const stop = watchHere(win);
  try {
    focus = false;
    heard.blur();
    now += AWAY_MS + 10 * 60_000;
    const key = [...store.keys()][0];
    store.set(key, JSON.stringify({ here: now - 30_000 }));
    focus = true;
    heard.focus();
    assert.equal(hereNow()?.away, undefined, "it says While you were away to someone who was here");
    // Left alone by both, the time counts.
    focus = false;
    heard.blur();
    now += AWAY_MS + 1;
    focus = true;
    heard.focus();
    assert.equal(hereNow()?.away?.to, now);
  } finally {
    stop();
    setEngineUp(false);
    Date.now = real;
  }
});

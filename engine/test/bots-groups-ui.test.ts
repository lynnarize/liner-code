/*
  Group chats in the app (bots step 2: a lead and one helper; step 3: up to six bots and the helper): which lists hold them and
  the members' seats, what their rows, plan card, menu and box say, and the wiring of Start, Go on, End, bringing a bot in and
  taking one out, and @ to one bot. The pure rules (ui/src/app/bots/groups.ts) run as they are; the wiring is read from the
  source, as the other UI tests do.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Bot, BotGroup, BotTask, GroupRow, Thread } from "../../contracts/src/index.ts";
import { GROUPS_ON } from "../../contracts/src/index.ts";
import { afterPartWords, AGAIN_HELD, againOn, atBot, atChoices, betweenWords, canStart, currentTasks, freeBots, fromGroupSaid, groupFaceList, groupGoing, groupLine, groupTaskWords, helpingIn, joinNames, leavesWords, liveGroups, memberSub, notInGroupNote, NOTHING_TO_START, ownFirst, PICK_FULL, planWaits, rowHelperTask, rowPiece, rowTask, rowView, rowWaits, startLine, startNote, togglePick, turnBot, waitsIn, whoWords } from "../../ui/src/app/bots/groups.ts";
import { chatOf } from "../../ui/src/app/bots/list-rules.ts";
import { botLine, tasksOf } from "../../ui/src/app/bots/words.ts";
import { drawList, session } from "./sidebar-load.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
/** The source of one function or component, from its declaration to the next top-level one. */
const block = (src: string, start: string) => {
  const i = src.indexOf(start);
  assert.ok(i >= 0, `${start} is gone`);
  const rest = src.slice(i + start.length);
  const next = rest.search(/\n(?:export )?(?:function|const) [A-Z]/);
  return start + (next < 0 ? rest : rest.slice(0, next));
};

const lead = (o: Partial<Bot> = {}) => ({ id: "pilot", name: "Pilot", face: { shape: "round", tint: "navy" }, job: "Plans it and hands it out", limit: "shows", agent: "@claude:claude-opus-5-5", threadId: "c_pilot", projectId: "p_bots", createdAt: 0, ...o }) as unknown as Bot;
const rows: GroupRow[] = [
  { who: "bot", botId: "pilot", part: "Plans it, and brings the result to you" },
  { who: "helper", part: "Makes the change, in its own copy", title: "Fix the login crash", brief: "Fix the login crash on old phones." },
];
const group = (o: Partial<BotGroup> = {}) => ({ id: "g1", name: "Fix the login crash", leadId: "pilot", members: ["pilot"], helper: true, projectId: "p_fore", threadId: "c_g1", plan: { id: "pl1", rows, at: 1 }, state: "plan", between: 0, createdAt: 0, updatedAt: 0, ...o }) as BotGroup;
const chat = (o: Partial<Thread> = {}) => ({ id: "c_g1", projectId: "p_bots", title: "Fix the login crash", status: "idle", bot: "pilot", room: "g1", ...o }) as unknown as Thread;
const task = (o: Partial<BotTask> = {}) => ({ id: "t1", botId: "pilot", title: "Fix the login crash", projectId: "p_fore", state: "working", groupId: "g1", planId: "pl1", helper: true, createdAt: 0, ...o }) as unknown as BotTask;

test("A group chat and a member's seat in it are never in the sessions list: the app keeps them with the bots' chats, and an ended group leaves the Bots list", () => {
  const engine = ui("engine.ts");
  assert.match(engine, /threads: s\.threads\.filter\(\(t\) => !t\.sideOf && !t\.bot && !t\.room && !t\.seat\)/);
  assert.match(engine, /chats: s\.threads\.filter\(\(t\) => \(t\.bot \|\| t\.room \|\| t\.seat\) && !t\.sideOf\)/);
  assert.match(engine, /if \(e\.thread\.bot \|\| e\.thread\.room \|\| e\.thread\.seat\) return set\(\{ chats: upsert\(state\.chats, e\.thread\) \}\);/);
  assert.match(engine, /case "bot\.ask":\s*return set\(\{ botAsks: upsert\(state\.botAsks, e\.ask\) \}\);/);
  assert.match(engine, /botAsks: s\.botAsks \?\? \[\]/);
  assert.match(engine, /case "bot\.group":\s*return set\(\{ botGroups: upsert\(state\.botGroups, e\.group\) \}\);/);
  assert.match(engine, /botGroups: s\.botGroups \?\? \[\]/);
  // The Sidebar's sessions leave out every thread with `bot`, which a group chat has too (its lead).
  assert.match(ui("Sidebar.tsx"), /everyThread\.filter\(\(t\) => !t\.security && !t\.bot && !t\.imported\)/);
  assert.deepEqual(liveGroups([group(), group({ id: "g2", ended: 5 })]).map((g) => g.id), ["g1"]);
});

test("A bot's own row never takes its group chat or its seat in a group for its own chat, and never counts the helper's work as the lead's", () => {
  // Found by the bot's own record first; with that one missing, never the group's chat or the seat that carry the bot's id too.
  const seat = chat({ id: "c_seat", room: undefined, seat: "g2" });
  assert.equal(chatOf(lead(), [chat(), seat, chat({ id: "c_pilot", room: undefined })])?.id, "c_pilot");
  assert.equal(chatOf(lead(), [chat(), seat]), undefined);
  assert.deepEqual(tasksOf(lead(), [task(), task({ id: "t2", helper: undefined })]).map((t) => t.id), ["t2"]);
  assert.equal(botLine(lead(), undefined, [task()]).text, "Plans it and hands it out", "the helper's work is not the lead's own");
});

test("Opening a group chat by its session id (a notification, the tray, ⌘K) opens the group, not its lead's own chat", () => {
  const app = ui("App.tsx");
  assert.match(app, /if \(chat\?\.room\) \{\s*if \(getFace\(\) !== "code"\) toFace\("code"\);\s*return setView\(\{ kind: "group", id: chat\.room \}\);\s*\}/);
  // A seat has `bot` too (its member): it opens the group it speaks in, never the member's own chat.
  assert.match(app, /if \(chat\?\.seat\) \{\s*if \(getFace\(\) !== "code"\) toFace\("code"\);\s*return setView\(\{ kind: "group", id: chat\.seat \}\);\s*\}\s*if \(chat\?\.bot\)/);
});

test("The Helper and the bots are offered only on With bots: the code session's box and its path have no trace of them", () => {
  const home = ui("Home.tsx");
  const withBots = home.indexOf("{botsOn && onBot ? (");
  const code = home.indexOf(") : (", withBots);
  assert.ok(withBots > 0 && code > withBots);
  // Asked for by one bot's own chip (Ask Cove), it opens on that bot alone, never on a group.
  assert.match(home.slice(withBots, code), /<StartBots\s[\s\S]*first=\{asked\}\s*group=\{Boolean\(startGroup\) && !asked\}[\s\S]*onGroup=\{onGroup\}/);
  assert.doesNotMatch(home.slice(code), /Helper|botGroups|StartBots/, "the code session's path knows the helper");
  const start = ui("bots/StartBots.tsx");
  assert.match(start, /rpc\("botGroups\.create", \{ leadId: lead\.id, others: chosen\.slice\(1\)\.map\(\(b\) => b\.id\), helper, projectId: groupProject\.id, text: m\.text, files: m\.files \}\)/);
  assert.match(start, /await rpc\("thread\.send", \{ id: lead\.threadId, text: m\.text, files: m\.files \}\);/);
  assert.match(start, /const isGroup = canGroup && \(chosen\.length > 1 \|\| \(chosen\.length === 1 && helper\)\);/);
  assert.match(start, /placeholder=\{isGroup \? "What should the group do\?" :/);
  assert.match(start, /\{leads && <span className="lc-wb-lead">Leads<\/span>\}/);
  // Over the box beside what to start since the New session page took its pickers there (2026-12-22).
  assert.match(start, /\{isGroup && picker && \(\s*<div className="lc-home-pick" [^\n]*>\s*\{picker\}\s*<\/div>\s*\)\}\s*<Composer/, "the project's picker shows only for a group");
  assert.match(start, /\{startLine\(chosen\.map\(\(b\) => b\.name\), helper\)\}/);
});

test("Every face on With bots, the Helper's too, is a real toggle button, so a click from the accessibility tree picks it", () => {
  const start = ui("bots/StartBots.tsx");
  // Step two's faces were hidden checkboxes and radios wrapped in labels, which a background accessibility click never ticked.
  assert.doesNotMatch(start, /<input|<label|role="radiogroup"/);
  assert.match(start, /<button\s+key=\{b\.id\}\s+type="button"\s+className="lc-wb-face l-focus"[\s\S]{0,80}aria-pressed=\{on\}/);
  assert.match(start, /<button type="button" className="lc-wb-face lc-wb-helper l-focus" data-on=\{helper \|\| undefined\} aria-pressed=\{helper\}/);
  // A seventh is off, never disabled away from the keyboard, and its title says why.
  assert.match(start, /aria-disabled=\{off \|\| undefined\}\s+title=\{off \? PICK_FULL : b\.name\}/);
  assert.equal(PICK_FULL, "A group chat has 6 bots at most. Unpick one first.");
});

test("Picking on With bots: the first picked leads, unpicking it makes the next lead, a seventh is refused, and the line says where the words go", () => {
  assert.deepEqual(togglePick([], "pilot"), ["pilot"]);
  assert.deepEqual(togglePick(["pilot", "keel"], "quill"), ["pilot", "keel", "quill"]);
  assert.deepEqual(togglePick(["pilot", "keel", "quill"], "pilot"), ["keel", "quill"], "the next picked leads");
  const six = ["a", "b", "c", "d", "e", "f"];
  assert.deepEqual(togglePick(six, "g"), six, "a seventh is refused");
  assert.deepEqual(togglePick(six, "c"), ["a", "b", "d", "e", "f"]);
  assert.equal(startLine([], false), "Pick a bot.");
  assert.equal(startLine(["Keel"], false), "This goes into your chat with Keel.");
  assert.equal(startLine(["Keel"], true), "Keel leads this group chat, and shows you the plan first.");
  assert.equal(startLine(["Pilot", "Keel"], false), "Pilot leads this group chat, and shows you the plan first.");
});

test("New bot is the card on top of the Bots list, New group chat is in the menu of all your bots, and it opens New on With bots on a group", () => {
  // The Bots heading and its + went with the rail (2026-12-22): the card makes a bot, and a right-click on the Bots icon has the rest (rail.test.ts).
  assert.match(ui("rail-rules.ts"), /bots: "New bot"/);
  assert.match(ui("bots-menu.tsx"), /label: "New group chat", icon: <I\.group size=\{16\} \/>[^\n]*onPick: onNewGroup/);
  assert.match(ui("App.tsx"), /const onNewGroup = \(\) => go\(\{ kind: "home", group: Date\.now\(\) \}\);/);
  assert.match(ui("Home.tsx"), /if \(startGroup\) \(setAsked\(undefined\), setWithBots\(true\)\);/);
  // On a group: the first two bots, or one bot and the Helper.
  const start = ui("bots/StartBots.tsx");
  assert.match(start, /if \(groupAtFirst && canGroup\) return bots\.slice\(0, 2\)\.map\(\(b\) => b\.id\);/);
  assert.match(start, /useState\(groupAtFirst && bots\.length < 2\)/);
});

test("Start, Go on, Stop all work, End and Undo are wired to the group's own calls", () => {
  const g = ui("bots/GroupChat.tsx");
  const start = block(g, "function StartAsk(");
  assert.match(start, /rpc\("botGroups\.start", \{ id: group\.id \}\)/);
  assert.match(start, /data-kind="ink" disabled=\{busy \|\| !can\} onClick=\{start\}>\s*Start\s*</);
  assert.match(start, /rpc\("botGroups\.facts", \{ id: group\.id \}\)/);
  const held = block(g, "function HeldAsk(");
  assert.match(held, /rpc\("botGroups\.goOn", \{ id: group\.id \}\)/);
  assert.match(held, /onClick=\{goOn\}>\s*Go on\s*</);
  assert.match(held, /onClick=\{onEnd\}>\s*End the group\s*</);
  const menu = block(g, "function GroupMenu(");
  assert.match(menu, /\{stoppable && \([\s\S]{0,260}rpc\("botGroups\.stop", \{ id: group\.id \}\)[\s\S]{0,120}Stop all work/);
  assert.match(menu, /\{group\.state === "held" && \([\s\S]{0,260}rpc\("botGroups\.goOn", \{ id: group\.id \}\)[\s\S]{0,120}Go on/);
  assert.match(menu, /data-kind="danger"[^\n]*onClick=\{\(\) => \(close\(\), onEnd\(\)\)\}>\s*End the group/);
  assert.match(g, /rpc\("botGroups\.end", \{ id: g\.id \}\)/);
  assert.match(g, /toast\(`\$\{g\.name\} ended\. Its work stays under Sessions\.`, \{ duration: 8000, action: \{ label: "Undo", onClick: \(\) => void rpc\("botGroups\.undoEnd", \{ id: g\.id \}\)/);
  assert.match(block(g, "function NameField("), /rpc\("botGroups\.update", \{ id: group\.id, name: v \}\)/);
  // The box asks Start only while a plan waits, and the held group's Go on only while held.
  assert.match(g, /planWaits\(group\) && !lead\?\.paused \? <StartAsk group=\{group\} project=\{project\} \/> : group\.state === "held" \? <HeldAsk group=\{group\} onEnd=\{end\} \/>/);
  assert.match(g, /placeholder=\{question && !asking \? "Or say it your way" : "Message the group"\}/);
});

test("The plan card has an x on every row but the lead's before Start, Bring in anyway or Bring back on a row left out, and is wired to the group's calls", () => {
  const g = ui("bots/GroupChat.tsx");
  const card = block(g, "function PlanCard(");
  assert.match(card, /rpc\("botGroups\.row", \{ id: group\.id, row: rowKey\(row\), out: what === "out" \}\)/);
  assert.match(card, /rpc\("botGroups\.again", \{ id: group\.id, taskId: task\.id \}\)/);
  assert.match(card, /rpc\("botGroups\.toHelper", \{ id: group\.id, taskId: task\.id \}\)/);
  const row = block(g, "function PlanRow(");
  assert.match(row, /aria-label=\{`Leave \$\{who\} out`\}/);
  assert.match(g, /const ACT_WORDS: Record<RowAct, string> = \{ anyway: "Bring in anyway", back: "Bring back", again: "Try again", helper: "Use a helper" \};/);
  const keel: GroupRow = { who: "bot", botId: "keel", part: "Reads the change before you see it", title: "Read the change", brief: "Read it." };
  const gull: GroupRow = { who: "bot", botId: "gull", part: "Not needed for this", out: true };
  const before = { started: false, leadId: "pilot" };
  assert.deepEqual(rowView(rows[0], before), { state: "", x: false }, "the lead's row has no x");
  assert.deepEqual(rowView(keel, before), { state: "", x: true });
  assert.deepEqual(rowView(rows[1], before), { state: "", x: true }, "the helper's row has an x");
  assert.deepEqual(rowView(gull, before), { state: "", act: "anyway", x: false });
  assert.deepEqual(rowView({ ...keel, out: true }, before), { state: "", act: "back", x: false }, "left out by you: Bring back");
  assert.equal(rowView(keel, { ...before, own: "Read pull request 43" }).state, "After “Read pull request 43”, its own job");
});

test("After Start each row of the plan card says how its bot's work stands, a failure offers Try again and a piece held up offers Use a helper", () => {
  const keel: GroupRow = { who: "bot", botId: "keel", part: "Reads the change", title: "Read the change", brief: "Read it." };
  const on = { started: true, leadId: "pilot", at: () => "1:05 pm" };
  const kt = (o: Partial<BotTask> = {}) => task({ botId: "keel", helper: undefined, ...o });
  const before = () => ({ started: false, leadId: "pilot" });
  assert.deepEqual(rowView(rows[0], on), { state: "Leads", x: false });
  assert.deepEqual(rowView({ who: "bot", botId: "quill", part: "Ready to help" }, on), { state: "Ready", x: false }, "a member with no work");
  assert.deepEqual(rowView({ ...keel, out: true }, on), { state: "Left out", x: false });
  assert.equal(rowView(keel, on).state, "Starting");
  assert.deepEqual(rowView(keel, { ...on, task: kt() }), { state: "Working", x: false });
  assert.deepEqual(rowView(keel, { ...on, task: kt({ state: "line" }) }), { state: "In line", act: "helper", x: false });
  assert.deepEqual(rowView(keel, { ...on, task: kt({ state: "line", after: "After “Read pull request 43”, its own job" }) }), { state: "After “Read pull request 43”, its own job", act: "helper", x: false });
  assert.equal(rowView(keel, { ...on, task: kt({ state: "line" }), bot: { paused: true } }).state, "Paused by you");
  const limited = (until?: number) => ({ ...chat({ room: undefined }), status: "limited", limit: { message: "Out", until, provider: "claude" } }) as Thread;
  assert.deepEqual(rowView(keel, { ...on, task: kt(), thread: limited(5) }), { state: "Out of plan until 1:05 pm", act: "helper", x: false });
  assert.equal(rowView(keel, { ...on, task: kt(), thread: limited() }).state, "Out of plan");
  assert.deepEqual(rowView(keel, { ...on, task: kt({ state: "failed" }) }), { state: "Failed", tone: "warn", act: "again", x: false });
  assert.equal(rowView(keel, { ...on, task: kt({ state: "stopped" }) }).state, "Stopped");
  assert.deepEqual(rowView(keel, { ...on, task: kt({ held: true }) }), { state: "Stopped", x: false }, "held by Stop: Go on is the way on");
  assert.equal(rowView(keel, { ...on, task: kt({ state: "done" }) }).state, "Done");
  assert.equal(rowView(keel, { ...on, task: kt({ state: "done", landed: { at: 1, files: 2 } }) }).state, "Landed");
  assert.equal(rowView(keel, { ...on, task: kt({ state: "done" }), thread: { ...chat({ room: undefined }), toReview: 2 } as Thread }).state, "Ready for you");
  assert.equal(rowView(keel, { ...on, task: kt(), thread: chat({ status: "waiting", room: undefined }) }).state, "Waiting on you");
  // Stopped for good by a press: why, in words, and nothing to press.
  assert.deepEqual(rowView(keel, { ...on, task: kt({ state: "stopped", stoppedBy: "helper" }) }), { state: "A helper does it instead", x: false });
  assert.deepEqual(rowView(keel, { ...on, task: kt({ state: "failed" }), inGroup: false }), { state: "Failed", x: false }, "Try again waits until it is brought back in");
  assert.deepEqual(rowView(keel, { ...on, inGroup: false }), { state: "Left the group", x: false });
  assert.deepEqual(rowView(keel, { ...before(), inGroup: false }), { state: "Left the group", x: false });
  assert.equal(rowView(keel, { ...on, task: kt({ state: "stopped", stoppedBy: "out" }) }).state, "Left the group");
  // The helper's piece is the helper's: it never goes to another helper.
  assert.equal(rowView(rows[1], { ...on, task: task({ state: "line" }) }).act, undefined);
  assert.equal(groupTaskWords(task({ state: "done" }), { ...chat({ room: undefined }), toReview: 2 } as Thread), "Ready for you");
});

test("A row's work is the newest piece for its bot in that plan, as Try again makes another, and the helper's row is the helper's", () => {
  const keel: GroupRow = { who: "bot", botId: "keel", part: "Reads", title: "Read" };
  const tasks = [task({ id: "lead1", helper: undefined }), task(), task({ id: "k1", botId: "keel", helper: undefined, state: "failed", createdAt: 1 }), task({ id: "k2", botId: "keel", helper: undefined, createdAt: 2 })];
  assert.equal(rowTask(group(), { id: "pl1" }, rows[1], tasks)?.id, "t1");
  assert.equal(rowTask(group(), { id: "pl1" }, rows[0], tasks)?.id, "lead1");
  assert.equal(rowTask(group(), { id: "pl1" }, keel, tasks)?.id, "k2", "Try again's piece stands, not the failed one");
  assert.equal(rowTask(group(), { id: "pl2" }, rows[1], [task()]), undefined, "a later plan's row is not an earlier plan's work");
  assert.deepEqual(currentTasks(group({ plan: { id: "pl1", rows, at: 1, started: 2 } }), tasks).map((t) => t.id).sort(), ["k2", "lead1", "t1"]);
  assert.deepEqual(currentTasks(group(), tasks), [], "a plan not started has no work yet");
});

test("A bot's group work waits behind its own job: before Start its row names the last of its own work going or in line", () => {
  const own = (o: Partial<BotTask>) => task({ groupId: undefined, planId: undefined, helper: undefined, botId: "keel", ...o });
  assert.equal(ownFirst("keel", [own({ id: "a", title: "Read pull request 43", state: "working", createdAt: 1 }), own({ id: "b", title: "Read pull request 44", state: "line", createdAt: 2 })]), "Read pull request 44");
  assert.equal(ownFirst("keel", [own({ title: "Old", state: "done" })]), undefined, "ended work holds nothing up");
  assert.equal(ownFirst("keel", [task({ botId: "keel", helper: undefined, state: "line" })]), undefined, "a group's work is not its own job");
  assert.equal(ownFirst(undefined, []), undefined);
});

test("Start is off with every row that has work left out, and a started plan never waits again", () => {
  assert.equal(canStart(group().plan), true);
  assert.equal(canStart({ rows: rows.map((r) => ({ ...r, out: r.who === "helper" })) }), false);
  assert.equal(canStart({ rows, started: 5 }), false);
  assert.equal(planWaits(group()), true);
  assert.equal(planWaits(group({ plan: { id: "pl1", rows, at: 1, started: 5 }, state: "on" })), false);
  assert.equal(planWaits(group({ ended: 5 })), false);
});

test("The group menu shows who is in it with an x to take each out, Bring in for your other bots and the helper, and the count between bots", () => {
  const menu = block(ui("bots/GroupChat.tsx"), "function GroupMenu(");
  assert.match(menu, /rpc\("botGroups\.takeOut", \{ id: group\.id, botId \}\)\.then\(\(\) => void toast\(`\$\{name\} left the group\.`, \{ duration: 8000, action: \{ label: "Undo", onClick: \(\) => void rpc\("botGroups\.bringIn", \{ id: group\.id, botId \}\)/);
  assert.match(menu, /aria-label=\{`Take \$\{name\} out`\}/);
  assert.match(menu, /aria-label="Take the helper out"[^\n]*onClick=\{\(\) => takeOut\("helper", "The helper", close\)\}/);
  // The last bot has no x: a group needs a bot to lead it.
  assert.match(menu, /const canTake = members\.length > 1;/);
  assert.match(menu, /\{canTake && \(/);
  assert.match(menu, /<span className="lc-gc-mn">Bring in \{b\.name\}<\/span>/);
  assert.match(menu, /\{!group\.helper && \([\s\S]{0,200}bringIn\("helper", close\)[\s\S]{0,300}Bring in a helper/);
  assert.match(menu, /rpc\("botGroups\.bringIn", \{ id: group\.id, botId \}\)/);
  assert.match(menu, /<span className="lc-gc-ms">A plain session, no job of its own<\/span>/);
  assert.match(menu, /\{betweenWords\(group\.between\)\}/);
  assert.equal(betweenWords(2), "It stops and asks you after 20 messages between bots. 2 so far.");
  assert.equal(betweenWords(25), "It stops and asks you after 20 messages between bots. 20 so far.");
  assert.equal(memberSub(lead(), true), "Leads. Plans it and hands it out");
  assert.equal(memberSub(lead({ job: "" }), true), "Leads.");
  assert.equal(memberSub(lead({ job: "Reads every change" }), false), "Reads every change");
  // Bring in: your live bots not in it, while it has fewer than six.
  const keel = lead({ id: "keel", name: "Keel" });
  const gone = lead({ id: "gone", name: "Gone", retired: 5 });
  assert.deepEqual(freeBots(group(), [lead(), keel, gone]).map((b) => b.id), ["keel"]);
  assert.deepEqual(freeBots(group({ members: ["a", "b", "c", "d", "e", "f"] }), [lead(), keel]), [], "six is full");
  // A dialog that keeps the keyboard: the app's pop-up (Esc, focus in and back), and Tab going round inside it.
  assert.match(menu, /<Pop\s/);
  assert.doesNotMatch(menu, /\smenu\s/, "the group's menu is a dialog of fields and buttons, not a menu of rows");
  assert.match(menu, /if \(e\.shiftKey && document\.activeElement === first\) \(e\.preventDefault\(\), last\.focus\(\)\);/);
});

test("A group's faces are its bots' then the helper's, three at most, and its empty chat says who is in it", () => {
  const bots = [lead(), lead({ id: "keel", name: "Keel" }), lead({ id: "quill", name: "Quill" })];
  const ids = (g: BotGroup) => groupFaceList(g, bots).map((f) => (f.kind === "bot" ? f.id : "helper"));
  assert.deepEqual(ids(group({ members: ["pilot", "keel"] })), ["pilot", "keel", "helper"]);
  assert.deepEqual(ids(group({ members: ["pilot", "keel", "quill"] })), ["pilot", "keel", "quill"]);
  assert.deepEqual(ids(group({ helper: false })), ["pilot"]);
  assert.equal(whoWords(group({ members: ["pilot", "keel", "quill"] }), bots, "Foreshore"), "Pilot leads, with Keel, Quill and a helper, in Foreshore");
  assert.equal(whoWords(group({ helper: false }), bots), "Pilot leads");
  assert.equal(joinNames(["Keel"]), "Keel");
  assert.equal(joinNames(["Keel", "Quill"]), "Keel and Quill");
  // The pill draws them in a row; the Bots list and the bot's page one over two.
  assert.match(block(ui("bots/GroupChat.tsx"), "function GroupMenu("), /<GroupFaces faces=\{groupFaceList\(group, bots\)\} helper=\{mark\} size=\{20\} shape="row" \/>/);
  assert.match(ui("bots/BotList.tsx"), /<GroupFaces faces=\{groupFaceList\(group, bots\)\} helper=\{helperMark\(botById\(bots, group\.leadId\)\)\} size=\{20\} \/>/);
});

test("A group's row in the Bots list names who failed, who is out of plan and which member is paused, after its question and a waiting plan", () => {
  const keel = lead({ id: "keel", name: "Keel" });
  const bots = [lead(), keel];
  const on = group({ members: ["pilot", "keel"], state: "on", plan: { id: "pl1", rows, at: 1, started: 2 } });
  const kt = (o: Partial<BotTask> = {}) => task({ botId: "keel", helper: undefined, ...o });
  assert.deepEqual(groupLine(on, bots, chat(), [kt({ state: "failed" })], []), { text: "Keel failed", tone: "warn" });
  assert.deepEqual(groupLine(on, bots, chat(), [task({ state: "failed" })], []), { text: "Helper failed", tone: "warn" });
  assert.equal(groupLine(on, bots, chat(), [task({ state: "failed" }), kt({ id: "k", state: "failed" })], []).text, "Helper and Keel failed");
  // Try again's new piece stands: the failed one under it is not named.
  assert.equal(groupLine(on, bots, chat(), [kt({ id: "k1", state: "failed", createdAt: 1 }), kt({ id: "k2", createdAt: 2 })], []).text, "1 working");
  assert.equal(groupLine(on, bots, chat(), [kt({ threadId: "s1" })], [{ id: "s1", status: "limited" } as Thread]).text, "Keel is out of plan");
  assert.equal(groupLine(on, [lead(), lead({ id: "keel", name: "Keel", paused: true })], chat(), [kt({ state: "line" })], []).text, "Keel is paused");
  assert.equal(groupLine(on, [lead(), lead({ id: "keel", name: "Keel", paused: true })], chat(), [], []).text, "Quiet", "a paused member with nothing in line holds nothing up");
  // A bot taken out is no longer the group's trouble.
  assert.equal(groupLine(group({ members: ["pilot"], state: "on", plan: { id: "pl1", rows, at: 1, started: 2 } }), bots, chat(), [kt({ state: "failed" })], []).text, "Done");
  assert.equal(groupLine(group({ ...on, helper: false }), bots, chat(), [task({ state: "failed" })], []).text, "Done");
  // The lead's question and a plan waiting for Start come first.
  assert.equal(groupLine(on, bots, chat({ status: "waiting" }), [kt({ state: "failed" })], []).text, "Pilot asks you something");
  assert.equal(groupLine(group({ members: ["pilot", "keel"] }), bots, chat(), [kt({ state: "failed" })], []).text, "Start like this?");
});

test("Typing @ in the group's box offers its bots to ask alone, then your others to bring in, and a message to @Keel goes to Keel alone", () => {
  const bots = [lead(), lead({ id: "keel", name: "Keel" }), lead({ id: "quill", name: "Quill" }), lead({ id: "gone", name: "Gone", retired: 5 })];
  assert.deepEqual(atChoices(group({ members: ["pilot", "keel"] }), bots), [
    { id: "pilot", name: "Pilot", note: "Ask only Pilot", member: true },
    { id: "keel", name: "Keel", note: "Ask only Keel", member: true },
    { id: "quill", name: "Quill", note: "Not in this group yet. Bring it in", member: false },
  ]);
  assert.deepEqual(atBot("@Keel is the build green?", bots), { to: "Keel", text: "is the build green?" });
  assert.deepEqual(atBot("@keel\nis it?", bots), { to: "Keel", text: "is it?" }, "any capitals, any space after the name");
  assert.deepEqual(atBot("@Quill update the page", bots), { to: "Quill", text: "update the page" }, "a bot not in the group goes too, so its note offers Bring in");
  assert.equal(atBot("@Keeley look", bots), undefined, "a longer word is no name");
  assert.equal(atBot("@Gone look", bots), undefined, "a deleted bot is no one to write to");
  assert.deepEqual(atBot("Ask @Keel later", bots), { to: "Keel", text: "Ask later" }, "anywhere in the message, as the menu opens there too");
  assert.deepEqual(atBot("@Keel Two look", [...bots, lead({ id: "k2", name: "Keel Two" })]), { to: "Keel Two", text: "look" }, "the longest name wins");
  const g = ui("bots/GroupChat.tsx");
  assert.match(g, /const to = m\.files\.length \? undefined : atBot\(m\.text, liveBots\(bots\)\);/);
  assert.match(g, /await rpc\("botGroups\.say", \{ id: group\.id, to: to\.to, text: to\.text \}\);/);
  assert.match(g, /pick: c\.member \? undefined : \(\) => void rpc\("botGroups\.bringIn", \{ id: group\.id, botId: c\.id \}\)/);
  assert.match(g, /bot=\{\{ name: leadName, paused: lead\?\.paused \? \{ onTurnOn: turnOn \} : undefined, at \}\}/);
  // The box offers bots on @ only where a group hands it some: a bot's own chat and a code session keep theirs.
  const box = ui("Composer.tsx");
  assert.match(box, /if \(bot\?\.at\) \{\s*const m = mentionAt\(v\.slice\(0, caret\)\);\s*if \(m\?\.kind === "@"\) setMention\(m\);\s*\}/);
  assert.match(box, /icon=\{f\.icon \?\? \(f\.dir \? <I\.folder size=\{16\} \/> : f\.kind === "@" \? <I\.file size=\{16\} \/>/);
  assert.match(box, /if \(mention\.kind === "@" && atRows\.current\) \{/);
  // Said as the list opens and kept while it closes, when there is no mention left to read it from (motion-box.test.ts).
  assert.match(box, /listName\.current = mention\.kind === "@" \? \(bot\?\.at \? "Bots" : nameable\.length \? "Bots, folders and files" : "Folders and files"\) :/);
  assert.match(ui("bots/BotChat.tsx"), /bot=\{\{ name: bot\.name, paused: bot\.paused \? \{ onTurnOn: turnOn \} : undefined, onLetGo: [^}]*\}\}/, "a bot's own chat hands the box no bots for @");
});

test("The bots' words show in the group with the speaker's face and name, and your @ to one bot shows as yours with who it went to", () => {
  const g = ui("bots/GroupChat.tsx");
  assert.match(g, /const OWN = new Set<Item\["kind"\]>\(\["user", "work", "result", "groupplan", "groupnote", "groupsay"\]\);/);
  const say = block(g, "function GroupSay(");
  assert.match(say, /\{to && <span className="lc-gc-to">To \{to\}<\/span>\}/);
  assert.match(say, /<b>\{by\?\.name \?\? "A bot"\}<\/b>\s*\{lead && <span>leads<\/span>\}/);
  assert.match(say, /<StreamedMarkdown className="lc-md lc-bc-b1" text=\{it\.text\}/);
  // Another bot's words between the lead's: the lead's next words name it again.
  assert.match(ui("Timeline.tsx"), /if \(it\.kind === "groupsay"\) headed = false;/);
  // A note about a bot shows its face, a failure in the warning colour, and one saying a bot isn't in the group brings it in.
  const note = block(g, "function GroupNote(");
  assert.match(note, /<div className="lc-gc-note" role="note" data-tone=\{it\.tone\}>/);
  assert.match(note, /rpc\("botGroups\.bringIn", \{ id: groupId, botId: bot\.id \}\)/);
  assert.match(note, /Bring \{bot\.name\} in/);
  assert.equal(notInGroupNote("Keel isn't in this group, so it did not get this."), true);
  assert.equal(notInGroupNote("Keel left the group."), false);
  assert.match(ui("bots/bots.css"), /\.lc-gc-note\[data-tone="warn"\] \{\s*color: var\(--l-warn-text, var\(--l-warn\)\);/);
  // What came back and the work rows show the bot that did it.
  assert.match(ui("bots/ChatItems.tsx"), /const doer = useEngine\(\(s\) => \(group && task && !task\.helper \? botById\(s\.bots, task\.botId\) : undefined\)\) \?\? bot;/);
});

test("A bot's page shows the groups it helps in and what it does there, and deleting it names the groups it leaves and who leads there then", () => {
  const keel = lead({ id: "keel", name: "Keel" });
  const quill = lead({ id: "quill", name: "Quill" });
  const bots = [lead(), keel, quill];
  const rel = group({ id: "g1", name: "Release 0.5", members: ["pilot", "keel"] });
  const docs = group({ id: "g2", name: "Docs", leadId: "quill", members: ["quill", "pilot"] });
  const solo = group({ id: "g3", name: "Solo", members: ["pilot"] });
  const old = group({ id: "g4", name: "Old", members: ["pilot", "keel"], ended: 5 });
  assert.deepEqual(helpingIn(lead(), [rel, docs, old], []).map((h) => [h.group.name, h.does]), [["Release 0.5", "Leads it"], ["Docs", "Ready to help"]]);
  assert.deepEqual(helpingIn(keel, [rel], [task({ id: "k", botId: "keel", helper: undefined, state: "line", title: "Read the change" })]).map((h) => h.does), ["Next: Read the change"]);
  assert.deepEqual(helpingIn(keel, [rel], [task({ id: "k", botId: "keel", helper: undefined, title: "Read the change" })]).map((h) => h.does), ["Read the change"]);
  assert.deepEqual(helpingIn(keel, [rel], [task({ title: "The helper's" })]).map((h) => h.does), ["Ready to help"], "the helper's work is not Keel's");
  assert.equal(leavesWords(lead(), [rel], bots), "It also leaves Release 0.5, and Keel leads there then.");
  assert.equal(leavesWords(lead(), [rel, docs], bots), "It also leaves Release 0.5 and Docs, and Keel leads Release 0.5 then.");
  assert.equal(leavesWords(keel, [rel], bots), "It also leaves Release 0.5.");
  assert.equal(leavesWords(lead(), [solo], bots), "Solo ends, with no other bot in it.");
  assert.equal(leavesWords(quill, [rel, old], bots), "");
  // Deleting asks in one dialog wherever it is pressed (step 2b), which names the groups it leaves while groups are on.
  assert.match(ui("bots/DeleteBot.tsx"), /GROUPS_ON \? leavesWords\(bot, groups, bots\) : ""\]\.filter\(Boolean\)\.join\(" "\)/);
});

test("A bot's settings list the groups it helps in, each a way into it", { skip: GROUPS_ON ? false : "group chats are switched off (contracts GROUPS_ON), and the settings have no Helping in card until they are back" }, () => {
  const page = ui("bots/BotSettings.tsx");
  assert.match(page, /<h3 id="lc-bp-help">Helping in<\/h3>/);
  assert.match(page, /onClick=\{\(\) => open\(group\.threadId\)\}/);
});

test("A group's row in the Bots list says what needs you first, then how its work stands", () => {
  const tasks: BotTask[] = [];
  assert.deepEqual(groupLine(group(), [lead()], chat({ status: "waiting" }), tasks, []), { text: "Pilot asks you something", asks: true });
  assert.deepEqual(groupLine(group(), [lead()], chat(), tasks, []), { text: "Start like this?", asks: true });
  assert.equal(groupLine(group({ state: "on" }), [lead({ paused: true })], chat(), tasks, []).text, "Pilot is paused");
  assert.equal(groupLine(group({ state: "held", heldBy: "you" }), [lead()], chat(), tasks, []).text, "Stopped by you");
  assert.equal(groupLine(group({ state: "held", heldBy: "count" }), [lead()], chat(), tasks, []).text, "Stopped after 20 messages between bots");
  assert.equal(groupLine(group({ state: "on" }), [lead()], chat(), [task(), task({ id: "t2", state: "line", helper: undefined })], []).text, "1 working, 1 in line");
  const done = task({ state: "done", threadId: "s1" });
  assert.equal(groupLine(group({ state: "on" }), [lead()], chat(), [done], [{ id: "s1", toReview: 2 } as Thread]).text, "Done, ready for you");
  assert.equal(groupLine(group({ state: "on" }), [lead()], chat(), [], []).text, "Quiet");
});

test("The box under Start like this? names the files left out of the copies, or that the helper works in the folder itself", () => {
  assert.equal(startNote({ left: 3, noCommits: false }, "Foreshore"), "3 files you have not committed won't be in the copies.");
  assert.equal(startNote({ left: 1, noCommits: false }, "Foreshore"), "1 file you have not committed won't be in the copies.");
  assert.equal(startNote({ left: 0, noCommits: false }, "Foreshore"), "");
  assert.equal(startNote({ left: 2, noCommits: true }, "Foreshore"), "Foreshore has no commits, so the helper works in the folder itself.");
  assert.equal(startNote(null, "Foreshore"), "");
});

test("Back to the group and Asked in show only on work a group chat asked for, so a code session looks as it did", () => {
  const work = ui("bots/BotWork.tsx");
  assert.match(block(work, "export function TalkChip("), /if \(thread\.work\?\.groupId\) \{[\s\S]{0,700}Back to the group/);
  assert.match(block(work, "export function AskedIn("), /<p className="lc-bw-asked">Asked in \{group\.name\}<\/p>/);
  const s = ui("Session.tsx");
  // Since the redesign a bot's own work says who runs it (SessionTop.tsx RunBy); the way back to a group stays on a group's work.
  assert.match(s, /\{thread\.work\?\.groupId \? <TalkChip thread=\{thread\} \/> : thread\.work && <RunBy thread=\{thread\} \/>\}/);
  assert.match(s, /\{thread\.work\?\.groupId && <AskedIn thread=\{thread\} \/>\}/);
  // The timeline names a speaker only where a group chat hands it one.
  assert.match(ui("Timeline.tsx"), /head=\{headed \? undefined : \(\(headed = true\), typeof sayHead === "function" \? sayHead\(\(at \?\? marker\)\?\.bot\) : sayHead\)\}/);
  assert.match(ui("Timeline.tsx"), /data-head=\{head \? "" : undefined\}/);
  assert.doesNotMatch(ui("bots/BotChat.tsx"), /sayHead/);
});

test("A group's work in Sessions says where it came from, but never over a question, a problem, files to review or a pull request", () => {
  assert.equal(fromGroupSaid({ text: "Finished" }, "From Release 0.5").text, "From Release 0.5");
  assert.equal(fromGroupSaid({ text: "Reading files" }, "From Release 0.5").text, "From Release 0.5");
  assert.equal(fromGroupSaid({ text: "Run the tests?", tone: "warn", asks: true }, "From Release 0.5").text, "Run the tests?");
  assert.equal(fromGroupSaid({ text: "2 files to review", tone: "strong" }, "From Release 0.5").text, "2 files to review");
  assert.equal(fromGroupSaid({ text: "#12 open", pr: true }, "From Release 0.5").text, "#12 open");
  assert.equal(fromGroupSaid({ text: "Finished" }, undefined).text, "Finished");
  assert.match(ui("Sidebar.tsx"), /const said = fromGroupSaid\(rowWords\(/);
});

test("The helper shows its tool's logo in its maker's colours everywhere, never a Phosphor icon in a logo's place", async () => {
  const face = ui("bots/Face.tsx");
  assert.match(face, /export const helperMark = \(lead: Pick<Bot, "agent"> \| undefined\): MarkKind => \(lead \? toolMarkOn\(lead\.agent\.replace\(\/\^@\/, ""\)\) : "other"\);/);
  assert.match(block(face, "export function GroupFaces("), /<ColourMark kind=\{helper\}/);
  assert.match(ui("bots/StartBots.tsx"), /<ColourMark kind=\{mark\} size=\{28\} \/>/);
  const g = ui("bots/GroupChat.tsx");
  assert.match(g, /helper=\{<ColourMark kind=\{mark\} size=\{18\} \/>\}/);
  assert.match(block(g, "function GroupResult("), /const helper = it\.helper \|\| task\?\.helper;\s*return <ResultCard it=\{it\} who=\{helper \? \{ mark: <ColourMark kind=\{mark\} size=\{14\} \/>, name: "Helper" \}/);
  assert.match(block(g, "function PlanRow("), /const helper = row\.who === "helper";[\s\S]*\{helper \? <ColourMark kind=\{mark\} size=\{20\} \/>/);
  for (const f of ["bots/GroupChat.tsx", "bots/StartBots.tsx", "bots/BotList.tsx", "bots/Face.tsx"]) assert.doesNotMatch(ui(f), /I\.(robot|agents|group|terminal|code)\b/, `${f} draws an icon where a logo goes`);
  // In Sessions a helper's row never wears its lead's face nor says the lead does it: it has its state's sign, as any session no bot is on, and ends with its model's logo.
  const bots = [{ id: "b", name: "Pilot", face: { shape: "round", tint: "ink" }, agent: "@claude:claude-opus-5-5" }];
  const { rows } = await drawList({ bots, threads: [session("Own", { status: "running", work: { botId: "b" } as never }), session("Helper's", { status: "running", work: { botId: "b", helper: true } as never })] });
  assert.match(rows.Own, /class="lc-sb-who" role="img" aria-label="Pilot is on it"/);
  assert.match(rows.Own, /class="lc-face"/);
  assert.doesNotMatch(rows["Helper&#x27;s"], /lc-sb-who|lc-face|Pilot/);
  assert.match(rows["Helper&#x27;s"], /class="lc-sign" data-s="working" role="img" aria-label="Working"[^>]*><span class="lc-mk" data-s="working"/);
  assert.match(rows["Helper&#x27;s"], /<span class="lc-sb-ln-by" role="img" aria-label="Claude"[^>]*><svg [^>]*data-brand="claude"[^>]*style="--lc-tint:#D97757"/, "its model's logo in the maker's colour");
});

test("The group screens say no worktree or merge, draw no dotted lines and move nothing under reduced motion", () => {
  const said = (src: string) => [...src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "").matchAll(/"([^"\n]*)"|`([^`]*)`|>\s*([^<>{}=;()]+?)\s*</g)].map((m) => m[1] ?? m[2] ?? m[3]).join("\n");
  for (const f of ["bots/GroupChat.tsx", "bots/groups.ts", "bots/StartBots.tsx"]) assert.doesNotMatch(said(ui(f)), /\b(worktree|merge)\b/i, f);
  const css = ui("bots/bots.css");
  const groups = css.slice(css.indexOf("/* ---------- Group chats"));
  assert.doesNotMatch(groups, /dotted|dashed|animation:|transition:/);
});

test("Start and Go on at the box are ink with paper words in light and dark, never the red accent", () => {
  const css = ui("bots/bots.css");
  assert.match(css, /\.lc-gc-ask \.lc-btn\[data-kind="ink"\] \{\s*background: var\(--l-ink\);\s*box-shadow: none;\s*color: var\(--lc-paper\);/);
  // No dark-only rule puts the accent back on them.
  assert.doesNotMatch(css, /\[data-theme="dark"\][^{]*\.lc-gc-ask[^{]*\{[^}]*--lc-act/);
  const g = ui("bots/GroupChat.tsx");
  assert.match(block(g, "function StartAsk("), /<section className="lc-dask lc-gc-ask"/);
  assert.match(block(g, "function HeldAsk("), /<section className="lc-dask lc-gc-ask"[\s\S]*data-kind="ink"[^\n]*onClick=\{goOn\}/);
});

test("With every row that has work left out, the Start ask says why Start is off", () => {
  assert.equal(NOTHING_TO_START, "Nothing to start. Bring a row back, or ask for another plan.");
  const start = block(ui("bots/GroupChat.tsx"), "function StartAsk(");
  assert.match(start, /const note = can \? startNote\(facts, [^)]*\) : NOTHING_TO_START;/);
  assert.match(start, /disabled=\{busy \|\| !can\}/);
});

test("A group whose newest plan's work has all ended and was landed says Done, not Quiet; work waiting for Land keeps Done, ready for you", () => {
  const started = { plan: { id: "pl1", rows, at: 1, started: 2 }, state: "on" as const };
  const landed = task({ state: "done", threadId: "s1", landed: { at: 3, files: 2 } });
  assert.equal(groupLine(group(started), [lead()], chat(), [landed], [{ id: "s1", toReview: 0 } as Thread]).text, "Done");
  assert.equal(groupLine(group(started), [lead()], chat(), [task({ state: "stopped", endedAt: 3 })], []).text, "Done");
  assert.equal(groupLine(group(started), [lead()], chat(), [task({ state: "done", threadId: "s1" })], [{ id: "s1", toReview: 2 } as Thread]).text, "Done, ready for you");
  // An earlier plan's ended work under a newer plan that hasn't started is the plan's ask, and no work at all is Quiet.
  assert.equal(groupLine(group({ state: "on", plan: { id: "pl2", rows, at: 4, started: 5 } }), [lead()], chat(), [landed], []).text, "Quiet");
  assert.equal(groupLine(group({ state: "on" }), [lead()], chat(), [], []).text, "Quiet");
});

test("Stop all work is offered while a new plan waits for Start and the last plan's work still goes, and Go on only while held", () => {
  const menu = block(ui("bots/GroupChat.tsx"), "function GroupMenu(");
  assert.match(menu, /const stoppable = group\.state === "on" \|\| \(group\.state === "plan" && groupGoing\(group, tasks\)\);/);
  assert.match(menu, /\{stoppable && \([\s\S]{0,260}Stop all work/);
  assert.match(menu, /\{group\.state === "held" && \([\s\S]{0,260}Go on/);
  assert.equal(groupGoing(group(), [task()]), true, "the helper still works under a new plan");
  assert.equal(groupGoing(group(), [task({ state: "line", helper: undefined })]), true);
  assert.equal(groupGoing(group(), [task({ held: true })]), false, "held work is Go on's, not Stop's");
  assert.equal(groupGoing(group(), [task({ state: "done" })]), false);
  assert.equal(groupGoing(group(), [task({ groupId: "g2" })]), false, "another group's work");
});

test("The helper's row on the plan card shows the helper's own piece, and a piece a helper took over shows on its bot's row with how the helper's piece stands", () => {
  const keel: GroupRow = { who: "bot", botId: "keel", part: "Reads", title: "Read" };
  const plan = { id: "pl1" };
  const own = task({ id: "h1", key: "g-pl1-helper", state: "failed", createdAt: 1 });
  const kStopped = task({ id: "k1", key: "g-pl1-keel", botId: "keel", helper: undefined, state: "stopped", stoppedBy: "helper", createdAt: 2 });
  const handed = task({ id: "kh", key: "g-pl1-keel-helper", state: "working", createdAt: 3 });
  const tasks = [own, kStopped, handed];
  assert.equal(rowTask(group(), plan, rows[1], tasks)?.id, "h1", "the helper's row is its own piece, not Keel's handed over");
  assert.equal(rowTask(group(), plan, keel, tasks)?.id, "k1");
  assert.equal(rowHelperTask(group(), plan, keel, tasks)?.id, "kh");
  assert.equal(rowHelperTask(group(), plan, rows[1], tasks), undefined, "the helper's own row has no helper over it");
  const on = { started: true, leadId: "pilot", at: () => "1:05 pm" };
  // The helper's own failure keeps its Try again on its own row.
  assert.deepEqual(rowView(rows[1], { ...on, task: rowTask(group(), plan, rows[1], tasks) }), { state: "Failed", tone: "warn", act: "again", x: false });
  assert.deepEqual(rowView(keel, { ...on, task: kStopped, instead: handed }), { state: "A helper does it instead · Working", x: false });
  const failed = { ...handed, state: "failed" } as BotTask;
  assert.deepEqual(rowView(keel, { ...on, task: kStopped, instead: failed }), { state: "A helper does it instead · Failed", tone: "warn", act: "again", x: false });
  assert.equal(rowPiece(kStopped, failed)?.id, "kh", "Try again on Keel's row is for the helper's piece");
  assert.equal(rowPiece(rowTask(group(), plan, rows[1], tasks), undefined)?.id, "h1");
  // Try again's pieces carry on the same row: the helper's own, and the one it took over from Keel.
  const again = task({ id: "h2", key: "g-pl1-helper-again", createdAt: 4 });
  const handedAgain = task({ id: "kh2", key: "g-pl1-keel-helper-again", createdAt: 5 });
  assert.equal(rowTask(group(), plan, rows[1], [...tasks, again, handedAgain])?.id, "h2");
  assert.equal(rowHelperTask(group(), plan, keel, [...tasks, again, handedAgain])?.id, "kh2");
  // The Bots list still names the helper's failure while the piece it took over from Keel works.
  const g = group({ members: ["pilot", "keel"], state: "on", plan: { id: "pl1", rows: [rows[0], keel, rows[1]], at: 1, started: 2 } });
  assert.deepEqual(currentTasks(g, tasks).map((t) => t.id).sort(), ["h1", "k1", "kh"]);
  assert.deepEqual(groupLine(g, [lead(), lead({ id: "keel", name: "Keel" })], chat(), tasks, []), { text: "Helper failed", tone: "warn" });
  // A plan started before members named the lead's row "lead".
  assert.equal(rowTask(group(), plan, rows[0], [task({ id: "old", key: "g-pl1-lead", helper: undefined })])?.id, "old");
  assert.equal(rowTask(group(), plan, keel, [task({ id: "old", key: "g-pl1-lead", helper: undefined })]), undefined);
  // The card asks for the helper's piece and its session.
  const row = block(ui("bots/GroupChat.tsx"), "function PlanRow(");
  assert.match(row, /const instead = rowHelperTask\(group, \{ id: planId \}, row, tasks\);/);
  assert.match(row, /onClick=\{\(\) => !off && onRow\(row, act, piece\)\}/);
});

test("An old turn of a group chat keeps the face and name of the bot that led it then, not the lead's of today", () => {
  assert.equal(turnBot("keel", "pilot"), "keel");
  assert.equal(turnBot(undefined, "pilot"), "pilot", "a turn from before turns named their bot is the lead's");
  const g = ui("bots/GroupChat.tsx");
  assert.match(g, /const id = turnBot\(bot, group\.leadId\);\s*const who = botById\(botsNow\.current, id\);/);
  assert.match(g, /<b>\{who\?\.name \?\? \(id === group\.leadId \? "The lead" : "A bot"\)\}<\/b>\s*\{id === group\.leadId && <span>leads<\/span>\}/);
  // A part of the turn led by another bot names its speaker again.
  assert.match(ui("Timeline.tsx"), /if \(\(at \?\? marker\)\?\.bot !== it\.bot\) headed = false;\s*at = it;/);
});

test("A message with one bot's @name anywhere goes to that bot alone, as the @ menu offers it mid-sentence, and two different names go to the group", () => {
  const bots = [lead(), lead({ id: "keel", name: "Keel" }), lead({ id: "quill", name: "Quill" })];
  assert.deepEqual(atBot("please @Keel check the build", bots), { to: "Keel", text: "please check the build" });
  assert.deepEqual(atBot("please @Keel, check it", bots), { to: "Keel", text: "please, check it" });
  assert.deepEqual(atBot("is it green @keel?", bots), { to: "Keel", text: "is it green?" });
  assert.deepEqual(atBot("@Keel, is it green?", bots), { to: "Keel", text: "is it green?" });
  assert.deepEqual(atBot("@Keel look, then @Keel say", bots), { to: "Keel", text: "look, then say" }, "the same bot twice is still one");
  assert.equal(atBot("@Keel and @Quill, compare", bots), undefined, "two bots named: the group, as written");
  assert.equal(atBot("mail me at x@Keel", bots), undefined, "an @ inside a word is no name");
  assert.equal(atBot("ask @Keeley", bots), undefined);
  assert.equal(atBot("is @Keel's change in?", bots), undefined, "a name run into a word is no one's");
  // The box writes "@Keel" wherever the menu was opened: the menu opens after any space, so both agree.
  assert.match(ui("composer-rules.ts"), /const at = \/\(\^\|\\s\)\(\[@\$#\]\)/);
});

test("Try again shows only on a failed group piece not stopped for good, on its row in the group chat as on the plan card, and is off while the group is stopped", () => {
  const on = group({ members: ["pilot", "keel"], state: "on" });
  const kt = (o: Partial<BotTask> = {}) => task({ botId: "keel", helper: undefined, state: "failed", ...o });
  assert.deepEqual(againOn(kt(), on), {});
  assert.deepEqual(againOn(task({ state: "failed" }), on), {}, "the helper's failure too");
  assert.deepEqual(againOn(kt(), group({ ...on, state: "held" })), { off: AGAIN_HELD }, "the engine refuses it while stopped");
  assert.equal(AGAIN_HELD, "The group is stopped. Press Go on first.");
  assert.equal(againOn(kt({ state: "done" }), on), undefined);
  assert.equal(againOn(kt({ state: "stopped" }), on), undefined);
  assert.equal(againOn(kt({ stoppedBy: "end" }), on), undefined, "stopped for good by a press");
  assert.equal(againOn(kt(), group({ ...on, ended: 5 })), undefined);
  assert.equal(againOn(kt(), group({ ...on, members: ["pilot"] })), undefined, "a bot taken out is brought back in first");
  assert.equal(againOn(task({ state: "failed" }), group({ ...on, helper: false })), undefined);
  assert.equal(againOn(kt({ groupId: undefined }), on), undefined, "a bot's own work is not the group's");
  assert.equal(againOn(kt(), undefined), undefined);
  // The work row in the group chat offers it, wired to the group's own call, off with why while stopped.
  const items = ui("bots/ChatItems.tsx");
  assert.match(items, /const again = group \? againOn\(task, owner\) : undefined;/);
  assert.match(items, /rpc\("botGroups\.again", \{ id: owner\.id, taskId: task\.id \}\)/);
  assert.match(items, /aria-disabled=\{again\.off \? true : undefined\} title=\{again\.off\} onClick=\{tryAgain\}>\s*Try again/);
  // The plan card goes by the same rule.
  const row = block(ui("bots/GroupChat.tsx"), "function PlanRow(");
  assert.match(row, /const again = view\.act === "again" \? againOn\(piece, group\) : undefined;/);
  assert.match(row, /aria-disabled=\{off \? true : undefined\} title=\{off\}/);
});

test("In a work row and on the plan card a long state is cut first, so the title keeps its room", () => {
  const css = ui("bots/bots.css");
  for (const sel of [".lc-bc-ws", ".lc-gc-rs"]) {
    const rule = [...css.matchAll(new RegExp(`\\n\\${sel} \\{([^}]*)\\}`, "g"))].map((m) => m[1]).join("");
    assert.match(rule, /flex: 0 1 auto;/, `${sel} shrinks`);
    assert.match(rule, /max-width: 50%;/, `${sel} takes half the row at most`);
    assert.match(rule, /text-overflow: ellipsis;/);
    assert.match(rule, /white-space: nowrap;/);
  }
  assert.doesNotMatch(css, /\n\.lc-bc-ws \{\s*flex: none;/);
  // Cut, its whole words are still there on hover.
  assert.match(ui("bots/ChatItems.tsx"), /<span className="lc-bc-ws" title=\{words\}>/);
  assert.match(ui("bots/GroupChat.tsx"), /<span className="lc-gc-rs" data-tone=\{view\.tone\} title=\{view\.state\}>/);
});

test("A row that waits for another row says what it waits for on the plan card before Start, and the group's line names who waits for whom", () => {
  const keel = lead({ id: "keel", name: "Keel" });
  const gull = lead({ id: "gull", name: "Gull" });
  const bots = [lead(), keel, gull];
  const change: GroupRow = { who: "bot", botId: "keel", part: "Makes the change", title: "Make the change", brief: "Make it." };
  const review: GroupRow = { who: "bot", botId: "gull", part: "Reviews it", title: "Review the change", brief: "Review it.", after: "keel" };
  const plan = { id: "pl1", rows: [rows[0], change, review], at: 1 };
  assert.equal(afterPartWords("Make the change", "Keel"), "After “Make the change”, Keel's part");
  assert.equal(afterPartWords("Fix it"), "After “Fix it”, the helper's part");
  assert.equal(rowWaits(plan, review, bots), "After “Make the change”, Keel's part");
  assert.equal(rowWaits({ rows: [rows[0], { ...change, out: true }, review] }, review, bots), undefined, "a wait on a row left out is no wait");
  assert.equal(rowWaits(plan, change, bots), undefined);
  assert.deepEqual(rowView(review, { started: false, leadId: "pilot", waits: rowWaits(plan, review, bots), own: "Read pull request 43" }), { state: "After “Make the change”, Keel's part", x: true });
  // After Start the row says what the engine wrote: the wait, or why it still waits.
  const gt = (o: Partial<BotTask> = {}) => task({ id: "g1t", botId: "gull", helper: undefined, key: "g-pl1-gull", state: "line", title: "Review the change", ...o });
  const kt = (o: Partial<BotTask> = {}) => task({ id: "k1t", botId: "keel", helper: undefined, key: "g-pl1-keel", title: "Make the change", ...o });
  assert.equal(rowView(review, { started: true, leadId: "pilot", task: gt({ after: "Waits for “Make the change”, which failed" }) }).state, "Waits for “Make the change”, which failed");
  const on = group({ members: ["pilot", "keel", "gull"], helper: false, state: "on", plan: { ...plan, started: 2 } });
  assert.deepEqual(waitsIn(on, [kt(), gt()], bots).map((w) => [w.task.id, w.on]), [["g1t", "Keel"]]);
  assert.equal(groupLine(on, bots, chat(), [kt(), gt()], []).text, "1 working, Gull waits for Keel");
  assert.deepEqual(groupLine(on, bots, chat(), [kt({ state: "failed" }), gt()], []), { text: "Keel failed, Gull waits for Keel", tone: "warn" });
  assert.equal(groupLine(on, bots, chat(), [kt({ state: "done" }), gt()], []).text, "1 in line", "done releases it: it is only in line");
  assert.equal(groupLine(on, bots, chat(), [kt({ state: "stopped", stoppedBy: "out" }), gt()], []).text, "Gull waits for Keel", "its bot taken out, it still waits");
  assert.match(block(ui("bots/GroupChat.tsx"), "function PlanCard("), /waits=\{started \? undefined : rowWaits\(plan, r, bots\)\}/);
});

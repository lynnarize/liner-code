/*
  Group chats in the app (bots step 2: a lead and one helper): which lists hold them, what their rows, plan card and box say,
  and the wiring of Start, Go on and End. The pure rules (ui/src/app/bots/groups.ts) run as they are; the wiring is read from
  the source, as the other UI tests do.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Bot, BotGroup, BotTask, GroupRow, Thread } from "../../contracts/src/index.ts";
import { betweenWords, canStart, fromGroupSaid, groupGoing, groupLine, groupTaskWords, liveGroups, NOTHING_TO_START, planWaits, rowState, rowTask, startNote } from "../../ui/src/app/bots/groups.ts";
import { botLine, tasksOf } from "../../ui/src/app/bots/words.ts";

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
  { who: "lead", part: "Plans it, and brings the result to you" },
  { who: "helper", part: "Makes the change, in its own copy", title: "Fix the login crash", brief: "Fix the login crash on old phones." },
];
const group = (o: Partial<BotGroup> = {}) => ({ id: "g1", name: "Fix the login crash", leadId: "pilot", helper: true, projectId: "p_fore", threadId: "c_g1", plan: { id: "pl1", rows, at: 1 }, state: "plan", between: 0, createdAt: 0, updatedAt: 0, ...o }) as BotGroup;
const chat = (o: Partial<Thread> = {}) => ({ id: "c_g1", projectId: "p_bots", title: "Fix the login crash", status: "idle", bot: "pilot", room: "g1", ...o }) as unknown as Thread;
const task = (o: Partial<BotTask> = {}) => ({ id: "t1", botId: "pilot", title: "Fix the login crash", projectId: "p_fore", state: "working", groupId: "g1", planId: "pl1", helper: true, createdAt: 0, ...o }) as unknown as BotTask;

test("A group chat is never in the sessions list: the app keeps it with the bots' chats, and an ended group leaves the Bots list", () => {
  const engine = ui("engine.ts");
  assert.match(engine, /threads: s\.threads\.filter\(\(t\) => !t\.sideOf && !t\.bot && !t\.room\)/);
  assert.match(engine, /chats: s\.threads\.filter\(\(t\) => \(t\.bot \|\| t\.room\) && !t\.sideOf\)/);
  assert.match(engine, /if \(e\.thread\.bot \|\| e\.thread\.room\) return set\(\{ chats: upsert\(state\.chats, e\.thread\) \}\);/);
  assert.match(engine, /case "bot\.group":\s*return set\(\{ botGroups: upsert\(state\.botGroups, e\.group\) \}\);/);
  assert.match(engine, /botGroups: s\.botGroups \?\? \[\]/);
  // The Sidebar's sessions leave out every thread with `bot`, which a group chat has too (its lead).
  assert.match(ui("Sidebar.tsx"), /everyThread\.filter\(\(t\) => !t\.security && !t\.bot\)/);
  assert.deepEqual(liveGroups([group(), group({ id: "g2", ended: 5 })]).map((g) => g.id), ["g1"]);
});

test("A bot's own row never takes its group chat for its own chat, and never counts the helper's work as the lead's", () => {
  assert.match(ui("bots/BotList.tsx"), /chats\.find\(\(t\) => t\.id === b\.threadId \|\| \(t\.bot === b\.id && !t\.room\)\)/);
  assert.deepEqual(tasksOf(lead(), [task(), task({ id: "t2", helper: undefined })]).map((t) => t.id), ["t2"]);
  assert.equal(botLine(lead(), undefined, [task()]).text, "Plans it and hands it out", "the helper's work is not the lead's own");
});

test("Opening a group chat by its session id (a notification, the tray, ⌘K) opens the group, not its lead's own chat", () => {
  const app = ui("App.tsx");
  assert.match(app, /if \(chat\?\.room\) \{\s*if \(getFace\(\) !== "code"\) setFace\("code"\);\s*return setView\(\{ kind: "group", id: chat\.room \}\);\s*\}\s*if \(chat\?\.bot\)/);
});

test("The Helper is offered only on With bots: the code session's box and its path have no trace of it", () => {
  const home = ui("Home.tsx");
  const withBots = home.indexOf("{botsOn && onBot ? (");
  const code = home.indexOf(") : (", withBots);
  assert.ok(withBots > 0 && code > withBots);
  assert.match(home.slice(withBots, code), /<StartBots [^\n]*helper=\{Boolean\(startGroup\)\}[^\n]*onGroup=\{onGroup\}/);
  assert.doesNotMatch(home.slice(code), /Helper|botGroups|StartBots/, "the code session's path knows the helper");
  const start = ui("bots/StartBots.tsx");
  assert.match(start, /<input type="checkbox" className="l-sr-only" checked=\{helper\}/, "the Helper isn't a switch of its own");
  assert.match(start, /<div className="lc-wb-radios" role="radiogroup" aria-label="Which bot">/);
  assert.match(start, /rpc\("botGroups\.create", \{ leadId: bot\.id, projectId: groupProject\.id, text: m\.text, files: m\.files \}\)/);
  assert.match(start, /placeholder=\{helper \? "What should the group do\?" :/);
  assert.match(start, /\{bot\.name\} leads this group chat, and shows you the plan first\./);
});

test("The Bots + offers New bot and New group chat, and New group chat opens New on With bots with the Helper on", () => {
  const side = ui("Sidebar.tsx");
  assert.match(side, /<Row title="New bot" icon=\{<I\.robot size=\{16\} \/>\} keepIcon onPick=\{\(\) => \(close\(\), onNewBot\(\)\)\} \/>/);
  assert.match(side, /<Row title="New group chat" icon=\{<I\.group size=\{16\} \/>\} keepIcon onPick=\{\(\) => \(close\(\), onNewGroup\(\)\)\} \/>/);
  assert.match(ui("App.tsx"), /onNewGroup=\{\(\) => go\(\{ kind: "home", group: Date\.now\(\) \}\)\}/);
  assert.match(ui("Home.tsx"), /if \(startGroup\) setWithBots\(true\);/);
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

test("The plan card has an x and Bring in only before Start, and after Start each row says how its work stands", () => {
  const row = block(ui("bots/GroupChat.tsx"), "function PlanRow(");
  assert.match(row, /const leave = !started && !row\.out && Boolean\(row\.title\);/);
  assert.match(row, /const bring = !started && row\.out;/);
  assert.match(row, /\{bring && \(/);
  assert.match(row, /\{leave && \(/);
  assert.match(row, /aria-label=\{`Leave \$\{who\} out`\}/);
  assert.match(row, /rpc|onRow\(row\.who, (true|false)\)/);
  assert.match(block(ui("bots/GroupChat.tsx"), "function PlanCard("), /rpc\("botGroups\.row", \{ id: group\.id, who, out \}\)/);
  // The words a row says.
  assert.equal(rowState(rows[1], undefined, undefined, false), "", "before Start the part says it all");
  assert.equal(rowState(rows[0], undefined, undefined, true), "Leads");
  assert.equal(rowState({ ...rows[1], out: true }, undefined, undefined, true), "Left out");
  assert.equal(rowState(rows[1], task(), undefined, true), "Working");
  assert.equal(rowState(rows[1], task({ state: "line" }), undefined, true), "In line");
  assert.equal(rowState(rows[1], task({ held: true }), undefined, true), "Stopped");
  assert.equal(rowState(rows[1], task(), chat({ status: "waiting", room: undefined }), true), "Waiting on you");
  assert.equal(rowState(rows[1], task({ state: "failed" }), undefined, true), "Failed");
  assert.equal(rowState(rows[1], task({ state: "done" }), undefined, true), "Done");
  assert.equal(groupTaskWords(task({ state: "done" }), { ...chat({ room: undefined }), toReview: 2 } as Thread), "Ready for you");
  assert.equal(rowTask(group(), { id: "pl1" }, "helper", [task({ id: "lead1", helper: undefined }), task()])?.id, "t1");
  assert.equal(rowTask(group(), { id: "pl2" }, "helper", [task()]), undefined, "a later plan's row is not an earlier plan's work");
});

test("Start is off with every row that has work left out, and a started plan never waits again", () => {
  assert.equal(canStart(group().plan), true);
  assert.equal(canStart({ rows: rows.map((r) => ({ ...r, out: r.who === "helper" })) }), false);
  assert.equal(canStart({ rows, started: 5 }), false);
  assert.equal(planWaits(group()), true);
  assert.equal(planWaits(group({ plan: { id: "pl1", rows, at: 1, started: 5 }, state: "on" })), false);
  assert.equal(planWaits(group({ ended: 5 })), false);
});

test("The group menu shows who is in it and the count between bots, and has no way to bring a member in or take one out", () => {
  const menu = block(ui("bots/GroupChat.tsx"), "function GroupMenu(");
  assert.doesNotMatch(menu, /Bring in|Take [^\n]* out|Leave [^\n]* out|botGroups\.row|I\.close/);
  assert.match(menu, /<span className="lc-gc-ms">A plain session, no job of its own<\/span>/);
  assert.match(menu, /`Leads\. \$\{/);
  assert.match(menu, /\{betweenWords\(group\.between\)\}/);
  assert.equal(betweenWords(2), "It stops and asks you after 20 messages between bots. 2 so far.");
  assert.equal(betweenWords(25), "It stops and asks you after 20 messages between bots. 20 so far.");
  // A dialog that keeps the keyboard: the app's pop-up (Esc, focus in and back), and Tab going round inside it.
  assert.match(menu, /<Pop\s/);
  assert.doesNotMatch(menu, /\smenu\s/, "the group's menu is a dialog of fields and buttons, not a menu of rows");
  assert.match(menu, /if \(e\.shiftKey && document\.activeElement === first\) \(e\.preventDefault\(\), last\.focus\(\)\);/);
});

test("A group's row in the Bots list says what needs you first, then how its work stands", () => {
  const tasks: BotTask[] = [];
  assert.deepEqual(groupLine(group(), lead(), chat({ status: "waiting" }), tasks, []), { text: "Pilot asks you something", asks: true });
  assert.deepEqual(groupLine(group(), lead(), chat(), tasks, []), { text: "Start like this?", asks: true });
  assert.equal(groupLine(group({ state: "on" }), lead({ paused: true }), chat(), tasks, []).text, "Pilot is paused");
  assert.equal(groupLine(group({ state: "held", heldBy: "you" }), lead(), chat(), tasks, []).text, "Stopped by you");
  assert.equal(groupLine(group({ state: "held", heldBy: "count" }), lead(), chat(), tasks, []).text, "Stopped after 20 messages between bots");
  assert.equal(groupLine(group({ state: "on" }), lead(), chat(), [task(), task({ id: "t2", state: "line", helper: undefined })], []).text, "1 working, 1 in line");
  const done = task({ state: "done", threadId: "s1" });
  assert.equal(groupLine(group({ state: "on" }), lead(), chat(), [done], [{ id: "s1", toReview: 2 } as Thread]).text, "Done, ready for you");
  assert.equal(groupLine(group({ state: "on" }), lead(), chat(), [], []).text, "Quiet");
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
  assert.match(s, /\{thread\.work && <TalkChip thread=\{thread\} \/>\}/);
  assert.match(s, /\{thread\.work\?\.groupId && <AskedIn thread=\{thread\} \/>\}/);
  // The timeline names a speaker only where a group chat hands it one.
  assert.match(ui("Timeline.tsx"), /head=\{headed \? undefined : \(\(headed = true\), sayHead\)\}/);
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

test("The helper shows its tool's logo in its maker's colours everywhere, never a Phosphor icon in a logo's place", () => {
  const face = ui("bots/Face.tsx");
  assert.match(face, /export const helperMark = \(lead: Pick<Bot, "agent"> \| undefined\): MarkKind => \(lead \? toolMarkOn\(lead\.agent\.replace\(\/\^@\/, ""\)\) : "other"\);/);
  assert.match(block(face, "export function GroupFaces("), /<ColourMark kind=\{helper\}/);
  assert.match(ui("bots/StartBots.tsx"), /<ColourMark kind=\{mark\} size=\{28\} \/>/);
  const g = ui("bots/GroupChat.tsx");
  assert.match(g, /helper=\{<ColourMark kind=\{mark\} size=\{18\} \/>\}/);
  assert.match(g, /it\.helper \? \{ mark: <ColourMark kind=\{mark\} size=\{14\} \/>, name: "Helper" \}/);
  assert.match(block(g, "function PlanRow("), /row\.who === "helper" \? <ColourMark kind=\{mark\} size=\{20\} \/>/);
  for (const f of ["bots/GroupChat.tsx", "bots/StartBots.tsx", "bots/BotList.tsx", "bots/Face.tsx"]) assert.doesNotMatch(ui(f), /I\.(robot|agents|group|terminal|code)\b/, `${f} draws an icon where a logo goes`);
  // In Sessions, a helper's row ends with its tool's logo, not its lead's face.
  assert.match(ui("Sidebar.tsx"), /const who = <Who bot=\{workBot\} [^\n]*helper=\{t\.work\?\.helper\} \/>;/);
  assert.match(ui("Sidebar.tsx"), /const bot = helper \? undefined : worker;/);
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
  assert.equal(groupLine(group(started), lead(), chat(), [landed], [{ id: "s1", toReview: 0 } as Thread]).text, "Done");
  assert.equal(groupLine(group(started), lead(), chat(), [task({ state: "stopped", endedAt: 3 })], []).text, "Done");
  assert.equal(groupLine(group(started), lead(), chat(), [task({ state: "done", threadId: "s1" })], [{ id: "s1", toReview: 2 } as Thread]).text, "Done, ready for you");
  // An earlier plan's ended work under a newer plan that hasn't started is the plan's ask, and no work at all is Quiet.
  assert.equal(groupLine(group({ state: "on", plan: { id: "pl2", rows, at: 4, started: 5 } }), lead(), chat(), [landed], []).text, "Quiet");
  assert.equal(groupLine(group({ state: "on" }), lead(), chat(), [], []).text, "Quiet");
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

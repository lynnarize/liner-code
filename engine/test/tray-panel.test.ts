/*
  What the panel under the menu bar item lists and says (ui/src/app/tray/tray-window.ts, inbox-list.ts denyOf), and how its page is
  wired, read from the source. The shell's half is desktop/test/tray-panel.test.ts. Run with `node --test engine/test/tray-panel.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Bot, Item, Thread } from "../../contracts/src/index.ts";
import { askLine, countNeedsYou, denyOf, rowAskOf, type InboxState } from "../../ui/src/app/inbox-list.ts";
import type { ThereRow } from "../../ui/src/app/bots/server-page.ts";
import { farChat, isTray, trayHead, trayLists } from "../../ui/src/app/tray/tray-window.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const NOW = 1_800_000_000_000;
const thread = (id: string, o: Partial<Thread> = {}) => ({ id, projectId: "p", title: `Session ${id}`, agent: "@claude:x", status: "idle", access: "ask", turns: 2, usage: {}, createdAt: 0, updatedAt: NOW - 60_000, ...o }) as Thread;
const bot = (id: string) => ({ id, name: id, face: { shape: "round", tint: "navy" }, job: "Watches", threadId: `th_${id}`, projectId: `p_${id}` }) as Bot;
const state = (o: Partial<InboxState> = {}): InboxState => ({ threads: [], chats: [], bots: [], botTasks: [], botPlans: [], botTalks: [], botRoutines: [], botGroups: [], ...o });
const approval = (command: string) => [{ id: "i1", turn: 2, at: NOW, kind: "approval", tool: "Bash", title: "Run it", risk: "medium", fields: [{ label: "Command", value: command }], state: "asking" }] as unknown as Item[];

test("The panel lists what needs you and what works, sessions and bots alike, and nothing that only finished", () => {
  const s = state({
    threads: [thread("asks", { status: "waiting" }), thread("works", { status: "running" }), thread("done", { unread: true }), thread("put-away", { status: "waiting", archived: true })],
    chats: [thread("th_gull", { bot: "gull", status: "waiting", updatedAt: NOW }), thread("th_quill", { bot: "quill", status: "running" }), thread("th_heron", { bot: "heron", unread: true })],
    bots: [bot("gull"), bot("quill"), bot("heron")],
  });
  const { needs, working } = trayLists(s, NOW);
  assert.deepEqual(needs.map((r) => r.threadId), ["th_gull", "asks"]);
  assert.deepEqual(working.map((t) => t.id), ["works", "th_quill"]);
  assert.equal(needs.length, countNeedsYou(s, NOW), "the number beside the icon and the rows under it disagree");
});

test("The panel's first line says how many need you, else how many work", () => {
  assert.deepEqual([trayHead(4, 2), trayHead(1, 0), trayHead(0, 2), trayHead(0, 0)], ["4 need you", "1 needs you", "2 working", "All quiet"]);
});

test("An approval can be denied from the panel, one too long to be allowed there too, and a question has only its own answers", () => {
  const t = thread("asks", { status: "waiting" });
  const no = [{ label: "Deny", call: { method: "approval.answer", params: { threadId: "asks", itemId: "i1", allow: false } } }];
  const short = rowAskOf(t, approval("npm install"))!;
  assert.deepEqual([short.choices.map((c) => c.label), denyOf(t.id, short)], [["Allow once"], no]);
  const long = rowAskOf(t, approval("echo x\n".repeat(400)))!;
  assert.deepEqual([long.choices, denyOf(t.id, long)], [[], no]);
  const question = rowAskOf(t, [{ id: "q", turn: 2, at: NOW, kind: "question", state: "asking", questions: [{ question: "Now?", options: [{ label: "Yes" }] }] }] as unknown as Item[])!;
  assert.deepEqual(denyOf(t.id, question), []);
  // Inbox keeps to Allow and Open: only the panel asks for Deny.
  assert.match(ui("tray/TrayPanel.tsx"), /<WaitList rows=\{needs\} bar /);
  assert.doesNotMatch(ui("Inbox.tsx"), /<WaitList[^>]* bar\b/);
});

test("The panel leaves out a reason that is only how the session is set, and keeps every other", () => {
  const asks = (why: unknown[], o: Partial<Thread> = {}, more = {}) => rowAskOf(thread("asks", { status: "waiting", ...o }), approval("npm install").map((i) => ({ ...i, why, ...more })) as Item[])!;
  const set = { kind: "level", text: "Manual asks before running commands" };
  assert.deepEqual([asks([set]).usual, asks([set]).why], [true, set.text], "Inbox still says it");
  assert.equal(asks([{ kind: "network", text: "it reaches example.com" }, set]).usual, undefined, "the command gave a reason of its own");
  assert.equal(asks([{ kind: "level", text: "it prints the shell's variables, keys among them" }, set]).usual, undefined);
  assert.equal(asks([set], { access: "auto" }).usual, undefined, "Auto asks only for a reason");
  assert.equal(asks([set], {}, { risk: "high" }).usual, undefined);
  assert.match(ui("InboxWaits.tsx"), /said\.ask\.usual \? \{ why: undefined \}/);
});

test("A shut row says what is wanted in one line, without the name above it and without the agent's words twice", () => {
  const t = thread("asks", { status: "waiting" });
  const run = (command: string, more = {}) => rowAskOf(t, approval(command).map((i) => ({ ...i, ...more })) as Item[]);
  assert.deepEqual(askLine(t, run("npm install")), { text: "npm install", code: true });
  assert.deepEqual(askLine(t, run("rm -rf keys", { risk: "high" })), { text: "Wants to run a command" }, "one that can't be undone is read in the open row");
  assert.deepEqual(askLine(t, run("rm -rf keys", { risk: "high", says: "Removes the test key" })), { text: "Removes the test key", says: true });
  assert.deepEqual(askLine(t, rowAskOf(t, [{ id: "q", turn: 2, at: NOW, kind: "question", state: "asking", questions: [{ question: "Now?", options: [{ label: "Yes" }] }] }] as unknown as Item[])), { text: "Now?" });
  assert.deepEqual(askLine(thread("bad", { status: "error" }), null), { text: "Ran into a problem" });
});

test("An answer shows only in the open row, where its ask is whole", () => {
  assert.match(ui("InboxWaits.tsx"), /\{opened && <div className="lc-iw-more">\{children\}<\/div>\}/);
  assert.match(ui("tray/tray.css"), /\.lc-iw-row\[data-open\] \.lc-iw-l \{\s*overflow-wrap: anywhere;\s*white-space: pre-wrap;/);
});

test("A window is the panel by its address alone, and a server's bot opens by its chat there", () => {
  assert.deepEqual(["?tray=1", "?tray=0", "?bot=tray", ""].map(isTray), [true, false, false, false]);
  const there = [{ id: "b", on: "s1", threadId: "th_1" }, { id: "b", on: "s2", threadId: "th_2" }] as ThereRow[];
  assert.deepEqual([farChat(there, "s2", "b"), farChat(there, "s3", "b")], ["th_2", undefined]);
});

test("The panel writes over none of the app window's choices, and leaves the Dock, the menu bar and notices to it", () => {
  assert.doesNotMatch(ui("tray/TrayPanel.tsx"), /localStorage|sessionStorage|bridge\.(?:badge|status|notify|setMenuFace|setMenuKeys)|watchHere/);
});

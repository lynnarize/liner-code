/*
  The session page (the redesign, 2026-12-22): who runs it, the ask's letters, the one card over the message box, what fills the
  context, and the panel's five main surfaces. The words and rules run as plain functions; the wiring is read from the source.
  Run with `node --test engine/test/session-page.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { ContextUse, ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { LETTERS, letterPick } from "../../ui/src/app/ask-text.ts";
import { stopCardOf, stopWords } from "../../ui/src/app/stop-card.ts";
import { letterFocus } from "../../ui/src/app/letter-focus.ts";
import { signInWaits } from "../../ui/src/app/sign-in-wait.ts";
import { compactsAtOf, contextRows, markAt } from "../../ui/src/app/context-use.ts";
import { landWords } from "../../ui/src/app/land-words.ts";
import { askedWords, boxWords, forWords, runsWords } from "../../ui/src/app/run-by.ts";
import { PANEL_FIRST } from "../../ui/src/app/surface-row.ts";
import { LIST_ORDER } from "../../ui/src/app/session-list.ts";
import { asksYou, endWords, markStateOf, statusKind } from "../../ui/src/app/session-state.ts";

const read = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const code = (f: string) => read(f).replace(/\/\*[\s\S]*?\*\/|\{\/\*[\s\S]*?\*\/\}/g, "");

/* ---------- Who runs it ---------- */

test("A session a bot runs says so and invites you to step in; anyone else's says nothing of bots", () => {
  const pilot = { name: "Pilot" };
  assert.equal(runsWords(pilot), "Pilot runs this");
  assert.equal(runsWords({ name: "Pilot", retired: true as never }), "By Pilot");
  assert.equal(boxWords(pilot), "Step in: write to this session");
  assert.equal(boxWords(undefined), "Write to this session");
  assert.equal(boxWords({ name: "Pilot", retired: true as never }), "Write to this session", "a bot you deleted runs nothing");
  assert.equal(askedWords({ kind: "bot", botId: "b" }, pilot), "Pilot asked");
  assert.equal(askedWords(undefined, pilot), undefined, "your own message is marked as the bot's");
  assert.equal(forWords(pilot), "For Pilot");
});

test("Nothing on the page says a bot sees what you write in its work, or passed a message on, as neither is so", () => {
  // engine/src/bots.ts: work is sent one brief of the bot's own words, and the bot hears the work's last words when it ends.
  for (const f of ["Session.tsx", "Composer.tsx", "Timeline.tsx", "Ask.tsx", "SessionTop.tsx", "run-by.ts"]) assert.doesNotMatch(code(f), /sees what you write|passed (?:on|this)/, f);
});

/* ---------- The ask's letters ---------- */

test("A letter picks its answer only while it is one of them, on a fresh press, and never as the ask has just come", () => {
  const key = { key: "a", mod: false, alt: false, repeat: false, count: 3, now: 10_000, shownAt: 0 };
  assert.equal(letterPick(key), 0);
  assert.equal(letterPick({ ...key, key: "B" }), 1, "a capital is the same letter");
  assert.equal(letterPick({ ...key, key: "c" }), 2);
  assert.equal(letterPick({ ...key, key: "d" }), null, "a letter past the last answer picks something");
  assert.equal(letterPick({ ...key, key: "c", count: 2 }), null);
  for (const k of ["1", "Enter", " ", "é", "Tab"]) assert.equal(letterPick({ ...key, key: k }), null, k);
  assert.equal(letterPick({ ...key, mod: true }), null, "⌘A answers the ask");
  assert.equal(letterPick({ ...key, alt: true }), null);
  assert.equal(letterPick({ ...key, repeat: true }), "swallow", "a held key answers the next ask too");
  assert.equal(letterPick({ ...key, now: 300 }), "swallow", "a key meant for the ask before it answers this one");
  assert.equal(LETTERS.slice(0, 3), "ABC");
});

test("The ask's letters answer only from the card itself while you choose, and the letters stand on the buttons they press", () => {
  const ask = code("Ask.tsx");
  assert.match(ask, /const mine = e\.currentTarget\.contains\(t\) && !t\?\.closest\("input, textarea"\);/, "a letter typed in the box, or in a menu over the card, answers the ask");
  // Not after a click on the card's words, and never where it can't be undone: there a letter is the start of a message.
  assert.match(ask, /mine && mode === "choose" && !high && lettersOn\(e\.currentTarget\) \? letterPick\(/, "typing after a click answers the ask");
  assert.match(ask, /const letter = \(i: number\) => !high && \(/, "a letter stands on a button it doesn't press");
  assert.match(ask, /e\.key\.length === 1 && e\.key !== " " && !e\.metaKey && !e\.ctrlKey && !e\.altKey\) return void dock\.box\.current\?\.focus\(\);/, "what is typed on the card is lost");
  assert.match(ask, /const answers: \(\(\) => void\)\[\] = \[\(\) => dock\.run\(\), \.\.\.\(one \? \[\(\) => dock\.run\(one\.kind\)\] : \[\]\), dock\.sendBack\];/);
  for (const at of ["0", "1", "no"]) assert.match(ask, new RegExp(`\\{\\.\\.\\.press\\(answers\\[${at}\\]\\)\\}>\\s*\\{letter\\(${at}\\)\\}`), `the button and the letter of answer ${at} differ`);
  // Drawn only while the keyboard is on the card, so a button never moves under a press.
  assert.match(read("session-page.css"), /\.lc-dask-ltr \{\s*display: none;[\s\S]*?\.lc-dask\[data-keyed\]:focus-within \.lc-dask-ltr \{\s*display: inline;/);
});

test("A card's letters answer it only once the keyboard went there by itself, and a click anywhere lets them go", () => {
  const card = () => ({ on: false, toggleAttribute(_: string, v: boolean) { return (this.on = v); } });
  const a = card();
  const part = (of: typeof a | null) => ({ closest: () => of });
  const words = part(a);
  const button = part(a);
  const box = part(null);
  const f = letterFocus();
  // A click on the card's words, then "also add a test".
  f.pointer();
  f.focus(words);
  f.key("a");
  assert.equal(a.on, false, "a click on the card makes its letters answer");
  f.focus(box);
  f.key("Tab");
  f.focus(button);
  assert.equal(a.on, true, "Tab to the card leaves its letters off");
  f.key("a");
  assert.equal(a.on, true, "a letter that did nothing lets them go");
  f.pointer();
  assert.equal(a.on, false, "a click on the card the keyboard was on leaves them on");
  // Copied with ⌘C, and the window comes back to the front: the same place again.
  f.key("Meta");
  f.key("Tab");
  f.focus(button);
  assert.equal(a.on, false, "coming back to the window makes them answer after a click");
  // A menu opened with the pointer and shut with Escape hands the keyboard back to its button.
  f.pointer();
  f.focus(box);
  f.key("Escape");
  f.focus(part(a));
  assert.equal(a.on, false);
});

test("Every card with letters asks that one rule before a letter answers", () => {
  for (const [file, cards] of [["Ask.tsx", 1], ["Timeline.tsx", 1], ["bots/BotCards.tsx", 3], ["security/Questions.tsx", 1]] as const) {
    const s = code(file);
    assert.equal((s.match(/data-letters=""/g) ?? []).length, cards, `${file} has a lettered card the rule doesn't know`);
    assert.match(s, /lettersOn\(e\.currentTarget\)/, file);
  }
  // The Inbox's rows show their letters and take no letter as a key.
  assert.doesNotMatch(code("InboxWaits.tsx"), /letterPick|LETTERS\.indexOf|data-letters/);
});

test("What an ask would run is always shown whole, and the agent's words for it are said to be the agent's", () => {
  const ask = code("Ask.tsx");
  assert.doesNotMatch(ask, /Show it whole|cut short|setCut/, "a command can still be cut");
  const css = read("session-page.css");
  assert.match(css, /\.lc-dask-cmd \.lc-dask-l \{\s*overflow: visible;\s*white-space: pre-wrap;\s*overflow-wrap: anywhere;/);
  assert.match(ask, /\{who\} says: \{said\}/, "the agent's words read as Liner Code's");
  assert.match(ask, /isCommand\(it\) \? "Wants to run a command" : it\.title/);
});

test("A question's answers are lettered, a letter picks one without sending it, and a letter typed in its own field is a letter", () => {
  const tl = code("Timeline.tsx");
  const q = tl.slice(tl.indexOf("function QuestionCard("), tl.indexOf("function stepsOf("));
  assert.match(q, /e\.target\.closest\("textarea, input"\)\)\) return;/);
  assert.match(q, /if \(pick !== "swallow"\) toggleChoice\(options\[pick\]\.label\);/, "a letter does something other than pick");
  assert.match(q, /<span className="lc-ltr" data-on=\{on \|\| undefined\} aria-hidden>\s*\{LETTERS\[i\]\}/);
  assert.match(q, /role=\{q\.multiSelect \? "checkbox" : "radio"\} aria-checked=\{on\}/, "the answers lost what they are to a screen reader");
});

/* ---------- Signed out and offline ---------- */

const tool = (id: string, more: Partial<ProviderInfo> = {}) => ({ id, label: id === "claude" ? "Claude Code" : id === "codex" ? "Codex" : id, available: true, adapter: true, login: `${id} login`, models: [], supports: {}, ...more }) as unknown as ProviderInfo;
const tools = [tool("claude", { signedIn: false }), tool("codex", { signedIn: true }), tool("demo", { login: "" }), tool("opencode.api-lm", { label: "LM Studio", endpoint: "http://localhost:1234/v1" }), tool("opencode.api-ds", { label: "DeepSeek", endpoint: "https://api.deepseek.com/anthropic" })];
const at = (more: Partial<Thread> = {}) => ({ status: "idle", ...more }) as Thread;
const refused = (more: object = {}) => at({ status: "error", problem: { kind: "auth", message: "no", at: 1, tool: "claude", ...more } as Thread["problem"] });
const card = (thread: Thread, o: { ref?: string; online?: boolean; away?: boolean } = {}) => stopCardOf({ thread, ref: o.ref ?? "claude:opus", providers: tools, online: o.online ?? true, ...(o.away ? { away: true } : {}) });

test("A sign-in that was refused names the tool and offers its own sign-in, and another tool only when one is ready", () => {
  const c = card(refused({ fallback: "codex:sol" }));
  assert.deepEqual(c, { kind: "signin", provider: "claude", label: "Claude Code", login: "claude login", known: true, key: false, other: { model: "codex:sol", label: "Codex" } });
  assert.equal(stopWords(c!, "this Mac").title, "Claude Code is signed out");
  assert.equal(stopWords(c!, "this Mac").box, "Sign in to go on");
  assert.equal(card(refused())!.kind === "signin" && "other" in card(refused())!, false);
  // The tool says it is signed in, and was refused all the same (a sign-in taken back): not called signed out.
  const still = stopCardOf({ thread: refused(), ref: "claude:opus", providers: [tool("claude", { signedIn: true })], online: true })!;
  assert.equal(stopWords(still, "this Mac").title, "Claude Code couldn't sign in");
  assert.doesNotMatch(stopWords(still, "this Mac").line, /goes on from here once/, "it promises to go on by itself, and nothing can tell it when");
  // An endpoint has a key and no sign-in.
  const key = card(refused({ tool: "opencode.api-ds" }), { ref: "opencode.api-ds:chat" })!;
  assert.equal(stopWords(key, "this Mac").title, "DeepSeek refused its key");
  assert.equal(key.kind === "signin" && key.login, undefined);
  // One this computer has no key for wasn't refused: it says what is missing.
  const none = card(refused({ tool: "opencode.api-ds", message: "Liner Code has no key for DeepSeek here. Add it again in Settings, Agent tools." }), { ref: "opencode.api-ds:chat" })!;
  assert.equal(stopWords(none, "this Mac").title, "There's no key for DeepSeek here");
  // A session stopped while the endpoint ran through Claude Code has the same card.
  assert.equal(card(refused({ tool: "opencode.api-ds" }), { ref: "claude.api-ds:chat" })?.kind, "signin");
  assert.match(code("StopCard.tsx"), /label: "Open Settings", on: \(\) => window\.dispatchEvent\(new CustomEvent\("lc:open-settings", \{ detail: `tool:\$\{card\.provider\}` \}\)\)/, "it opens somewhere else than the endpoint's own page");
});

test("The sign-in card goes once the session runs, waits for something else, or moves to another tool", () => {
  assert.equal(card(at({ status: "running", problem: refused().problem })), null);
  assert.equal(card(refused(), { ref: "codex:sol" }), null, "Codex reads as signed out for Claude Code's refusal");
  assert.equal(card(at({ status: "error", problem: { kind: "model", message: "x", at: 1 } as Thread["problem"] })), null);
  assert.equal(card(at()), null);
});

test("Offline is this computer's line and no one service's, and it goes with the line's return", () => {
  const down = at({ status: "error", problem: { kind: "network", message: "ECONNREFUSED", at: 1 } as Thread["problem"] });
  assert.equal(card(down), null, "one server down reads as you being offline");
  assert.deepEqual(card(at(), { online: false }), { kind: "offline", back: false });
  assert.deepEqual(card(at({ status: "running" }), { online: false }), { kind: "offline", back: false });
  assert.equal(card(at(), { online: true }), null, "the card stays after the line is back");
  // Back, for the moment before a cut turn goes on.
  const cut = at({ status: "error", problem: { kind: "network", message: "x", at: 1, waits: true } as Thread["problem"] });
  assert.deepEqual(card(cut), { kind: "offline", back: true });
  assert.match(stopWords(card(cut)!, "this Mac").title, /back/);
  // Offline and refused at once: with no line nothing was refused.
  assert.equal(card(refused(), { online: false })!.kind, "offline");
});

test("The offline card promises that cut work goes on by itself only where Settings lets it", () => {
  const of = (carries: boolean, thread = at()) => stopCardOf({ thread, ref: "claude:opus", providers: tools, online: false, carries })!;
  assert.match(stopWords(of(true), "this Mac").line, /cut goes on by itself/);
  assert.doesNotMatch(stopWords(of(false), "this Mac").line, /goes on by itself|was cut/);
  const cut = at({ status: "error", problem: { kind: "network", message: "x", at: 1, waits: true } as Thread["problem"] });
  assert.doesNotMatch(stopWords(stopCardOf({ thread: cut, ref: "claude:opus", providers: tools, online: true, carries: false })!, "this Mac").line, /goes on/);
  assert.match(code("StopCard.tsx"), /continueAfterRestart \?\? true\);[\s\S]*?away, carries \}\)/);
});

test("Send anyway is there once something waits, and a tool that Liner knows answers from here has no card at all", () => {
  const waiting = at({ queue: [{ id: "q", text: "hi", at: 1, offline: true }] });
  assert.deepEqual(card(waiting, { online: false }), { kind: "offline", back: false, held: true });
  assert.deepEqual(card(at({ queue: [{ id: "q", text: "hi", at: 1 }] }), { online: false }), { kind: "offline", back: false });
  assert.equal(card(at({ anyway: true }), { online: false }), null, "it says what you send waits, and it doesn't");
  const local = { ...tool("claude"), models: [{ id: "opus", label: "Opus", description: "", here: true }] } as ProviderInfo;
  assert.equal(stopCardOf({ thread: at(), ref: "claude:opus", providers: [local], online: false }), null);
  assert.match(code("StopCard.tsx"), /card\.held && !card\.back && \(/);
  assert.match(code("Composer.tsx"), /\(!busy \|\| thread\?\.steers\) && !q\.offline && !thread\?\.lives && !thread\?\.compacting && \(/, "a second button sends it, and only puts it back in line");
});

test("What needs no internet, or runs elsewhere, has no offline card", () => {
  assert.equal(card(at(), { online: false, ref: "opencode.api-lm:qwen" }), null, "a model on this computer waits for the internet");
  assert.equal(card(at(), { online: false, ref: "demo:demo" }), null);
  assert.equal(card(at({ remote: { computerId: "c" } as Thread["remote"] }), { online: false }), null);
  assert.equal(card(at(), { online: false, away: true }), null, "a server's session waits for this computer's line");
  assert.equal(card(at({ sideOf: "x" }), { online: false }), null);
  // On a server this computer's terminal can't sign the tool in.
  const c = card(refused(), { away: true })!;
  assert.equal(c.kind === "signin" && c.login, undefined);
});

test("A session that waits for the internet says so in its row as on its page, and one whose service is down says it stopped", () => {
  const cut = { kind: "network", message: "x", at: 1 } as const;
  assert.equal(endWords(at({ status: "error", problem: { ...cut, waits: true } }), String)?.text, "Waits for the internet");
  assert.equal(endWords(at({ status: "error", problem: cut }), String)?.text, "Stopped: the network failed");
  // It goes on by itself, so it isn't counted as needing you, nor marked as a problem.
  const waits = at({ status: "error", turns: 2, unread: true, problem: { ...cut, waits: true } });
  assert.equal(endWords(waits, String)?.tone, undefined, "it reads in amber or red");
  assert.deepEqual([asksYou(waits), statusKind(waits)], [false, "done"]);
  assert.notEqual(markStateOf(waits), "problem");
  assert.equal(asksYou(at({ status: "error", turns: 2, problem: cut })), true, "a real failure no longer asks for you");
});

test("After your own Sign in the session goes on once its tool is in, with any other session open, and none goes on without that press", () => {
  const of = { claude: false as boolean | undefined, codex: false as boolean | undefined };
  const still = new Set(["a", "b", "c"]);
  const went: string[] = [];
  let watching = 0;
  let check = () => {};
  const w = signInWaits({ signedIn: (p) => of[p as "claude"], stopped: (id) => still.has(id), look: () => {}, goOn: (id) => went.push(id), watch: (fn) => ((check = fn), watching++, () => void watching--), now: () => 0 });
  w.ask("a", "claude");
  w.ask("b", "claude");
  assert.deepEqual([w.has("a", "claude"), w.has("c", "claude")], [true, false]);
  check();
  // You wrote to one yourself meanwhile, so it is no longer where the sign-in stopped it.
  still.delete("b");
  of.codex = true;
  check();
  assert.deepEqual(went, [], "another tool's sign-in counts for this one");
  of.claude = true;
  check();
  check();
  assert.deepEqual(went, ["a"], "it goes on twice, or a session goes on with no press of yours");
  still.delete("a");
  check();
  assert.equal(watching, 0, "the tools are asked for good");
  // A tool that was never seen out isn't one that came back in.
  w.ask("c", "claude");
  check();
  assert.deepEqual(went, ["a"]);
  const c = code("StopCard.tsx");
  assert.doesNotMatch(c, /setAsked/, "the press is forgotten as its card leaves the screen");
  assert.equal((c.match(/thread\.carryOn/g) ?? []).length, 1);
  assert.match(c, /onClick=\{\(\) => \(setBusy\(true\), rpc\("thread\.carryOn"/, "another tool takes over by itself");
  // The app says how the line is, and asks no one.
  assert.doesNotMatch(code("online.ts"), /fetch\(|https?:/);
  assert.match(code("window-start.ts"), /startEngine\(\);\s*startOnline\(\);/);
});

test("A tool that says it is out has the sign-in card for a failure that says nothing of why, and no other error becomes one", () => {
  const failed = (kind: string) => at({ status: "error", problem: { kind, message: "x", at: 1 } as Thread["problem"] });
  assert.equal(card(failed("unknown"))?.kind, "signin");
  assert.equal(card(failed("model")), null);
  assert.equal(card(failed("unknown"), { ref: "codex:sol" }), null, "a tool that is signed in reads as signed out");
});

test("A bot's chat has the one card over its box as a session has it, and Settings says what carrying on covers", () => {
  const b = code("bots/BotChat.tsx");
  assert.match(b, /dock=\{asking \? <AskDock dock=\{asking\} \/> : stop \? <StopCard thread=\{chat\} card=\{stop\} \/> : undefined\}/);
  assert.doesNotMatch(b, /top=\{asking/);
  assert.match(code("settings/Maintenance.tsx"), /title="Carry on after a restart" note="Stopped sessions pick up again\." words="[^"]*lost connection/);
});

/* ---------- The context ---------- */

test("What fills the context stands in one order on every tool, a row a kind and none that is empty, and adds up to what the tool counted", () => {
  const use: ContextUse = { used: 122_000, max: 200_000, parts: [], compactAt: 180_000, autoCompact: true, sources: [{ name: "Web pages", tokens: 7_000, group: "web" }, { name: "Answers", tokens: 41_000, group: "answers" }, { name: "Your messages", tokens: 20_000, group: "you" }, { name: "Files read", tokens: 14_000, group: "files" }, { name: "Edits", tokens: 3_000, group: "files" }, { name: "Commands", tokens: 10_000, group: "runs" }, { name: "Built-in tools", tokens: 9_000, group: "setup" }, { name: "github tools", tokens: 5_000, group: "setup" }, { name: "System prompt", tokens: 5_000, group: "prompt" }, { name: "CLAUDE.md", tokens: 8_000, group: "project" }, { name: "Subagents", tokens: 0, group: "tools" }] };
  const r = contextRows(use);
  assert.deepEqual(r.rows.map((x) => [x.name, x.tokens]), [["System prompt", 5_000], ["Tools and MCP", 14_000], ["Instructions", 8_000], ["Your messages", 20_000], ["Answers", 41_000], ["Files read", 17_000], ["Commands", 10_000], ["Web pages", 7_000]]);
  assert.equal(r.rows.reduce((n, x) => n + x.tokens, 0), use.used);
  assert.equal(r.pct, 61);
  // One that can't tell its prompt from its tools, or who said what, has one row in place of the two; other tools and a summary only where there is any.
  const worked: ContextUse = { used: 100, max: 200, parts: [], worked: true, sources: [{ name: "Earlier turns, summed up", tokens: 30, group: "summary" }, { name: "github tools", tokens: 20, group: "tools" }, { name: "Conversation", tokens: 40, group: "talk" }, { name: "System and tools", tokens: 10, group: "system" }] };
  assert.deepEqual(contextRows(worked).rows.map((x) => x.name), ["System and tools", "Conversation", "Other tools", "Summary"]);
  // With no parts there is no row made up for them.
  assert.deepEqual(contextRows({ used: 40_000, max: 272_000, parts: [] }), { rows: [], pct: 15 });
  assert.deepEqual(contextRows({ used: 0, max: 0, parts: [] }), { rows: [], pct: 0 });
});

test("The mark stands where the tool compacts by itself, past every piece of the bar, and there is none where it doesn't or never said", () => {
  const use: ContextUse = { used: 100, max: 200, parts: [], compactAt: 180 };
  assert.equal(compactsAtOf(use), 180);
  assert.equal(compactsAtOf({ used: 1, max: 2, parts: [] }), undefined, "it says where the tool compacts though the tool never said");
  assert.equal(compactsAtOf({ ...use, autoCompact: false }), undefined);
  assert.equal(compactsAtOf({ ...use, compactAt: 200 }), undefined, "at the very end of the window there is nothing to mark");
  // A piece is drawn 2px at the least and 1px from the next, so where the pieces end is reckoned as they are drawn.
  assert.equal(markAt(180, 200, [{ tokens: 1 }, { tokens: 99 }]), "min(100% - 2px, max(90.00%, max(2px, 0.50%) + max(2px, 49.50%) + 2px))");
  const pop = code("ContextPop.tsx");
  assert.match(pop, /\{at !== undefined && <span className="lc-ctxpop-at" style=\{\{ left: markAt\(at, use\.max, rows\) \}\} title=\{`Compacts by itself at \$\{compact\(at\)\}`\} \/>\}/);
  const css = read("session-page.css");
  assert.match(css, /\.lc-ctxpop-bar \{[^}]*gap: 1px;/);
  assert.match(css, /\.lc-ctxpop-bar > i \{[^}]*min-width: 2px;/);
});

test("The context's pop-up says how much of how much and no model, marks what Liner Code worked out with a ~, and has no Free row and no line of excuses", () => {
  const pop = code("ContextPop.tsx");
  assert.match(pop, /<PopTitle end=\{`\$\{compact\(use\.used\)\} of \$\{compact\(use\.max\)\} · \$\{pct\}%`\} tip=\{use\.worked && rows\.length \? "The parts with ~ are worked out by Liner Code" : undefined\}>/);
  assert.match(pop, /const about = use\.worked \? "~" : "";/);
  assert.match(pop, /value=\{`\$\{about\}\$\{compact\(r\.tokens\)\}`\}/);
  assert.doesNotMatch(pop, /modelLabel|name="Free"|gives the total|PopSay/);
  // Pointing at a row dims the bar's other pieces.
  assert.match(pop, /onPointerEnter=\{\(\) => setLit\(r\.key\)\} onPointerLeave=\{\(\) => setLit\(undefined\)\}/);
  assert.match(read("session-page.css"), /\.lc-ctxpop-bar\[data-lit\] > i:not\(\[data-lit\]\) \{\s*opacity:/);
});

test("Every kind of thing in the context has one colour, in either look, for its piece of the bar and its square", () => {
  const css = read("session-page.css");
  for (const k of ["prompt", "system", "setup", "project", "you", "answers", "talk", "files", "runs", "web", "tools", "summary"]) assert.match(css, new RegExp(`:is\\(\\.lc-ctxpop-bar > i, \\.lc-ctxpop-k\\)[^{]*\\[data-k="${k}"\\][^{]*\\{\\s*background: var\\(--lc-ctx-`), `${k} has no colour`);
  const looks = [...css.matchAll(/(\[data-theme="dark"\] )?:is\(\.lc-ctxpop, \.lc-ctxpop-row\) \{([^}]*)\}/g)].map((m) => [...m[2].matchAll(/(--lc-ctx-\w+): (#\w{6});/g)]);
  assert.equal(looks.length, 2);
  assert.deepEqual(looks[0].map((m) => m[1]), looks[1].map((m) => m[1]), "a colour has no other for the dark");
  for (const l of looks) assert.equal(new Set(l.map((m) => m[2])).size, l.length, "two kinds share a colour");
});

test("Where it compacts is picked from a small button that says the pick, sizes it is past are grey and say so, and one that can't be told says the size in plain words", () => {
  const pop = code("ContextPop.tsx");
  assert.match(pop, /pick \? <CompactAt thread=\{thread\} pick=\{pick\} used=\{use\.used\} onInfo=\{setInfo\} \/> : at !== undefined \? <PlainAt at=\{at\} \/> : null/);
  assert.match(pop, /const said = pick\.at !== undefined \? compact\(pick\.at\) : "Auto";/);
  assert.match(pop, /c\.unfit \? "Doesn't fit now" : c\.off \? "Already past it" : c\.now \? "Would compact now" :/);
  assert.match(pop, /<MenuFoot>For every session on this model<\/MenuFoot>/);
  assert.match(pop, /!pick && use\.autoCompact === false && <MenuFoot>Doesn't compact by itself<\/MenuFoot>/);
  assert.match(pop, /pick\?\.waits && <MenuFoot>Changes once its background work ends\.<\/MenuFoot>/);
});

/* ---------- Ready to land, and the panel ---------- */

test("Ready to land says where the change goes or why it can't, and never that the work is good", () => {
  assert.deepEqual(landWords({ onto: "main", can: true }, undefined), { title: "Ready to land", line: "Land puts it on main, in your own folder.", yes: "Land on main" });
  assert.deepEqual(landWords({ can: false, onto: "main", why: "Your folder is in the middle of a merge." }, undefined), { title: "Can't land yet", line: "Your folder is in the middle of a merge.", yes: "Land on main" });
  const far = landWords({ onto: "main", can: true }, "devbox");
  assert.equal(far.yes, "Push its branch", "on a server the press says it lands in your folder");
  assert.match(far.line, /^devbox's folder isn't yours/);
  assert.match(code("LandCard.tsx"), /disabled=\{!landing\.can \|\| busy\}/);
});

test("The panel's head and On this session name the same five surfaces, whether they are open or not", () => {
  assert.deepEqual([...PANEL_FIRST], ["changes", "files", "terminal", "browser", "design"]);
  // The list has them in its own order, Files first and the pull request among them (the owner, 2026-12-28).
  assert.deepEqual([...LIST_ORDER].filter((id) => id !== "pr").sort(), [...PANEL_FIRST].sort());
  assert.match(code("Switcher.tsx"), /: PANEL_FIRST;[\s\S]{0,400}?\[\.\.\.first, \.\.\.open\.filter\(/);
  // One place at a time: the list gives way to the panel, and to an add-on's view in the chat's place.
  assert.match(code("Session.tsx"), /const lists = !dock\.open && !bare && view === "chat";/);
  // Too narrow for both, the list is its rail by itself. By the page's width, which the panel doesn't take past it on its way (2026-12-23; session-list.test.ts has the widths).
  assert.match(code("Session.tsx"), /const el = body\.current;[\s\S]{0,200}roomOfPage\(el\.clientWidth\)/);
});

test("The top row's height is one variable, and nothing on the page moves with motion off", () => {
  const css = read("session-page.css");
  assert.match(css, /:root \{\s*--lc-top-row: 46px;/);
  assert.match(css, /\.lc-session \{\s*--lc-head: var\(--lc-top-row\);/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*transition: none;/);
  assert.match(css, /html\[data-motion="quick"\][^{]*\{\s*transition: none;/);
  assert.doesNotMatch(css, /dotted|dashed/);
});

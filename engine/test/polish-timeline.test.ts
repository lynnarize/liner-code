/*
  The chat's timeline after the UI polish audit of 2026-12-04 (CHAT-nn): code blocks, the trail and its steps, the plan to
  approve, the error card, your message and the cards in the thread, read from the stylesheets and source as written; what
  the trail, the plan and the error say in words, and the effort notice, by what they do. Run with
  `node --test engine/test/polish-timeline.test.ts`.
*/
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { test } from "node:test";
import { emptyUsage, type Item, type ProviderInfo } from "../../contracts/src/index.ts";
import { defaultAgents } from "../src/agents.ts";
import { Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { didTags, errorRuns, inputShown, stepsEdited } from "../../ui/src/app/trail-words.ts";

const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const sheet = (file: string) => src(file).replace(/\/\*[\s\S]*?\*\//g, "");
// Every rule as its selectors and its declarations, in file order.
const rules = (css: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].split(",").map((s) => s.trim().replace(/\s+/g, " ")), body: m[2] }));
const blocks = (css: string, selector: string) => rules(css).filter((r) => r.sel.includes(selector)).map((r) => r.body);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim();
const one = (css: string, selector: string, property: string) => blocks(css, selector).map((b) => value(b, property)).filter(Boolean).at(-1);
const fn = (code: string, name: string) => code.slice(code.indexOf(`function ${name}(`), code.indexOf("\n}\n", code.indexOf(`function ${name}(`)));

type Tool = Extract<Item, { kind: "tool" }>;
let n = 0;
const call = (toolKind: Tool["toolKind"], at: number, more: Partial<Tool> = {}): Tool => ({ kind: "tool", id: `c${++n}`, turn: 1, at, tool: toolKind === "exec" ? "Bash" : toolKind === "search" ? "Grep" : toolKind === "read" ? "Read" : "Edit", toolKind, title: "", status: "done", ...more });

test("A fenced code block's lines are plain: the inline-code chip reaches only code whose parent isn't a pre (CHAT-01)", () => {
  const css = sheet("app.css");
  // Every rule in the chat that draws code as a chip (the stronger wash) leaves a pre's code out.
  const chips = rules(css).filter((r) => r.sel.some((s) => /\.lc-md\b.*\bcode$/.test(s)) && value(r.body, "background") === "var(--l-wash-2)");
  assert.ok(chips.length > 0, "the inline-code chip is gone");
  for (const r of chips) for (const s of r.sel) assert.match(s, /:not\(pre\)\) > code$/, `${s} draws a code block's lines as chips`);
  // At reading size in 400 since board 3 (topic 5): the tag's corner and fill.
  assert.equal(one(css, ".lc-thread .l-md.lc-md :where(:not(pre)) > code", "font"), "400 13px/1 var(--l-font-mono)");
  // The block's own code is plain lines.
  assert.equal(one(css, ".lc-md .l-md-code pre code", "background"), "none");
  assert.equal(one(css, ".lc-md .l-md-code pre code", "padding"), "0");
});

test("A code block is one card: its code has no fill or corner of its own, and Copy is a 24 icon button at the row corner (CHAT-03)", () => {
  const css = sheet("app.css");
  assert.equal(one(css, ".lc-md .l-md-code pre", "background"), "none", "the code draws a second fill inside the card");
  assert.equal(one(css, ".lc-md .l-md-code pre", "border-radius"), "0", "the code draws a second corner inside the card");
  assert.equal(one(css, ".lc-md .l-md-code-bar .l-btn", "width"), "24px");
  assert.equal(one(css, ".lc-md .l-md-code-bar .l-btn", "height"), "24px");
  assert.equal(one(css, ".lc-md .l-md-code-bar .l-btn", "border-radius"), "var(--lc-r-row)");
  // Its word stays for a screen reader, out of sight.
  assert.equal(one(css, ".lc-md .l-md-code-bar .l-btn__label", "clip-path"), "inset(50%)");
  // A 28 head since board 3 (topic 1), the code block an inset.
  assert.equal(one(css, ".lc-md .l-md-code-bar", "height"), "28px");
});

test("An opened step's output is never cut inside a smaller box: the steps' list is its one scroller and fades where it runs on (CHAT-02)", () => {
  const surfaces = sheet("surfaces.css");
  assert.equal(one(surfaces, ".lc-tstep-more .lc-pre", "max-height"), "none", "the output keeps a cap of its own inside the list's");
  assert.equal(one(surfaces, ".lc-tstep-more .lc-pre", "overflow"), "visible", "the output scrolls inside the list that scrolls");
  const tl = sheet("timeline.css");
  assert.equal(one(tl, ".lc-steps", "max-height"), "236px");
  // The fade is laid only while there is more below, and never on the live line's moving steps (the review round of 2026-12-04).
  assert.match(one(tl, ".lc-steps[data-down]:not(.lc-lp .lc-steps)", "mask-image") ?? "", /calc\(100% - var\(--lc-fade-down\)\), transparent/, "the list's foot doesn't fade");
  assert.equal(one(tl, ".lc-steps[data-down]:not(.lc-lp .lc-steps)", "--lc-fade-down"), "24px");
  assert.match(fn(src("Timeline.tsx"), "StepList"), /toggleAttribute\("data-down", el\.scrollTop \+ el\.clientHeight < el\.scrollHeight - 2\)/, "nothing says when the list runs on below");
});

test("The Demo has no effort of its own, and a level nobody picked for a model with no levels is never spoken of (CHAT-08)", () => {
  assert.equal(defaultAgents().find((a) => a.id === "demo")?.effort, "", "a fresh Demo carries a level nobody picked");
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-polish-tl-")));
  // A Demo saved before, with the Low it used to carry.
  store.setAgents([{ ...defaultAgents()[0], effort: "low" }]);
  store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-polish-tl-dir-")), git: false, createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "Work", agent: "demo", status: "idle", access: "ask", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() });
  const runtime = new Runtime(store, process.env);
  const demo: ProviderInfo = { id: "demo", label: "Demo", available: true, adapter: true, login: "", models: [{ id: "demo", label: "Demo", description: "" }], supports: { approvals: true, resume: true, effort: false, plan: true } };
  runtime.providerInfo = [demo];
  assert.equal(runtime.effortNote(store.thread("t")), "", "every Demo session's first turn says the Demo has no Low effort");
  // A level picked for this session is still said, once, on a model that takes none.
  store.patchThread("t", { effort: "high" });
  assert.match(runtime.effortNote(store.thread("t")), /has no High effort, so this turn runs at the effort its tool picks/);
});

test("Waiting on you, the live line says so with no number: the work time it stopped at is in its tooltip (CHAT-10)", () => {
  const live = fn(src("Timeline.tsx"), "LivePill");
  assert.match(live, /\{waiting \? \(\s*<b className="lc-lp-wait">Waiting for you<\/b>\s*\) : \(/, "the waiting words carry a number again");
  assert.match(live, /waiting \? `Worked for \$\{secs\(\)\} before it asked`/, "the work time isn't in the tooltip");
});

test("A plan opened to edit but left as it was goes as proposed: Approve sends steps only once they differ, and the toggle says Done editing until then (CHAT-15)", () => {
  const plan = [
    { text: "Fall back to the first high tide", files: ["src/tides.js"] },
    { text: "Mark it as tomorrow", files: [] },
    { text: "Run npm test", files: [] },
  ];
  assert.equal(stepsEdited(null, plan), false, "not editing");
  assert.equal(stepsEdited(plan.map((s) => ({ ...s, files: [...s.files] })), plan), false, "opened, nothing changed");
  assert.equal(stepsEdited([plan[0], plan[1], { ...plan[2], text: "Run npm test --watch" }], plan), true, "a word changed");
  assert.equal(stepsEdited([plan[1], plan[0], plan[2]], plan), true, "a step moved");
  assert.equal(stepsEdited([plan[0], plan[2]], plan), true, "a step dropped");
  assert.equal(stepsEdited([plan[0], { ...plan[1], who: "Herald" }, plan[2]], plan), true, "a step handed on");
  const proposal = fn(src("Timeline.tsx"), "Proposal");
  assert.match(proposal, /const changed = stepsEdited\(edit, parsed\);/);
  assert.match(proposal, /const edited = edit && changed \? planOf\(it\.title, edit, coder\.name\) : undefined;/, "an untouched plan is sent as your changes");
  assert.match(proposal, /plan: approve \? edited : undefined/);
  assert.match(proposal, /dock\.answer\(true, \{ plan: edited \}\)/, "the docked plan sends an untouched plan as your changes");
  assert.match(proposal, /const editWord = edit \? \(changed \? "Undo edits" : "Done editing"\) : "Edit steps";/);
  assert.match(proposal, /\{changed \? "Your edits go to the plan as you approve it" : "Nothing runs until you approve"\}/);
});

test("An icon button that can't be pressed now reads so: dimmed, with no hand and no wash under the pointer (CHAT-16)", () => {
  const css = sheet("app.css");
  // The one disabled strength of the app's buttons (.lc-btn's and the pane tools' too), since the review round of 2026-12-04.
  assert.equal(one(css, ".lc-ib:disabled", "opacity"), "0.45");
  assert.equal(one(css, ".lc-ib:disabled", "cursor"), "default");
  assert.equal(one(css, ".lc-ib:disabled", "background"), "none");
  // After the hover rule, at its weight, so it wins over it.
  assert.ok(css.indexOf(".lc-ib:disabled {") > css.indexOf(".lc-ib:hover {"), "the hover wash still reaches a disabled icon button");
});

test("The folded line's tags read in the order the steps happened, in one counting form (CHAT-26)", () => {
  const tools = [call("read", 1, { path: "src/tides.js" }), call("search", 2), call("edit", 3, { path: "src/tides.js" }), call("edit", 4, { path: "src/tides.js" }), call("exec", 5, { input: "npm test" })];
  assert.deepEqual(didTags(tools), ["Read 1", "Searched 1", "Edited 1", "Ran 1"]);
  // Another order, other counts: files are counted once, searches and commands each time.
  const later = [call("exec", 1), call("search", 2), call("search", 3), call("read", 4, { path: "a.js" }), call("read", 5, { path: "b.js" }), call("read", 6, { path: "a.js" })];
  assert.deepEqual(didTags(later), ["Ran 1", "Searched 2", "Read 2"]);
  // The agents it sent are no tag since 2026-12-28 (the owner): the line says them itself, and "Sent 3" beside "3 agents" was the same thing twice.
  assert.match(fn(src("Timeline.tsx"), "Summary"), /const tags = didTags\(tools\);/);
  assert.match(fn(src("Timeline.tsx"), "countOf"), /tools: steps\.flatMap\(\(s\) => s\.tools\)/, "the agents are counted among the steps again");
});

test("An opened Ran step doesn't say again the command its row shows, unless the row had to cut it (CHAT-27)", () => {
  const ran = call("exec", 1, { input: "npm test", output: "ℹ pass 1" });
  assert.equal(inputShown(ran, "npm test"), undefined, "the command shows twice");
  assert.equal(inputShown(call("exec", 1, { input: "npm test --watch" }), "npm test --wat…"), "npm test --watch", "a command the row cut isn't shown whole anywhere");
  assert.equal(inputShown(call("exec", 1, { input: JSON.stringify({ command: "cd /tmp/a && npm test" }) }), "npm test"), "cd /tmp/a && npm test", "a command said in a few words isn't shown as it was typed");
  assert.equal(inputShown(call("edit", 1, { input: "Wrapped round to tomorrow" }), undefined), "Wrapped round to tomorrow", "an edit's input went too");
  const row = fn(src("Timeline.tsx"), "StepRow");
  assert.match(row, /\{inputShown\(t, target\) && <pre className="lc-pre">\{inputShown\(t, target\)\}<\/pre>\}/);
});

test("An error sets what to type as code and can be copied; Try again stays out of it (CHAT-28)", () => {
  const said = (m: string) => errorRuns(m).map((r) => (r.code ? `[${r.text}]` : r.text)).join("");
  assert.equal(said("Claude Code couldn't sign in. Sign in to Claude Code again: run claude auth login with CLAUDE_CONFIG_DIR=~/.claude-work in a terminal, then send your message again."), "Claude Code couldn't sign in. Sign in to Claude Code again: run [claude auth login] with [CLAUDE_CONFIG_DIR=~/.claude-work] in a terminal, then send your message again.");
  assert.equal(said("Run gh auth login, then try again."), "Run [gh auth login], then try again.");
  assert.equal(said("This session's folder isn't there any more: /Users/me/tides."), "This session's folder isn't there any more: [/Users/me/tides].");
  assert.equal(said("Not found. Run `xcode-select --install`, or `brew install git`."), "Not found. Run [xcode-select --install], or [brew install git].");
  // Words that only look like these stay words: a web address, "run" with no command after it.
  for (const plain of ["POST https://api.example.com/v1/messages failed", "It couldn't run because it was busy", "run again what you still need", "spawn claude ENOENT"]) assert.equal(said(plain), plain);
  const tl = src("Timeline.tsx");
  const box = fn(tl, "ErrorText");
  assert.match(box, /<div className="lc-error" role="alert">/);
  assert.match(box, /r\.code \? <code key=\{i\}>\{r\.text\}<\/code>/);
  assert.match(box, /<CopyIcon text=\{message\} label="Copy the error" size=\{14\} small \/>/, "the error has no Copy");
  assert.doesNotMatch(box, /tryAgain/);
  // thread.tryAgain sends the failed message again only after a refused sign-in, a lost line or a failure that says nothing of why,
  // and those have a card of their own over the box with Go on (StopCard.tsx; the last while the tool says it is signed out); after any other error it would say "continue" to a tool that may not have heard.
  assert.match(engineSrc("runtime.ts"), /const again = \["auth", "network", "unknown"\]\.includes\(t\.problem\?\.kind \?\? ""\) \? this\.givenAgain\(/, "thread.tryAgain changed: Try again may belong on the error now");
  // Both of the chat's errors are drawn by it: a plain one, and a refusal or an overload with its own buttons in its row (board 3).
  // A plain one carries the session's problem when it is the failed turn's error (turn-outcome-words.test.ts).
  assert.equal((tl.match(/<ErrorText message=\{it\.message\} problem=\{it === failed \? problem : undefined\} \/>/g) ?? []).length, 1);
  assert.equal((tl.match(/<ErrorText message=\{it\.message\} note=/g) ?? []).length, 1);
  assert.doesNotMatch(tl, /<p className="lc-error"/);
});
const engineSrc = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

test("Step rows share one right column for their times, and a result's mark is an icon of the app's at 12, not a glyph (CHAT-39)", () => {
  const css = sheet("surfaces.css");
  assert.equal(one(css, ".lc-wk-time", "min-width"), "44px", "a quick step's empty time lets its result slide right");
  assert.equal(one(css, ".lc-wk-time", "text-align"), "right");
  const tl = src("Timeline.tsx");
  assert.doesNotMatch(tl, /[✓✕]/, "a result is marked with a glyph of the font");
  assert.match(tl, /const Passed = \(\) => <I\.check size=\{12\}/);
  assert.match(tl, /const Failed = \(\) => <I\.close size=\{12\}/);
});

test("An agent's row under the turn's line is 13px on 32, names at 500, the row corner and the steps' right column (CHAT-40)", () => {
  const crew = sheet("crew.css");
  assert.equal(one(crew, ".lc-fan-1", "font-size"), "13px");
  // 32 since 2026-12-28: they stand on the text's own edge over the Plan, as its rows do, and no longer among the steps' 26.
  assert.equal(one(crew, ".lc-fan-1", "height"), "32px");
  assert.equal(one(crew, ".lc-fan-1 b", "font-weight"), "500");
  assert.equal(one(crew, ".lc-fan-ag", "border-radius"), "var(--lc-r-row)");
  assert.equal(one(crew, ".lc-fan-ag", "margin"), "0 -6px");
  assert.equal(one(crew, ".lc-fan-1 > .lc-fan-m:last-child", "min-width"), one(sheet("surfaces.css"), ".lc-wk-time", "min-width"), "the agents' times aren't in the steps' column");
});

test("Your message is set at the answers' 15/24 with the cards' ring, and its hover actions are 28 icon buttons with 16 icons, as every icon-only button's (CHAT-42)", () => {
  const css = sheet("app.css");
  assert.equal(one(css, ".lc-you p", "line-height"), "var(--lc-line-chat)");
  assert.equal(one(css, ".lc-you p", "padding"), "8px 12px");
  assert.equal(one(css, ".lc-you p", "box-shadow"), "var(--lc-card-ring)");
  const you = fn(src("Timeline.tsx"), "You");
  const more = you.slice(you.indexOf('<span className="lc-you-more">'), you.indexOf("</span>", you.indexOf('<span className="lc-you-more">')));
  // Copy is the app's one Copy button since 2026-12-23 (ui.tsx CopyIcon), an icon button at the same 16 unless told otherwise.
  assert.equal((more.match(/className="lc-ib l-focus"/g) ?? []).length + (more.match(/<CopyIcon /g) ?? []).length, 4, "the hover row isn't four icon buttons");
  assert.equal((more.match(/size=\{16\}/g) ?? []).length, 3, "the hover icons aren't the 16 every icon-only button draws");
  assert.doesNotMatch(more, /<CopyIcon [^>]*size=/, "Copy's icon isn't the 16 the others have");
  assert.doesNotMatch(src("Timeline.tsx"), /lc-you-btn/);
});

test("\"Worked for\" starts on the column's edge with its chevron after it, and the effort notice comes before it in every turn (CHAT-43)", () => {
  const tl = src("Timeline.tsx");
  const sum = fn(tl, "Summary");
  assert.ok(sum.indexOf('className="lc-sum-chev"') > sum.indexOf('className="lc-trail-parts l-num"'), "the chevron leads the words, so they move with it");
  // Every part's one line goes after the notices that open the turn (board 3 topic 2: the turn's first row), with steps or none.
  assert.match(tl, /while \(at < blocks\.length && said\.has\(blocks\[at\]\.key\)\) at\+\+;\s*return at;/);
  assert.match(tl, /blocks\.splice\(rowOf\(part\), 0, \{ key: `line-\$\{part\}`, id: marker\.id, part, still: true, trail: \{ entries: \[\]/);
});

test("The thread's markdown has headings a step apart, its table an inset as a code block is and its rules inset 0.5px shadows (CHAT-44)", () => {
  const css = sheet("app.css");
  const md = ".lc-thread .l-md.lc-md";
  assert.equal(one(css, `${md} h2`, "font-size"), "16px");
  assert.equal(one(css, `${md} h2`, "font-weight"), "600");
  // The renderer draws # and ## as h3 and the rest as h4: the top heading is 16/600 and the next 14/600 (the review round of 2026-12-04).
  assert.equal(one(css, `${md} h3`, "font-size"), "16px");
  assert.equal(one(css, `${md} h3`, "font-weight"), "600");
  assert.equal(one(css, `${md} h4`, "font-size"), "14px");
  assert.equal(one(css, `${md} h4`, "font-weight"), "600");
  // An inset since board 3 (topic 1): the wash, no ring, as the code block; its rules inset 0.5px shadows (CHAT-55).
  assert.equal(one(css, `${md} .l-md-table`, "box-shadow"), one(css, ".lc-md .l-md-code", "box-shadow"), "the table isn't drawn as the code block is");
  assert.equal(one(css, `${md} .l-md-table`, "background"), "var(--l-wash)");
  assert.equal(one(css, `${md} .l-md-table table`, "font-size"), "13px");
  for (const cell of ["th", "td"]) assert.equal(one(css, `${md} .l-md-table ${cell}`, "box-shadow"), "inset 0 -0.5px 0 var(--lc-hair)");
  for (const cell of ["th + th", "td + td"]) assert.equal(one(css, `${md} .l-md-table ${cell}`, "box-shadow"), "inset 0 -0.5px 0 var(--lc-hair), inset 0.5px 0 0 var(--lc-hair)");
  assert.equal(one(css, `${md} hr`, "height"), "1px");
  assert.equal(one(css, `${md} hr`, "box-shadow"), "inset 0 -0.5px 0 var(--lc-hair)", "the rule is a border a newer Chromium draws a pixel wide");
});

test("A design shown in the chat is a card of the chat's: the card corner and ring, no shadow, flush with the column (CHAT-45)", () => {
  const css = sheet("design.css");
  assert.equal(one(css, ".lc-dz-in-board", "border-radius"), "var(--lc-r-card)");
  assert.equal(one(css, ".lc-dz-in-board", "box-shadow"), "var(--lc-card-ring)", "the board in the chat casts a shadow");
  assert.equal(blocks(css, '.lc-dz-inline:not([data-size="desktop"]) .lc-dz-in-board').length, 0, "a phone's board still has a corner of its own");
  assert.equal(one(css, ".lc-dz-inline", "width"), "round(down, 100%, 1px)", "the board isn't flush with the column");
  assert.equal(one(css, ".lc-dz-inline", "margin-left"), undefined);
});

test("A plan's step fields are the field next to them, and an agent named as its model builds it once (CHAT-47)", () => {
  const proposal = fn(src("Timeline.tsx"), "Proposal");
  assert.match(proposal, /<input className="lc-input lc-pstep-edit"/);
  assert.match(proposal, /alike \? `\$\{coder\.name\} builds it` : `\$\{coder\.name\} builds it on`/);
  const css = sheet("surfaces.css");
  for (const p of ["background", "border-radius", "box-shadow", "font-size", "height"]) assert.equal(one(css, ".lc-pstep-edit", p), undefined, `the step field sets its own ${p} over the field's`);
});

test("The Plan card's head is 38, its rows 28, and a row's mark and words 8 apart (CHAT-49, One card)", () => {
  const crew = sheet("crew.css");
  // The head row is the message box's 38 since "One card" (2026-12-14); the rows came closer as the lines between them went (2026-12-27).
  assert.equal(one(crew, ".lc-ccard-h", "height"), "38px");
  assert.equal(one(crew, ".lc-ccard-r", "min-height"), "28px");
  assert.equal(one(crew, ".lc-ccard-r", "gap"), "8px");
});

test("Hover washes in the thread bleed 6 past the column on both sides with the words on its edge: the folded line and the step rows (CHAT-50)", () => {
  const surfaces = sheet("surfaces.css");
  for (const row of [".lc-trail-sum", ".lc-wk-ln"]) {
    assert.equal(one(surfaces, row, "margin"), "0 -6px", `${row} doesn't bleed 6`);
    assert.equal(one(surfaces, row, "width"), "calc(100% + 12px)", `${row} doesn't reach 6 past the right edge`);
    assert.match(one(surfaces, row, "padding") ?? "", /^(?:0|2px) 6px$/, `${row}'s words leave the column's edge`);
  }
  assert.match(blocks(surfaces, ".lc-wk-ln:not(:disabled):hover").join(""), /background: var\(--l-wash\)/, "a step row has no wash under the pointer");
  // The steps' list is 6 wider at the right so a row's wash isn't cut there.
  const tl = sheet("timeline.css");
  assert.equal(one(tl, ".lc-steps", "margin"), "2px -6px 4px 7px");
  assert.equal(one(tl, ".lc-steps", "padding"), "0 6px 0 15px");
});

test("The changed-files card says its total over several files only, so two \"+3 −1\" never sit a column apart (CHAT-51)", () => {
  const foot = fn(src("Timeline.tsx"), "TurnFoot");
  // The total is the head's, which is there only over several files: pressed or plain, and nowhere else.
  assert.match(foot, /const many = Boolean\(cp && cp\.files\.length > 1\);/);
  const head = foot.slice(foot.indexOf("{many &&"), foot.indexOf("{cp.files.slice(0, 6)"));
  assert.equal(head.match(/<Lines \{\.\.\.sumLines\(cp\.files\)\} \/>/g)?.length, 2);
  assert.equal(foot.match(/sumLines/g)?.length, 2, "the total shows over one file too");
});

test("The error card is at the chat's cards' 20 corner, 12 by 16 in, in the answers' 14/22 (CHAT-53, One card)", () => {
  const css = sheet("app.css");
  assert.equal(one(css, ".lc-error", "border-radius"), "var(--lc-r-box)");
  assert.equal(one(css, ".lc-error", "padding"), "12px 16px");
  assert.equal(one(css, ".lc-error", "font-size"), "14px");
  assert.equal(one(css, ".lc-error", "line-height"), "22px");
});

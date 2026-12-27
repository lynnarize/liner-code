/*
  Line and dot in the chat (2026-11-27, boards Main and Light): your message, the agent's words, the folded line, the
  changed files, the Plan card, hand-overs and the asks, read from the chat's stylesheets and source as written. The Plan
  card is the owner's ruling: nothing in it moves and the step in work is the still ring. Run with
  `node --test engine/test/chat-line-and-dot.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const sheet = (file: string) => src(file).replace(/\/\*[\s\S]*?\*\//g, "");
// Every block whose selector list holds exactly this selector, in file order: its declarations as text.
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(",").map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim();
const one = (css: string, selector: string, property: string) => blocks(css, selector).map((b) => value(b, property)).filter(Boolean).at(-1);
const fn = (code: string, name: string) => code.slice(code.indexOf(`function ${name}(`), code.indexOf("\n}\n", code.indexOf(`function ${name}(`)));

test("Nothing in the Plan card moves: the step in work is the still ring, never the box, and the card carries no dots", () => {
  const plan = fn(src("Timeline.tsx"), "PlanCard");
  assert.ok(plan.includes('<StepMark size={14} state={shown(e.status)}'), "the plan's rows lost their step marks");
  assert.doesNotMatch(plan, /\blive\b(?!\s*=\s*false)/, "a step in the plan asks for the moving mark");
  assert.doesNotMatch(plan, /<StateMark/, "the plan draws a 3x3 box");
  // No dots behind the head while a step is in work (the owner, 2026-12-04).
  assert.doesNotMatch(plan, /lc-ht/, "the plan carries dots again");
  // No rule of the card or its rows animates or transitions, but for the fold's arrow, which turns with the fold you press (2026-12-23).
  const crew = sheet("crew.css");
  const card = [...crew.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /\.lc-(?:ccard|cards)\b/.test(m[1]) && !/:hover|lc-ccard-(?:rb|more|act|name|chev)/.test(m[1]));
  assert.ok(card.length > 5, "the plan card's rules are gone");
  for (const m of card) assert.doesNotMatch(m[2], /animation|transition/, `${m[1].trim()} moves`);
});

test("The Plan card is one of the chat's cards: the card fill, a 0.5px edge at the box's 20 corner, a head of 38 and rows of 28, with no line under its head or between its rows", () => {
  const crew = sheet("crew.css");
  // The box's corner since "One card" (2026-12-14): what stands in the chat is as round as the message box.
  assert.equal(one(crew, ".lc-ccard", "border-radius"), "var(--lc-r-box)");
  assert.equal(one(crew, ".lc-ccard", "background"), "var(--lc-card)");
  assert.equal(one(crew, ".lc-ccard", "box-shadow"), "var(--lc-card-ring)");
  // Nothing in the card clips, or its own ring and a row's focus ring would be cut at the 20 corner.
  assert.equal(one(crew, ".lc-ccard", "overflow"), undefined, "the chat's card clips again");
  // The head row is 38 as the message box's are ("One card"); the rows are 28 since they have no lines between them.
  assert.equal(one(crew, ".lc-ccard-h", "height"), "38px");
  assert.equal(one(crew, ".lc-ccard-r", "min-height"), "28px");
  assert.equal(one(crew, ".lc-ccard-rows", "padding"), "2px 14px 10px");
  // The owner, 2026-12-27: no line inside the card. Space alone parts its rows, in every card of the family drawn here.
  for (const m of crew.matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (/\.lc-ccard\b/.test(m[1])) assert.doesNotMatch(m[2], /--lc-hair|--lc-line2|border(?:-top|-bottom)?: 0\.5px/, `${m[1].trim()} draws a line in the card`);
  // Done in grey, the step in work in ink.
  assert.match(blocks(crew, '.lc-ccard-r[data-s="done"] .lc-ccard-t').join(""), /color: var\(--l-ink-3\)/);
  assert.match(blocks(crew, '.lc-ccard-r[data-s="working"] .lc-ccard-t').join(""), /color: var\(--l-ink\)/);
});

test("Your message is a bubble on the right in a grey of its own (#f0f0f0 in the light look) with a 0.5px edge and its corner small where it points at you, at most 84% wide", () => {
  const css = sheet("app.css");
  assert.equal(one(css, ".lc-you p", "max-width"), "84%");
  assert.equal(one(css, ".lc-you p", "background"), "var(--lc-bubble)");
  assert.ok(blocks(css, ":root").some((b) => value(b, "--lc-bubble") === "color-mix(in oklab, var(--l-ink) 6%, var(--lc-paper))"), "the light bubble is not a grey a step under the sheet");
  // The cards' ring since the polish audit (CHAT-42): its own was a lighter one.
  assert.equal(one(css, ".lc-you p", "box-shadow"), "var(--lc-card-ring)");
  assert.equal(one(css, ".lc-you p", "border-radius"), "var(--lc-r-card) var(--lc-r-card) 4px var(--lc-r-card)");
  assert.equal(one(css, ".lc-you p", "line-height"), "var(--lc-line-chat)");
});

test("The chat keeps the board's measure and type at every width: a 720 column, a box 32 wider (752), answers and your message 15/24", () => {
  const css = sheet("app.css");
  assert.equal(value(blocks(css, ".lc-thread > *")[0], "--lc-measure"), "720px", "the chat column is not the board's 720");
  // Wider, the column may grow, from 720; the type does not go a size up.
  const wide = css.slice(css.indexOf("@container lc-thread (min-width: 1120px)"), css.indexOf("\n}\n", css.indexOf("@container lc-thread (min-width: 1120px)")));
  assert.match(wide, /--lc-measure: clamp\(720px, 58cqi, 840px\);/);
  assert.doesNotMatch(wide, /font-size|line-height/, "a wide session sets the answers or your message a size up");
  assert.equal(one(css, ".lc-compose", "max-width"), "calc(var(--lc-measure) + 32px + 28px)", "the box isn't 32 wider than the column inside the foot's 14 a side");
  // Liner's .l-md (15/1.65) loads after app.css: in the thread the pair of classes holds the reading size, 15/24 since the lit sheets (2026-12-12).
  assert.equal(one(css, ".lc-thread .l-md.lc-md", "font-size"), "var(--lc-text-chat)");
  assert.equal(one(css, ".lc-thread .l-md.lc-md", "line-height"), "var(--lc-line-chat)");
  assert.ok(css.includes("--lc-text-chat: 15px;") && css.includes("--lc-line-chat: 24px;"), "the chat's reading size is not 15/24");
  // Inline code at reading size in 400 since board 3 (topic 5): the tag's corner and fill, not set bolder than the words.
  assert.equal(one(css, ".lc-thread .l-md.lc-md :where(:not(pre)) > code", "font"), "400 13px/1 var(--l-font-mono)");
  assert.equal(one(css, ".lc-you p", "font-size"), "var(--lc-text-chat)");
});

test("The agent's inline code is a small chip in the mono face, a file's name a blue chip, and a code block is an inset with a 28px head", () => {
  const css = sheet("app.css");
  assert.equal(one(css, ".lc-md :where(:not(pre)) > code", "font"), "400 13px/1 var(--l-font-mono)");
  assert.equal(one(css, ".lc-md .l-md-link[data-file] > code", "color"), "var(--lc-blue)");
  assert.match(blocks(css, ".lc-md .l-md-link[data-file] > code::before").join(""), /mask: url\("data:image\/svg\+xml/, "the file chip has no file icon");
  // An inset since board 3 (topic 1): the wash, no ring, a 28 head.
  assert.equal(one(css, ".lc-md .l-md-code", "box-shadow"), "none");
  assert.equal(one(css, ".lc-md .l-md-code-bar", "height"), "28px");
});

test("A finished stretch of work folds to one line with a hairline under it, and what was done as small tags at its end", () => {
  const tl = src("Timeline.tsx");
  const sum = fn(tl, "Summary");
  assert.match(sum, /const tags = didTags\(tools, sent\);/, "the folded line doesn't say what was done");
  // Drawn by DidTags since board 4's "+2" for what doesn't fit; each the app's one Tag.
  assert.match(sum, /<DidTags tags=\{tags\} failed=\{failed\} \/>/);
  assert.match(fn(tl, "DidTags"), /className="lc-trail-tag">/);
  // The tags' words are trail-words.ts didTags's since the polish audit (CHAT-26): in the order done, "Read 1 · Edited 1".
  assert.match(tl, /import \{ didTags,[^}]*\} from "\.\/trail-words";/);
  assert.match(fn(src("trail-words.ts"), "didTags"), /`\$\{verb\} \$\{verb === "Read" \|\| verb === "Edited" \? files\(calls\) : calls\.length\}`/);
  const css = sheet("surfaces.css");
  // The hairline an inset 0.5px shadow (CHAT-55), the tags the app's one Tag (board 3 topic 5), with no corner of their own.
  assert.equal(one(css, ".lc-trail", "box-shadow"), "inset 0 -0.5px 0 var(--lc-hair)");
  assert.equal(one(css, ".lc-badge.lc-trail-tag", "border-radius"), undefined);
});

test("Changed files are one of the chat's cards: over several a head that says how many with their lines and opens them all, then a row a file, a tick and what was done to it in words", () => {
  // Rows with no box from the redesign (2026-12-22) until the owner asked for a card (2026-12-27).
  const foot = fn(src("Timeline.tsx"), "TurnFoot");
  assert.match(foot, /<section className="lc-ccard lc-did" aria-label="What this turn changed">/);
  assert.match(foot, /<span>\{FILE_STATUS\[f\.status\]\}<\/span>/, "a file's row doesn't say what was done to it");
  assert.match(foot, /className="lc-did-r l-focus" aria-label=\{`Open \$\{f\.path\} \$\{where\}`\}[^\n]*onClick=\{\(\) => onReview\(all \? "all" : cp\.id, f\.path\)\}/, "a file's row doesn't open it in Changes");
  assert.match(foot, /className="lc-did-r lc-did-all l-focus" aria-label=\{`Review all \$\{cp\.files\.length\} files \$\{where\}`\} onClick=\{\(\) => onReview\(all \? "all" : cp\.id\)\}>\s*<I\.files size=\{14\} className="lc-ccard-ic" \/>\s*<b>\{`\$\{cp\.files\.length\} files changed`\}<\/b>/, "the head doesn't open the whole turn's changes");
  // One file is its row alone: no head over it to say the same again.
  assert.match(foot, /\{many &&\s*\(onReview \? \(/);
  assert.match(foot, /\{cp\.files\.length > 6 &&\s*\(onReview \? \(\s*<button type="button" className="lc-did-r lc-did-more l-focus" onClick=\{\(\) => onReview\(all \? "all" : cp\.id\)\}>\s*\{plural\(cp\.files\.length - 6, "more file"\)\}/, "files past the sixth aren't counted anywhere");
  // Where nothing opens (a Security scan) neither the head, a file nor the last row is a button.
  assert.equal(foot.match(/<div (?:key=\{f\.path\} )?className="lc-did-r/g)?.length, 3);
  assert.doesNotMatch(foot, /lc-ledger|\[0, 1, 2, 3, 4\]/, "the card and its bars are half there");
  for (const f of ["timeline.css", "app.css"]) assert.equal(blocks(sheet(f), ".lc-ledger").length, 0, `${f} still draws the old card`);
  const css = sheet("session-page.css");
  assert.equal(one(css, ".lc-did-r", "border"), "0");
  assert.equal(one(css, ".lc-did-r", "background"), "none");
  // A row's plate is 8 in from the card's sides and foot, clear of its 20 corner, and its words 14 in, on the Plan card's edge.
  assert.equal(one(css, ".lc-did", "padding"), "8px");
  assert.equal(one(css, ".lc-did-r", "margin"), "0");
  assert.equal(one(css, ".lc-did-r", "padding"), "0 var(--did-end) 0 6px");
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (/\.lc-did\b/.test(m[1])) assert.doesNotMatch(m[2], /--lc-hair|--lc-line2/, `${m[1].trim()} draws a line in the card`);
  // In a security fix that is ready its own card is the one next step.
  assert.match(css, /\.lsf-fix:has\(\.lsf-card\[data-ready\]\) \.lc-did-all \{\s*display: none;/);
});

test("A changed file whose path has no room loses its folder and never its name, which goes on under itself where even it has none", () => {
  const foot = fn(src("Timeline.tsx"), "TurnFoot");
  assert.match(foot, /<span className="lc-did-p" title=\{f\.path\}/, "the whole path can't be read anywhere");
  assert.match(foot, /<span className="lc-did-name">\{cut > 0 \? f\.path\.slice\(cut\) : f\.path\}<\/span>/);
  const css = sheet("session-page.css");
  assert.equal(one(css, ".lc-did-dir", "flex"), "0 1 auto");
  assert.equal(one(css, ".lc-did-dir", "text-overflow"), "ellipsis");
  assert.equal(one(css, ".lc-did-name", "flex"), "none", "the name gives way with its folder");
  assert.equal(one(css, ".lc-did-name", "overflow-wrap"), "anywhere");
  for (const p of ["overflow", "text-overflow", "white-space"]) for (const on of [".lc-did-name", ".lc-did-t"]) assert.equal(one(css, on, p), undefined, `${on} cuts the file's name`);
});

test("A long count of lines is written in groups of three wherever it is shown, so +54,571 is read and not counted", () => {
  const lines = src("ui.tsx").slice(src("ui.tsx").indexOf("export const Lines ="), src("ui.tsx").indexOf("export const until ="));
  assert.match(lines, /<span data-add>\+\{added\.toLocaleString\(locale\("en-US"\)\)\}<\/span>/);
  assert.match(lines, /<span data-del>−\{removed\.toLocaleString\(locale\("en-US"\)\)\}<\/span>/);
});

test("A switch to another tool is one centred grey line between two hairlines, and it is the only such line: what agents sent back is not", () => {
  const app = sheet("app.css");
  assert.equal(one(app, ".lc-parted::before", "height"), "0.5px", "it isn't a hairline");
  assert.equal(one(app, ".lc-parted::before", "background"), "var(--lc-line2)");
  assert.doesNotMatch(sheet("sent-back.css"), /::before|::after|justify-content: center/);
  assert.equal(one(app, ".lc-parted", "font-size"), "12px");
  assert.match(fn(src("Timeline.tsx"), "Switched"), /className="lc-parted lc-switched-h l-focus"/, "the switch doesn't take the line's look");
});

test("What the next message hands to another tool, and a compaction, are that same line: centred, the hairlines giving way first in a narrow chat and the words then wrapping, uncut", () => {
  const [app, timeline] = [sheet("app.css"), src("Timeline.tsx")];
  for (const part of ["Ahead", "Compacted"]) assert.match(fn(timeline, part), /<p className="lc-parted"[^>]*>\s*<span className="lc-parted-w">/, `${part} is not on the line`);
  // It is said, not pressed: only the switch, which has a note to read, is a button.
  for (const part of ["Ahead", "Compacted"]) assert.doesNotMatch(fn(timeline, part), /<button/);
  assert.equal(one(app, ".lc-parted::before", "flex"), "1 1 0", "the hairline keeps its room while the words are squeezed");
  assert.equal(one(app, ".lc-parted::before", "min-width"), "16px");
  assert.equal(one(app, ".lc-parted-w", "flex-wrap"), "wrap");
  assert.equal(one(app, ".lc-parted-w", "justify-content"), "center");
  for (const on of [".lc-parted", ".lc-parted-w"]) for (const p of ["overflow", "text-overflow", "white-space"]) assert.equal(one(app, on, p), undefined, `${on} cuts its words`);
});

test("A tool that makes room by itself says so on its line while its turn goes, and nothing is left of one that was cut short", () => {
  const line = fn(src("Timeline.tsx"), "Compacted");
  assert.match(line, /if \(c\.state === "working" && !running\) return null;/);
  assert.match(line, /<StepMark state="working" size=\{14\} \/>\s*<span>\{c\.by === "auto" \? "Making room in the background" : "Compacting the conversation"\}<\/span>/);
  assert.doesNotMatch(line, /danger|warn|role="alert"/, "a compaction looks like an error");
  // A saved line with only words stays the plain line it was.
  assert.match(src("Timeline.tsx"), /it\.kind === "notice" && it\.compact\)/);
});

test("The ask is a card of its own over the message box with an amber edge, its answers from the left with the main one first, and the box under it the way to say something else", () => {
  const ask = src("Ask.tsx");
  // A command's ask is CommandAsk since a plan docks there too (AskDock draws one or the other).
  const dock = fn(ask, "CommandAsk");
  assert.doesNotMatch(dock, /lc-ht/, "the ask carries dots again");
  // Since the 2026-12-04 polish the box's own words ("Or tell Demo what to do instead") are the one way to say something else.
  assert.doesNotMatch(dock, /Say something else/);
  // The redesign's order (2026-12-22): Allow, Allow it for this session, Don't allow, then where to say why. It was the reverse.
  const acts = dock.slice(dock.lastIndexOf('<div className="lc-dask-acts">'));
  const order = ["press(answers[0])", "press(answers[1])", "press(answers[no])", "or say why in the box"].map((w) => acts.indexOf(w));
  assert.ok(order.every((i, k) => i > 0 && (k === 0 || i > order[k - 1])), "the answers aren't yes, yes for the session, no, then the box");
  // In a session it stands apart from the box, with an edge of its own; where it is still a row of the box (a bot's chat, Liner Design) it has none.
  const css = sheet("surfaces.css");
  assert.equal(one(css, ".lc-dask", "border-radius"), undefined, "the ask draws a corner of its own inside the card");
  assert.equal(one(css, ".lc-dask", "box-shadow"), undefined, "the ask draws an edge of its own inside the card");
  assert.match(sheet("app.css"), /\.lc-tray:has\(> \.lc-tray-head > \.lc-dask\) \{\s*--lc-tray-ring: 0 0 0 0\.5px color-mix\(in oklab, var\(--l-warn\) 45%, var\(--lc-line2\)\);/, "the box's card doesn't take the amber edge while an ask waits");
  const page = sheet("session-page.css");
  assert.match(one(page, ".lc-dock > .lc-dask", "box-shadow") ?? "", /var\(--l-warn\)/, "the card's edge isn't amber");
  assert.match(one(page, ".lc-dock > .lc-dask[data-high]", "box-shadow") ?? "", /var\(--l-danger\)/, "what can't be undone has no red edge");
  assert.match(src("Composer.tsx"), /<DockPlace dock=\{dock\} ask=\{ask\} \/>\}\s*<div className="lc-tray"/, "the card isn't over the box");
  assert.equal(one(css, ".lc-dask-ghost", "box-shadow"), "var(--lc-pill-shadow)", "the question card's Skip isn't the neutral pill");
  // No other kind of ask in the chat carries dots either: questions, the plan's go-ahead and app asks.
  const tl = src("Timeline.tsx");
  assert.doesNotMatch(fn(tl, "QuestionCard"), /lc-ht/);
  assert.doesNotMatch(fn(tl, "Proposal"), /lc-ht/);
  assert.doesNotMatch(src("AppAsk.tsx"), /lc-ht/);
});

test("A command's ask says why it came to you and where it runs both while you choose and while you write what to do instead", () => {
  const dock = fn(src("Ask.tsx"), "CommandAsk");
  // Drawn once, in the card's body, which both ways of answering share: only the row of answers changes with the mode.
  const body = dock.slice(dock.indexOf('<div className="lc-dask-body">'), dock.indexOf('{mode === "back" ? ('));
  assert.match(body, /\{\(why \|\| where\) && \(\s*<div className="lc-dask-facts">[\s\S]*data-kind=\{high \? "bad" : "why"\}[\s\S]*<RunsIn path=\{where\.value\}/, "the facts no longer hold the reason (red when high) and the folder");
  assert.doesNotMatch(body, /mode ===/, "the facts show in one mode only");
  assert.equal((dock.match(/className="lc-dask-facts"/g) ?? []).length, 1, "the facts are written out twice");
});

test("No card that asks has the needs-you mark at its head: its amber edge says so, and what the card holds starts at the box's 16px text edge, with the waiting said in words", () => {
  // The owner circled the amber mark before "Demo asks to run a command" and wrote "remove this" (2026-12-14). The redesign's
  // board of the ask (SAsk, 2026-12-21) drew one again; the owner's own words stand, and the card's amber edge says it.
  const heads = [
    ["Ask.tsx", fn(src("Ask.tsx"), "CommandAsk")],
    ["security/Questions.tsx", src("security/Questions.tsx")],
  ] as const;
  for (const [file, code] of heads) {
    const top = code.slice(code.indexOf('<div className="lc-dask-top">'), code.indexOf("</div>", code.indexOf('<div className="lc-dask-top">')));
    assert.ok(top.length > 0, `${file} lost its ask head`);
    assert.doesNotMatch(top, /<(?:StateMark|StepMark|SideMark)\b/, `${file} draws a state mark at the ask's head`);
    assert.match(top, /<span className="l-sr-only">Waiting for you: <\/span>/, `${file}'s head no longer says it waits`);
  }
  for (const [file, re] of [["QuestionCard", /lc-q-top[\s\S]{0,400}?<(?:StateMark|StepMark)\b/], ["Proposal", /lc-plan-top[\s\S]{0,400}?<(?:StateMark|StepMark)\b/]] as const) assert.doesNotMatch(fn(src("Timeline.tsx"), file), re, `${file} draws a state mark at its head`);
  assert.doesNotMatch(src("AppAsk.tsx"), /<(?:StateMark|StepMark)\b/, "an app's ask draws a state mark");
  const css = sheet("surfaces.css");
  assert.equal(one(css, ".lc-dask-top", "padding"), "12px 16px 4px");
  assert.equal(one(css, ".lc-dask-body", "padding"), "0 16px 10px", "the ask's body still stands in past a mark");
  // Its foot row (board One card): the note from the 16 edge, the buttons 8 from the card's right and bottom edges.
  assert.equal(one(css, ".lc-dask-acts", "padding"), "0 8px 8px 16px", "the ask's buttons don't sit at the card's foot row");
});

test("The chat's own sheets have no 1px hairline and nothing in them comes in with a blur", () => {
  for (const file of ["timeline.css", "app-ask.css", "precheck.css"]) {
    const css = sheet(file);
    assert.doesNotMatch(css, /1px solid var\(--(?:lc-hair|l-line|l-line-2|lc-line2)\)/, `${file} has a 1px rule`);
    assert.doesNotMatch(css, /inset 0 0 0 1px var\(--(?:lc-hair|l-line|l-line-2|lc-line2|l-line-strong)\)/, `${file} has a 1px ring`);
    assert.doesNotMatch(css, /l-unblur|backdrop-filter/, `${file} blurs`);
  }
});

test("A question and a plan in the chat are the chat's cards: the box's corner, the amber edge only while they wait, choices as ruled rows under a rule 8 in, a plan's steps with no line at all, and a foot row with the buttons at its right end", () => {
  const css = sheet("app.css");
  const card = '.lc-q > .lc-fcard';
  assert.equal(one(css, card, "border-radius"), "var(--lc-r-box)");
  assert.equal(one(css, card, "background"), "var(--lc-card)");
  assert.match(one(css, card, "box-shadow") ?? "", /^0 0 0 0\.5px color-mix\(in oklab, var\(--l-warn\) 45%/, "a waiting card lost its amber edge");
  // Nothing clips inside it, or its own ring and a choice's focus ring would be cut at the 20 corner.
  assert.equal(one(css, ".lc-q .lc-fcard", "overflow"), undefined, "the waiting card clips again");
  // A plan left waiting when the session stopped waits for nobody: a plain card, and the markup says which it is.
  assert.equal(one(css, ".lc-plan[data-expired] > .lc-fcard", "box-shadow"), "var(--lc-card-ring)");
  assert.match(fn(src("Timeline.tsx"), "Proposal"), /<section className="lc-plan lc-frame" aria-label=\{`\$\{who\}'s plan`\} data-expired=\{it\.state === "expired" \|\| undefined\}>/);
  // A plan's card has no line in it (the owner, 2026-12-27): none under its head and none between its steps, in the chat or docked on the box.
  for (const [file, on] of [["app.css", /\.lc-plan\b|\.lc-plan-top|\.lc-psteps/], ["surfaces.css", /\.lc-dplan/]] as const)
    for (const m of sheet(file).matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (on.test(m[1])) assert.doesNotMatch(m[2], /--lc-hair/, `${m[1].trim()} draws a line in a plan`);
  // A question's head keeps its rule: a line of its own 8 in from the sides, never a background tile at the head's foot (that one was dropped).
  assert.equal(one(css, ".lc-q-top::after", "inset"), "auto 8px 0");
  assert.equal(one(css, ".lc-q-top::after", "height"), "0.5px");
  assert.equal(one(css, ".lc-q-top", "min-height"), "38px");
  // A choice is a row 38 high whose plate stays 6 in from the card's edge; the rule between two starts at the words.
  assert.equal(one(css, ".lc-opt", "min-height"), "38px");
  assert.equal(one(css, ".lc-opt", "margin"), "0 -8px");
  assert.equal(one(css, ".lc-opt + .lc-opt", "background"), "linear-gradient(var(--lc-hair) 0 0) center top / calc(100% - 16px) 0.5px no-repeat");
  // The foot row: 8 from the card's right and bottom edges, the buttons at its right end even when they wrap.
  assert.equal(one(css, ".lc-ask-foot", "padding"), "0 8px 8px 14px");
  assert.equal(one(css, ".lc-ask-foot", "justify-content"), "flex-end");
});

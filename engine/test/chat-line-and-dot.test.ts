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
  // No rule of the card or its rows animates or transitions.
  const crew = sheet("crew.css");
  const card = [...crew.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /\.lc-(?:ccard|cards)\b/.test(m[1]) && !/:hover|lc-ccard-(?:rb|more|act|name)/.test(m[1]));
  assert.ok(card.length > 5, "the plan card's rules are gone");
  for (const m of card) assert.doesNotMatch(m[2], /animation|transition/, `${m[1].trim()} moves`);
  assert.doesNotMatch(sheet("halftone.css"), /animation|transition/, "the halftone moves");
});

test("The Plan card is one of the chat's cards: the card fill, a 0.5px edge at the box's 20 corner, a head of 38 and rows of 32 under a hairline that starts at the words", () => {
  const crew = sheet("crew.css");
  // The box's corner since "One card" (2026-12-14): what stands in the chat is as round as the message box.
  assert.equal(one(crew, ".lc-ccard", "border-radius"), "var(--lc-r-box)");
  assert.equal(one(crew, ".lc-ccard", "background"), "var(--lc-card)");
  assert.equal(one(crew, ".lc-ccard", "box-shadow"), "var(--lc-card-ring)");
  // Nothing in the card clips, or its own ring and a row's focus ring would be cut at the 20 corner.
  assert.equal(one(crew, ".lc-ccard", "overflow"), undefined, "the chat's card clips again");
  // The head row is 38 as the message box's are ("One card"); the rows stay 32.
  assert.equal(one(crew, ".lc-ccard-h", "height"), "38px");
  assert.equal(one(crew, ".lc-ccard-r", "min-height"), "32px");
  // The rule under the head is 8 in from the card's sides, a row's rule starts at its words (the body's 14, and 22 a level
  // in a team's tree): painted 0.5px lines, since a 0.5px border draws a whole pixel on a newer Chromium (CHAT-55).
  assert.equal(one(crew, ".lc-ccard-h + *", "background"), "linear-gradient(var(--lc-hair) 0 0) center top / calc(100% - 16px) 0.5px no-repeat");
  assert.equal(one(crew, ".lc-ccard-rows", "padding"), "8px 14px 12px");
  assert.equal(one(crew, ".lc-ccard-r + .lc-ccard-r", "background"), "linear-gradient(var(--lc-hair) 0 0) right top / calc(100% - var(--d) * 22px) 0.5px no-repeat");
  // Done in grey, the step in work in ink.
  assert.match(blocks(crew, '.lc-ccard-r[data-s="done"] .lc-ccard-t').join(""), /color: var\(--l-ink-3\)/);
  assert.match(blocks(crew, '.lc-ccard-r[data-s="working"] .lc-ccard-t').join(""), /color: var\(--l-ink\)/);
});

test("Your message is a bubble on the right in a grey of its own (#ebebed in the light look) with a 0.5px edge and its corner small where it points at you, at most 84% wide", () => {
  const css = sheet("app.css");
  assert.equal(one(css, ".lc-you p", "max-width"), "84%");
  assert.equal(one(css, ".lc-you p", "background"), "var(--lc-bubble)");
  assert.ok(blocks(css, ":root").some((b) => value(b, "--lc-bubble") === "color-mix(in oklab, var(--l-ink) 7.5%, var(--lc-paper))"), "the light bubble is not a grey a step under the sheet");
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

test("Changed files are one bordered card: a head with the count, the lines and Review, then a row a file with its letter, its folder in grey and five bars", () => {
  const foot = fn(src("Timeline.tsx"), "TurnFoot");
  assert.match(foot, /<b>\{plural\(cp\.files\.length, "file"\)\} changed<\/b>/);
  assert.match(foot, /data-size="sm" onClick=\{\(\) => onReview\(all \? "all" : cp\.id\)\}>\s*Review/, "the card has no Review button");
  assert.match(foot, /className="lc-ledger-badge" data-s=\{f\.status\}/);
  assert.match(foot, /<span className="lc-ledger-dir">/);
  assert.match(foot, /\[0, 1, 2, 3, 4\]\.map/, "the five bars are gone");
  const css = sheet("timeline.css");
  assert.equal(one(css, ".lc-ledger", "box-shadow"), "var(--lc-card-ring)");
  // One of the chat's cards since "One card" (2026-12-14): the box's 20 corner, a head of 38, and nothing clipping its ring;
  // a row's plate stands 6 in from the sides and its rule starts at the words, 14 in.
  assert.equal(one(css, ".lc-ledger", "border-radius"), "var(--lc-r-box)");
  assert.equal(one(css, ".lc-ledger", "overflow"), undefined, "the changed files clip their ring again");
  assert.equal(one(css, ".lc-ledger-h", "height"), "38px");
  assert.equal(one(css, ".lc-ledger-r", "margin"), "0 6px");
  assert.equal(one(css, ".lc-ledger-r + .lc-ledger-r", "background"), "linear-gradient(var(--lc-hair) 0 0) center top / calc(100% - 16px) 0.5px no-repeat");
  assert.equal(one(css, ".lc-ledger-sq > i", "width"), "5px");
  // Nothing else draws the old ruled lines over the card.
  assert.equal(blocks(sheet("app.css"), ".lc-ledger").length, 0, "app.css still rules the changed files above and below");
});

test("A hand-over and a switch to another tool are one centred grey line between two hairlines", () => {
  const crew = sheet("crew.css");
  const app = sheet("app.css");
  for (const [css, sel] of [[crew, ".lc-hand-h::before"], [app, ".lc-switched-h::before"]] as const) {
    assert.equal(one(css, sel, "height"), "0.5px", `${sel} isn't a hairline`);
    assert.equal(one(css, sel, "background"), "var(--lc-line2)");
  }
  assert.equal(one(crew, ".lc-hand-h", "font-size"), "12px");
  assert.equal(one(app, ".lc-switched-h", "font-size"), "12px");
});

test("The ask on the message box is drawn as the board's: the card's amber edge and no dots, the red button last at the foot row's right end and the box under it the way to say something else", () => {
  const ask = src("Ask.tsx");
  // A command's ask is CommandAsk since a plan docks there too (AskDock draws one or the other).
  const dock = fn(ask, "CommandAsk");
  assert.doesNotMatch(dock, /lc-ht/, "the ask carries dots again");
  // Since the 2026-12-04 polish the box's own words ("Or tell Demo what to do instead") are the one way to say something else.
  assert.doesNotMatch(dock, /Say something else/);
  // In the choosing row the red button (Run it with its arrow, or at high risk a plain press since the hold went) comes after
  // Not this, at the foot row's right end: the one main action on the box is red since board 3 (topic 5), and since "One
  // card" (2026-12-14) the main one is last. The ask has no corner or edge of its own: the box's card waits in amber round it.
  const acts = dock.slice(dock.lastIndexOf('<div className="lc-dask-acts">'));
  assert.ok(acts.indexOf("lc-dask-split") > acts.indexOf("Not this") && acts.indexOf('className="lc-btn l-focus" data-kind="accent" {...press(() => dock.run())}') > acts.indexOf("Not this"), "the red button isn't last");
  const css = sheet("surfaces.css");
  assert.equal(one(css, ".lc-dask", "border-radius"), undefined, "the ask draws a corner of its own inside the card");
  assert.equal(one(css, ".lc-dask", "box-shadow"), undefined, "the ask draws an edge of its own inside the card");
  assert.match(sheet("app.css"), /\.lc-tray:has\(> \.lc-tray-head > \.lc-dask\) \{\s*--lc-tray-ring: 0 0 0 0\.5px color-mix\(in oklab, var\(--l-warn\) 45%, var\(--lc-line2\)\);/, "the box's card doesn't take the amber edge while an ask waits");
  // The other answers are the app's plain buttons; the Security question card's Skip is the neutral pill without .lc-btn (lit sheets, 2026-12-12; it was outlined).
  assert.match(acts, /className="lc-btn l-focus" data-kind="plain" onClick=\{\(\) => \(dock\.setMode\("back"\)[^\n]*\n\s*Not this/, "Not this isn't a plain button");
  assert.equal(one(css, ".lc-dask-ghost", "box-shadow"), "var(--lc-pill-shadow)", "the question card's Skip isn't the neutral pill");
  // No other kind of ask in the chat carries dots either: questions, the plan's go-ahead and app asks.
  const tl = src("Timeline.tsx");
  assert.doesNotMatch(fn(tl, "QuestionCard"), /lc-ht/);
  assert.doesNotMatch(fn(tl, "Proposal"), /lc-ht/);
  assert.doesNotMatch(src("AppAsk.tsx"), /lc-ht/);
});

test("A command's ask says why it came to you and where it runs both while you choose and while you write what to do instead", () => {
  const dock = fn(src("Ask.tsx"), "CommandAsk");
  // The facts are drawn once and placed in both modes: the one-card build had dropped them from the send-back mode.
  const facts = dock.slice(dock.indexOf("const facts = "), dock.indexOf("return (", dock.indexOf("const facts = ")));
  assert.match(facts, /className="lc-dask-facts"[\s\S]*data-kind=\{high \? "bad" : "why"\}[\s\S]*<RunsIn path=\{where\.value\}/, "the facts no longer hold the reason (red when high) and the folder");
  const view = dock.slice(dock.indexOf("return ("));
  assert.doesNotMatch(view, /className="lc-dask-facts"/, "the facts are written out again in one mode instead of shared");
  const back = view.slice(0, view.indexOf("<div className=\"lc-dask-acts\">", view.indexOf("mode === \"back\" ? (")) + 1);
  assert.match(back, /\{mode === "back" && facts\}/, "the send-back mode doesn't say why it came to you or where it runs");
  const choose = view.slice(view.lastIndexOf('<div className="lc-dask-acts">'));
  assert.match(choose, /^<div className="lc-dask-acts">\s*\{facts\}/, "the choosing row doesn't open with the facts");
});

test("No ask card's head carries a state mark, and what the card holds starts at the box's 16px text edge, with the waiting said in words", () => {
  // The owner circled the amber mark before "Demo asks to run a command" and wrote "remove this": the edge says it waits.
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

test("A question and a plan in the chat are the chat's cards: the box's corner, the amber edge only while they wait, a head with a rule 8 in, choices and steps as ruled rows and a foot row with the buttons at its right end", () => {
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
  // The head's rule is a line of its own 8 in from the sides, never a background tile at the head's foot (that one was dropped).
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

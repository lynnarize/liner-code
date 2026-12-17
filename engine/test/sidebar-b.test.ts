/*
  Sidebar B (2026-12-17, the person's "create a new session to build it using sidebar B"): one top row (a wide New and round
  Library and Add-ons buttons), then Bots over Sessions in one scroller, every mark in one icon column and every name on one
  text column, and at a session row's end the mark of who works in it. Read from the sources, as the other sidebar tests do.
  Run with `node --test engine/test/sidebar-b.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isOwnProject } from "../../contracts/src/bots.ts";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const side = read("Sidebar.tsx");
const list = read("bots/BotList.tsx");
const logos = read("colour-logos.tsx");
const css = read("app.css").replace(/\/\*[\s\S]*?\*\//g, "");
const block = (sel: string) => {
  const at = css.indexOf(`\n${sel} {`);
  assert.ok(at >= 0, `no "${sel}" rule`);
  return css.slice(at, css.indexOf("}", at));
};

test("Bots sits over Sessions inside the one list that scrolls, so the foot stays put and both headings scroll with their rows", () => {
  const scroll = side.indexOf('className="lc-sb-scroll"');
  const inner = side.indexOf('<div className="lc-sb-inner lc-sl-list">', scroll);
  const bots = side.indexOf('<section className="lc-sb-botsec" aria-label="Bots">', inner);
  const sessions = side.indexOf('<div className="lc-sb-lrow" data-k="sessions">', bots);
  const rows = side.indexOf('{view === "folder" && groupBy === "folder" && (', sessions);
  assert.ok(scroll > 0 && inner > scroll && bots > inner && sessions > bots && rows > sessions, "Bots, then the Sessions heading, then the rows, aren't all inside the scroller in that order");
  // Only one scroller in Code's list, and the foot after it, outside.
  assert.equal(side.split('className="lc-sb-scroll"').length - 1, 1);
  assert.ok(side.indexOf('<div className="lc-sb-foot"') > rows);
});

test("Bots folds from its heading and keeps that, says how many ask while folded, and its + is New bot", () => {
  assert.match(side, /const \[botsFold, setBotsFold\] = useStored<"open" \| "folded">\("lc:sb-bots", "open", \["open", "folded"\]\);/);
  assert.match(side, /aria-expanded=\{botsFold === "open"\}[^\n]*onClick=\{\(\) => setBotsFold\(botsFold === "open" \? "folded" : "open"\)\}/);
  assert.match(side, /\{botsFold === "folded" && listedBots\.asks > 0 && <span className="lc-sb-vw-note">· \{listedBots\.asks\} \{listedBots\.asks === 1 \? "asks" : "ask"\}<\/span>\}/);
  assert.match(side, /aria-label="New bot" title="New bot" onClick=\{onNewBot\}/);
  assert.match(side, /\{botsFold === "open" && [^\n]*<BotList current=\{currentBot\} onBot=\{onBot\} onNewBot=\{onNewBot\} now=\{now\} all=\{botsAll === "all"\} onAll=\{[^}]*\} \/>\}/);
  // Folded, the chevron points right, and it turns at once under reduced motion.
  assert.match(block('.lc-sb-vfold[aria-expanded="false"] > svg'), /rotate: -90deg;/);
});

test("A bot's row is 44 high with its face, name and line on the shared columns, an amber Asks tag while it asks, the plate when open, and no data-row so ⌘1 to ⌘9 count sessions alone", () => {
  assert.match(list, /<BotFace face=\{bot\.face\} state=\{state\} size=\{26\} \/>/);
  assert.match(list, /\{line\.asks && <Tag tone="warn">Asks<\/Tag>\}/);
  assert.match(list, /aria-current=\{open \? "page" : undefined\}/);
  assert.match(list, /onClick=\{\(\) => onBot\(bot\.id\)\}/);
  assert.doesNotMatch(list, /\sdata-row=|"data-row"/, "a bot's row is counted by ⌘1 to ⌘9");
  // No menu of its own: its page pauses and deletes it.
  assert.doesNotMatch(list, /onContextMenu|ContextMenu|lc-sb-a/);
  assert.match(block(".lc-sb-bot"), /height: 44px;/);
  assert.match(block(".lc-sb-bot[aria-current]"), /background: var\(--lc-plate\);/);
  assert.match(block(".lc-sb-bot-n"), /font-size: var\(--lc-t-ui\);\s*font-weight: 500;/);
  assert.match(css, /\n\.lc-sb-bot-s \{\s*font-size: var\(--lc-t-meta\);\s*line-height: var\(--lc-lh-meta\);\s*color: var\(--l-ink-4\);/);
});

test("Deleted bots aren't listed, and with none left one quiet row offers to make the first", () => {
  assert.match(list, /const live = liveBots\(bots\);/);
  assert.match(list, /if \(!live\.length\)\s*return \(\s*<button type="button" className="lc-sb-bot lc-sb-stop l-focus" data-first onClick=\{onNewBot\}/);
  assert.match(list, /<span className="lc-sb-bot-n">Make your first bot<\/span>\s*<span className="lc-sb-bot-s">One job, and it remembers<\/span>/);
});

test("A bot's own chat is never a session in the list or in the count of what needs you, and a bot's home is never a folder", () => {
  assert.match(side, /const threads = useMemo\(\(\) => everyThread\.filter\(\(t\) => !t\.security && !t\.bot\), \[everyThread\]\);/);
  assert.match(side, /const openNow = threads\.filter\(\(t\) => openWork\(t, now\)\);/);
  assert.match(side, /const own = projects\.filter\(isOwnProject\);/);
  assert.equal(isOwnProject({ kind: "bot" }), false);
  assert.equal(isOwnProject({ kind: "design" }), false);
  assert.equal(isOwnProject({}), true);
});

test("A session row ends with who works in it: the face of the bot whose work it is, a deleted bot's too, else the tool's logo in its maker's colours", () => {
  assert.match(side, /const workBot = useEngine\(\(s\) => \(t\.work \? botById\(s\.bots, t\.work\.botId\) : undefined\)\);/);
  assert.match(read("bots/words.ts"), /export const botById = \(bots: readonly Bot\[\], id: string \| undefined\) => \(id \? bots\.find\(\(b\) => b\.id === id\) : undefined\);/, "botById leaves deleted bots out");
  // The tool that runs it (toolOn: Claude Code, Codex, or an endpoint's service), not the model's maker.
  assert.match(side, /const who = <Who bot=\{workBot\} mark=\{runs\.mark\}/);
  assert.match(block(".lc-sb-ln-end"), /position: absolute;[\s\S]*right: 8px;/);
});

test("The colour logos draw brands.ts's shapes in their makers' colours, with gradient ids made per use, and fall back to the one-colour mark", () => {
  assert.match(logos, /import \{ BRANDS, type Brand \} from "\.\/brands";/);
  for (const k of ["claude", "claudecode", "codex", "deepseek", "gemini", "kimi", "qwen"]) assert.match(logos, new RegExp(`\\n  ${k}: `), `${k} has no colours`);
  assert.match(logos, /const id = useId\(\);/);
  assert.match(logos, /url\("#\$\{gid\(i\)\}"\)/);
  assert.match(logos, /if \(kind === "demo" \|\| kind === "other" \|\| !COLOUR_LOGOS\[kind\]\) return <ModelMark kind=\{kind\} size=\{size\} \/>;/);
  // Their credit is where brands.ts's is.
  assert.match(readFileSync(new URL("../../THIRD_PARTY_NOTICES.md", import.meta.url), "utf8"), /lobe-icons[^\n]*colour-logos\.tsx/);
});

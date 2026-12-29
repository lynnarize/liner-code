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

test("Bots and Sessions are lists of their own, each with one scroller under its title", () => {
  // The rail gives each place its own full-height list (2026-12-22); they were one scroller, Bots over Sessions.
  const sessions = side.slice(side.indexOf("function SessionList("));
  const bots = side.slice(side.indexOf("function BotsPane("), side.indexOf("function SessionList("));
  for (const [name, part] of [["sessions", sessions], ["bots", bots]]) {
    assert.equal(part.split('className="lc-sb-scroll"').length - 1, 1, name);
    assert.ok(part.indexOf("<TabTitle ") > 0 && part.indexOf("</TabTitle>") < part.indexOf('className="lc-sb-scroll"'), `the title over the ${name} scrolls away`);
  }
  assert.ok(bots.indexOf("<BotList ") < bots.indexOf("<GroupList "));
  assert.doesNotMatch(sessions, /<BotList/);
});

// The Bots heading, its fold and its + went with the rail (2026-12-22): Bots is a list of its own under the New bot card, and Inbox's name says when one asks (rail.test.ts).

test("A bot's row is 54 high with a face of 36, its name and its line, in no amber while it asks, and the plate when open, and ⌘1 to ⌘9 know it by its data-bot", () => {
  // Step 2b's drawing: 54 and 36 (they were 46 and 34), and the line says in a word that it asks, in place of a tag, with a colour for trouble alone (the owner, 2026-12-27).
  assert.match(list, /<BotFace face=\{v\.face\} who=\{v\.id\} state=\{v\.state\} size=\{compact \? 24 : 36\} \/>/);
  assert.match(list, /data-tone=\{v\.tone\}/);
  assert.match(list, /aria-current=\{v\.open \? "page" : undefined\}/);
  assert.match(list, /ctl\.current\.open\(v\.id\)/);
  // ⌘1 to ⌘9 open the bots while their list is the open one (the rail, 2026-12-22); data-row stays a session's own, which "next that needs you" reads apart.
  assert.doesNotMatch(list, /\sdata-row=|"data-row"/, "a bot's row reads as a session's");
  assert.match(list, /data-bot=\{v\.id\}/);
  assert.match(list, /data-group=\{group\.id\}/);
  // The row's height and its face's slot are the Bots list's own and set in one place: app.css has the rest of the row's look.
  const own = read("bots/bot-list.css");
  assert.match(own, /\n\.lc-sb-bot \{[^}]*height: 54px;/);
  assert.match(own, /\n\.lc-sb-bot-f \{[^}]*width: 36px;\s*height: 36px;/);
  assert.doesNotMatch(read("bots/bots.css"), /\n\.lc-sb-bot(?:-f)? \{/, "a second size in bots.css");
  for (const sel of [".lc-sb-bot", ".lc-sb-bot-f"]) assert.doesNotMatch(block(sel), /(?:^|[\s;])(?:height|gap):|[\s;]width: (?!100%)/, `${sel} has a second size in app.css`);
  assert.match(block(".lc-sb-bot[aria-current]"), /background: var\(--lc-plate\);/);
  assert.match(block(".lc-sb-bot-n"), /font-size: var\(--lc-t-read\);\s*font-weight: 500;/);
  assert.match(css, /\n\.lc-sb-bot-s \{\s*font-size: var\(--lc-t-meta\);\s*line-height: var\(--lc-lh-meta\);\s*color: var\(--l-ink-4\);/);
});

test("With no bot the list shows your main one asleep, with what it waits for, and a press opens the page that wakes it", () => {
  // It took the place of "Make your first bot" with the first main bot (step 4). Which bots are listed at all is bots-list.test.ts's.
  assert.match(list, /const first = useFirstRun\(\);\s*(?:\/\/[^\n]*\s*)?if \(first && !liveBots\(bots\)\.length\)/);
  assert.match(list, /firstRunRow\(\{ bots, providers, keys, ready \}\)/);
  assert.match(list, /aria-label=\{`\$\{first\.name\}, asleep\. \$\{first\.line\}`\} onClick=\{onFirst\}/);
});

test("A bot's own chat is never a session in the list, and a bot's home is never a folder", () => {
  assert.match(side, /const threads = useMemo\(\(\) => everyThread\.filter\(\(t\) => !t\.security && !t\.bot && !t\.imported\), \[everyThread\]\);/);
  assert.match(side, /const own = projects\.filter\(isOwnProject\);/);
  assert.equal(isOwnProject({ kind: "bot" }), false);
  assert.equal(isOwnProject({ kind: "design" }), false);
  assert.equal(isOwnProject({}), true);
});

test("A session's last line starts with the face of the bot that is on it, else with how it stands, and ends with the logo of whose model works on it; a deleted bot is still named on its old work", () => {
  assert.match(side, /const worker = useEngine\(\(s\) => \(!far && t\.work && !t\.work\.helper \? botById\(s\.bots, t\.work\.botId\) : undefined\)\);/);
  assert.match(read("bots/words.ts"), /export const botById = \(bots: readonly Bot\[\], id: string \| undefined\) => \(id \? bots\.find\(\(b\) => b\.id === id\) : undefined\);/, "botById leaves deleted bots out");
  assert.match(side, /const sign = onIt \? \([\s\S]*?<BotFace face=\{worker\.face\} who=\{worker\.id\} state=\{busy \? "working" : "awake"\} size=\{16\} \/>[\s\S]*?<SideSign /);
  assert.match(side, /\{worker && [^\n]*worker\.name[^\n]*worker\.retired \? "Deleted bot" : undefined/);
  assert.match(side, /const model = useEngine\(\(s\) => threadModel\(t, s\.agents, s\.providers\)\);/);
  assert.match(side, /by=\{<MakerMark model=\{model\} \/>\}/);
  // In its maker's own colour, or the ink where it has none, and named for a screen reader.
  assert.match(block(".lc-sb-ln-by > .lc-mark"), /fill: var\(--lc-tint, currentColor\);/);
  assert.match(read("SideList.tsx"), /const name = makerName\(model\);[\s\S]{0,120}role=\{name \? "img" : undefined\} aria-label=\{name \|\| undefined\}/);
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

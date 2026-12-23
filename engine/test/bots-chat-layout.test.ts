/*
  The layout of a bot's chat (the owner, 2026-12-23): bubbles, lines and gaps set as a messenger sets them, the name, the talk and the
  box on one middle line, and the time said again after a quiet hour. Read from the source, as the page isn't run here.
  Run with `node --test engine/test/bots-chat-layout.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const css = read("bots/bot-page.css").replace(/\/\*[\s\S]*?\*\//g, "");
const rule = (sel: string) => {
  const m = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((x) => x[1].replace(/\s+/g, " ").trim() === sel);
  assert.ok(m.length, `no rule for ${sel}`);
  return m.map((x) => x[2]).join(" ").replace(/\s+/g, " ");
};

test("A bot's bubbles are 560 at most in a column of 750, with lines of 22 and corners that make a one-line bubble round", () => {
  assert.match(rule(".lc-onebot"), /--lc-line-chat: 22px; --lc-bk-wide: min\(560px, 80%\);/);
  assert.match(rule(".lc-onebot .lc-bc-yb, .lc-onebot .lc-bc-b1"), /max-width: var\(--lc-bk-wide\); padding: 8px 14px; border-radius: 19px;/);
  // 18 of padding at each side of the column (app.css .lc-scroll-in), 14 at each side of the box (.lc-compose).
  assert.match(rule(".lc-onebot .lc-scroll-in"), /max-width: 786px;/);
  assert.match(rule(".lc-onebot .lc-compose"), /max-width: 796px;/);
  assert.match(rule(".lc-bk"), /width: var\(--lc-bk-wide, 84%\);/, "a card is wider than a bubble");
});

test("The name, the talk and the message box of a bot's chat share one middle line, whatever a scrollbar takes", () => {
  assert.match(rule(".lc-app .lc-onebot .lc-thread > .lc-bc-top"), /padding-inline: 10px;/);
  assert.match(rule(".lc-onebot .lc-stage > .lc-scroll"), /scrollbar-gutter: stable both-edges;/);
});

test("What a bot writes is set close together, a list with blank lines between its rows as any other list", () => {
  assert.match(rule(".lc-onebot .lc-tl"), /gap: 4px;/);
  assert.match(rule(".lc-onebot .lc-turn + .lc-turn > .lc-blk:first-child"), /margin-top: 8px;/, "your next message sticks to the bot's last one");
  assert.match(rule(".lc-onebot .lc-bc-b1, .lc-onebot .lc-bc-b1 :is(ul, ol)"), /gap: 0;/);
  assert.match(rule(".lc-onebot .lc-bc-b1 :where(p, ul, ol)"), /margin: 0;/, "with :is it outweighs the gap between two paragraphs, and there is none");
  assert.match(rule(".lc-onebot .lc-bc-b1 > * + *"), /margin-top: 6px;/);
  assert.match(rule(".lc-onebot .lc-bc-b1 :is(li + li, li > * + :is(p, ul, ol))"), /margin-top: 4px;/);
});

test("A bot's chat says when over the first message of a day and again after a quiet hour, the bot's own words keeping the talk going", () => {
  const chat = read("bots/BotChat.tsx");
  assert.match(chat, /const QUIET_MS = 3_600_000;/);
  assert.match(chat, /if \(it\.kind === "text"\) at = it\.at;\s*continue;/, "an answer a minute ago doesn't count, so a time stands in the middle of a talk");
  assert.match(chat, /if \(day !== last \|\| it\.at - at >= QUIET_MS\) out\.set\(/);
  assert.match(chat, /<button type="button" className="lc-jump l-glass l-focus" data-closing=\{jumpLife\.closing \|\| undefined\} inert=\{jumpLife\.closing \|\| undefined\} aria-label="To the newest message" title="Newest" onClick=\{jump\}>\s*<I\.down size=\{16\} \/>/);
});

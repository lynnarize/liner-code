/*
  What you do with one message of a bot's chat, in the app (ui/src/app/bots/MessageActions.tsx): its words and sums
  (message-words.ts), where the buttons stand, and that the parts are wired so that only an id ever goes to the engine. What the
  engine does with it is bots-reply.test.ts. Run with `node --test engine/test/bots-message-actions.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Item } from "../../contracts/src/index.ts";
import { REACTIONS_FIRST, REACTIONS_MORE } from "../../contracts/src/index.ts";
import { BAR, firstWords, firstWordsOf, GRID, messageName, stepMessage, stepReaction, stopOf, TRAY_ROOM, trayOver, whoSaid, wordsToCopy, type Said } from "../../ui/src/app/bots/message-words.ts";

const ui = (p: string) => readFileSync(new URL(`../../ui/src/app/${p}`, import.meta.url), "utf8");
const said = (o: Partial<Item>) => ({ id: "x", turn: 1, at: 1, ...o }) as Said;
const question = said({ kind: "question", state: "asking", questions: [{ question: "Which size?", options: [{ label: "Small" }, { label: "Large" }] }, { question: "By when?", options: [{ label: "Friday" }] }] });

test("The line over the box names the bot, or yourself, and says the message's first words without the marks of its markdown", () => {
  assert.equal(whoSaid({ kind: "text" }, "Cove"), "Cove");
  assert.equal(whoSaid({ kind: "question" }, "Cove"), "Cove");
  assert.equal(whoSaid({ kind: "user" }, "Cove"), "yourself");
  assert.equal(firstWords("## Tides\n\n- **First** at `06:12`\n- see [the _table_](https://x.example/a)\n\n```js\nconst a = 1;\n```"), "Tides First at 06:12 see the table const a = 1;");
  assert.equal(firstWords("snake_case_name and 2 * 3 * 4 stay"), "snake_case_name and 2 * 3 * 4 stay");
  const long = firstWords("word ".repeat(100));
  assert.ok(long.length <= 160 && long.endsWith("word…"), long);
  assert.equal(firstWordsOf(question), "Which size? By when?");
  assert.equal(firstWordsOf(said({ kind: "user", text: "told to the bot", shown: { text: "What you wrote" } })), "What you wrote");
  assert.deepEqual([{ kind: "user" }, { kind: "text" }, { kind: "question" }].map((x) => messageName(x as Said, "Cove")), ["Your message", "Cove's message", "Cove's question"]);
});

test("Copy gives a message's own words, and a question with its answers under their letters", () => {
  assert.equal(wordsToCopy(said({ kind: "text", text: "**Bold** stays as written" })), "**Bold** stays as written");
  assert.equal(wordsToCopy(question), "Which size?\nA. Small\nB. Large\n\nBy when?\nA. Friday");
});

test("The buttons stand beside a message while they fit there, else over its corner", () => {
  assert.equal(TRAY_ROOM, 6 + 3 * 28 + 2 * 2 + 2);
  assert.equal(trayOver(TRAY_ROOM), false);
  assert.equal(trayOver(TRAY_ROOM - 1), true);
  const css = ui("bots/message-actions.css");
  assert.match(css, /\.lc-ma \{[^}]*position: absolute;[^}]*pointer-events: none;/, "they take no room, and the room round them stays the chat's");
  assert.match(css, /\.lc-ma-bar \{\s*position: sticky;\s*bottom: calc\(var\(--lc-dock-h, 132px\) \+ 10px\);/, "in sight over the box beside a long message");
  assert.match(css, /prefers-reduced-motion: reduce[\s\S]*\.lc-ma-bar,\s*\.lc-rx-p\[data-new\] \{\s*animation: none;/);
});

test("The arrows go through the reactions as they stand: along the bar and the grid, a column at a time between rows, and out to the menu's own rows", () => {
  assert.equal(REACTIONS_FIRST.length + 1, BAR);
  const more = REACTIONS_MORE.length;
  assert.equal(more % GRID, 0, "the grid's last row is full");
  assert.equal(stepReaction(0, "ArrowLeft", 0), BAR - 1);
  assert.equal(stepReaction(BAR - 1, "ArrowRight", 0), 0);
  assert.equal(stepReaction(BAR - 1, "ArrowRight", more), BAR);
  assert.equal(stepReaction(2, "ArrowDown", 0), null, "down from the bar is the menu's Reply");
  assert.equal(stepReaction(2, "ArrowDown", more), BAR + 2);
  assert.equal(stepReaction(BAR + 2, "ArrowUp", more), 2);
  assert.equal(stepReaction(BAR + GRID - 1, "ArrowUp", more), BAR - 1, "the eighth column has the + over it");
  assert.equal(stepReaction(BAR + 3, "ArrowDown", more), BAR + GRID + 3);
  assert.equal(stepReaction(BAR + more - 1, "ArrowDown", more), null);
  assert.equal(stepReaction(3, "ArrowUp", more), null);
  // A last row that isn't full is still reached from over its empty end.
  assert.equal(stepReaction(BAR + 7, "ArrowDown", GRID + 3), BAR + GRID + 2);
  assert.deepEqual([stepReaction(9, "Home", more), stepReaction(9, "End", more)], [0, BAR + more - 1]);
});

test("The keyboard comes to one message of a chat and goes on by the arrows, so the box is a Tab away however long the chat is", () => {
  const ids = ["a", "b", "c"];
  assert.equal(stopOf(ids, undefined), "c", "the newest");
  assert.equal(stopOf(ids, "a"), "a", "the one you were at last");
  assert.equal(stopOf(ids, "gone"), "c", "one that left the page");
  assert.equal(stopOf([], "a"), undefined);
  assert.deepEqual([stepMessage(ids, "b", "ArrowUp"), stepMessage(ids, "b", "ArrowDown"), stepMessage(ids, "a", "ArrowUp"), stepMessage(ids, "c", "ArrowDown"), stepMessage(ids, "b", "Enter"), stepMessage(ids, "gone", "ArrowUp")], ["a", "c", undefined, undefined, undefined, undefined]);
  const src = ui("bots/MessageActions.tsx");
  assert.match(src, /tabIndex=\{done \? \(stop \? 0 : -1\) : undefined\}/, "every message is a stop of its own");
  assert.match(src, /onFocus=\{\(e\) => \(acts\.stops\.visit\(it\.id\), /);
});

test("In a narrow window Tab out of the profile never goes to something under it: the profile makes way, and the chat beside it still takes the mouse", () => {
  const chat = ui("bots/BotChat.tsx");
  const section = chat.slice(chat.indexOf("<section ref={threadRef}"), chat.indexOf('<header className="lc-top lc-bc-top"'));
  assert.match(section, /onFocus=\{\(e\) => sheet && \(talk \|\| pageOpen\) && e\.target !== pill\.current && byTab\(e\.relatedTarget\) && \(openTalk\(null, false\), setPageOpen\(false\)\)\}/);
  assert.doesNotMatch(section, /inert/);
  // The chat's own menu gives the focus back to its button as it shuts, which is in the chat: the settings it opened stay.
  assert.match(chat, /const byTab = [^\n]*!from\.closest\('\[role="menu"\]/);
});

test("The app names a message by its id alone, puts the reply back when it didn't go, and lets go of it on Esc in an empty box before anything stops", () => {
  const chat = ui("bots/BotChat.tsx");
  assert.match(chat, /rpc\("thread\.send", \{ id: chat\.id, text: m\.text, files: m\.files, mode: m\.mode, \.\.\.\(reply \? \{ reply \} : \{\}\) \}\)/);
  assert.match(chat, /const reply = m\.reply \?\? replying\.it\?\.id \?\? answers;/);
  assert.match(chat, /catch \(e\) \{\s*putBack\(\);\s*fail\(e\);/);
  const box = ui("Composer.tsx");
  const lets = box.indexOf('e.key === "Escape" && !text && bot?.onLetGo');
  assert.ok(lets > 0 && lets < box.indexOf('e.key === "Escape" && busy)'), "it comes before Stop");
  assert.match(box, /\.\.\.\(q\.reply \? \{ reply: q\.reply\.id \} : \{\}\)/, "Send now keeps what a queued message answers");
  // The queue may take a message while it is edited, so what it answers is held from the start of the edit.
  assert.match(box, /setEditing\(\(e\) => \(\{ id: q\.id, draft: e \? e\.draft : text, \.\.\.\(q\.reply \? \{ reply: q\.reply\.id \} : \{\}\) \}\)\);/);
  assert.match(box, /\.\.\.\(edit\?\.reply \? \{ reply: edit\.reply \} : \{\}\) \};/);
});

test("A chat that can't be written in has no buttons and Copy alone in its menu, and a group's chat keeps Copy beside the words", () => {
  assert.match(ui("bots/BotChat.tsx"), /writes=\{!bot\.lives && !bot\.paused && !bot\.retired && !chat\.remote\}/);
  const src = ui("bots/MessageActions.tsx");
  assert.match(src, /usePresence\(acts\.writes && done && /);
  const menu = src.slice(src.indexOf("<ContextMenu"), src.indexOf("</ContextMenu>"));
  assert.match(menu, /\{writes && <Row title="Reply"/);
  assert.match(menu, /\{writes && it\.kind === "question" && it\.state === "asking" && \(\s*<>\s*<Sep \/>\s*<Row title="Skip"/);
  assert.match(menu, /\{open\.kind !== "more" && writes && <Reactions/);
  assert.match(menu, /\n\s*<Row title="Copy"/, "Copy asks for nothing");
  assert.match(src, /if \(!acts\)[\s\S]{0,260}<CopyIcon [^>]*className="lc-bc-copy" \/>/);
  assert.doesNotMatch(ui("bots/GroupChat.tsx"), /MessageActions/);
  assert.doesNotMatch(ui("Session.tsx"), /MessageActions/, "never in a session");
});

test("The buttons are a toolbar the keyboard reaches from the message, each with a name, and shutting a menu leaves them under the keyboard", () => {
  const src = ui("bots/MessageActions.tsx");
  assert.match(src, /role="toolbar"\s*aria-label="Message actions"/);
  for (const name of ["React", "Reply", "More"]) assert.match(src, new RegExp(`\\{button\\(\\d, "${name}"`));
  assert.match(src, /tabIndex=\{tab === i \? 0 : -1\}/, "one stop for Tab, the arrows for the rest");
  // Before the message's own links and answers, so Tab from the message comes to them first.
  assert.ok(src.indexOf("<Tray row={row}") < src.indexOf("{children}\n      <Pills"));
  assert.match(src, /if \(!mine && byKeys\(\) && row\.current\?\.contains\(document\.activeElement\)\) setKeyed\(true\);/);
});

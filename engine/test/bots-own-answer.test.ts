/*
  What the owner asked for after trying the bots (2026-12-23): a bot's question takes your own answer as its last row, and a bot's
  face notices the mouse. The rules that need no page run here; how they are drawn is read from the source.
  Run with `node --test engine/test/bots-own-answer.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");

test("A bot's question ends with a row for your own answer, with the next letter, sent by Enter or the card's button and never by the letter", () => {
  const cards = read("bots/BotCards.tsx");
  // It stands while the card asks, and folds away with the rows you didn't pick once it is answered (motion-bots.test.ts).
  assert.match(cards, /going && \(\s*<Answer stays=\{asking\}>\s*<OwnAnswer letter=\{letterOf\(q\.options\.length\)\} question=\{q\.question\} busy=\{busy\} text=\{pick\.own\} onWrite=\{onWrite\} onEnter=\{onEnter\} \/>/, "an answered card keeps the field, or its words go nowhere");
  const own = cards.slice(cards.indexOf("function OwnAnswer("), cards.indexOf("/* ---------- What its work asks"));
  assert.match(own, /data-letter=\{letter\}/);
  assert.match(own, /placeholder="Something else"/);
  assert.match(own, /disabled=\{busy\}/, "an answer can be sent twice");
  assert.match(cards, /onEnter=\{\(\) => hasPick\(picks\[i\]\) && next\(\)\}/, "an empty answer can be sent");
  assert.match(own, /if \(e\.nativeEvent\.isComposing \|\| e\.keyCode === 229\) return;/, "the Enter of an IME sends the answer");
  // Its letter puts the caret in it; the other letters answer.
  assert.match(cards, /if \(b instanceof HTMLInputElement\) \(b\.focus\(\), giveLetters\(card\)\);\s*else b\.click\(\);/);
  // A letter is for the page that shows, never for one behind it.
  assert.match(cards, /\(card\.querySelector\('\.lc-bk-page\[data-at="now"\]'\) \?\? card\)\.querySelector/);
});

test("One question has no foot until there are words of yours to submit; one that takes several answers has Done; Skip is on the card only among pages", () => {
  const cards = read("bots/BotCards.tsx");
  assert.match(cards, /const foot = many \|\| \(asking && \(several \|\| Boolean\(picks\[0\]\.own\.trim\(\)\) \|\| failed !== ""\)\);/);
  assert.match(cards, /<Unfold open=\{foot\}>/);
  assert.match(cards, /\{!many \? \(several \? "Done" : "Submit"\) : page < n - 1 \? "Next" : "Done"\}/);
  assert.match(cards, /\{many && asking && \(\s*<button[^\n]*data-foot="skip"/);
  // Back only once there is a page to go back to; to read a settled card both stay, off at the ends.
  assert.match(cards, /\{many && \(page > 0 \|\| !asking\) && \(\s*<button[^\n]*data-foot="back"[^\n]*disabled=\{sending \|\| page === 0\}/);
  assert.match(cards, /data-foot="next" data-kind="plain" disabled=\{page === n - 1\}/);
  assert.match(cards, /Question \{page \+ 1\} of \{n\}/, "a screen reader isn't told where it is");
  // The question of a new bot's first session keeps its Not now, at its foot.
  assert.match(cards, /<div className="lc-bk-foot">\s*<span className="lc-grow" \/>\s*<button[^\n]*>\s*Not now/);
  assert.doesNotMatch(cards, /lc-bk-skip/);
});

test("Nothing a bot shows is ringed in orange while it waits: not a card, a plan, a skill it offers, nor what docks on its box; a session's own asks keep theirs", () => {
  const sheet = (f: string) => read(f).replace(/\/\*[\s\S]*?\*\//g, "");
  for (const f of ["bots/bot-page.css", "bots/bots.css", "bots/safety.css", "bots/team.css", "bots/newbot.css", "bots/import.css", "bots/server-page.css", "bots/bot-list.css", "bots/settings/settings.css"])
    for (const m of sheet(f).matchAll(/([^{}]+)\{([^{}]*)\}/g)) assert.doesNotMatch(m[2], /(?:box-shadow|border(?:-[a-z]+)*|outline|--lc-tray-ring):[^;]*(?:--l-warn|--lc-amber)/, `${f}: ${m[1].trim()}`);
  // The parts it shares with a session take the plain ring in its chat alone.
  const bots = sheet("bots/bots.css");
  assert.match(bots, /\.lc-botchat \.lc-composer:not\(\[data-drag\]\) \.lc-tray:has\(> \.lc-tray-head > :is\(\.lc-dask:not\(\[data-high\]\), \.lc-vcatch\)\) \{\s*--lc-tray-ring: var\(--lc-card-ring\);/);
  assert.match(bots, /\.lc-botchat \.lc-tl :is\(\.lc-q, \.lc-plan\) > \.lc-fcard,\s*\.lc-botchat \.lc-appr-wrap \.lc-appr \.l-appr__card \{\s*box-shadow: var\(--lc-card-ring\);/);
  assert.match(bots, /\.lc-botchat \.lc-dock > \.lc-dask:not\(\[data-high\], \[data-ready\]\),\s*\.lc-botchat \.lc-tl [^{]*\{\s*box-shadow: var\(--lc-card-ring\);/, "the card over its box: a sign-in it waits for, an ask of its tool");
  assert.match(sheet("app.css"), /\n\.lc-tray:has\(> \.lc-tray-head > \.lc-dask\) \{\s*--lc-tray-ring: [^;]*--l-warn/, "a session's ask lost its edge");
  // What says that a card waits: its question in ink, grey once it is settled.
  assert.match(sheet("bots/bot-page.css"), /\.lc-bk-q:not\(\[data-now\]\) \.lc-bk-ask \{\s*color: var\(--l-ink-3\);/);
});

test("A bot's eyes turn to the mouse on its row and its face keeps still, only with faces moving, and a small sign does nothing", async () => {
  const { glance, GREETS_FROM } = await import("../../ui/src/app/bots/glance.ts");
  assert.deepEqual(glance(0, 0, 40), { x: 0, y: 0 });
  const right = glance(200, 0, 40);
  assert.ok(right.x > 4 && right.x < 6 && right.y === 0, `too little to see, or past the face: ${JSON.stringify(right)}`);
  assert.ok(glance(-200, 0, 40).x < 0);
  assert.ok(Math.abs(glance(0, 200, 40).y) < right.x, "up and down they have less room");
  assert.ok(glance(4, 0, 40).x < right.x / 4, "a pointer on the middle of the face turns the eyes all the way");
  assert.ok(glance(20, 0, 40).x > right.x / 2, "a pointer at the edge of the face hardly turns them");
  assert.equal(GREETS_FROM, 22, "the 20px sign at a session's end moves as you run down the list");
  const greet = read("bots/face-greet.ts");
  assert.match(greet, /if \(!host \|\| !facesMove\(\)\) return;/, "eyes turn with Faces move off or with reduced motion");
  assert.match(greet, /e\.pointerType === "mouse"/);
  // Only a pick in New bot hops the face: nothing the pointer does by moving starts an animation.
  const pointer = greet.slice(greet.indexOf("const look = "));
  assert.doesNotMatch(pointer, /hop\(|\.animate\(|requestAnimationFrame|setInterval/);
  // The eyes move by `translate`, since a blink is a transform, and glide there and back.
  assert.match(pointer, /eyes\.style\.translate = /);
  assert.match(read("bots/bots.css"), /\.lc-face > img\[data-k="eyes"\] \{\s*transition: translate \d+ms var\(--l-ease-out\);/);
  assert.match(read("bots/Face.tsx"), /import "\.\/face-greet";/);
});

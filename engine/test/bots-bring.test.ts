/* Bring your bots with you (ui/src/app/bots/BringBots.tsx): when it opens by itself, and how the bots fly. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { across, doors, FACE, faceAt, flightS, flown, FLY_MAX, flying, landed, lineAt, partAt, RISE_S, seats, STAGE, TRAIL, trailAt } from "../../ui/src/app/bots/bring-motion.ts";
import { bringsItself, broughtItself, hasBots, NONE_FOUND } from "../../ui/src/app/bots/bring-rules.ts";

const ui = (p: string) => readFileSync(new URL(`../../ui/src/app/${p}`, import.meta.url), "utf8");
const kept = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
const waysOf = (n: number) => seats(n).slice(0, flown(n)).map((to, i) => ({ from: doors(3)[i % 3], to }));

test("the welcome that imports bots opens by itself once, and only for bots another app has", () => {
  assert.equal(hasBots(NONE_FOUND), false);
  assert.equal(hasBots({ ...NONE_FOUND, claude: 9 }), false, "Claude Code's agents alone bring nothing up");
  for (const f of [{ openbot: true }, { openclaw: true }, { hermes: 1 }]) assert.equal(hasBots({ ...NONE_FOUND, ...f }), true);
  const s = kept();
  assert.equal(bringsItself(s), true);
  broughtItself(s);
  assert.equal(bringsItself(s), false);
});

test("it is offered over the page that wakes a first bot, never over the setup, Settings or another import", () => {
  const app = ui("App.tsx");
  assert.match(app, /const offers = view\.kind === "firstbot" && noBots && showBots && !settings && !importing && !bringing && !setupIs\.up;/);
  assert.match(app, /if \(!offers \|\| !bringsItself\(localStorage\)\) return;/);
  // It counts as seen only when it does open: with nothing found it can still come another day.
  assert.match(app, /hasBots\(f\) && \(broughtItself\(localStorage\), setBringing\(true\)\)/);
});

test("Settings and the Import bots pop-up open it again", () => {
  assert.match(ui("settings/Bots.tsx"), /title="Bring your bots"[^\n]*onAct=\{openBringBots\}/);
  assert.match(ui("settings/places.ts"), /at: "setup", label: "Set up"/);
  assert.match(ui("bots/ImportBots.tsx"), /onWelcome=\{\(\) => \(onClose\(\), openBringBots\(\)\)\}/);
});

test("the welcome is a pop-up on the app's sheet, one size at every step, and shut as the others are", () => {
  const src = ui("bots/BringBots.tsx");
  const css = ui("bots/bring.css");
  assert.match(src, /className="lc-sheet lc-bring"/);
  assert.match(src, /e\.target === box\.current && pressedOutside\.current && leave\(\)/);
  assert.match(css, new RegExp(`width: min\\(${STAGE.w}px, calc\\(100vw - 32px\\)\\)`));
  assert.match(css, new RegExp(`height: min\\(${STAGE.h}px, calc\\(100dvh - 32px\\)\\)`));
  assert.doesNotMatch(css, /100vw;|inset: 0;\s*box-sizing: border-box;\s*width: 100vw/, "it fills the window again");
});

test("in a low window the drawing gets smaller and stays in the middle of the pop-up", () => {
  const stage = /\.lc-bring-stage \{([^}]*)\}/.exec(ui("bots/bring.css"))![1];
  assert.match(stage, /zoom: var\(--bring-z\)/);
  assert.match(stage, new RegExp(`left: calc\\(50% - ${STAGE.w / 2}px\\)`), "a share of the pop-up is not zoomed, so dividing it by the zoom moves the drawing to the right");
});

test("every step has its buttons in one row at the bottom, where the pop-up's other steps have theirs", () => {
  const src = ui("bots/BringBots.tsx");
  const css = ui("bots/bring.css");
  assert.equal(src.split('className="lc-bring-foot"').length - 1, 4, "find, choose, on the way and arrived");
  assert.match(css, /\.lc-bring-frame > \.lc-bring-foot \{\s*position: absolute;\s*right: 16px;\s*bottom: 14px;\s*left: 16px;/);
  assert.match(css, /\.lc-bring-page \{[^}]*padding: 22px 16px 14px;/, "the two kinds of step end at the same place");
  const hello = src.slice(src.indexOf('className="lc-bring-hello"'), src.indexOf('className="lc-bring-foot"'));
  assert.doesNotMatch(hello, /<button/, "a button floats under the words again");
});

test("the bots are made before the first one flies, from the same review and model as the pop-up's", () => {
  const src = ui("bots/BringBots.tsx");
  assert.ok(src.indexOf('await rpc("bots.importMake"') < src.indexOf('k: still() ? "here" : "move"'));
  assert.match(src, /<ReviewBots r=\{step\.r\}/);
  assert.match(src, /<ThinkWith \{\.\.\.thinks\}/);
  assert.match(src, /<MadeBots made=/);
});

test("every bot starts at its app, lands in its own place and ends in one line inside the pop-up", () => {
  for (const n of [1, 2, 5, 6, 11, 12, 13, 40]) {
    const ways = waysOf(n);
    const end = flightS(n);
    ways.forEach((w, i) => {
      assert.equal(faceAt(w, i, n, 0).op, 0);
      const p = faceAt(w, i, n, end);
      assert.ok(Math.abs(p.x - w.to.x) < 0.01 && Math.abs(p.y - w.to.y) < 0.01 && p.op === 1, `${n}: ${i} lands`);
      const l = lineAt(w, i, n, RISE_S);
      const half = (l.s * FACE) / 2;
      assert.ok(l.x - half > 0 && l.x + half < STAGE.w, `${n}: ${i} stands in the pop-up`);
      for (let t = 0; t <= end; t += 0.05) for (let k = 0; k < TRAIL; k++) for (const x of [faceAt(w, i, n, t), trailAt(w, i, n, t, k), partAt(w, i, n, t, k)]) if (x) assert.ok(Object.values(x).every(Number.isFinite) && x.op >= 0 && x.op <= 1);
    });
    const spots = seats(n);
    for (const s of spots) assert.ok(s.x - s.size / 2 > 0 && s.x + s.size / 2 < STAGE.w && s.y + s.size / 2 < STAGE.h, `${n}: every place is in the pop-up`);
    spots.forEach((a, i) => spots.slice(i + 1).forEach((b) => assert.ok(Math.abs(a.x - b.x) >= a.size || Math.abs(a.y - b.y) >= a.size, `${n}: no two places overlap`)));
    assert.equal(landed(n, 0), 0);
    assert.equal(landed(n, end), flown(n));
    assert.equal(across(n, end), 1);
  }
});

test("a long list of bots flies as short as twelve, and says how many more came", () => {
  assert.equal(flown(FLY_MAX), FLY_MAX);
  assert.equal(flown(40), FLY_MAX - 1);
  assert.equal(seats(40).length, FLY_MAX);
  assert.ok(flightS(40) < 6.5);
  assert.match(ui("bots/BringBots.tsx"), /`\+\$\{n - shown\.length\}`/);
});

test("the words name the bot that is in the air, not the one that leaves next", () => {
  const n = 5;
  for (let t = 0; t < flightS(n); t += 0.02) {
    const i = flying(n, t);
    if (i > 0) assert.ok(landed(n, t) >= i, `${t.toFixed(2)}: the one before it is there`);
  }
  assert.equal(flying(n, flightS(n)), n - 1);
});

// The clock in the message box's Stop (lit sheets, 2026-12-12): ui/src/app/stop-clock.ts, and how ui.tsx and Composer.tsx use it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Item } from "../../contracts/src/index.ts";
import { clockSaid, clockWords, runFor, turnStartOf } from "../../ui/src/app/stop-clock.ts";

const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const turn = (at: number, status: "running" | "done", part?: "fix"): Item => ({ kind: "turn", id: `t${at}`, turn: at, at, agent: "a", model: "m", status, ...(part ? { part } : {}) }) as unknown as Item;
const user = (at: number): Item => ({ kind: "user", id: `u${at}`, turn: at, at, text: "hi" }) as unknown as Item;

test("Stop's clock reads m:ss under an hour and h:mm:ss from an hour, and says the time plainly for a screen reader", () => {
  assert.equal(clockWords(0), "0:00");
  assert.equal(clockWords(8), "0:08");
  assert.equal(clockWords(62), "1:02");
  assert.equal(clockWords(725), "12:05");
  assert.equal(clockWords(3599), "59:59");
  assert.equal(clockWords(3600), "1:00:00");
  assert.equal(clockWords(3723), "1:02:03");
  assert.equal(clockWords(-4), "0:00");
  assert.equal(clockSaid(1), "1 second");
  assert.equal(clockSaid(8), "8 seconds");
  assert.equal(clockSaid(60), "1 minute");
  assert.equal(clockSaid(62), "1 minute 2 seconds");
  assert.equal(clockSaid(3723), "1 hour 2 minutes");
  assert.equal(clockSaid(7200), "2 hours");
  assert.equal(runFor(1_000, 9_999), 8);
  assert.equal(runFor(9_000, 1_000), 0);
});

test("The clock counts from the running turn's own mark, a part carrying on its turn, and there is no start when nothing runs", () => {
  assert.equal(turnStartOf([]), undefined);
  assert.equal(turnStartOf([user(1), turn(2, "done")]), undefined, "a finished turn has no running clock");
  assert.equal(turnStartOf([turn(2, "done"), user(5), turn(6, "running")]), 6);
  // The lead fixing what the Reviewer found is part of your turn, so the clock keeps the turn's start.
  assert.equal(turnStartOf([user(5), turn(6, "done"), turn(9, "running", "fix")]), 6);
});

test("Stop is a pill with the red square and the clock only where a start is known, always named Stop, its time a description that changes at most once a minute, with no live region", () => {
  const ui = src("ui.tsx");
  const send = ui.slice(ui.indexOf("export function SendButton("), ui.indexOf("export function HoverNote("));
  assert.match(send, /stop\?: \{ onStop: \(\) => void; title\?: string; from\?: number \}/);
  assert.match(send, /aria-label=\{stopping \? "Stop" : label\}/);
  assert.match(send, /aria-description=\{said\}/);
  assert.match(send, /ran < 60 \? "Running for under a minute" : `Running for \$\{clockSaid\(ran - \(ran % 60\)\)\}`/, "the description changes more often than once a minute");
  assert.doesNotMatch(send, /aria-live/);
  assert.match(send, /data-clock=\{/);
  // One timer, only while the clock shows.
  assert.equal((send.match(/setInterval\(/g) ?? []).length, 1);
  assert.match(src("Composer.tsx"), /from: turnFrom/);
  const css = src("app.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(css, /\.lc-send\[data-stop\]\[data-clock\] \{[^}]*border-radius: var\(--lc-r-pill\);[^}]*background: var\(--lc-pill\);[^}]*box-shadow: var\(--lc-pill-shadow\);/);
  assert.match(css, /\.lc-send-t \{[^}]*font-variant-numeric: tabular-nums;/);
});

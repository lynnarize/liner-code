/*
  What Enter does while an agent works (ui/src/app/enter-mode.ts): one choice, heard at once by everything that shows it. Settings lies
  over a session that stays open, so a box that read the choice once, as it opened, went on queueing after you picked Steers now.
  Run with `node --test engine/test/enter-mode.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, test } from "node:test";

let kept = new Map<string, string>();
let shut = false;
const store = {
  getItem: (k: string) => {
    if (shut) throw new Error("no storage");
    return kept.get(k) ?? null;
  },
  setItem: (k: string, v: string) => {
    if (shut) throw new Error("no storage");
    kept.set(k, v);
  },
};
const page = new EventTarget();
Object.assign(globalThis, { localStorage: store, window: page });
const { enterMode, onEnterMode, setEnterMode } = await import(new URL("../../ui/src/app/enter-mode.ts", import.meta.url).href);
const app = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");

beforeEach(() => {
  shut = false;
  kept = new Map();
  setEnterMode("queue");
});

test("Steers now, picked in Settings, reaches the message box that is open, and is kept", () => {
  const read: string[] = [];
  const stop = onEnterMode(() => read.push(enterMode()));
  setEnterMode("steer");
  assert.deepEqual(read, ["steer"]);
  assert.equal(kept.get("lc:enter"), "steer");
  stop();
  setEnterMode("queue");
  assert.deepEqual(read, ["steer"], "a box that has gone still hears it");
});

test("A choice made in another window reaches this one", () => {
  const read: string[] = [];
  const stop = onEnterMode(() => read.push(enterMode()));
  kept.set("lc:enter", "steer");
  page.dispatchEvent(Object.assign(new Event("storage"), { key: "lc:enter" }));
  // Something else kept there says nothing about Enter.
  page.dispatchEvent(Object.assign(new Event("storage"), { key: "lc:drafts:v1" }));
  assert.deepEqual(read, ["steer"]);
  stop();
});

test("Where nothing can be kept the choice lasts as long as the window, and a word that is not one of the two is Queue", () => {
  shut = true;
  setEnterMode("steer");
  assert.equal(enterMode(), "steer");
  shut = false;
  setEnterMode("queue");
  kept.set("lc:enter", "steer-now");
  assert.equal(enterMode(), "queue");
});

test("The message box, Settings and its Restore defaults all go by the one choice, and only Settings changes it", () => {
  const box = app("Composer.tsx");
  assert.match(box, /const mode = useEnterMode\(\);/);
  // The choice beside the box went (the owner, 2027-01-02): it is made after Enter, on the message's own row.
  assert.doesNotMatch(box, /setEnterMode|lc-seg-b[^"]*" aria-pressed/, "the box still shows Queue and Steer before you send");
  const general = app("settings/General.tsx");
  assert.match(general, /const enter = useEnterMode\(\);/);
  assert.match(general, /value=\{enter\} options=[^\n]*onPick=\{setEnterMode\}/);
  assert.match(app("Settings.tsx"), /part\(\{ now: enterMode, set: setEnterMode, first: \(\) => "queue" as const \}\)/);
  for (const f of ["Composer.tsx", "Settings.tsx", "settings/General.tsx"]) assert.doesNotMatch(app(f), /"lc:enter"/, `${f} reads or writes the choice past the store`);
});

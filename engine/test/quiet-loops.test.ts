import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { quietLoops } from "../../ui/src/app/quiet-loops.ts";

const ui = join(import.meta.dirname, "../../ui/src");

test("A looping animation wakes nothing: the page never listens for its loops, and hears every other event as before", () => {
  const target = new EventTarget();
  quietLoops(target as never);
  const heard: string[] = [];
  const on = (e: Event) => heard.push(e.type);
  for (const type of ["animationiteration", "animationstart", "animationend", "click"]) target.addEventListener(type, on, { once: true });
  for (const type of ["animationiteration", "animationstart", "animationend", "click", "click"]) target.dispatchEvent(new Event(type));
  assert.deepEqual(heard, ["animationstart", "animationend", "click"], "with what it was asked for with, once among them");
});

test("The page stops listening for loops before React makes its root, which would listen for them", () => {
  const main = readFileSync(join(ui, "main.tsx"), "utf8");
  assert.equal(/^import .*$/m.exec(main)?.[0], 'import "./app/quiet-loops.ts";');
});

test("Nothing in the app waits for an animation's loop, since it is never told of one", () => {
  const files = readdirSync(ui, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && !f.endsWith("quiet-loops.ts"));
  assert.ok(files.length > 300);
  assert.deepEqual(files.filter((f) => /animationiteration/i.test(readFileSync(join(ui, f), "utf8"))), []);
});

/*
  ⌃⇧, and ⌃⇧. step the session's effort down and up from the message box: one level of the model's own at a time, never round
  past an end, and the keys are told apart by their place on a French or a Dvorak keyboard.
  Run with `node --test engine/test/effort-keys.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { stepEffort } from "../../ui/src/app/picker.ts";

const APP = new URL("../../ui/src/app/", import.meta.url).href;
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "@contracts") return { url: new URL("../../contracts/src/index.ts", import.meta.url).href, shortCircuit: true };
    // The app's own imports leave off the extension, as Vite allows.
    if (ctx.parentURL?.startsWith(APP) && spec.startsWith(".") && !/\.\w+$/.test(spec)) return { url: new URL(`${spec}.ts`, ctx.parentURL).href, shortCircuit: true };
    return next(spec, ctx);
  },
});
// Loaded by a path tsc doesn't follow: the keymap is the app's, typed against the DOM, which the engine's typecheck hasn't got.
type Keymap = { COMMANDS: { id: string; keys: string[]; when?: string }[]; matches: (e: unknown, spec: string) => boolean; parse: (spec: string) => unknown };
const keymap = (await import(`${APP}keymap.ts`)) as Keymap;

const CLAUDE = [{ id: "low" }, { id: "medium" }, { id: "high" }, { id: "xhigh" }, { id: "max" }, { id: "ultracode", extra: true }];

test("The effort steps one of the model's own levels down or up from the one it runs at", () => {
  assert.equal(stepEffort(CLAUDE, "high", "medium", true), "xhigh");
  assert.equal(stepEffort(CLAUDE, "high", "medium", false), "medium");
  assert.equal(stepEffort(CLAUDE, "", "medium", true), "high", "the tool's own default steps from the level it names");
  assert.equal(stepEffort([{ id: "low" }, { id: "high" }, { id: "max" }], "medium", undefined, true), "high", "a level the model lacks steps from the one it runs at, the lower of two as near");
});

test("The effort doesn't go round at either end, and a model with no levels has none to step to", () => {
  assert.equal(stepEffort(CLAUDE, "max", "medium", true), undefined);
  assert.equal(stepEffort(CLAUDE, "low", "medium", false), undefined);
  assert.equal(stepEffort(CLAUDE, "ultracode", "medium", true), "max", "Ultracode runs at extra high, so up is Max, never the extra itself");
  assert.equal(stepEffort([], "high", undefined, true), undefined);
  assert.equal(stepEffort(CLAUDE.slice(0, 3), "", undefined, false), undefined, "with no level known, down has nowhere to go");
  assert.equal(stepEffort(CLAUDE.slice(0, 3), "", undefined, true), "low");
});

const press = (code: string, key: string, mods: Record<string, boolean> = {}) => ({ code, key, metaKey: false, ctrlKey: true, altKey: false, shiftKey: true, ...mods });

test("The two effort keys are in the key list, in the message box, on keys no other command holds", () => {
  const down = keymap.COMMANDS.find((c) => c.id === "effort.down");
  const up = keymap.COMMANDS.find((c) => c.id === "effort.up");
  assert.deepEqual([down?.keys, up?.keys], [["ctrl+shift+,"], ["ctrl+shift+."]]);
  assert.equal(down?.when, "composer");
  const taken = keymap.COMMANDS.filter((c) => c.id !== "effort.down" && c.id !== "effort.up").flatMap((c) => c.keys.map((k) => JSON.stringify(keymap.parse(k))));
  for (const k of ["ctrl+shift+,", "ctrl+shift+."]) assert.ok(!taken.includes(JSON.stringify(keymap.parse(k))), `${k} is another command's too`);
});

test("⌃⇧, and ⌃⇧. are told apart by their place, though with ⇧ they type < and >, and on French and Dvorak keyboards", () => {
  assert.equal(keymap.matches(press("Comma", "<"), "ctrl+shift+,"), true);
  assert.equal(keymap.matches(press("Period", ">"), "ctrl+shift+."), true);
  assert.equal(keymap.matches(press("Comma", "<"), "ctrl+shift+."), false);
  // French AZERTY: ⇧ on the comma's key types a full stop.
  assert.equal(keymap.matches(press("Comma", "."), "ctrl+shift+,"), true);
  assert.equal(keymap.matches(press("Comma", "."), "ctrl+shift+."), false, "the French comma key stepped the effort up");
  // Dvorak: comma and full stop sit on the W and E keys.
  assert.equal(keymap.matches(press("KeyW", "<"), "ctrl+shift+,"), true);
  assert.equal(keymap.matches(press("KeyE", ">"), "ctrl+shift+."), true);
  assert.equal(keymap.matches(press("Comma", "<", { shiftKey: false }), "ctrl+shift+,"), false, "without ⇧ it isn't the chord");
  assert.equal(keymap.matches({ code: "Comma", key: ",", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false }, "mod+,"), true, "Settings' ⌘, still opens");
});

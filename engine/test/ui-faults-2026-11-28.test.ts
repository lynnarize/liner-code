/*
  Faults found in the app on 2026-11-28, in the review before 0.3.3. Where the deciding part could be run on its own it
  is run here with small stand-ins for the browser; the rest is read from the source as written (precedent:
  ui-faults-2026-11-27.test.ts). Run with `node --test engine/test/ui-faults-2026-11-28.test.ts`.
*/
import assert from "node:assert/strict";
import { test } from "node:test";

test("Enable Fusion switched on and off again in the picker puts the lead's effort back as it was", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../../ui/src/app/Composer.tsx", import.meta.url), "utf8");
  const on = /const fusionOn = \(\) => \{[\s\S]*?\n  \};/.exec(src)?.[0];
  const off = /const fusionOff = [\s\S]*?\n  \};|const fusionOff = .*;/.exec(src)?.[0];
  assert.ok(on && off, "the Fusion switch's handlers are not where they were");
  // On sets the pair's effort (Medium unless Settings says otherwise); off has to hand back the level from before.
  assert.match(on, /pairEffortFor\(/);
  assert.match(on, /beforeFusion\.current = /, "switching Fusion on forgets the effort the model ran at");
  assert.match(off, /effort: (was|beforeFusion\.current)/, "switching Fusion off leaves the model at the pair's effort, High turned to Medium");
});

/* The second round (2026-11-28): presses that act outward or can't be undone ask for a second press first, and three
   fields that did more than was asked. The wiring is read from the source; the two-press rule itself is confirm.ts's,
   which reviewed-faults.test.ts runs. */
const uiSrc = async (file: string) => (await import("node:fs")).readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const between = (src: string, from: string, to: string) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `marker not found: ${from}`);
  const b = src.indexOf(to, a + from.length);
  assert.ok(b > a, `end marker not found after "${from}": ${to}`);
  return src.slice(a, b);
};

test("The session details card's Push and Open a pull request go out only on a second press", async () => {
  const card = between(await uiSrc("Env.tsx"), "export function DetailsCard(", "\n}\n");
  const commit = between(card, "const commit = () => {", "\n  };");
  assert.match(card, /useConfirm\(\)/, "the details card has no two-press confirm");
  assert.match(commit, /outward\.press\(/, "one stray click on the card's Commit row pushes the branch or sends the agent a turn");
});

test("Restore defaults in Settings asks for a second press, since what it puts back can't be undone", async () => {
  const restore = between(await uiSrc("Settings.tsx"), "{reset && (", "Restore defaults");
  assert.match(restore, /<SureButton/, "one press of Restore defaults wipes your look and your saved dots");
  assert.doesNotMatch(restore, /onClick=\{\(\) => \(reset\(\)/);
});

test("Removing a Bitbucket or Linear key, or your wallpaper picture, asks for a second press", async () => {
  const sc = await uiSrc("settings/SourceControl.tsx");
  assert.doesNotMatch(sc, /onClick=\{\(\) => void forget\(/, "a key goes from the keychain on one press");
  // The shared two-press button since board 5 (system.tsx TwoPress, the owner's choice 2).
  assert.equal(sc.match(/<TwoPress[^>]*onConfirm=\{\(\) => void forget\(/g)?.length, 2);
  const dots = await uiSrc("Dots.tsx");
  assert.doesNotMatch(dots, /onClick=\{remove\}/, "your picture is deleted on one press");
  assert.match(dots, /<SureButton[^>]*onConfirm=\{remove\}/);
});

test("Enter in Setup's clone field starts no second clone while one is running", async () => {
  const clone = between(await uiSrc("Setup.tsx"), "const doClone = async () => {", "\n  };");
  assert.match(clone, /cloningNow\.current\) return;/, "a second Enter starts a second clone of the same repository");
  assert.match(clone, /cloningNow\.current = false/);
});

test("A key Setup's engine turns away is not left in the Keychain", async () => {
  const save = between(await uiSrc("Setup.tsx"), "const save = async () => {", "\n  };");
  const engine = save.indexOf('rpc("keys.set"');
  const keychain = save.indexOf("bridge.keychainSet(");
  assert.ok(engine >= 0 && keychain >= 0, "the key's save is not where it was");
  assert.ok(engine < keychain, "the key is in the Keychain before the engine has taken it, and stays there when it is turned away");
});

test("Escape on an app's new name in Liner MCP cancels it, even when the field's blur comes after", async () => {
  const mcp = await uiSrc("settings/LinerMcp.tsx");
  const rename = between(mcp, "const rename = () => {", "\n  };");
  assert.match(rename, /if \(dropped\.current\)/, "a blur after Escape saves the name you meant to drop");
  assert.match(mcp, /e\.key === "Escape" \? \(\(dropped\.current = true\), setNaming\(null\)\)/);
});

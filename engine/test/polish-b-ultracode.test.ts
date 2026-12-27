/*
  Effort's Ultracode as an on/off switch with the track (the owner's ask, 2026-12-05: "ultracode just on/off inside of
  slider. remove the other"): the track holds only the model's own levels, Ultracode is a switch in the same block, and
  Ultrathink is offered nowhere in the picker. The picker's logic is run as it is (picker.ts); the part's source and
  stylesheet are read as written. Run with `node --test engine/test/polish-b-ultracode.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { effortParts, effortShown, effortTrack, pressStop, releaseStop, stopKey, switchExtra, ultracodeOf } from "../../ui/src/app/picker.ts";

const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
// A function's source, from its head to the first line that closes it at the left edge.
const fn = (code: string, head: string) => {
  const at = code.indexOf(head);
  assert.ok(at >= 0, `${head} is gone`);
  return code.slice(at, code.indexOf("\n}\n", at));
};

// Claude Code's list for a model with extra high, as claude.ts builds it: its levels, then Ultracode and Ultrathink.
const opus = [{ id: "low", label: "Low" }, { id: "medium", label: "Medium" }, { id: "high", label: "High" }, { id: "xhigh", label: "Extra high" }, { id: "max", label: "Max" }, { id: "ultracode", label: "Ultracode", extra: true }, { id: "ultrathink", label: "Ultrathink", extra: true }];
// An older model Claude Code lists with Ultrathink and no Ultracode.
const older = [{ id: "low", label: "Low" }, { id: "medium", label: "Medium" }, { id: "high", label: "High" }, { id: "ultrathink", label: "Ultrathink", extra: true }];

test("The Effort track holds only the model's own levels, Low to Max as its tool lists them, never an extra", () => {
  assert.deepEqual(effortTrack(opus).map((e) => e.id), ["low", "medium", "high", "xhigh", "max"], "Opus's track has the extras as stops");
  assert.deepEqual(effortTrack(older).map((e) => e.id), ["low", "medium", "high"]);
  // A drag past Max lands nowhere: there is no stop beyond it.
  const track = effortTrack(opus);
  assert.equal(releaseStop(track, effortShown(opus, "high", undefined), 2, 5, true), undefined, "a stop past Max can be reached");
});

test("Ultracode is offered as a switch only where the model's list has it, and Ultrathink is never offered", () => {
  assert.equal(ultracodeOf(opus)?.id, "ultracode");
  assert.equal(ultracodeOf(older), undefined, "a model without Ultracode is offered its switch");
  assert.equal(ultracodeOf([{ id: "low", label: "Low" }, { id: "high", label: "High" }]), undefined);
  for (const list of [opus, older]) {
    const { levels, extras } = effortParts(list);
    assert.ok(![...levels, ...extras, ...effortTrack(list)].some((e) => e.id === "ultrathink"), "Ultrathink is still listed in the picker");
  }
});

test("Ultracode switched on is the effort \"ultracode\", shown on Extra high with its own words, and switched off goes back to the level picked before, else the tool's own default", () => {
  // High picked, then Ultracode on: the effort is the extra, and the knob stands on Extra high, the level it runs at.
  const was = effortShown(opus, "high", undefined);
  assert.equal(was.chosen, true);
  const on = switchExtra("ultracode", true, was.level);
  assert.equal(on, "ultracode");
  assert.deepEqual(effortShown(opus, on, undefined), { at: 3, level: "xhigh", extra: "ultracode", chosen: false }, "the knob doesn't show Extra high under Ultracode");
  // Off: back to High; with nothing picked before, back to the tool's own default.
  assert.equal(switchExtra("ultracode", false, was.level), "high", "Ultracode switched off lost the level picked before");
  assert.equal(switchExtra("ultracode", false, undefined), "", "Ultracode switched off with nothing picked before didn't go back to the tool's own default");
  // A model that doesn't list Ultracode never shows it on.
  assert.equal(effortShown(older, "ultracode", undefined).extra, undefined);
});

test("Moving the slider while Ultracode is on picks a level, which turns Ultracode off", () => {
  const track = effortTrack(opus);
  const shown = effortShown(opus, "ultracode", undefined);
  // A press on the stop the knob stands on picks that level rather than taking it back to the tool's default.
  assert.equal(pressStop(track, shown, 3), "xhigh", "Extra high pressed under Ultracode left Ultracode on");
  assert.equal(pressStop(track, shown, 1), "medium");
  assert.equal(releaseStop(track, shown, 3, 4, true), "max", "a drag under Ultracode left it on");
  assert.equal(releaseStop(track, shown, 0, 3, true), "xhigh", "a drag back onto Extra high under Ultracode left it on");
  // The keys move off its stop to a level.
  assert.equal(stopKey("ArrowLeft", shown.at, track.length), 2);
});

test("A place still holding Ultrathink shows the tool's own default with Ultracode off, and any pick replaces it", () => {
  const track = effortTrack(opus);
  // Claude Code names no default: an empty track, nothing chosen, no extra on.
  assert.deepEqual(effortShown(opus, "ultrathink", undefined), { at: -1, level: undefined, extra: undefined, chosen: false }, "Ultrathink shows as something other than the tool's own default");
  // A tool that names its default shows it, unchosen, so a press there picks it.
  const named = effortShown(opus, "ultrathink", "high");
  assert.deepEqual(named, { at: 2, level: "high", extra: undefined, chosen: false });
  assert.equal(pressStop(track, named, 2), "high", "the default pressed under a held Ultrathink took nothing back instead of picking it");
  assert.equal(pressStop(track, named, 0), "low");
  assert.equal(switchExtra("ultracode", true, named.chosen ? named.level : undefined), "ultracode", "Ultracode switched on didn't replace Ultrathink");
  assert.equal(effortShown(older, "ultrathink", undefined).extra, undefined, "the older model's Ultrathink shows on");
});

test("The Effort part draws Ultracode as the card's one kind of switch under the track, and says nothing of Ultrathink", () => {
  const models = src("Models.tsx");
  const part = fn(models, "export function EffortPart(");
  assert.match(part, /const track = effortTrack\(list\);/, "it isn't the track of the model's own levels");
  assert.match(part, /const ultra = ultracodeOf\(list\);/, "it doesn't ask whether the model offers Ultracode");
  assert.match(part, /\{ultra && !pair && <SwitchRow data-kind="ultracode" /, "it doesn't draw the Ultracode switch, or draws it in a pair, where it is off");
  assert.match(part, /onFlip=\{\(on\) => onPick\(switchExtra\(ultra\.id, on, before\.current\.level\)\)\}/);
  // While it is on, the Effort row's tooltip says what Ultracode does.
  assert.match(part, /levelSay\(level, shown\.extra \? ultra : undefined\)/);
  assert.match(models, /ultracode: "Extra high, and it may run workflows"/);
  // Its comments may name it; its code and words don't.
  const code = models.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  assert.doesNotMatch(code, /ultrathink|Thinks its hardest/i, "the picker still offers or describes Ultrathink");
});

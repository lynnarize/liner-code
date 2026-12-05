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
const sheet = (file: string) => src(file).replace(/\/\*[\s\S]*?\*\//g, "");
// Every block whose selector list holds exactly this selector, in file order: its declarations as text.
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(/,(?![^()]*\))/).map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim();
const one = (css: string, selector: string, property: string) => {
  const found = blocks(css, selector).map((b) => value(b, property)).filter((v) => v !== undefined);
  return found[found.length - 1];
};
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

test("The Effort part and the foot's Effort line draw Ultracode as the picker's switch with the track, and say nothing of Ultrathink", () => {
  const models = src("Models.tsx");
  for (const part of ["export function EffortPart(", "export function EffortLine("]) {
    const body = fn(models, part);
    assert.match(body, /const track = effortTrack\(list\);/, `${part} isn't the track of the model's own levels`);
    assert.match(body, /const ultra = ultracodeOf\(list\);/, `${part} doesn't ask whether the model offers Ultracode`);
    assert.match(body, /\{ultra && <UltracodeSwitch extra=\{ultra\} on=\{shown\.extra === ultra\.id\} before=\{before\.current\.level\}/, `${part} doesn't draw the Ultracode switch`);
    // While it is on, the one line under the track says what Ultracode does.
    assert.match(body, /levelSay\(level, shown\.extra \? ultra : undefined\)/, `${part}'s line doesn't say what Ultracode does`);
  }
  const sw = fn(models, "function UltracodeSwitch(");
  assert.match(sw, /role="switch" aria-checked=\{on\}/, "the switch doesn't say whether it is on");
  assert.match(sw, /data-rove/, "Up and Down in the card skip the switch");
  assert.match(sw, /<span className="lc-pk-sw" data-on=\{on \|\| undefined\} aria-hidden \/>/, "it isn't the picker's own switch");
  assert.match(sw, /onClick=\{\(\) => onPick\(switchExtra\(extra\.id, !on, before\)\)\}/);
  assert.match(models, /ultracode: "Extra high, and it may run workflows"/);
  // Its comments may name it; its code and words don't.
  const code = models.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  assert.doesNotMatch(code, /ultrathink|Thinks its hardest/i, "the picker still offers or describes Ultrathink");
  const css = sheet("models.css");
  assert.equal(one(css, ".lc-pk-ux", "height"), "24px", "the switch row isn't one compact row");
  assert.equal(one(css, ".lc-pk-ux[data-line]", "padding-left"), "58px", "the foot's switch row doesn't start under the line of what the level does");
  assert.equal(one(css, ".lc-pk-ux[data-keyed]", "padding-left"), "76px", "Fusion's switch row doesn't start under its keyed line");
  assert.equal(one(css, ".lc-pk-sw", "width"), "26px");
  assert.equal(one(css, ".lc-pk-sw", "height"), "16px");
});

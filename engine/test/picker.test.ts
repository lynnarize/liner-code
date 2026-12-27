/*
  The model picker's rules that hold without a page (ui/src/app/picker.ts): it is one card of one size, what stands under its list
  follows the pick and never the pointer, a click leaves it open where Enter closes it, a tool's list is grouped by maker
  with the starred first, one model several sources offer is one row, and effort reads only what the tool reported. Run
  with `node --test engine/test/picker.test.ts`.
*/
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { clickHow, effortIn, knobAt, pickedStop, leaveCallerList, listShown, effortParts, effortShown, fastLine, fastSaid, fastTip, fillOf, footOf, keptLevel, LEVEL_SAID, levelName, mergeOffers, noLevels, olderInList, PICKER, pickCloses, pickSends, pressPicks, pressStop, releaseStop, settingLevel, sideFor, sliderNow, sourceChip, sourceWriter, startLevel, stopAt, stopKey, stopOf, switchExtra, toggleStars, toolList, sectionsOf } from "../../ui/src/app/picker.ts";
import { bestWith, howEnd } from "../../ui/src/app/fusion-words.ts";
import { waysOf } from "../../contracts/src/index.ts";
import { lineupOf } from "../../contracts/src/lineup.ts";
import { PICK_W, POP_W } from "../../ui/src/app/menu-place.ts";

test("The picker is one card of one size, 320 wide where a menu is 236, and 400 high, with a 32px rail", () => {
  // Board ModelCards (2026-12-25), and the owner's word: the card's size is not dynamic. With Fusion on it may be taller, so its rows never scroll (2026-12-27, fusion-card.test.ts).
  assert.deepEqual(PICKER, { width: 320, height: 400, rail: 32 });
  assert.equal(PICKER.width, PICK_W, "the card and the panel that holds it are placed at different widths");
  assert.ok(PICK_W > POP_W, "the model card is as tight as a menu again");
});

test("The list starts again at its top whenever what it shows changes, and keeps its place while Find is typed on", () => {
  const at = { tool: "opencode", view: "", finding: false, source: null as string | null };
  const base = listShown(at);
  // OpenCode's long list scrolled down, then the Demo pressed on the rail: the list showed blank until scrolled up.
  assert.notEqual(listShown({ ...at, tool: "demo" }), base, "another tool or extra keeps the old scroll");
  assert.notEqual(listShown({ ...at, view: "agents" }), base, "a place opened keeps the old scroll");
  assert.notEqual(listShown({ ...at, view: "older" }), base, "the older versions keep the old scroll");
  assert.notEqual(listShown({ ...at, finding: true }), base, "Find's results keep the list's scroll");
  assert.notEqual(listShown({ ...at, source: "OpenCode Go" }), base, "the source chip's choice keeps the old scroll");
  assert.notEqual(listShown({ ...at, inList: "Find a sidekick" }), base, "a list opened in place keeps the old scroll");
  assert.equal(listShown({ ...at, inList: undefined }), base, "nothing changed and the list jumped to its top");
  assert.notEqual(listShown({ ...at, pair: true }), base, "Fusion switched on at the foot of a long list shows nothing: the scroll of the list it took the place of stays");
  // Two parts that could run together are told apart.
  assert.notEqual(listShown({ ...at, tool: "a/b", view: "" }), listShown({ ...at, tool: "a", view: "b" }));
});

test("A click on a model keeps the one-card picker open, while Enter or a second click on the pick closes it", () => {
  assert.equal(pickCloses(clickHow(1, false)), false, "a click closed the card before its foot could be reached");
  assert.equal(pickCloses(clickHow(0, false)), true, "Enter on a row left the card open");
  assert.equal(pickCloses({ ...clickHow(1, false), again: true }), true, "a click on the row already picked left the card open");
  assert.equal(pickCloses.length, 1, "pickCloses still takes a form it is never called with");
});

test("A double click closes the card even before its first pick has come back, and sends the pick only once", () => {
  // In a session the pick is a round trip: the second press can land while the row isn't ticked yet (again is false).
  const second = clickHow(2, false);
  assert.equal(pickCloses({ ...second, again: false }), true, "a quick double click left the card open");
  assert.equal(pickSends(second), false, "a double click sent the pick twice");
  assert.equal(pickSends(clickHow(1, false)), true);
  assert.equal(pickSends(clickHow(0, false)), true, "Enter sent nothing");
  assert.equal(clickHow(3, true).twice, true);
  assert.equal(clickHow(0, true).key, true);
});

test("What stands under the list is the model the session runs, then the one picked, and nothing with neither", () => {
  // Nothing about the pointer goes in: there is no way for a row pointed at to take its place.
  assert.equal(footOf.length, 2);
  assert.equal(footOf("opencode:opencode-go/kimi-k3", undefined), "opencode:opencode-go/kimi-k3");
  // A session run by one of your agents picks no model in the list, yet its model runs and holds the effort.
  assert.equal(footOf(undefined, "claude:opus"), "claude:opus", "a session run by your own agent had no Effort");
  // A usage limit moved the session to another model than its pick: the one that runs shows, not the pick.
  assert.equal(footOf("claude:opus", "claude:sonnet"), "claude:sonnet", "the pick's effort showed while another model runs");
  assert.equal(footOf(undefined, undefined), null, "something showed with nothing picked");
});

test("Older versions stand at the card's foot for a short list, and as the last row inside a list with sources or more than eight models", () => {
  assert.equal(olderInList(false, 4), false, "Claude Code's went into its list");
  assert.equal(olderInList(false, 8), false);
  assert.equal(olderInList(false, 9), true, "a long list lost a row's room to it");
  assert.equal(olderInList(true, 3), true, "a tool with sources lost a row's room to it");
});

test("The sidekick Fusion gives a session is never the model the session itself runs, also while another is picked for one message", () => {
  // On Haiku, with Opus picked for one message: the tool's own pair is Opus and Haiku.
  assert.equal(sideFor("claude:haiku", "claude:haiku", ["claude:haiku", "codex:luna"]), "codex:luna");
  assert.equal(sideFor("claude:opus", "claude:haiku", ["codex:luna"]), "claude:haiku");
  assert.equal(sideFor("claude:haiku", undefined, ["claude:haiku"]), undefined, "a pair of one model");
  const composer = readFileSync(new URL("../../ui/src/app/Composer.tsx", import.meta.url), "utf8");
  assert.match(composer, /const leads = once\?\.runs \?\? runs;/);
  assert.match(composer, /return sideFor\(leads, /, "the sidekick is chosen against the model picked for one message");
  assert.match(composer, /runs: ownModel, flip: flipOnce/);
});

test("The sources' chip counts what the whole list holds, and names the one source it is narrowed to", () => {
  assert.equal(sourceChip(null, 33), "All 33");
  assert.equal(sourceChip("Zen", 15), "Zen");
});

test("Fusion's How it works says nothing at its end while it is automatic, and that the ways are yours once one was changed", () => {
  // The sidekick's class is no word on the row any more (2026-12-27): a sentence at the foot of the list says what such a model does best with.
  const auto = waysOf("claude:claude-opus-5-5", "claude:claude-sonnet-5-5", {});
  assert.equal(howEnd(auto), undefined);
  assert.equal(howEnd({ ...auto, own: ["brief", "review"] }), "Yours");
  assert.match(bestWith(auto.cls, "Sonnet"), /^A medium model like Sonnet /);
});

test("The line under Fast says what it does to the bill with this sign-in, and where it is billed extra that is said in full before it is first on", () => {
  assert.equal(fastLine({ cost: "plan", description: "2x speed, increased usage" }), "Uses plan faster");
  assert.equal(fastLine({ cost: "extra", description: "1.5x speed" }), "Billed extra", "the tool's words hid that it is billed");
  assert.equal(fastLine({ cost: "none", description: "1.5x speed" }), "1.5x speed", "a tier that says it uses no more was said to");
  assert.match(fastTip({ cost: "plan", description: "2x speed, increased usage" }, "Codex"), /limit sooner.*credits/);
  assert.match(fastTip({ cost: "extra" }, "Claude Code"), /costs more/);
  // Claude Code's own terms: never in the plan, paid from the first message, the conversation billed again once, its agents too.
  const claude = fastSaid(true).join(" ");
  for (const word of [/costs more/, /usage credits from the first message, even with plan usage left/, /API key/, /billed once more/, /Agents it sends off/]) assert.match(claude, word);
  const other = fastSaid(false).join(" ");
  assert.match(other, /costs more/);
  assert.doesNotMatch(other, /Claude|credits/, "another tool is said to bill as Claude does");
});

test("With Fusion on the sidekick's row does not pick under the mouse, and a key on it goes on so the place can say why", () => {
  assert.equal(pressPicks(true, false), false, "a click on the sidekick's row picked it");
  assert.equal(pressPicks(true, true), true, "Enter on the sidekick's row was dropped without a word");
  assert.equal(pressPicks(false, false), true);
});

test("A press on the rail while one of Fusion's line choices is open leaves the list whole, not one step back to the lines", () => {
  const did: string[] = [];
  const line = { onBack: () => did.push("back to the lines"), onClose: () => did.push("closed") };
  leaveCallerList(line);
  assert.deepEqual(did, ["closed"], "the rail's tool or place stayed hidden under How Fusion works here");
  // A list with no way to leave it whole goes back its one step, which leaves it.
  const one: string[] = [];
  leaveCallerList({ onBack: () => one.push("back") });
  assert.deepEqual(one, ["back"]);
  leaveCallerList(undefined);
});

type M = { name: string; maker: string; desc?: string; legacy?: boolean };
const lineup = (ms: M[]) => lineupOf(ms, (m) => m.name, (m) => m.maker, (m) => Boolean(m.legacy));
const shape = (ss: { kind: string; label: string; items: M[] }[]) => ss.map((s) => [s.kind, s.label, s.items.map((m) => m.name)]);

test("A tool whose models come from several makers groups them by maker, in the order the tool first names each, the starred first", () => {
  const ms: M[] = [
    { name: "GLM 5.3", maker: "GLM" },
    { name: "Kimi K3", maker: "Kimi" },
    { name: "GLM 5.3 Flash", maker: "GLM" },
    { name: "DeepSeek V4", maker: "DeepSeek" },
    { name: "Kimi K2", maker: "Kimi" },
  ];
  const { sections, older, makers } = sectionsOf(lineup(ms), { starred: (m) => m.name === "DeepSeek V4" });
  assert.equal(makers, 2, "a maker all of whose models are starred still counts as a maker of the list");
  assert.deepEqual(shape(sections), [
    ["starred", "Starred", ["DeepSeek V4"]],
    ["maker", "GLM", ["GLM 5.3", "GLM 5.3 Flash"]],
    ["maker", "Kimi", ["Kimi K3"]],
  ]);
  assert.deepEqual(older.map((m) => m.name), ["Kimi K2"], "an older version isn't kept behind its own row");
});

test("A tool of one maker lists its models as one part in the tool's order, with no line over a model saying what it is for", () => {
  const ms: M[] = [
    { name: "Opus 5.5", maker: "Claude", desc: "Best for everyday, complex tasks · $4/$20 per Mtok" },
    { name: "Sonnet 5.5", maker: "Claude", desc: "Efficient for routine tasks" },
    { name: "Sonnet 5.5 Long", maker: "Claude", desc: "Efficient for routine tasks" },
    { name: "Haiku 5.5", maker: "Claude" },
    { name: "Opus 5", maker: "Claude", desc: "An older version", legacy: true },
  ];
  const { sections, older } = sectionsOf(lineup(ms), { starred: () => false });
  // Claude Code's and Codex's lists carried "Best for everyday, complex tasks" over Opus and a line like it over each model.
  assert.deepEqual(shape(sections), [["maker", "Claude", ["Opus 5.5", "Sonnet 5.5", "Sonnet 5.5 Long", "Haiku 5.5"]]]);
  assert.deepEqual(older.map((m) => m.name), ["Opus 5"]);
});

test("A starred older version shows with the starred and is not counted again behind Older versions", () => {
  const ms: M[] = [{ name: "Opus 5.5", maker: "Claude" }, { name: "Opus 5", maker: "Claude" }];
  const { sections, older } = sectionsOf(lineup(ms), { starred: (m) => m.name === "Opus 5" });
  assert.deepEqual(shape(sections)[0], ["starred", "Starred", ["Opus 5"]]);
  assert.deepEqual(older, []);
});

type O = { ref: string; name: string; src: string };
const oc: O[] = [
  { ref: "opencode:opencode/glm-5.3", name: "GLM-5.3", src: "OpenCode Zen" },
  { ref: "opencode:opencode/big-pickle", name: "Big Pickle", src: "OpenCode Zen" },
  { ref: "opencode:opencode-go/glm-5.3", name: "GLM-5.3", src: "OpenCode Go" },
  { ref: "opencode:opencode-go/kimi-k3", name: "Kimi K3", src: "OpenCode Go" },
];
const merge = (items: O[], kept: Record<string, string> = {}, last?: string) => mergeOffers(items, { keyOf: (o) => `opencode/${o.name}`, refOf: (o) => o.ref, sourceOf: (o) => o.src, remembered: (k) => kept[k], lastSource: () => last });

test("One model a tool offers from two sources is one row, in the order it is first named, the tool's first source running it before any choice", () => {
  const rows = merge(oc);
  assert.deepEqual(rows.map((r) => [r.key, r.pick.ref, r.offers.length]), [
    ["opencode/GLM-5.3", "opencode:opencode/glm-5.3", 2],
    ["opencode/Big Pickle", "opencode:opencode/big-pickle", 1],
    ["opencode/Kimi K3", "opencode:opencode-go/kimi-k3", 1],
  ]);
});

test("The source chosen for a model runs it; with none chosen for it, the source chosen last for any model does", () => {
  assert.equal(merge(oc, {}, "OpenCode Go")[0].pick.ref, "opencode:opencode-go/glm-5.3", "the source chosen last doesn't run a model both offer");
  assert.equal(merge(oc, { "opencode/GLM-5.3": "opencode:opencode/glm-5.3" }, "OpenCode Go")[0].pick.ref, "opencode:opencode/glm-5.3", "the model's own choice doesn't come before the last one");
  // A choice kept for an id the tool no longer lists falls back as if none were kept.
  assert.equal(merge(oc, { "opencode/GLM-5.3": "opencode:gone" })[0].pick.ref, "opencode:opencode/glm-5.3");
});

test("Narrowed to one source, each row is that source's alone", () => {
  const rows = merge(oc.filter((o) => o.src === "OpenCode Go"), { "opencode/GLM-5.3": "opencode:opencode/glm-5.3" });
  assert.deepEqual(rows.map((r) => [r.pick.ref, r.offers.length]), [["opencode:opencode-go/glm-5.3", 1], ["opencode:opencode-go/kimi-k3", 1]]);
});

test("A model's effort levels are its own in its tool's order, Claude Code's extras apart after them, and a level it doesn't take shows as the nearest it does", () => {
  const glm = [{ id: "low", label: "low" }, { id: "high", label: "high" }, { id: "max", label: "max" }];
  // GLM-5.3 takes no Medium: a saved Medium runs as the nearest, never offered itself.
  assert.equal(effortIn(glm, "medium", undefined), "low");
  assert.equal(effortIn(glm, "max", undefined), "max");
  // A tool that names no default, and nothing saved it takes or is near: no tick, the tool's own default runs.
  assert.equal(effortIn(glm, undefined, undefined), undefined);
  assert.equal(effortIn(glm, "ultra-special", undefined), undefined);
  assert.equal(effortIn([], "medium", "medium"), undefined, "a model of no levels shows one");
  const claude = [{ id: "low", label: "Low" }, { id: "ultrathink", label: "Ultrathink", extra: true }, { id: "high", label: "High" }, { id: "ultracode", label: "Ultracode" }];
  const { levels, extras } = effortParts(claude);
  assert.deepEqual(levels.map((e) => e.id), ["low", "high"]);
  // Ultrathink is never offered (the owner's ask, 2026-12-05): of the extras, only Ultracode is listed.
  assert.deepEqual(extras.map((e) => e.id), ["ultracode"]);
  assert.equal(levelName("minimal"), "Minimal");
});

const glm53 = [{ id: "low", label: "low" }, { id: "high", label: "high" }, { id: "max", label: "max" }];

test("A new session on a model whose tool lists low, high and max asks for its tool's default, else for no level, never for Medium", () => {
  assert.equal(startLevel(glm53, undefined), "", "a fresh session on GLM-5.3 was given a level its tool never listed");
  assert.equal(startLevel(glm53, "high"), "high");
  // A default the tool names but doesn't list for the model is no level of it either.
  assert.equal(startLevel(glm53, "medium"), "");
  assert.equal(startLevel([], "medium"), "", "a model of no levels was given one");
});

test("A level asked for is kept when the model lists it; a preset's word it doesn't list is dropped, and the person's own runs as the nearest it lists", () => {
  assert.equal(keptLevel(glm53, "high", undefined, false), "high", "a preset level the model lists was dropped");
  assert.equal(keptLevel(glm53, "medium", undefined, false), "", "a preset's Medium was saved for a model that has none");
  assert.equal(keptLevel(glm53, "medium", "max", false), "max", "a dropped preset level doesn't fall to the model's default");
  assert.equal(keptLevel(glm53, "medium", undefined, true), "low", "the person's own old choice doesn't run as the nearest level");
  assert.equal(keptLevel([], "high", undefined, true), "", "a level was kept for a model of none");
  assert.equal(keptLevel(glm53, undefined, undefined, false), "");
});

test("The session's own model runs from the source it runs from in Find as in the list, whatever source is kept for the model", () => {
  // The session runs Go's GLM-5.3 while Zen is kept for GLM-5.3: the merged row picks Go's, so picking it never moves the session.
  const rows = mergeOffers(oc, { keyOf: (o) => `opencode/${o.name}`, refOf: (o) => o.ref, sourceOf: (o) => o.src, remembered: () => "opencode:opencode/glm-5.3", current: "opencode:opencode-go/glm-5.3" });
  assert.equal(rows[0].pick.ref, "opencode:opencode-go/glm-5.3", "a row ticked as the session's would move it to another source");
  // A model the session doesn't run keeps the source kept for it.
  assert.equal(mergeOffers(oc, { keyOf: (o) => `opencode/${o.name}`, refOf: (o) => o.ref, sourceOf: (o) => o.src, remembered: () => "opencode:opencode/glm-5.3", current: "opencode:opencode-go/kimi-k3" })[0].pick.ref, "opencode:opencode/glm-5.3");
});

type L = O & { legacy?: boolean };
const ocAll: L[] = [...oc, { ref: "opencode:opencode/glm-4.6", name: "GLM-4.6", src: "OpenCode Zen", legacy: true }, { ref: "opencode:opencode-go/kimi-k2", name: "Kimi K2", src: "OpenCode Go", legacy: true }];
const listOf = (source: string | null, favs: string[] = []) => toolList(ocAll, { source, sourceOf: (o) => o.src, merge: (items) => mergeOffers(items, { keyOf: (o) => `opencode/${o.name}`, refOf: (o) => o.ref, sourceOf: (o) => o.src }), nameOf: (o) => o.name, makerOf: (o) => (o.name.startsWith("Kimi") ? "Kimi" : o.name.startsWith("GLM") ? "GLM" : "OpenCode"), legacy: (o) => Boolean(o.legacy), starred: (o) => favs.includes(o.ref) });

test("Narrowed to one source, the older versions behind their row and the tool's count are that source's alone", () => {
  const go = listOf("OpenCode Go");
  assert.deepEqual(go.older.map((r) => r.pick.ref), ["opencode:opencode-go/kimi-k2"], "Zen's older models are offered while the switch is on Go");
  assert.equal(go.count, 3, "the count counts what the switch leaves out");
  const all = listOf(null);
  assert.deepEqual(all.older.map((r) => r.pick.ref).sort(), ["opencode:opencode-go/kimi-k2", "opencode:opencode/glm-4.6"]);
  assert.equal(all.count, 5, "a model two sources offer is counted twice");
});

test("A row offered by two sources is starred when either id is, whatever the switch, and its star acts on both ids together", () => {
  const goOnly = listOf("OpenCode Go", ["opencode:opencode/glm-5.3"]);
  assert.equal(goOnly.sections[0].kind, "starred", "a model starred from Zen isn't under Starred while the switch is on Go");
  assert.deepEqual(goOnly.sections[0].items.map((r) => r.pick.ref), ["opencode:opencode-go/glm-5.3"]);
  const both = ["opencode:opencode/glm-5.3", "opencode:opencode-go/glm-5.3"];
  assert.deepEqual(toggleStars([], both), both, "starring a row stars one of its ids");
  assert.deepEqual(toggleStars(["x", "opencode:opencode/glm-5.3"], both), ["x"], "unstarring a row leaves one of its ids starred");
});

test("Two quick source choices both stay, though the engine's copy hasn't caught up with the first when the second is written", async () => {
  const stored: Record<string, string> = { "switch:opencode": "OpenCode Go" };
  const sent: Record<string, string>[] = [];
  // The engine answers later; until then the app's copy stays as it was.
  const keep = sourceWriter(() => stored, (next) => (sent.push(next), Promise.resolve(next)));
  const one = keep({ "opencode/GLM-5.3": "opencode:opencode/glm-5.3" });
  const two = keep({ "last:opencode": "OpenCode Zen" });
  await Promise.all([one, two]);
  assert.deepEqual(sent[1], { "switch:opencode": "OpenCode Go", "opencode/GLM-5.3": "opencode:opencode/glm-5.3", "last:opencode": "OpenCode Zen" }, "the second choice lost the first");
  // What the engine kept is what the next choice builds on: an entry it dropped (it keeps only so many) stays dropped.
  const kept: Record<string, string> = { "last:opencode": "OpenCode Zen" };
  const trim = sourceWriter(() => stored, (next) => (sent.push(next), Promise.resolve(kept)));
  await trim({ "switch:opencode": undefined });
  await trim({ "switch:opencode": "OpenCode Zen" });
  assert.deepEqual(sent.at(-1), { "last:opencode": "OpenCode Zen", "switch:opencode": "OpenCode Zen" }, "an entry the engine dropped came back");
});

// Claude Code's list for a model with extra high, as claude.ts claudeRow builds it: its levels, then Ultracode and Ultrathink.
const opus = [{ id: "low", label: "Low" }, { id: "medium", label: "Medium" }, { id: "high", label: "High" }, { id: "xhigh", label: "Extra high" }, { id: "max", label: "Max" }, { id: "ultracode", label: "Ultracode", extra: true }, { id: "ultrathink", label: "Ultrathink", extra: true }];
const opusLevels = effortParts(opus).levels;

test("A level's stop on the Effort slider is its place among the model's own levels, the extras never a stop", () => {
  assert.equal(stopOf(opusLevels, "low"), 0);
  assert.equal(stopOf(opusLevels, "max"), 4);
  assert.equal(stopOf(opusLevels, "ultracode"), -1, "an extra became a stop of the slider");
  assert.equal(stopOf(opusLevels, ""), -1);
  assert.equal(stopOf(opusLevels, undefined), -1);
  assert.equal(stopOf(glm53, "medium"), -1, "a level the model lacks found a stop");
});

test("The Effort slider shows what the engine runs: an empty track for the tool's own default, the nearest level for one the model lacks, Extra high under Ultracode and the tool's default under Ultrathink", () => {
  assert.deepEqual(effortShown(opus, "", undefined), { at: -1, level: undefined, extra: undefined, chosen: false }, "the tool's own default drew a knob");
  assert.deepEqual(effortShown(opus, undefined, undefined), { at: -1, level: undefined, extra: undefined, chosen: false });
  // A tool that names its default fills to it before anyone picks, and a press there picks it rather than taking it back.
  assert.deepEqual(effortShown(glm53, "", "high"), { at: 1, level: "high", extra: undefined, chosen: false });
  assert.deepEqual(effortShown(opus, "high", undefined), { at: 2, level: "high", extra: undefined, chosen: true });
  // GLM-5.3 has no Medium: a saved Medium runs as Low, as runtime.ts effortFor resolves it, and Low was never chosen there.
  assert.deepEqual(effortShown(glm53, "medium", undefined), { at: 0, level: "low", extra: undefined, chosen: false });
  // claude.ts sdkEffort sends "xhigh" with ultracode on.
  assert.deepEqual(effortShown(opus, "ultracode", undefined), { at: 3, level: "xhigh", extra: "ultracode", chosen: false }, "Ultracode doesn't show the level it runs at");
  // Ultrathink sends no level (sdkEffort gives none), only its word in each message: the tool's own default runs, and as the
  // picker no longer offers it, a place still holding it shows just that, with no extra on.
  assert.deepEqual(effortShown(opus, "ultrathink", undefined), { at: -1, level: undefined, extra: undefined, chosen: false }, "Ultrathink shows a level the engine doesn't send");
  // An extra's word on a model that doesn't list it is no extra there.
  assert.equal(effortShown(glm53, "ultracode", undefined).extra, undefined);
  assert.deepEqual(effortShown([], "high", undefined), { at: -1, level: undefined, extra: undefined, chosen: false }, "a model of no levels shows one");
});

test("A press on a stop picks its level, the level asked for pressed again goes back to the tool's own default, and with an extra on any stop is a level picked", () => {
  assert.equal(pressStop(opusLevels, effortShown(opus, "", undefined), 1), "medium");
  assert.equal(pressStop(opusLevels, effortShown(opus, "medium", undefined), 1), "", "the level in use pressed again doesn't go back to the tool's default");
  assert.equal(pressStop(opusLevels, effortShown(opus, "medium", undefined), 2), "high");
  assert.equal(pressStop(opusLevels, effortShown(opus, "ultracode", undefined), 3), "xhigh", "Extra high pressed under Ultracode left Ultracode on");
  assert.equal(pressStop(glm53, effortShown(glm53, "", "high"), 1), "high", "the tool's named default pressed was taken back instead of picked");
  assert.equal(pressStop(opusLevels, effortShown(opus, "", undefined), 9), undefined);
});

test("An extra switched on is the session's one effort, and switched off goes back to the level picked before it, else to the tool's own default", () => {
  let effort = "high";
  const before = effortShown(opus, effort, undefined).level;
  effort = switchExtra("ultracode", true, before);
  assert.equal(effort, "ultracode");
  assert.equal(switchExtra("ultracode", false, before), "high", "an extra switched off didn't go back to the level before it");
  assert.equal(switchExtra("ultracode", false, undefined), "", "with no level known an extra switched off didn't go back to the tool's own default");
});

test("A pointer along the Effort track picks the stop nearest it, for one, two, three and five stops, the ends taking what lies past them", () => {
  assert.equal(stopAt(0, 240, 1), 0);
  assert.equal(stopAt(239, 240, 1), 0);
  assert.equal(stopAt(119, 240, 2), 0);
  assert.equal(stopAt(120, 240, 2), 1);
  assert.equal(stopAt(59, 240, 3), 0);
  assert.equal(stopAt(60, 240, 3), 1, "a press nearer the middle stop than the first picked the first");
  assert.equal(stopAt(179, 240, 3), 1);
  assert.equal(stopAt(180, 240, 3), 2);
  assert.deepEqual([0, 29, 30, 100, 150, 239, 240].map((x) => stopAt(x, 240, 5)), [0, 0, 1, 2, 3, 4, 4]);
  assert.equal(stopAt(-30, 240, 5), 0, "a drag past the left end picked nothing");
  assert.equal(stopAt(400, 240, 5), 4, "a drag past the right end picked nothing");
  assert.equal(stopAt(10, 240, 0), -1);
});

test("The Effort pill is empty at a model's lowest level and full only at its highest, so the lowest of two never draws as half", () => {
  // OpenCode lists two levels for some models, the lower of them "none": it drew a pill half filled beside the word None.
  assert.equal(fillOf(0, 2), 0, "the lowest of two levels filled part of the track");
  assert.equal(fillOf(1, 2), 1);
  assert.deepEqual([0, 1, 2, 3, 4].map((at) => fillOf(at, 5)), [0, 0.25, 0.5, 0.75, 1]);
  assert.equal(fillOf(-1, 5), 0, "an empty track was filled");
  assert.equal(fillOf(0, 1), 1, "a model's one level did not stand at the end");
  // Each stop is picked from the part of the track nearest where its knob stands.
  for (const n of [2, 3, 5]) for (let i = 0; i < n; i++) assert.equal(stopAt(fillOf(i, n) * 240, 240, n), i);
});

test("On the Effort slider Left and Right step a level, Home and End go to the ends, Delete goes back to the tool's default, and Left past the lowest and Up and Down are left to the picker", () => {
  assert.equal(stopKey("ArrowRight", 1, 5), 2);
  assert.equal(stopKey("ArrowLeft", 1, 5), 0);
  // Left at the lowest level, or with none held, is the picker's: back to the row the foot was entered from.
  assert.equal(stopKey("ArrowLeft", 0, 5), undefined, "Left at the lowest stop never leaves the track");
  assert.equal(stopKey("ArrowLeft", -1, 5), undefined, "Left on an empty track never leaves it");
  assert.equal(stopKey("ArrowRight", 4, 5), 4);
  assert.equal(stopKey("ArrowRight", -1, 5), 0, "Right on an empty track didn't start at the lowest");
  assert.equal(stopKey("Home", 3, 5), 0);
  assert.equal(stopKey("End", 0, 5), 4);
  assert.equal(stopKey("Delete", 2, 5), "own");
  assert.equal(stopKey("Backspace", 2, 5), "own");
  assert.equal(stopKey("ArrowUp", 2, 5), undefined, "Up was taken from the card's walk between its parts");
  assert.equal(stopKey("ArrowDown", 2, 5), undefined);
});

test("On a model's card that doesn't hold the effort, the level carried over shows but a press or a drag onto it picks that model at it, never its own default", () => {
  // The session runs Opus at High; Sonnet's card shows High too, carried over, not chosen for Sonnet.
  const carried = effortShown(opus, "high", undefined, false);
  assert.deepEqual(carried, { at: 2, level: "high", extra: undefined, chosen: false }, "another model's card marks the session's level as chosen there");
  assert.equal(pressStop(opusLevels, carried, 2), "high", "a press on the carried level picked the model at its own default");
  assert.equal(releaseStop(opusLevels, carried, 0, 2, true), "high", "a drag released on the carried level picked nothing");
  assert.equal(releaseStop(opusLevels, carried, 2, 2, false), "high");
  // Another tool's Fusion card: Settings' pair level shown, a press makes the pair at it.
  assert.equal(pressStop(glm53, effortShown(glm53, "high", undefined, false), 1), "high", "Fusion's card for another tool made the pair at the tool's default");
  // Where the effort is held, the chosen level pressed again goes back to the tool's own, and a drag back onto it does nothing.
  const held = effortShown(opus, "high", undefined);
  assert.equal(pressStop(opusLevels, held, 2), "");
  assert.equal(releaseStop(opusLevels, held, 0, 2, true), undefined);
  assert.equal(releaseStop(opusLevels, held, 2, 3, true), "xhigh");
  assert.equal(releaseStop(opusLevels, effortShown(opus, "ultracode", undefined), 0, 3, true), "xhigh", "a drag onto Extra high under Ultracode left Ultracode on");
  assert.equal(releaseStop(opusLevels, held, 2, 9, true), undefined);
});

test("The tool's named default shows unchosen while the stored word is empty, so a press picks it and a switch turned off goes back to the empty word", () => {
  // The stored "" goes in (not the default it resolves to): the default fills, unchosen.
  const own = effortShown(glm53, "", "high");
  assert.equal(own.chosen, false, "the tool's default reads as a level chosen");
  assert.equal(pressStop(glm53, own, 1), "high", "the default pressed sent the empty word again");
  // Nothing was chosen, so the level remembered for a switch stays unknown and off goes back to "".
  assert.equal(switchExtra("ultracode", false, own.chosen ? own.level : undefined), "", "a switch turned off saved the tool's default as a level picked");
});

test("The Effort slider always has an aria-valuenow, the lowest stop on an empty track where its text says the tool's own default", () => {
  assert.equal(sliderNow(-1), 0, "an empty track left the slider without a value");
  assert.equal(sliderNow(0), 0);
  assert.equal(sliderNow(3), 3);
});

test("Settings saves the tool's own default for the lead's effort as no word, which the engine takes, never the empty word it refuses", () => {
  assert.equal(settingLevel(""), null, "the lead's own default was sent as \"\", which settings.save refuses");
  assert.equal(settingLevel("high"), "high");
  assert.equal(settingLevel("ultracode"), "ultracode");
});

test("A model with no levels says whether its tool lists none for it or hasn't said yet, not one line for both", () => {
  assert.equal(noLevels("OpenCode", true), "OpenCode lists no effort levels for this model.");
  assert.equal(noLevels("Hermes", false), "Hermes hasn't said which effort levels this model takes, so it thinks at its own default.");
  assert.equal(noLevels(undefined, undefined), "This model has no effort levels.", "a model the tool doesn't list keeps the plain line");
});

test("The Effort knob stays on the stop let go in until the place holds the new level, so it never slides back and forward again", () => {
  const levels = [{ id: "low" }, { id: "medium" }, { id: "high" }, { id: "xhigh" }, { id: "max" }];
  // Claude Code at High (stop 2), a press on Extra high (stop 3): under the press the knob is there.
  assert.equal(knobAt(3, null, 2), 3);
  // Let go, the pick is on its way and the place still holds High: the knob stays on Extra high. It was drawn back on High here, then forward once saved: the bounce.
  assert.equal(knobAt(null, { to: 3, from: 2 }, 2), 3, "the knob goes back to the old level while the pick is saved");
  // Saved: the place's own level, wherever that is.
  assert.equal(knobAt(null, { to: 3, from: 2 }, 3), 3);
  assert.equal(knobAt(null, { to: 3, from: 2 }, 4), 4, "a pick that landed elsewhere keeps the knob off the level the place holds");
  assert.equal(knobAt(null, null, 2), 2);
  // Where a pick lands: a level's own stop; the tool's own default ("", a chosen level pressed again) its default's stop, or none.
  assert.equal(pickedStop(levels, "xhigh", "high"), 3);
  assert.equal(pickedStop(levels, "", "high"), 2);
  assert.equal(pickedStop(levels, "", undefined), -1);
  // The slider holds the pick until the place says otherwise, lets a press slide and only a drag follow the pointer at once.
  const models = readFileSync(new URL("../../ui/src/app/Models.tsx", import.meta.url), "utf8");
  assert.match(models, /const at = knobAt\(drag\?\.at \?\? null, sent, shown\.at\);/);
  // The track holds only levels, so a pick lands on its own stop, or the tool's default's for "".
  assert.match(models, /setSent\(\{ to: pickedStop\(levels, id, fallback\), from: shown\.at \}\);\s*onPick\(id\);/);
  assert.match(models, /data-drag=\{drag\?\.moved \|\| undefined\}/);
});

test("A level its tool only names is said in plain words in the Effort row's tooltip, and the tool's own words win", () => {
  assert.equal(LEVEL_SAID.xhigh, "Thinks longer on the hard parts");
  for (const id of ["low", "medium", "high", "xhigh", "max"]) assert.ok(LEVEL_SAID[id], id);
  const models = readFileSync(new URL("../../ui/src/app/Models.tsx", import.meta.url), "utf8");
  assert.match(models, /e \? \(e\.description \|\| LEVEL_SAID\[e\.id\] \|\| ""\)/);
});

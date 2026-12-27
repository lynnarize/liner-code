/*
  How a pair works (contracts' tuning.ts): the class of a sidekick from the lists and from where the
  person moved it, a model no list knows, and the ways a pair resolves to from the class, Settings
  and the session's own, with only real changes counted as its own. Run with `npm test -w engine`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { HandOver } from "../../contracts/src/index.ts";
import { CLASS_WAYS, HAND_OVERS, HAND_STEPS, handMix, handOverOf, handPlace, jobsOf, PAIR_JOBS, placedOf, sidekickClassOf, waysOf } from "../../contracts/src/index.ts";

const OPUS = "claude:claude-opus-5-5";
const SONNET = "claude:claude-sonnet-5-5";
const SOL = "codex:gpt-6-sol";
const ASTRA = "codex:gpt-6-astra";
const FLASH = "opencode:deepseek-v4.1-flash";
const UNKNOWN = "endpoint:acme-coder-7";

test("a sidekick's class comes from the lists: Sol and Sonnet mid, Astra frontier, Flash small", () => {
  assert.equal(sidekickClassOf(SONNET), "mid");
  assert.equal(sidekickClassOf(SOL), "mid", "Sol is frontier-class and quicker, and mid as a sidekick");
  assert.equal(sidekickClassOf("codex:gpt-6-sol-pro"), "frontier", "Sol Pro isn't MID's");
  assert.equal(sidekickClassOf(ASTRA), "frontier");
  assert.equal(sidekickClassOf(OPUS), "frontier");
  assert.equal(sidekickClassOf(FLASH), "small");
  assert.equal(sidekickClassOf("codex:gpt-6-luna"), "small");
  assert.equal(sidekickClassOf(`@${SONNET}`), "mid", "a bare model reads like its ref");
});

test("a person's move comes first", () => {
  assert.equal(sidekickClassOf(FLASH, { [FLASH]: "mid" }), "mid");
  assert.equal(sidekickClassOf(OPUS, { [OPUS]: "small" }), "small");
  assert.equal(sidekickClassOf(SONNET, { [OPUS]: "small" }), "mid", "another model's move changes nothing");
});

test("a model no list knows isn't placed, and is small", () => {
  assert.equal(placedOf(UNKNOWN), false);
  assert.equal(sidekickClassOf(UNKNOWN), "small");
  for (const ref of [OPUS, SONNET, SOL, FLASH]) assert.equal(placedOf(ref), true, ref);
  // By maker and name: a Sonnet by name from a maker that isn't Anthropic's isn't Sonnet.
  assert.equal(placedOf("endpoint:qwen-sonnet-clone"), false);
  assert.equal(waysOf(OPUS, UNKNOWN, {}).placed, false);
  assert.equal(waysOf(OPUS, UNKNOWN, { classes: { [UNKNOWN]: "mid" } }).cls, "mid", "placed by the person, it takes that class");
});

test("a model served through OpenCode Go is in the same class as the same model served anywhere else, as Go's allowance only keeps it from leading", () => {
  // The Settings page listed Kimi K3.1 Pro under Small and under Frontier-class at once: OpenCode's Go copy, then its Zen copy.
  for (const [go, other, cls] of [["opencode:opencode-go/kimi-k3.1-pro", "opencode:opencode/kimi-k3.1-pro", "frontier"], ["hermes:opencode-go:glm-5.3", "hermes:nous:z-ai/glm-5.3", "frontier"], ["opencode:opencode-go/deepseek-v4-pro", "opencode:opencode/deepseek-v4-pro", "frontier"], ["opencode:opencode-go/deepseek-v4.1-flash", "opencode:opencode/deepseek-v4.1-flash", "small"]] as const) {
    assert.equal(sidekickClassOf(other), cls, other);
    assert.equal(sidekickClassOf(go), cls, `${go} is in another class than ${other}`);
    assert.equal(waysOf(OPUS, go, {}).cls, cls, "the lead is told to brief it as the same model elsewhere");
  }
  // Leading is where the allowance tells: a Go lead is still not frontier-class, so it is told firmly to hand over.
  assert.equal(waysOf("opencode:opencode-go/kimi-k3.1-pro", FLASH, {}).firm, true);
  assert.equal(waysOf("opencode:opencode/kimi-k3.1-pro", FLASH, {}).firm, false);
});

test("each class's ways, with nothing changed", () => {
  for (const [sidekick, cls] of [[FLASH, "small"], [SONNET, "mid"], [ASTRA, "frontier"]] as const) {
    const ways = waysOf(OPUS, sidekick, {});
    assert.deepEqual(ways, { cls, placed: true, ...CLASS_WAYS[cls], handOver: "default", firm: false, own: [] }, sidekick);
  }
  assert.deepEqual(CLASS_WAYS.small, { brief: "exact", explore: "none", review: "all", takeBack: 1 });
  assert.deepEqual(CLASS_WAYS.mid, { brief: "scoped", explore: "bounded", review: "diff", takeBack: 2 });
  assert.deepEqual(CLASS_WAYS.frontier, { brief: "open", explore: "open", review: "risk", takeBack: 2 });
});

test("a lead that isn't frontier-class is told firmly to hand over, unless the person said how", () => {
  assert.equal(waysOf(SONNET, FLASH, {}).firm, true);
  assert.equal(waysOf("opencode:deepseek-v4.1-flash", FLASH, {}).firm, true);
  assert.equal(waysOf(`@${OPUS}`, FLASH, {}).firm, false);
  assert.equal(waysOf(SONNET, FLASH, { handOver: "default" }).firm, false, "By default in Settings is said plainly");
  const asked = waysOf(SONNET, FLASH, { handOver: "asked" });
  assert.equal(asked.handOver, "asked");
  assert.equal(asked.firm, false);
  assert.deepEqual(asked.own, [], "Settings' word isn't the session's own");
});

test("what you changed of a class in Settings holds for every sidekick in it and no other, under what a session says for itself", () => {
  const settings = { classWays: { small: { brief: "scoped", takeBack: 2 } } } as const;
  const small = waysOf(OPUS, FLASH, settings);
  assert.deepEqual([small.brief, small.explore, small.review, small.takeBack], ["scoped", "none", "all", 2], "the ways not named are the class's own");
  assert.deepEqual(small.own, [], "Settings' word isn't the session's own");
  assert.equal(waysOf(OPUS, SONNET, settings).brief, CLASS_WAYS.mid.brief, "another class keeps its own");
  assert.equal(waysOf(OPUS, SONNET, { ...settings, classes: { [SONNET]: "small" } }).brief, "scoped", "a model you moved goes by the class it is in now");
  const mine = waysOf(OPUS, FLASH, settings, { brief: "exact" });
  assert.equal(mine.brief, "exact");
  assert.deepEqual(mine.own, ["brief"], "back to the class's own is a change against Settings");
});

test("the session's own goes on top, and only real changes count as its own", () => {
  const ways = waysOf(OPUS, FLASH, {}, { brief: "scoped", review: "all", takeBack: 2, handOver: "asked" });
  assert.equal(ways.brief, "scoped");
  assert.equal(ways.review, "all");
  assert.equal(ways.takeBack, 2);
  assert.equal(ways.handOver, "asked");
  assert.equal(ways.explore, "none", "an unset key stays automatic");
  assert.deepEqual(ways.own, ["brief", "takeBack", "handOver"], "review all is a small sidekick's anyway");
  // Over Settings: the session's "default" against Settings' "asked" is its own, and the person's word, so not firm.
  const back = waysOf(SONNET, FLASH, { handOver: "asked" }, { handOver: "default" });
  assert.equal(back.handOver, "default");
  assert.deepEqual(back.own, ["handOver"]);
  assert.equal(back.firm, false);
  // The class is resolved first, so the session's keys are measured against a moved model's class.
  assert.deepEqual(waysOf(OPUS, FLASH, { classes: { [FLASH]: "frontier" } }, { brief: "open", explore: "none" }).own, ["explore"]);
});

test("a hand-over is the set of jobs it hands over: four steps in the slider's order, the other four a mix, and one there isn't is read as the automatic one", () => {
  assert.deepEqual(HAND_STEPS.map((h) => [h, jobsOf(h)]), [["asked", []], ["runs", ["runs"]], ["default", ["runs", "big"]], ["all", ["runs", "big", "small"]]], "each step hands one more job over");
  assert.deepEqual(HAND_STEPS.map(handPlace), [0, 1, 2, 3]);
  assert.deepEqual(HAND_STEPS.filter(handMix), []);
  // Every set of the three jobs has one word, and it says that very set back, whatever order the jobs were picked in.
  const sets = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => PAIR_JOBS.filter((_, i) => n & (1 << i)));
  assert.equal(new Set(sets.map(handOverOf)).size, 8);
  for (const jobs of sets) {
    assert.deepEqual(jobsOf(handOverOf(jobs)), jobs);
    assert.equal(handOverOf([...jobs].reverse()), handOverOf(jobs));
    assert.equal(handPlace(handOverOf(jobs)), jobs.length);
  }
  assert.deepEqual(HAND_OVERS.filter(handMix), ["big", "small", "runs-small", "edits"]);
  const odd = "sometimes" as HandOver;
  assert.deepEqual([jobsOf(odd), handPlace(odd), handMix(odd)], [["runs", "big"], 2, false]);
  assert.deepEqual(jobsOf("constructor" as HandOver), ["runs", "big"]);
});

test("a session's own hand-over is its own only where Settings don't say the same, and only the automatic one is said firmly", () => {
  const all = waysOf(SONNET, FLASH, {}, { handOver: "all" });
  assert.deepEqual([all.handOver, all.own, all.firm], ["all", ["handOver"], false], "the person's own word is said plainly to any lead");
  assert.deepEqual(waysOf(SONNET, FLASH, { handOver: "all" }, { handOver: "all" }).own, []);
  assert.deepEqual(waysOf(SONNET, FLASH, { handOver: "runs-small" }).handOver, "runs-small", "Settings may hold a mix");
  assert.equal(waysOf(SONNET, FLASH, {}, { handOver: "default" }).firm, true, "what automatic would be anyway stays firm");
});

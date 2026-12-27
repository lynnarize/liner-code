/*
  Fusion's card (ui FusionCard.tsx, fusion-words.ts, brands.ts): what the slider and the jobs say, one stored choice between them, what
  of it is kept as the session's own, the names a pair goes by, where a press on the bar lands, and the two makers' colours beside each
  other with marks that can be read on them. The rest is held on the source, as the picker's looks are. Run with
  `node --test engine/test/fusion-card.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { HandOver, PairTuning } from "../../contracts/src/index.ts";
import { HAND_OVERS, HAND_STEPS, handMix, waysOf } from "../../contracts/src/index.ts";
import { alike, BLACK_WHITE, inkOn, paintOf, TINTS } from "../../ui/src/app/brands.ts";
import { BAR, barShare, bestWith, doesLine, doesName, howEnd, JOBS, nameAlone, pairNames, shownWays, stepAt, swapNames, tuned, waysSaved, withJob, type SentWays } from "../../ui/src/app/fusion-words.ts";
import { pairTall, PICKER } from "../../ui/src/app/picker.ts";
import { likeSession } from "../../ui/src/app/precheck-state.ts";
import { pickOnce } from "../../ui/src/app/once.ts";

const read = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const code = (f: string) => read(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const [OPUS, SONNET, FLASH] = ["claude:claude-opus-5-6", "claude:claude-sonnet-5-5", "opencode:deepseek-v4.1-flash"];

test("each step of the slider has its name and says who does what in one line, by the pair's short names", () => {
  assert.deepEqual(
    HAND_STEPS.map((h) => [doesName(h), doesLine(h, "Opus", "DeepSeek Flash")]),
    [
      ["Only when asked", "Opus writes the code. DeepSeek Flash helps when you ask for it."],
      ["Tests and builds", "DeepSeek Flash runs tests and builds. Opus writes the code."],
      ["Most edits", "DeepSeek Flash also makes big or repeated edits. Opus keeps the small or tricky ones."],
      ["All the code", "DeepSeek Flash writes every change. Opus plans, hands over and reviews."],
    ],
  );
  assert.deepEqual([doesName("runs-small"), doesLine("runs-small", "Opus", "DeepSeek Flash")], ["Your mix", "DeepSeek Flash: tests and builds, small or tricky edits. Opus: the rest."]);
  assert.equal(doesLine("small", "Opus", "Sonnet"), "Sonnet: small or tricky edits. Opus: the rest.");
  for (const h of HAND_OVERS) assert.equal(doesName(h) === "Your mix", handMix(h), h);
});

test("a job flipped and the slider moved are one choice: each job on its own reaches every step and every mix, and back", () => {
  assert.equal(withJob("default", "small", true), "all");
  assert.equal(withJob("default", "big", false), "runs");
  assert.equal(withJob("runs", "runs", false), "asked");
  assert.equal(withJob("runs", "small", true), "runs-small", "out of the slider's order it is a mix");
  assert.equal(withJob("runs-small", "big", true), "all");
  for (const h of HAND_OVERS)
    for (const { k } of JOBS) {
      assert.equal(withJob(withJob(h, k, true), k, false), withJob(h, k, false), `${h} ${k}`);
      assert.ok(withJob(h, k, true) === h || withJob(h, k, false) === h, `${h} isn't left by flipping ${k} to what it is`);
    }
});

test("a choice equal to what Settings has is automatic and isn't kept as the session's own, whichever way it is picked", () => {
  const auto = waysOf(OPUS, FLASH, {});
  assert.equal(tuned(undefined, "handOver", "default", auto), undefined);
  assert.deepEqual(tuned(undefined, "handOver", "all", auto), { handOver: "all" });
  assert.equal(tuned({ handOver: "all" }, "handOver", "default", auto), undefined, "back on what is automatic, nothing is left");
  assert.deepEqual(tuned({ handOver: "all", brief: "open" }, "handOver", "default", auto), { brief: "open" }, "the finer lines stay");
  const set = waysOf(OPUS, FLASH, { handOver: "all" });
  assert.equal(tuned({ handOver: "runs" }, "handOver", "all", set), undefined);
  assert.deepEqual(tuned(undefined, "handOver", "default", set), { handOver: "default" }, "against Settings the everyday step is the session's own");
  assert.deepEqual(tuned({ brief: "open" }, "takeBack", 2, auto), { brief: "open", takeBack: 2 });
});

test("How it works says Yours for a finer line or a mix of the session's own, and nothing for a step the slider shows by itself", () => {
  const end = (own: PairTuning, settings = {}) => howEnd(waysOf(OPUS, FLASH, settings, own));
  assert.equal(end({}), undefined);
  assert.equal(end({ handOver: "all" }), undefined);
  assert.equal(end({ handOver: "runs-small" }), "Yours");
  assert.equal(end({ brief: "open" }), "Yours");
  assert.equal(end({ handOver: "all", takeBack: 2 }), "Yours");
  assert.equal(end({}, { handOver: "runs-small" }), undefined, "a mix Settings hold isn't this session's");
});

test("a pair is named short, whole where that would call both the same, and by the words that differ in a job's small switch", () => {
  assert.deepEqual(["Opus 5.6", "GPT-6.1 Sol", "DeepSeek V4.1 Flash", "GLM-5.3"].map(nameAlone), ["Opus", "Sol", "DeepSeek Flash", "GLM-5.3"]);
  assert.deepEqual(pairNames("Opus 5.6", "DeepSeek V4.1 Flash"), ["Opus", "DeepSeek Flash"]);
  assert.deepEqual(pairNames("Kimi K3.1", "Kimi K3"), ["Kimi K3.1", "Kimi K3"], "both were Kimi");
  assert.deepEqual(pairNames("Helm 2", "Sonnet 5.5", true), ["Helm 2", "Sonnet"], "one of your agents keeps the name you gave it");
  assert.deepEqual(swapNames(["Opus", "Sonnet"]), ["Opus", "Sonnet"]);
  assert.deepEqual(swapNames(["DeepSeek Pro", "DeepSeek Flash"]), ["Pro", "Flash"]);
  assert.deepEqual(swapNames(["Kimi", "Kimi Pro"]), ["Kimi", "Kimi Pro"], "one would be left with no name");
  assert.match(bestWith("small", "DeepSeek Flash"), /^A small model like DeepSeek Flash does best with exact steps and a full check\.$/);
  assert.equal(new Set((["small", "mid", "frontier"] as const).map((c) => bestWith(c, "X"))).size, 3);
});

test("a press anywhere on the bar goes to the step nearest it, the ends taking what lies past them", () => {
  const w = 242;
  const at = (x: number) => stepAt(barShare(x, w));
  const way = (w - 2 * BAR.in) / 3;
  assert.deepEqual([0, 1, 2, 3].map((i) => at(BAR.in + i * way)), [0, 1, 2, 3], "each step's own place");
  assert.deepEqual([at(-40), at(0), at(w), at(w + 40)], [0, 0, 3, 3]);
  assert.deepEqual([at(BAR.in + way * 0.49), at(BAR.in + way * 0.51)], [0, 1]);
  assert.equal(barShare(10, 0), 0, "a bar not laid out yet is no division by nothing");
  // The sheet slides the parts and the line along that very way, and leaves each model its end.
  const css = read("fusion-card.css");
  assert.match(css, /\.lc-fc-part \{[^}]*width: calc\(100% - 40px\);/, "the part an end keeps and the gap aren't BAR's");
  assert.equal(BAR.part + BAR.gap, 40);
  assert.match(css, /\.lc-fc-line \{[^}]*inset: -2px 35px;/);
  assert.match(css, /translateX\(calc\(\(var\(--lc-fc-at, 0\) - 1\) \* \(100% - 30px\)\)\)/);
  assert.match(css, /translateX\(calc\(var\(--lc-fc-at, 0\) \* \(100% - 30px\)\)\)/);
});

test("the bar moves by transform alone on the Effort track's own curve and time, with the pointer in a drag and at once with Reduce motion", () => {
  const css = read("fusion-card.css");
  const effort = /\.lc-pk-slide-fill \{[^}]*transition: ([^;]+);/.exec(read("models.css"))![1];
  assert.equal(css.split(`transition: ${effort};`).length, 3, "the parts and the line don't share the Effort slider's motion");
  assert.doesNotMatch(css, /transition:[^;]*\b(width|left|right)\b/);
  assert.match(css, /\.lc-fc-bar\[data-drag\] :is\(\.lc-fc-part, \.lc-fc-line\) \{\s*transition: none;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.lc-fc-part,\s*\.lc-fc-line,\s*\.lc-fc-two::before,\s*\.lc-fc-two > span \{\s*transition: none;/);
});

const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const rgb = (hex: string) => [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
const light = (hex: string) => rgb(hex).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
const lab = (hex: string) => {
  const [r, g, b] = rgb(hex);
  const [l, m, s] = [Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)];
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
const plain = Object.entries(TINTS).filter((e): e is [string, string] => typeof e[1] === "string" && e[1].startsWith("#"));

test("two makers whose colours read as one have the sidekick in a clearly lighter shade, and two that don't keep their own", () => {
  assert.ok(alike("claude", "claude") && alike("deepseek", "glm") && alike("openai", "grok"), "one colour on both sides of the line");
  assert.ok(alike("other", "other"), "two with no colour of their own both take the accent");
  assert.ok(!alike("claude", "deepseek") && !alike("openai", "deepseek") && !alike("nvidia", "openai"));
  // By how far apart they are to the eye: anything this near has to be told apart by shade, whatever maker is added.
  for (const [a, x] of plain) for (const [b, y] of plain) if (a !== b && Math.hypot(...lab(x).map((v, i) => v - lab(y)[i])) < 0.075) assert.ok(alike(a, b), `${a} and ${b} look the same beside each other`);
  assert.equal(paintOf("claude", true), "color-mix(in oklab, #D97757 55%, #fff)");
  assert.equal(paintOf("openai", true), `color-mix(in oklab, ${BLACK_WHITE} 45%, var(--lc-float))`, "nothing is lighter than white, so it goes grey");
  assert.match(paintOf("gemini", true)!, /^linear-gradient\(90deg, (color-mix\([^)]*\)(, )?){4}\)$/);
  assert.equal(paintOf("claude"), "#D97757");
  assert.equal(paintOf("other"), undefined);
});

test("a mark can be read on its maker's colour: white where that is dark enough, dark on a light one and on every lighter shade", () => {
  for (const [brand, hex] of plain) {
    const on = light(hex);
    const said = inkOn(brand) === "white" ? 1.05 / (on + 0.05) : (on + 0.05) / 0.055;
    assert.ok(said >= 2.8, `${brand}'s mark stands out ${said.toFixed(2)} to 1 on ${hex}`);
    assert.equal(inkOn(brand, true), "dark");
  }
  assert.equal(inkOn("nvidia"), "dark");
  for (const bw of ["openai", "grok", "hermes", "fireworks"]) assert.equal(inkOn(bw), "flip", "white on black in the light, black on white in the dark");
  const css = read("fusion-card.css");
  assert.match(css, /\[data-theme="dark"\] \.lc-fc-bar \[data-ink="flip"\] \{\s*--lc-fc-ink: oklch\(0\.12 0 0\);/);
  assert.match(read("models.css"), /\.lc-pk-slide\[data-dark\] \.lc-pk-slide-dot\[data-on\] \{\s*background: oklch\(0\.2 0 0 \/ 0\.5\);/, "white dots are lost on the sidekick's lighter track");
});

test("the bar is one slider that says its step and who does what, and its line has room for the longest it can say", () => {
  const card = code("FusionCard.tsx");
  assert.match(card, /role="slider"\s+tabIndex=\{0\}\s+data-rove/);
  assert.match(card, /aria-valuetext=\{`\$\{doesName\(now\)\}\. \$\{doesLine\(now, lead\.name, side\.name\)\}`\}/);
  assert.match(card, /setPointerCapture\(e\.pointerId\)/, "a drag leaves the bar and is lost");
  assert.match(card, /const to = stopKey\(e\.key, place, STOPS\);/, "its keys aren't the Effort slider's");
  assert.match(card, /\{HAND_OVERS\.map\(\(h\) => \(\s*<span key=\{h\} data-now=\{h === now \|\| undefined\} aria-hidden=\{h !== now \|\| undefined\}>/, "the card moves as the words change");
  const css = read("fusion-card.css");
  assert.match(css, /\.lc-fc-say \{[^}]*min-height: 32px;/, "two lines don't have their room");
  assert.match(css, /\.lc-fc-say > span \{\s*grid-area: 1 \/ 1;\s*visibility: hidden;/);
});

test("the card is as tall as Fusion's rows need and never lower than it always is, and a list opened from them keeps that height", () => {
  assert.equal(pairTall(386), PICKER.height);
  assert.equal(pairTall(444), 445, "a lead with Fast had its rows scroll");
  assert.equal(pairTall(300, 445), 445, "how it works made the card jump lower");
  assert.equal(pairTall(460, 445), 461);
  const composer = code("Composer.tsx");
  assert.match(composer, /tall=\{own && !solo \? \{ px: tall, set: setTall \} : undefined\}/, "with Fusion off the card keeps the pair's height");
  assert.match(composer, /back=\{\{ title: "Who helps"[\s\S]*?tall=\{\{ px: tall, set: setTall \}\}/, "who helps opens at another height");
});

test("the card has the sidekick's own effort under it, at Default till one is picked, and neither Effort nor what the sidekick does has an icon", () => {
  const composer = code("Composer.tsx");
  const pair = composer.slice(composer.indexOf("const pairBlock ="), composer.indexOf("let pairList"));
  assert.match(pair, /title="Sidekick" [^\n]*\n\s*<EffortPart list=\{effortParts\(sideLevels\.list\)\.levels\} fallback=\{sideLevels\.fallback\} value=\{settings\.sidekickEffort\} waits say="The sidekick's effort"/, "a sidekick is offered Ultracode, or its level isn't its own");
  assert.match(pair, /onPick=\{\(id\) => onSettings\(\{ sidekickEffort: id \|\| undefined \}\)\}/);
  const models = code("Models.tsx");
  assert.match(models, /const level = waits && !value \? undefined : track\[shown\.at\];/);
  const part = models.slice(models.indexOf("export function EffortPart("), models.indexOf("function EffortSlider("));
  assert.doesNotMatch(part, /I\.effort|lc-row-tick/);
  assert.doesNotMatch(code("FusionCard.tsx"), /lc-row-tick|I\./);
  // Each place that keeps a session's settings keeps this one, and clears it by null, as undefined would leave it.
  for (const f of ["Session.tsx", "design/Dock.tsx", "security/ScanSession.tsx"]) assert.match(code(f), /if \("sidekickEffort" in patch\) p\.sidekickEffort = patch\.sidekickEffort \?\? null;/, f);
  for (const f of ["Home.tsx", "design/DesignHome.tsx", "Precheck.tsx"]) assert.match(read(f), /sidekickEffort: settings\.sidekickEffort/, f);
  assert.match(code("design/session.ts"), /sidekickEffort: r\.sidekickEffort/);
});

test("a new session like this one starts with its sidekick's level, and a pick for one message never takes it along", () => {
  const t = { agent: `@${OPUS}`, sidekick: FLASH, sidekickEffort: "max" } as never;
  assert.equal(likeSession(t).sidekickEffort, "max");
  assert.ok(!("sidekickEffort" in likeSession({ agent: `@${OPUS}`, sidekickEffort: "max" } as never)), "no sidekick, nobody it is for");
  assert.deepEqual(pickOnce({ ref: OPUS, effort: "low" }, { agent: `@${SONNET}`, sidekick: undefined, sidekickEffort: undefined }), { once: { ref: SONNET, effort: "low" } });
});

test("Settings offers the slider's four steps and Automatic, says a mix a settings file holds, and reads a word there isn't as automatic", () => {
  const agentic = code("Agentic.tsx");
  const steps = [...agentic.slice(agentic.indexOf("const DOES"), agentic.indexOf("export function BriefGroup")).matchAll(/value: "([a-z]+)", label: (?:doesName\("([a-z]+)"\)|"([A-Za-z]+)")/g)].map((m) => [m[1], m[2] ?? m[3]]);
  assert.deepEqual(steps, [["auto", "Automatic"], ...HAND_STEPS.map((h) => [h, h])]);
  assert.match(agentic, /title="Sidekick does"/);
  assert.match(agentic, /options=\{mix \? \[\.\.\.DOES, \{ value: mix, label: doesName\(mix\), hint: "Picked job by job" \}\] : DOES\}/);
  assert.match(agentic, /s\.handOver && HAND_OVERS\.includes\(s\.handOver\) \? s\.handOver : "auto"/);
  const odd: HandOver[] = HAND_OVERS.filter(handMix);
  assert.equal(odd.length, 4);
});

test("with a slow answer each pick starts from what the card shows, so a finer line picked right after a job doesn't take the job back", () => {
  const auto = waysOf(OPUS, FLASH, {});
  // The window as it goes: what the session holds, the last pick sent, and every patch on its way.
  let held: PairTuning | undefined;
  let sent: SentWays | null = null;
  const patches: (PairTuning | undefined)[] = [];
  const pick = (t: PairTuning | undefined) => ((sent = { to: t, of: FLASH }), patches.push(t));
  const mine = () => shownWays(held, sent, FLASH);
  const answer = (t: PairTuning | undefined) => ((held = t), sent && waysSaved(held, sent) && (sent = null));
  pick(tuned(mine(), "handOver", withJob("default", "small", true), auto));
  pick(tuned(mine(), "brief", "open", auto));
  assert.deepEqual(patches, [{ handOver: "all" }, { handOver: "all", brief: "open" }], "the job flipped was lost");
  // The first answer is the pick before: the card goes on showing the last one, and the next pick starts from that.
  answer(patches[0]);
  assert.deepEqual(mine(), { handOver: "all", brief: "open" }, "the card went back a step as the first answer came");
  pick(tuned(mine(), "takeBack", 2, auto));
  answer(patches[1]);
  answer({ takeBack: 2, brief: "open", handOver: "all" });
  assert.equal(sent, null, "saved, in whatever order its keys come");
  assert.deepEqual(mine(), { handOver: "all", brief: "open", takeBack: 2 });
  // One for the sidekick there was says nothing of the one there is now.
  assert.equal(shownWays(undefined, { to: { brief: "open" }, of: FLASH }, SONNET), undefined);
  // And the card does work from it: its ways, its next pick, and what goes along with another sidekick or source.
  const composer = code("Composer.tsx");
  assert.match(composer, /const \[mine, setMine\] = useWays\(own \? settings\.tuning : undefined, own \? \(side \?\? ""\) : "", \(tuning\) => onSettings\(\{ tuning \}\)\);/);
  assert.match(composer, /waysOf\(leadRuns, side, sett, mine\)/);
  assert.match(composer, /setMine\(tuned\(mine, k, v, auto\)\)/);
  assert.equal(composer.slice(composer.indexOf("function WhoPanel(")).split("settings.tuning").length, 2, "something in the card still starts from the ways before the last pick");
});

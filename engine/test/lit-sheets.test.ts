// The lit sheets build (2026-12-12): one 3x3 box for every state, Finished included; round pills and chips; the lit sheet.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = (file: string) => readFileSync(new URL(`../../ui/src/${file}`, import.meta.url), "utf8");
const sheet = (file: string) => src(`app/${file}`).replace(/\/\*[\s\S]*?\*\//g, "");
// A selector list split at its top-level commas, not the ones inside :is() or :not().
const parts = (list: string) => {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const c of list) {
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (c === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += c;
  }
  return [...out, cur.trim()];
};
// Every rule whose selector list names `sel` exactly (as one of its comma-separated parts), with its body.
const rules = (css: string, sel: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => parts(m[1]).includes(sel)).map((m) => m[2]);
const value = (body: string, prop: string) => new RegExp(`(?:^|[;\\s])${prop}:\\s*([^;]+);`).exec(body)?.[1]?.trim();
// The resting opacity of pixel n (1 to 9) of a state, from the rules that name it by its place.
const restOf = (css: string, state: string, n: number) => {
  let found: string | undefined;
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const o = value(m[2], "opacity");
    if (!o) continue;
    for (const part of parts(m[1])) {
      if (!part.startsWith(`.lc-mk[data-s="${state}"] > i`)) continue;
      const rest = part.slice(`.lc-mk[data-s="${state}"] > i`.length);
      const places = [...rest.matchAll(/:nth-child\((\d+)\)/g)].map((x) => Number(x[1]));
      const not = /^:not\(/.test(rest);
      const hit = rest === "" || (not ? !places.includes(n) : rest.includes("odd") ? n % 2 === 1 : rest.includes("even") ? n % 2 === 0 : places.includes(n));
      if (hit) found = o;
    }
  }
  return found;
};

test("Finished is the 3x3 box at rest, all nine pixels at 34% in the third ink with nothing moving, and no longer a tick", () => {
  const icons = src("app/icons.tsx");
  const mark = icons.slice(icons.indexOf("export function StateMark("), icons.indexOf("export type StepState"));
  assert.ok(!/if \(state === "done"\)/.test(mark), "Finished still has a drawing of its own");
  assert.ok(!/I\.check/.test(mark), "the state mark still draws a tick");
  const css = sheet("app.css");
  assert.ok(rules(css, '.lc-mk[data-s="done"]').some((b) => value(b, "color") === "var(--l-ink-3)"), "Finished is not in the third ink");
  for (let n = 1; n <= 9; n++) assert.equal(restOf(css, "done", n), "0.34", `pixel ${n} of Finished does not rest at 34%`);
  assert.ok(!/\[data-s="done"\][^{]*\{[^}]*animation/.test(css), "Finished moves");
});

test("Every state that draws a box keeps all nine pixels, the ones its shape leaves out faint, and Not started is a faint cross over fainter corners", () => {
  const css = sheet("app.css");
  for (const state of ["fresh", "problem", "stopped", "pr", "ready", "merged", "new", "done"])
    for (let n = 1; n <= 9; n++) assert.ok(Number(restOf(css, state, n)) > 0, `pixel ${n} of ${state} is missing`);
  assert.match(css, /\.lc-mk:is\(\[data-s="needs"\], \[data-s="limit"\]\) > i,[^{]*\{\s*opacity: 1;/, "Needs you does not light all nine");
  for (const n of [1, 3, 7, 8, 9]) assert.equal(restOf(css, "pr", n), "0.24", `pixel ${n} of a pull request is not faint`);
  assert.equal(restOf(css, "ready", 5), "0.24", "the middle of Ready to merge is not faint");
  for (const n of [2, 4, 5, 6, 8]) assert.equal(restOf(css, "new", n), "0.45", `pixel ${n} of Not started is not the cross`);
  for (const n of [1, 3, 7, 9]) assert.equal(restOf(css, "new", n), "0.16", `corner ${n} of Not started is not fainter`);
});

test("A step that passed keeps the green tick of the step mark, so only a finished session, turn or agent takes the resting box", () => {
  assert.match(src("app/Addon.tsx"), /done\.good \? <StepMark state="done" tone="ok" size=\{14\} \/>/);
  const pr = src("app/Pr.tsx");
  // A picked pull request's checks are the Overview's checks card (PrOver.tsx) since the lit sheets build.
  assert.match(src("app/PrOver.tsx"), /<StepMark state=\{STEP\[k\.state\]\} tone=\{k\.state === "passed" \? "ok" : undefined\} size=\{14\} \/>/);
  assert.match(pr, /<StepMark state=\{running \? "working" : run\.status === "done" \? "done" : "failed"\} tone=\{run\.status === "done" \? "ok" : undefined\} live size=\{12\} \/>/);
  for (const file of ["app/Addon.tsx", "app/Pr.tsx"]) assert.ok(!/<StateMark state="done"/.test(src(file)), `${file} still draws a passed step as Finished`);
});

test("What you press with words is a round pill with a 0.5px ring and a 1px drop in both looks, a coloured button keeps its colour and takes only the round shape, and a fact is a round chip", () => {
  const css = sheet("app.css");
  assert.ok(css.includes("--lc-r-pill: 999px;"));
  for (const [look, fill, ring, drop] of [[":root", "#ffffff", "rgba(24, 24, 27, 0.14)", "rgba(0, 0, 0, 0.05)"], ['[data-theme="dark"]', "var(--lc-card)", "rgba(255, 255, 255, 0.13)", "rgba(0, 0, 0, 0.32)"]] as const) {
    const body = rules(css, look).join("\n");
    assert.equal(value(body, "--lc-pill"), fill, `${look} pill fill`);
    assert.equal(value(body, "--lc-pill-ring"), ring, `${look} pill ring`);
    assert.equal(value(body, "--lc-pill-drop"), drop, `${look} pill drop`);
  }
  assert.ok(css.includes("--lc-pill-shadow: 0 0 0 0.5px var(--lc-pill-ring), 0 0.5px 1px 1px var(--lc-pill-drop);"));
  const btn = rules(css, ".lc-btn")[0];
  assert.equal(value(btn, "border-radius"), "var(--lc-r-pill)");
  assert.equal(value(btn, "background"), "var(--lc-pill)");
  assert.equal(value(btn, "box-shadow"), "var(--lc-pill-shadow)");
  assert.ok(rules(css, '.lc-btn[data-kind="accent"]').some((b) => value(b, "background") === "var(--lc-act)" && value(b, "box-shadow") === "none"), "the red button wears the ring");
  assert.ok(rules(css, '.lc-btn[data-kind="ghost"]').some((b) => value(b, "box-shadow") === "none"), "a ghost button wears the ring");
  assert.equal(value(rules(sheet("pane.css"), ".lc-pane-btn")[0], "border-radius"), "var(--lc-r-pill)");
  const sys = sheet("system.css");
  const chip = rules(sys, "span.lc-chip:not(.lc-home-chip)")[0];
  assert.equal(value(chip, "height"), "24px");
  assert.equal(value(chip, "padding"), "0 9px 0 7px");
  assert.equal(value(chip, "background"), "var(--l-wash)");
  assert.equal(value(chip, "box-shadow"), "inset 0 0 0 0.5px var(--lc-line2)");
  assert.equal(value(rules(sys, 'span.lc-chip[data-size="sm"]:not(.lc-home-chip)')[0], "height"), "20px");
  const tag = rules(sys, ".lc-chip-tag")[0];
  assert.equal(value(tag, "height"), "18px");
  assert.equal(value(tag, "background"), undefined, "a state word has a fill");
  // The choice chip is still a button of its own, untouched by the fact's look.
  assert.equal(value(rules(sys, ".lc-chip")[0], "height"), "28px");
});

test("The sheet carries no corner light and no lit top edge on any page, in either look: it is the flat paper with its 0.5px edge, and the panel and the thread's top fade add none", () => {
  const css = sheet("app.css");
  assert.doesNotMatch(css, /--lc-sheen|--lc-rim/, "the corner light's tokens are still there");
  assert.doesNotMatch(css, /radial-gradient\(560px 400px/, "a corner glow is still drawn");
  for (const b of rules(css, ".lc-paper")) {
    if (value(b, "background")) assert.equal(value(b, "background"), "var(--lc-paper)", "the sheet is not the flat paper");
    if (value(b, "box-shadow")) assert.equal(value(b, "box-shadow"), "0 0 0 0.5px var(--lc-line2)", "the sheet has more than its 0.5px edge");
  }
  assert.ok(!css.includes(".lc-paper:not([data-page="), "a rule for pages without the light is left over");
  assert.ok(!/data-page=/.test(src("app/App.tsx")), "the sheet still names its page for a light that is gone");
  assert.equal(value(rules(css, ".lc-session[data-beside] .lc-panel")[0], "box-shadow"), "inset 0.5px 0 0 var(--lc-line2)");
  assert.ok(rules(css, "html:not([data-bg]) .lc-thread .lc-stage::before").some((b) => value(b, "background") === "linear-gradient(var(--lc-paper), transparent)"), "the thread's top fade is not the plain paper");
});

test("A menu names its groups with a grey label 28 high, its rows are 32, the pick is a check in the second ink at the row's end, and where a session works starts with this computer", () => {
  const css = sheet("app.css");
  const head = rules(css, ".lc-pop-head")[0];
  assert.equal(value(head, "min-height"), "28px");
  assert.equal(value(head, "padding"), "0 9px");
  assert.equal(value(head, "font-size"), "13px");
  assert.equal(value(head, "color"), "var(--l-ink-4)");
  // One height for a row wherever it stands (it was 28, and 30 in a menu).
  assert.equal(value(rules(css, ".lc-row")[0], "min-height"), "32px");
  assert.equal(rules(css, ".l-pop.lc-pop-panel .lc-row").length, 0, "a menu's rows have a second size");
  assert.equal(value(rules(css, ".lc-row-end > .lc-row-on")[0], "color"), "var(--l-ink-2)");
  assert.ok(rules(css, ".lc-row[data-on]").some((b) => value(b, "background") === "none"), "a picked row takes a fill as well as its check");
  const home = src("app/Home.tsx");
  // Its chip names the group already, so its menu opens on the computer itself (it was named Run on, over the same rows).
  assert.match(home.slice(home.indexOf("function RunOn(")), /const rows[^\n]*= \[\s*\{ id: "here", name: here, [^\n]*<Row title=\{here\}/);
});

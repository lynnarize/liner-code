/*
  The ticks for your prompts at a session's left edge (ui/src/app/prompt-at.ts): the one you are reading under is found in a few looks
  however long the session is, and there are never more of them than the column has room for. Run with
  `node --test engine/test/prompt-at.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { lastAtOrAbove, tickCount, tickGroups, tickOf } from "../../ui/src/app/prompt-at.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");

test("The prompt you are reading under is found in a few looks, however many there are, and is the one a look at each would give", () => {
  for (const count of [0, 1, 2, 7, 300, 1000]) {
    // Turns of uneven heights, one of them with no height at all.
    let y = 40;
    const tops = Array.from({ length: count }, (_, i) => (y += i % 11 === 5 ? 0 : 60 + ((i * 37) % 400)));
    for (const line of [-5, 40, 41, ...tops.flatMap((t) => [t - 1, t, t + 1]).filter((_, i) => i % 7 === 0), y + 500]) {
      let looks = 0;
      const at = lastAtOrAbove(count, (i) => (looks++, tops[i]), line);
      assert.equal(at, tops.findLastIndex((t) => t <= line), `${count} turns, line ${line}`);
      assert.ok(looks <= 10, `${looks} looks for ${count} turns`);
    }
  }
});

test("A scrolled frame of a session never searches the page once for each message you sent", () => {
  const session = ui("Session.tsx");
  const at = session.indexOf("function promptAt(");
  const body = session.slice(at, session.indexOf("\n}\n", at));
  assert.match(body, /lastAtOrAbove\(turns\.length/, "the turn under the line isn't found by the turns' boxes");
  assert.doesNotMatch(body, /querySelector(?!All)|CSS\.escape|prompts\.forEach/, "each prompt is looked for in the whole page");
});

test("Your prompts have as many ticks as the column has room for, each prompt under one of them, in order", () => {
  assert.equal(tickCount(20, 652), 20, "with room for all, each has its own");
  assert.equal(tickCount(20, undefined), 20, "a column not measured yet left some out");
  assert.equal(tickCount(200, 0), 2, "a column with no room left, under a tall ask, has a tick for each prompt and runs out of the chat");
  assert.deepEqual(tickGroups(20, 20).map((g) => [g.first, g.last]), Array.from({ length: 20 }, (_, i) => [i, i]));
  for (const [prompts, height] of [[400, 652], [330, 652], [1000, 300], [131, 652], [5, 8]]) {
    const ticks = tickCount(prompts, height);
    assert.ok(ticks <= prompts && (ticks - 1) * 5 <= Math.max(height, 5), `${ticks} ticks don't fit ${height}`);
    const groups = tickGroups(prompts, ticks);
    assert.equal(groups.length, ticks, "a tick stands for no prompt");
    assert.equal(groups[0].first, 0);
    assert.equal(groups.at(-1)!.last, prompts - 1);
    for (let i = 1; i < groups.length; i++) assert.equal(groups[i].first, groups[i - 1].last + 1, "a prompt is under no tick, or under two");
    for (let i = 0; i < prompts; i++) assert.ok(groups[tickOf(i, prompts, ticks)].first <= i && i <= groups[tickOf(i, prompts, ticks)].last, `prompt ${i} is marked by another's tick`);
  }
  assert.equal(tickCount(400, 652), 131);
});

test("A tick that several prompts share says which, goes to the first of them, and its tip stands beside it", () => {
  const session = ui("Session.tsx");
  const at = session.indexOf("function PromptMap(");
  const map = session.slice(at, session.indexOf("\n}\n", at));
  assert.match(map, /tickGroups\(prompts\.length, tickCount\(prompts\.length, height\)\)/);
  assert.match(map, /`Prompts \$\{g\.first \+ 1\} to \$\{g\.last \+ 1\}`/);
  assert.match(map, /const p = prompts\[g\.first\];/);
  assert.match(map, /onClick=\{\(\) => scroller\.current && toPrompt\(scroller\.current, p\.id\)\}/);
  assert.match(ui("timeline.css"), /top: calc\(\(var\(--i\) \+ 0\.5\) \/ var\(--ticks\) \* 100%\);/, "the tip is placed by the prompts' number and not the ticks'");
});

test("The marks of your prompts stay in the room the chat keeps clear at its edge, so none lies over its words", () => {
  const css = ui("timeline.css");
  const rule = (sel: string) => css.slice(css.indexOf(`\n${sel} {`), css.indexOf("}", css.indexOf(`\n${sel} {`)));
  const px = (sel: string, prop: string) => Number(new RegExp(`\\n  ${prop}: (\\d+)(?:px)?;`).exec(rule(sel))?.[1]);
  // Where the chat's words begin with no room to spare: the scroller's own padding (app.css).
  const words = Number(/\n  padding: 24px (\d+)px calc\(var\(--lc-dock-h/.exec(ui("app.css"))?.[1]);
  assert.equal(words, 18);
  assert.ok(px(".lc-pmap", "left") + px(".lc-pmap", "width") < words, "a press on the first letters of a line would go to a prompt");
  const longest = Math.max(...[...css.matchAll(/\.lc-pmap-tick\[data-\w+\]::before \{[^}]*scale: ([\d.]+) 1;/g)].map((m) => Number(m[1])));
  assert.ok(px(".lc-pmap", "left") + px(".lc-pmap-tick::before", "left") + px(".lc-pmap-tick::before", "width") * longest < words, "the mark you point at reaches the words");
});

test("Only what you sent is a prompt of yours: a team's reports to its lead have no mark, and ↑ in the message box never brings one back", () => {
  const is = new Function("it", `return ${/export const isPrompt = \(it: Item\) => (.+);/.exec(ui("engine.ts"))![1]}`) as (it: unknown) => boolean;
  assert.equal(is({ kind: "user", text: "Fix the tide" }), true);
  assert.equal(is({ kind: "user", text: "Fix the tide", shown: { text: "Fix the tide" } }), true);
  assert.equal(is({ kind: "user", text: "[board]", shown: { text: "", reports: [] } }), false);
  assert.equal(is({ kind: "tool" }), false);
  assert.match(ui("Session.tsx"), /const prompts = useItemsWhere\(thread\.id, isPrompt\);/);
  assert.match(ui("Composer.tsx"), /const items = useItemsWhere\(thread\?\.id, isPrompt\);/);
});

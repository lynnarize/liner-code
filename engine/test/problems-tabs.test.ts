/*
  Liner Security's Problems page sorts every problem into four tabs: Open, Fixing, Fixed and Not a problem (picks.ts, apart
  from React so it runs here). Fixing is no state of its own: it is the open problems with a fix working or ready, the one
  count the Overview and its To do share, and Open shows them too. Run with `node --test engine/test/problems-tabs.test.ts`.
*/
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SecurityFinding } from "../../contracts/src/index.ts";
import { inTab, tabFilter, tabOf, type ProblemsTab } from "../../ui/src/app/security/picks.ts";

const TABS: ProblemsTab[] = ["open", "fixing", "fixed", "dismissed"];
/** The tabs a problem shows in. */
const tabsOf = (f: Pick<SecurityFinding, "state" | "fix">) => TABS.filter((t) => inTab(f, t));
const fix = (state: NonNullable<SecurityFinding["fix"]>["state"]) => ({ threadId: "th_1", state, at: 1 });

test("A problem with a fix working or ready is in Open and in Fixing, and one with no fix, or a stopped one, only in Open", () => {
  assert.deepEqual(tabsOf({ state: "open", fix: fix("working") }), ["open", "fixing"]);
  assert.deepEqual(tabsOf({ state: "open", fix: fix("ready") }), ["open", "fixing"]);
  assert.deepEqual(tabsOf({ state: "open" }), ["open"]);
  assert.deepEqual(tabsOf({ state: "open", fix: fix("stopped") }), ["open"], "a stopped fix still counts as Fixing");
});

test("A fixed problem is only in Fixed and one marked not a problem only in Not a problem, whatever their fix said", () => {
  assert.deepEqual(tabsOf({ state: "fixed", fix: fix("merged") }), ["fixed"]);
  assert.deepEqual(tabsOf({ state: "fixed" }), ["fixed"]);
  assert.deepEqual(tabsOf({ state: "dismissed" }), ["dismissed"]);
  // Marked not a problem while its fix still worked: it leaves Fixing with Open.
  assert.deepEqual(tabsOf({ state: "dismissed", fix: fix("working") }), ["dismissed"], "a problem marked not a problem is still counted as being fixed");
});

test("A link to a tab lands on that tab, the Fixing tab too, and a link that names a state lands on that state's own tab", () => {
  for (const t of TABS) assert.equal(tabOf(tabFilter(t)), t, `a link to ${t} lands elsewhere`);
  // The kept filter holds Fixing as Open narrowed to the ones being fixed; Open on its own, or narrowed to the rest, is Open.
  assert.deepEqual(tabFilter("fixing"), { tab: "open", fixes: ["fixing"] });
  assert.deepEqual(tabFilter("open"), { tab: "open", fixes: [] }, "a link to Open keeps the list narrowed to the ones being fixed");
  assert.equal(tabOf({ tab: "open", fixes: [] }), "open");
  assert.equal(tabOf({ tab: "open", fixes: ["not"] }), "open");
  assert.equal(tabOf({ tab: "open", fixes: ["fixing", "not"] }), "open");
  assert.equal(tabOf({ tab: "fixed", fixes: ["fixing"] }), "fixed", "a closed tab reads as Fixing");
});

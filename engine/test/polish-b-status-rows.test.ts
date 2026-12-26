/*
  Grouped by status, a session's row was three lines as a put-away one's was (the owner, 2026-12-05). Since the rail (22 December
  2026) every list draws one row, and where no project stands over it the row has its project on a line of its own above its name.
  The list is drawn to HTML here (sidebar-load.ts). Run with `node --test engine/test/polish-b-status-rows.test.ts`.
*/
import assert from "node:assert/strict";
import { test } from "node:test";
import { drawList, session } from "./sidebar-load.ts";

const step = { id: "i", turn: 1, at: 1, kind: "approval", state: "asking", title: "Run npm test", detail: "npm test", risk: "low" };
const later = Date.now() + 86_400_000;
const state = {
  threads: [session("Asks", { status: "waiting", asking: { text: "Run npm test?" } }), session("Rests"), session("Works", { status: "running" }), session("Put off", { snoozedUntil: later }), session("Settled", { done: true }), session("Archived", { archived: true })],
  items: { Asks: [step] },
};
/** A row's parts, by their classes, in the order they stand. Its project's line is only where no folder says it. */
const partsOf = (row: string) => [...row.matchAll(/class="(lc-sb-ln-(?:pj|t|at|s|sg|w|by|acts)|lc-sb-go)"/g)].map((m) => m[1]);
const PROJECT = /<span class="lc-sb-ln-pj"[\s\S]*?<span class="lc-sb-ln-pn" title="foreshore">foreshore<\/span><\/span>/;

test("Grouped by status and in a put-away place a row is the same row as in a project, its project named over it, with what it asks answered there too", async () => {
  const inFolder = await drawList(state, { "lc:sb-group": "folder" });
  const byStatus = await drawList(state, { "lc:sb-group": "status" });
  assert.deepEqual(byStatus.parts, { "Needs you": ["Asks"], Working: ["Works"], Done: ["Rests"] });
  for (const id of ["Asks", "Works", "Rests"]) {
    const [there, here] = [inFolder.rows[id], byStatus.rows[id]];
    assert.doesNotMatch(there, PROJECT, "a row in a project names it again");
    assert.match(here, PROJECT, id);
    assert.equal(here.replace(PROJECT, "").replace('data-lines="3"', 'data-lines="2"'), there, `${id} is another row by status than in its project`);
  }
  assert.match(byStatus.rows.Asks, /<div class="lc-sb-go" role="group" aria-label="Answer Asks here"><button [^>]*aria-label="Allow, Asks">Allow<\/button><button [^>]*aria-label="Don&#x27;t allow, Asks">/);
  // Put away it waits on nobody (session-state.ts waitsOnYou), so it offers no answers, and is the same row all the same.
  const rest = partsOf(byStatus.rows.Rests);
  assert.deepEqual(rest, ["lc-sb-ln-pj", "lc-sb-ln-t", "lc-sb-ln-at", "lc-sb-ln-s", "lc-sb-ln-sg", "lc-sb-ln-w", "lc-sb-ln-by", "lc-sb-ln-acts"]);
  for (const [place, id] of [["snoozed", "Put off"], ["settled", "Settled"], ["archive", "Archived"]]) {
    const { rows } = await drawList(state, { "lc:sb-list": place });
    assert.deepEqual(Object.keys(rows), [id]);
    assert.deepEqual(partsOf(rows[id]), rest, place);
    assert.match(rows[id], PROJECT, place);
  }
});

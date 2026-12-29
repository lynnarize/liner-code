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
/** The small dot under a folder's icon: only a row that has a folder over it has that column. */
const DOT = '<span class="lc-sb-ln-ic"><i class="lc-sb-dot" aria-hidden="true"></i></span>';
/** What stands in that column, and what stands right before the words. */
const lead = (row: string) => /<span class="lc-sb-ln-ic">([\s\S]*?)<\/span><span class="lc-sb-ln-t">/.exec(row)?.[1];
const before = (row: string) => /<span class="lc-sb-ln-sg">([\s\S]*?)<\/span><span class="lc-sb-ln-w"/.exec(row)?.[1];

test("Grouped by status and in a put-away place a row is the same row as in a project, its project named over it, with what it asks answered there too", async () => {
  const inFolder = await drawList(state, { "lc:sb-group": "folder" });
  const byStatus = await drawList(state, { "lc:sb-group": "status" });
  assert.deepEqual(byStatus.parts, { "Needs you": ["Asks"], Working: ["Works"], Done: ["Rests"] });
  for (const id of ["Asks", "Works", "Rests"]) {
    const [there, here] = [inFolder.rows[id], byStatus.rows[id]];
    assert.doesNotMatch(there, PROJECT, "a row in a project names it again");
    assert.match(here, PROJECT, id);
    assert.ok(!here.includes("lc-sb-dot"), `${id} has a dot with no folder over it`);
    // The same row, but for where its state stands: under the folder's icon in a folder, before its words with none over it.
    const bare = (row: string) => row.replace(/<span class="lc-sb-ln-ic">[\s\S]*?<\/span>(?=<span class="lc-sb-ln-t">)/, "").replace(/<span class="lc-sb-ln-sg">[\s\S]*?<\/span>(?=<span class="lc-sb-ln-w")/, "");
    assert.equal(bare(here.replace(PROJECT, "").replace('data-lines="3"', 'data-lines="2"')), bare(there), `${id} is another row by status than in its project`);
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

test("Under a folder a row has one mark for how it stands, in the small dot's place, and never a second one before its words", async () => {
  const fresh = { ...state, threads: [...state.threads, session("Answered", { unread: true }), session("Iconed", { unread: true, icon: { name: "star", color: "blue" } })] };
  const { rows } = await drawList(fresh, { "lc:sb-group": "folder" });
  for (const [id, s] of [["Asks", "seen"], ["Works", "working"], ["Answered", "fresh"]]) {
    assert.match(lead(rows[id]) ?? "", new RegExp(`^<span class="lc-sign" data-s="${s}"`), `${id} doesn't say how it stands before its title`);
    assert.equal(before(rows[id]), undefined, `${id} says it twice`);
    assert.doesNotMatch(rows[id], /lc-sb-dot/, id);
  }
  // One with an icon of its own keeps it there, so its state stands before the words.
  assert.doesNotMatch(lead(rows.Iconed) ?? "", /lc-sign|lc-sb-dot/);
  assert.match(before(rows.Iconed) ?? "", /data-s="fresh"/);
  // At rest there is nothing to say: the grey dot, and the computer it is on beside its name.
  assert.ok(rows.Rests.includes(DOT));
  assert.match(before(rows.Rests) ?? "", /data-s="here"/);
});

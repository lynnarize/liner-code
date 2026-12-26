/*
  Daily times follow the person's zone (step 5): a routine's `daily` time with a zone is read on that zone's clock and days, so a
  server whose engine runs in UTC wakes at the person's 07:00, across a clock change too. These run with the process in UTC, as
  a server's engine might.
*/
process.env.TZ = "UTC";
import { test } from "node:test";
import assert from "node:assert/strict";
import type { BotRoutine } from "../../contracts/src/index.ts";
import { checkWhen, dueBetween, nextAt } from "../src/bot-wakes.ts";
import { addRoutine, rig } from "./bots-wakes-rig.ts";

const at = (iso: string) => Date.parse(iso);

test("A daily 07:00 in Asia/Jakarta on an engine in UTC is due at midnight UTC, the person's seven in the morning", () => {
  assert.equal(new Date(at("2026-12-15T12:00:00Z")).getHours(), 12, "the process runs in UTC");
  assert.equal(nextAt({ kind: "daily", at: "07:00", zone: "Asia/Jakarta" }, at("2026-12-15T12:00:00Z")), at("2026-12-16T00:00:00Z"));
  // Without a zone, the engine's own clock, as before.
  assert.equal(nextAt({ kind: "daily", at: "07:00" }, at("2026-12-15T12:00:00Z")), at("2026-12-16T07:00:00Z"));
});

test("A daily 07:00 in America/New_York stays at seven on the New York clock across the March 2027 clock change", () => {
  const w = { kind: "daily" as const, at: "07:00", zone: "America/New_York" };
  const first = nextAt(w, at("2027-03-13T00:00:00Z"))!;
  assert.equal(first, at("2027-03-13T12:00:00Z"), "07:00 EST");
  const second = nextAt(w, first)!;
  assert.equal(second, at("2027-03-14T11:00:00Z"), "07:00 EDT, the morning the clocks went forward");
  assert.equal(nextAt(w, second), at("2027-03-15T11:00:00Z"));
  assert.equal(dueBetween(w, first, at("2027-03-15T12:00:00Z")).count, 3);
  // A time the change skips runs as the clock reads after it, as a local Date does.
  assert.equal(nextAt({ kind: "daily", at: "02:30", zone: "America/New_York" }, at("2027-03-14T05:00:00Z")), at("2027-03-14T07:30:00Z"));
  // And back in November, the first 07:00 after the clocks go back is EST again.
  assert.equal(nextAt(w, at("2027-11-07T00:00:00Z")), at("2027-11-07T12:00:00Z"));
});

test("A daily routine's days are the days of its zone, not of the engine's clock", () => {
  // Monday 07:00 in Auckland (UTC+13 in December) is Sunday 18:00 UTC: a weekday there, a Sunday here.
  const weekdays = { kind: "daily" as const, at: "07:00", days: [1, 2, 3, 4, 5], zone: "Pacific/Auckland" };
  assert.equal(nextAt(weekdays, at("2026-12-19T12:00:00Z")), at("2026-12-20T18:00:00Z"));
  const sunday = { kind: "daily" as const, at: "07:00", days: [0], zone: "Pacific/Auckland" };
  // Saturday 12:00 UTC is already Sunday 01:00 there: its Sunday 07:00 is that same Saturday's 18:00 UTC.
  assert.equal(nextAt(sunday, at("2026-12-19T12:00:00Z")), at("2026-12-19T18:00:00Z"));
});

test("A daily routine keeps the zone it is given, and a zone this computer doesn't know is refused in words", () => {
  assert.deepEqual(checkWhen({ kind: "daily", at: "7:00", zone: "Asia/Jakarta" }, 0), { kind: "daily", at: "07:00", zone: "Asia/Jakarta" });
  assert.deepEqual(checkWhen({ kind: "daily", at: "07:00", days: [5, 1], zone: "Europe/Berlin" }, 0), { kind: "daily", at: "07:00", days: [1, 5], zone: "Europe/Berlin" });
  assert.deepEqual(checkWhen({ kind: "daily", at: "07:00", zone: "" }, 0), { kind: "daily", at: "07:00" });
  assert.throws(() => checkWhen({ kind: "daily", at: "07:00", zone: "Mars/Olympus" }, 0), /time zone isn't one this computer knows/);
});

test("A routine the app adds or changes keeps its zone, and Add on an offer puts the app's zone on a daily one", async () => {
  const r = await rig();
  try {
    r.clock.now = at("2026-12-15T12:00:00Z");
    const added = await addRoutine(r.e, r.bot.id, { when: { kind: "daily", at: "07:00", zone: "Asia/Jakarta" } });
    assert.deepEqual(added.when, { kind: "daily", at: "07:00", zone: "Asia/Jakarta" });
    assert.equal(added.nextAt, at("2026-12-16T00:00:00Z"));
    const changed = await r.e.call<BotRoutine>("bots.updateRoutine", { id: added.id, when: { kind: "daily", at: "08:00", zone: "America/New_York" } });
    assert.deepEqual(changed.when, { kind: "daily", at: "08:00", zone: "America/New_York" });
    assert.equal(changed.nextAt, at("2026-12-15T13:00:00Z"));
    await r.e.bots.call(r.bot.threadId, "bot_routine", { title: "Morning note", what: "Write me a morning note.", when: { kind: "daily", at: "07:00" } });
    const offer = r.e.store.timeline(r.bot.threadId).find((x) => x.kind === "routineoffer")!;
    const made = await r.e.call<BotRoutine>("bots.answerRoutine", { threadId: r.bot.threadId, item: offer.id, yes: true, zone: "Asia/Jakarta" });
    assert.deepEqual(made.when, { kind: "daily", at: "07:00", zone: "Asia/Jakarta" });
  } finally {
    r.f.restore();
  }
});

test("A daily time a clock change skips runs just after the change, and one it repeats runs the first time, east and west of UTC", () => {
  const daily = (time: string, zone: string) => ({ kind: "daily" as const, at: time, zone });
  // Berlin goes forward at 02:00 on 28 March 2027: 02:30 doesn't happen, so it runs at 03:30 CEST, never at 01:30 CET.
  assert.equal(nextAt(daily("02:30", "Europe/Berlin"), at("2027-03-27T12:00:00Z")), at("2027-03-28T01:30:00Z"));
  // London goes forward at 01:00 the same night: 01:30 runs at 02:30 BST, never at 00:30 GMT.
  assert.equal(nextAt(daily("01:30", "Europe/London"), at("2027-03-27T12:00:00Z")), at("2027-03-28T01:30:00Z"));
  // Berlin goes back at 03:00 on 31 October 2027: 02:30 happens twice, and runs the first time (CEST).
  assert.equal(nextAt(daily("02:30", "Europe/Berlin"), at("2027-10-30T12:00:00Z")), at("2027-10-31T00:30:00Z"));
  // New York: 02:30 on 14 March 2027 runs at 03:30 EDT; 01:30 on 7 November 2027 runs the first time (EDT).
  assert.equal(nextAt(daily("02:30", "America/New_York"), at("2027-03-13T12:00:00Z")), at("2027-03-14T07:30:00Z"));
  assert.equal(nextAt(daily("01:30", "America/New_York"), at("2027-11-06T12:00:00Z")), at("2027-11-07T05:30:00Z"));
  // And on an ordinary day either side, the plain time.
  assert.equal(nextAt(daily("02:30", "Europe/Berlin"), at("2027-03-28T12:00:00Z")), at("2027-03-29T00:30:00Z"));
  assert.equal(nextAt(daily("02:30", "Europe/Berlin"), at("2027-10-31T12:00:00Z")), at("2027-11-01T01:30:00Z"));
});

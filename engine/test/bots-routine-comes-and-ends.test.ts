/*
  A routine that turns itself on again, and one that ends (bot-wakes.ts): stopped as its tool refused the sign-in, it goes on once you
  are signed in; with a last day, it runs up to that day and then turns itself off. Run with
  `node --test engine/test/bots-routine-comes-and-ends.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { WAKE_FAILS_MAX, type ProviderInfo } from "../../contracts/src/index.ts";
import { checkWhen, dueBetween, endOf, nextAt } from "../src/bot-wakes.ts";
import { whenWords } from "../../ui/src/app/bots/wake-words.ts";
import { until, type Work } from "./bots-stand-in.ts";
import { addRoutine, DAY, dueNow, ended, HOUR, MIN, rig, routineOf, runsOf, said, WEDNESDAY, type Rig } from "./bots-wakes-rig.ts";

/** A bot whose tool refuses its sign-in until `works`, with a routine that has stopped for it. */
async function refused(why = "Not logged in. Run claude login.") {
  const now = { works: false };
  const work: Work = (_t, sink) => (now.works ? sink.text("OK.") : sink.error(why));
  const r = await rig(work);
  const rt = await addRoutine(r.e, r.bot.id, { when: { kind: "daily", at: "07:00" } });
  for (let i = 0; i < WAKE_FAILS_MAX; i++) {
    r.clock.now += DAY;
    await dueNow(r, rt.id);
    await until(() => runsOf(r.e, rt.id).length === i + 1, `run ${i + 1}`);
    await ended(r.e, rt.id);
  }
  const look = (signedIn: boolean) => {
    r.e.runtime.providerInfo = r.e.runtime.providerInfo.map((p) => (p.id === "claude" ? ({ ...p, signedIn } as ProviderInfo) : p));
    r.e.store.emit({ type: "providers", providers: r.e.runtime.providerInfo });
  };
  const notices = () => r.e.store.timeline(r.bot.threadId).flatMap((x) => (x.kind === "notice" ? [x.text] : []));
  return { r, rt, now, look, notices, it: () => routineOf(r.e, rt.id) };
}
const close = (r: Rig) => r.f.restore();

test("A routine that stopped as its tool was signed out turns on again once you've signed in, at its next time and with nothing made up for", async () => {
  const s = await refused();
  try {
    assert.equal(s.it().on, false);
    assert.equal(s.it().stopped?.signIn, "refused");
    assert.ok(s.notices().some((x) => x.endsWith("It turns on again once you've signed in.")));
    s.look(true);
    assert.equal(s.it().on, false, "a tool that says signed in, as it did all along, has said nothing new");
    s.look(false);
    assert.equal(s.it().on, false);
    s.look(true);
    assert.equal(s.it().on, true);
    assert.equal(s.it().stopped, undefined);
    assert.deepEqual(s.it().failures, []);
    assert.equal(s.it().nextAt, nextAt({ kind: "daily", at: "07:00" }, s.r.clock.now));
    assert.equal(runsOf(s.r.e, s.rt.id).length, WAKE_FAILS_MAX);
    assert.equal(s.notices().filter((x) => x === "“Morning note” is on again, now that you're signed in.").length, 1);
  } finally {
    close(s.r);
  }
});

test("Where the tool calls a refused sign-in signed in, the routine turns on again with the first turn that works", async () => {
  const s = await refused();
  try {
    s.r.e.store.emit({ type: "keys", keys: [] });
    assert.equal(s.it().on, false);
    s.now.works = true;
    await s.r.e.call("thread.send", { id: s.r.bot.threadId, text: "Are you there?" });
    await until(() => s.it().on, "the routine to go on");
  } finally {
    close(s.r);
  }
});

test("A sign-in turns on no routine that you turned off, and none that stopped for another reason", async () => {
  const off = await refused();
  const other = await refused("The repository has no remote");
  try {
    await off.r.e.call("bots.updateRoutine", { id: off.rt.id, on: false });
    assert.equal(other.it().stopped?.by, "failures");
    for (const s of [off, other]) {
      s.look(false);
      s.look(true);
      assert.equal(s.it().on, false);
    }
  } finally {
    close(off.r);
    close(other.r);
  }
});

test("A routine with a last day runs up to that day and then turns itself off, and can't be turned on again without a later one", async () => {
  const r = await rig();
  try {
    // Wednesday 16 December to Friday 18.
    const rt = await addRoutine(r.e, r.bot.id, { when: { kind: "daily", at: "11:00", until: "2026-12-18" } });
    const days = () => runsOf(r.e, rt.id).length;
    for (let h = 0; h < 5 * 24; h++) {
      const had = days();
      r.clock.now += HOUR;
      await r.e.bots.wakes.tick(r.clock.now);
      if (days() > had) await ended(r.e, rt.id);
    }
    assert.equal(days(), 3);
    assert.equal(runsOf(r.e, rt.id).every((x) => x.state === "posted"), true);
    assert.equal(routineOf(r.e, rt.id).on, false);
    assert.equal(routineOf(r.e, rt.id).ended, true);
    await assert.rejects(r.e.call("bots.updateRoutine", { id: rt.id, on: true }), /last day has passed/);
    await r.e.call("bots.updateRoutine", { id: rt.id, on: true, when: { kind: "daily", at: "11:00", until: "2026-12-30" } });
    assert.equal(routineOf(r.e, rt.id).on, true);
    assert.equal(routineOf(r.e, rt.id).ended, undefined);
  } finally {
    close(r);
  }
});

test("A check with a last day looks no more after it, also when its last look found nothing or failed", async () => {
  for (const code of [0, 1]) {
    const r = await rig();
    try {
      let looks = 0;
      (r.e.bots.wakes as unknown as { ran: unknown }).ran = (async () => (looks++, { code, stdout: "", stderr: code ? "no" : "" }));
      const rt = await addRoutine(r.e, r.bot.id, { when: { kind: "check", command: ["look"], minutes: 240, until: "2026-12-16" } });
      for (let h = 0; h < 48; h++) await r.e.bots.wakes.tick((r.clock.now += HOUR));
      assert.ok(looks > 1 && looks < 6, String(looks));
      assert.equal(routineOf(r.e, rt.id).on, false);
    } finally {
      close(r);
    }
  }
});

test("A bot offers a routine with a last day, its card says it, and Add keeps the day in your own time zone", async () => {
  const r = await rig();
  try {
    const offer = await r.e.bots.call(r.bot.threadId, "bot_routine", { title: "Check in", what: "Ask how it went.", when: { kind: "every", minutes: 120, until: "2026-12-20" } });
    assert.ok(!offer.isError, said(offer));
    const item = r.e.store.timeline(r.bot.threadId).find((x) => x.kind === "routineoffer")!;
    assert.equal(item.kind === "routineoffer" && whenWords(item.draft.when, WEDNESDAY), "Every 2 hours, until Sunday");
    const rt = (await r.e.call("bots.answerRoutine", { threadId: r.bot.threadId, item: item.id, yes: true, zone: "Asia/Jakarta" })) as { id: string };
    const when = routineOf(r.e, rt.id).when;
    assert.deepEqual(when, { kind: "every", minutes: 120, zone: "Asia/Jakarta", until: "2026-12-20" });
    assert.equal(endOf(when), Date.UTC(2026, 11, 20, 17), "midnight in Jakarta");
    for (const [w, words] of [
      [{ kind: "daily", at: "07:00", until: "2026-02-30" }, /YYYY-MM-DD/],
      [{ kind: "daily", at: "07:00", until: "Friday" }, /YYYY-MM-DD/],
      [{ kind: "daily", at: "07:00", until: "2026-12-16" }, /before its first run/],
      [{ kind: "once", once_at: "2026-12-19T09:00", until: "2026-12-20" }, /again and again/],
    ] as const) {
      const bad = await r.e.bots.call(r.bot.threadId, "bot_routine", { title: "No", what: "No.", when: w });
      assert.equal(bad.isError, true);
      assert.match(said(bad), words);
    }
  } finally {
    close(r);
  }
});

test("Asked for a later last day, a routine that ended goes on again, and the same time said again changes nothing", async () => {
  const r = await rig();
  try {
    const bot = (when: Record<string, unknown>) => r.e.bots.call(r.bot.threadId, "bot_routine", { change: "Morning note", when }).then((x) => (x.isError ? said(x) : ""), (e: Error) => e.message);
    const press = async () => {
      const card = r.e.store.timeline(r.bot.threadId).findLast((x) => x.kind === "routineoffer")!;
      await r.e.call("bots.answerRoutine", { threadId: r.bot.threadId, item: card.id, yes: true, zone: "Asia/Jakarta" });
    };
    const rt = await addRoutine(r.e, r.bot.id, { when: { kind: "daily", at: "11:00", zone: "Asia/Jakarta", until: "2026-12-18" } });
    assert.match(await bot({ kind: "daily", at: "11:00", until: "2026-12-18" }), /nothing to change/);
    r.e.store.putRoutine({ ...routineOf(r.e, rt.id), on: false, ended: true, nextAt: undefined });
    r.clock.now += 5 * DAY;
    assert.equal(await bot({ kind: "daily", at: "11:00", until: "2026-12-30" }), "");
    await press();
    const it = () => routineOf(r.e, rt.id);
    assert.deepEqual([it().on, it().ended, it().when], [true, undefined, { kind: "daily", at: "11:00", zone: "Asia/Jakarta", until: "2026-12-30" }]);
    assert.ok(it().nextAt! > r.clock.now);
    // A rhythm that gets a last day ends at the person's own midnight too, not the engine's.
    const every = await addRoutine(r.e, r.bot.id, { title: "Check in", when: { kind: "every", minutes: 120 } });
    await r.e.bots.call(r.bot.threadId, "bot_routine", { change: "Check in", when: { kind: "every", minutes: 120, until: "2026-12-30" } });
    await press();
    assert.deepEqual(routineOf(r.e, every.id).when, { kind: "every", minutes: 120, zone: "Asia/Jakarta", until: "2026-12-30" });
  } finally {
    close(r);
  }
});

test("Times missed after a routine's last day aren't counted as missed", () => {
  const every = checkWhen({ kind: "every", minutes: 60, zone: "UTC", until: "2026-12-16" }, 0);
  const first = Date.UTC(2026, 11, 16, 20);
  assert.deepEqual(dueBetween(every, first, first + 3 * DAY), { count: 4, latest: Date.UTC(2026, 11, 16, 23) });
  const daily = checkWhen({ kind: "daily", at: "07:00", zone: "Asia/Jakarta", until: "2026-12-18" }, 0);
  const at = Date.UTC(2026, 11, 16, 0);
  assert.deepEqual(dueBetween(daily, at, at + 9 * DAY), { count: 3, latest: Date.UTC(2026, 11, 18, 0) });
  assert.equal(nextAt(daily, Date.UTC(2026, 11, 18, 0) + MIN), undefined);
});

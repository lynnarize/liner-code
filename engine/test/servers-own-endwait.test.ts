/*
  End it now on a wait's row (bots.endWait, step 5): an ordinary call with the app's token, also from the Mac through its tunnel
  to a server, that ends a wait as its command would, with the same hourly limit. Claude Code is faked (bots-stand-in.ts).
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { BotWait } from "../../contracts/src/index.ts";
import { WAKE_WAITS_AN_HOUR } from "../../contracts/src/index.ts";
import { until } from "./bots-stand-in.ts";
import { rig, WAIT, wakesSent } from "./bots-wakes-rig.ts";

test("End it now ends a wait as its command would: the bot wakes once with the words, and a second press is refused", async () => {
  const r = await rig();
  try {
    await r.e.bots.call(r.bot.threadId, "bot_wait", { for: "the build", request: "Look at why the build failed." });
    const w = r.e.store.botWaits[0];
    const ended = await r.e.call<BotWait>("bots.endWait", { id: w.id, words: "build failed on step 3" });
    assert.equal(ended.state, "woken");
    assert.equal(ended.said, "build failed on step 3");
    await until(() => wakesSent(r.f).length === 1 && !r.e.runtime.isRunning(r.bot.threadId), "the bot woke once");
    assert.match(wakesSent(r.f)[0], WAIT);
    assert.match(wakesSent(r.f)[0], /build failed on step 3/);
    await assert.rejects(r.e.call("bots.endWait", { id: w.id }), /has ended already/);
    await assert.rejects(r.e.call("bots.endWait", { id: "w_none" }), /no such wait/);
  } finally {
    r.f.restore();
  }
});

test("End it now keeps to the same limit as a wait's command: a bot woken by its waits too often this hour waits", async () => {
  const r = await rig();
  try {
    await r.e.bots.call(r.bot.threadId, "bot_wait", { for: "the build", request: "Look at the build." });
    const w = r.e.store.botWaits[0];
    for (let i = 0; i < WAKE_WAITS_AN_HOUR; i++) r.e.store.putWait({ ...w, id: `w_old${i}`, state: "woken", wokenAt: r.clock.now - 60_000 });
    await assert.rejects(r.e.call("bots.endWait", { id: w.id }), /times in the last hour/);
    assert.equal(r.e.store.botWaits.find((x) => x.id === w.id)?.state, "waiting");
  } finally {
    r.f.restore();
  }
});

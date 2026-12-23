/*
  "Show bots in the sidebar" (Settings › Bots, Settings.showBots): on from the start and in homes saved before it, kept, only a yes
  or a no, and stopping no bot when it is off: one still works, asks, and is counted in Inbox. How the rail and Search take it is in
  rail.test.ts. Run with `node --test engine/test/bots-shown.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Snapshot } from "../../contracts/src/index.ts";
import { botsShown } from "../../contracts/src/index.ts";
import { shownWords } from "../../ui/src/app/bots/safety-words.ts";
import { countNeedsYou } from "../../ui/src/app/inbox-list.ts";
import { boot, fake, makeBot, until, within } from "./bots-stand-in.ts";

test("Bots show until you switch them off, the choice is kept, and anything but a yes or a no is refused", async () => {
  const f = fake();
  try {
    const e = boot();
    assert.equal(botsShown(e.store.settings), true, "a home that never heard of the switch hid its bots");
    await e.call("settings.save", { showBots: false });
    e.store.flush();
    const again = boot(e.home);
    assert.equal(botsShown(again.store.settings), false);
    await again.call("settings.save", { showBots: true });
    assert.equal(botsShown(again.store.settings), true);
    await assert.rejects(async () => again.call("settings.save", { showBots: "no" }), /shown in the sidebar or not/);
    assert.equal(botsShown(again.store.settings), true);
  } finally {
    f.restore();
  }
});

test("Out of the sidebar a bot goes on working, and one that needs you still counts in Inbox", async () => {
  const f = fake();
  try {
    const e = boot();
    const b = await makeBot(e, { name: "Pilot" });
    await e.call("settings.save", { showBots: false });
    await e.call("thread.send", { id: b.threadId, text: "Fix the login" });
    await until(() => e.store.thread(b.threadId).turns === 1 && !e.runtime.isRunning(b.threadId), "it answered");
    const needs = async () => {
      const s = await e.call<Snapshot>("state.get", {});
      return countNeedsYou({ threads: s.threads.filter((t) => !t.bot), chats: s.threads.filter((t) => t.bot), bots: s.bots ?? [], botTasks: s.botTasks ?? [], botPlans: s.botPlans ?? [], botTalks: s.botTalks ?? [], botRoutines: s.botRoutines ?? [], botGroups: s.botGroups ?? [] });
    };
    assert.equal(await needs(), 0);
    await within(e.bots.call(b.threadId, "bot_ask", { question: "Land it?", options: ["Yes", "No"] }) as Promise<unknown>, "it asked");
    assert.equal(await needs(), 1);
    // Another one, stopped at the message limit: only a press of yours lets it go on, so it counts though no list shows it.
    const c = await makeBot(e, { name: "Cove" });
    e.store.putTalk({ botId: c.id, between: 20, heldBy: "count" });
    assert.equal(await needs(), 2);
  } finally {
    f.restore();
  }
});

test("The switch says what goes with the icon, and with bots you have, that they go on working and what stops them", () => {
  assert.equal(shownWords({ shown: true, bots: 3, paused: false }), "The Bots icon beside your sessions. Off, it goes, and so do bots in Search and on the New session page.");
  assert.equal(shownWords({ shown: false, bots: 0, paused: false }), "No Bots icon, and no bots in Search or on the New session page.");
  assert.equal(shownWords({ shown: false, bots: 3, paused: false }), "Out of sight, but not stopped: your 3 bots go on working, and one that needs you is in Inbox. Pause all bots is in Search.");
  assert.equal(shownWords({ shown: false, bots: 1, paused: false }), "Out of sight, but not stopped: your bot goes on working, and if it needs you, it is in Inbox. Pause all bots is in Search.");
  assert.equal(shownWords({ shown: false, bots: 3, paused: true }), "Out of sight. Your 3 bots are paused: Resume all bots is in Search.");
});

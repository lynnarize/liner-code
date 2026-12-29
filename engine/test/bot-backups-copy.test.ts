/*
  How this Mac comes to its backups of bots that live on a server (engine/src/bot-backups.ts, bot-move.ts copy): once a day and only when something
  changed, while the bot goes on working, three of each; and that whatever stops a copy on its way, or makes it an old one, leaves what was there.
*/
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import type { BotCopy, BotCopyMore, EngineEvent, Item } from "../../contracts/src/index.ts";
import { fake } from "./bots-stand-in.ts";
import { awakeOn, backed, DAY, HOUR, SRV, talk, words } from "./bot-backups-rig.ts";
import { until } from "./telegram-line-rig.ts";

test("A bot on a server is copied once a day and only when something of it changed, three copies are kept, and the oldest goes last", async () => {
  const p = await backed();
  try {
    const b = await p.mac.make();
    await talk(p.mac, b, "Before it moved.");
    await p.moved(b.id);
    const every = await p.srv.call<{ id: string }>("bots.addRoutine", { botId: b.id, title: "Note", what: "Write a note.", when: { kind: "every", minutes: 60 } });
    const asked: string[] = [];
    p.net.cut = (m) => void (m.startsWith("move.copy") && asked.push(m));
    assert.deepEqual(p.of(b.id), { serverId: SRV, botId: b.id, name: "Rook", face: b.face }, "none yet, and it is said");
    await p.met();
    assert.equal(p.copies(b.id).length, 1);
    p.clock.ms += DAY - 1;
    await p.met();
    assert.deepEqual(asked, ["move.copy"], "not asked again within the day");
    // A day on it did nothing: its routine's time, its week and its record's date are the clock's.
    p.clock.ms += 1;
    const r = p.srv.store.botRoutines.find((x) => x.id === every.id)!;
    p.srv.store.putRoutine({ ...r, nextAt: r.nextAt! + DAY, week: { from: 1, tokens: 0 }, updatedAt: 5 });
    p.srv.store.putBot({ ...p.srv.store.bot(b.id), wakeWeek: { from: 1, tokens: 0 }, updatedAt: 5 });
    await p.met();
    assert.deepEqual([asked.length, p.copies(b.id).length, p.of(b.id)?.at], [2, 1, p.clock.ms], "asked, not copied, and known to be whole as of now");
    const prune = p.backups["prune"].bind(p.backups);
    const stood: number[] = [];
    p.backups["prune"] = (id) => (stood.push(p.copies(id).length), prune(id));
    for (let i = 1; i <= 3; i++) {
      await talk(p.srv, b, `Day ${i}.`);
      p.clock.ms += DAY;
      await p.met();
    }
    assert.deepEqual(stood, [2, 3, 4], "the new one stands before any goes");
    assert.deepEqual(p.copies(b.id).map((f) => asked2(p.bundle(b.id, f).items[b.threadId]).filter((x) => /^Day/.test(x)).length), [1, 2, 3]);
    // Nobody else on this computer reads them.
    if (process.platform !== "win32") assert.deepEqual([p.dir, join(p.dir, b.id), join(p.dir, b.id, p.copies(b.id)[0])].map((f) => (statSync(f).mode & 0o777).toString(8)), ["700", "700", "600"]);
  } finally {
    await p.end();
  }
});
/** What every open file of node:fs/promises does as it is flushed, for a test to stand in. */
async function handles(dir: string) {
  const handle = await open(join(dir, ".."), "r");
  const proto = Object.getPrototypeOf(handle) as { sync: (this: unknown) => Promise<void> };
  await handle.close();
  return proto;
}
const asked2 = (items: Item[]) => items.flatMap((x) => (x.kind === "user" ? [x.text] : []));

test("Presses in a row take each other's place, and the days before them stay", async () => {
  const p = await backed();
  try {
    const b = await p.srv.make();
    const press = async (what: string) => (await talk(p.srv, b, what), await p.servers.backUp({ id: SRV }));
    const days = () => p.copies(b.id).map((f) => asked2(p.bundle(b.id, f).items[b.threadId]).at(-1));
    await press("Monday.");
    p.clock.ms += DAY;
    await press("Tuesday.");
    p.clock.ms += DAY;
    for (const n of [1, 2, 3, 4]) {
      await press(`Wednesday ${n}.`);
      p.clock.ms += 5 * 60_000;
    }
    assert.deepEqual(days(), ["Monday.", "Tuesday.", "Wednesday 4."]);
    p.wire();
    assert.equal(p.of(b.id)?.at, p.clock.ms - 5 * 60_000);
    p.clock.ms += HOUR;
    await press("Wednesday evening.");
    assert.deepEqual(days(), ["Tuesday.", "Wednesday 4.", "Wednesday evening."]);
  } finally {
    await p.end();
  }
});

test("A turn that only goes on longer is no change", async () => {
  const p = await backed();
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  try {
    const b = await p.srv.make();
    fake(() => gate);
    await p.srv.call("thread.send", { id: b.threadId, text: "Look it up." });
    await until(() => p.srv.store.timeline(b.threadId).some((x) => x.kind === "turn" && x.opened !== undefined), "its tool has it");
    await p.met();
    p.srv.bots.move.now = () => Date.now() + 40_000;
    await p.servers.backUp({ id: SRV });
    assert.deepEqual([p.copies(b.id).length, p.of(b.id)?.error], [1, undefined]);
  } finally {
    open();
    await p.end();
  }
});

test("A Mac that slept for days copies as soon as the server answers, and until then says how old its backup is", async () => {
  const p = await backed();
  try {
    const b = await p.mac.make();
    await p.moved(b.id);
    await p.met();
    const at = p.clock.ms;
    await talk(p.srv, b, "While the Mac slept.");
    p.net.up = false;
    p.clock.ms += 6 * DAY;
    p.wire();
    assert.equal(p.of(b.id)?.at, at);
    p.net.up = true;
    await p.met();
    assert.deepEqual([p.of(b.id)?.at, p.copies(b.id).length], [p.clock.ms, 2]);
    // The clock was wrong then and is put right: a backup from later than now keeps nothing from being copied.
    await talk(p.srv, b, "After.");
    p.clock.ms -= 3 * DAY;
    await p.met();
    assert.deepEqual([p.of(b.id)?.at, p.copies(b.id).length], [p.clock.ms, 3]);
    assert.ok(asked2(p.bundle(b.id, p.copies(b.id)[2]).items[b.threadId]).includes("After."));
  } finally {
    await p.end();
  }
});

test("A copy made in the middle of a turn leaves that turn alone, and reads as ended in the backup and in the bot that wakes from it", async () => {
  const p = await backed();
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  try {
    const b = await p.mac.make();
    await p.moved(b.id);
    const f = fake(async (_t, sink) => {
      sink.text("Half of");
      await gate;
      sink.text(" the answer.");
    });
    await p.srv.call("thread.send", { id: b.threadId, text: "Look it up." });
    await until(() => p.srv.store.timeline(b.threadId).some((x) => x.kind === "text" && x.streaming), "it is answering");
    p.srv.store.putItem(b.threadId, { kind: "tool", id: "it_run", turn: 1, at: Date.now(), title: "sleep", toolKind: "execute", status: "running" } as never);
    await p.srv.call("thread.send", { id: b.threadId, text: "And this after." }).catch(() => {});
    const before = JSON.stringify([p.srv.store.bot(b.id), p.srv.store.botMoves]);
    await p.met();
    assert.equal(JSON.stringify([p.srv.store.bot(b.id), p.srv.store.botMoves]), before, "nothing of it changed there");
    assert.ok(p.srv.runtime.isRunning(b.threadId));
    const kept = p.bundle(b.id, p.copies(b.id)[0]);
    assert.ok(!kept.items[b.threadId].some((x) => ("status" in x && x.status === "running") || ("streaming" in x && x.streaming)));
    assert.deepEqual([kept.threads[0].status, kept.threads[0].queue], ["idle", undefined]);
    open();
    await until(() => !p.srv.runtime.isRunning(b.threadId), "the turn ended by itself");
    assert.ok(p.srv.store.timeline(b.threadId).some((x) => x.kind === "text" && x.text === "Half of the answer."));
    p.net.up = false;
    const told = f.texts.length;
    await p.servers.forget({ id: SRV, anyway: true, bots: { [b.id]: "here" } });
    // Nor does the next start of the engine take it up again, days after it was answered there.
    assert.equal(p.mac.bots.wentNowhere(b.threadId, p.mac.store.thread(b.threadId).turns), false);
    await p.settle();
    assert.deepEqual([p.mac.store.thread(b.threadId).status, f.texts.length], ["idle", told]);
  } finally {
    open();
    await p.end();
  }
});

test("A turn that had said nothing yet as its bot was copied isn't carried on by the engine of the Mac it wakes on", async () => {
  const p = await backed();
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  try {
    const b = await p.srv.make();
    fake(() => gate);
    await p.srv.call("thread.send", { id: b.threadId, text: "Look it up." });
    await until(() => p.srv.runtime.isRunning(b.threadId) && p.srv.store.timeline(b.threadId).some((x) => x.kind === "turn"), "it began");
    await p.met();
    p.net.up = false;
    await p.servers.forget({ id: SRV, anyway: true, bots: { [b.id]: "here" } });
    assert.equal(p.mac.bots.wentNowhere(b.threadId, p.mac.store.thread(b.threadId).turns), false);
  } finally {
    open();
    await p.end();
  }
});

test("A copy that is cut off on its way, by the server, a full disk or Liner Code going, leaves the ones before it as they were and no half file", async () => {
  const p = await backed();
  try {
    const b = await p.srv.connected();
    for (const from of ["Rina", "Budi", "Cici"]) p.tg.say({ from, text: `${from} asks for the blue one.` });
    await until(() => p.srv.cards(b.id).length === 3, "all of them wait");
    // One chat a page.
    p.srv.t.callBytes = 1;
    await p.met();
    const had = p.files(b.id);
    const at = p.of(b.id)!.at!;
    assert.equal(p.open(b.id, had[0]).lines.length, 5);
    await talk(p.srv, b, "Something new.");
    p.clock.ms += DAY;

    // The server goes between two pages.
    let pages = 0;
    p.net.cut = (m) => (m === "move.copyChats" && ++pages === 2 ? "before" : undefined);
    await p.met();
    assert.deepEqual([pages, p.files(b.id), p.of(b.id)?.at, p.of(b.id)?.error], [2, had, at, "harbor can't be reached right now."]);
    p.net.cut = undefined;

    // The disk is full, at the last of it.
    p.clock.ms += HOUR;
    const proto = await handles(p.dir);
    const { sync } = proto;
    proto.sync = async () => {
      throw Object.assign(new Error(`ENOSPC: no space left on device, write '${p.dir}'`), { code: "ENOSPC", syscall: "write" });
    };
    await p.met();
    proto.sync = sync;
    assert.deepEqual([p.files(b.id), p.of(b.id)?.at, p.of(b.id)?.error], [had, at, "This Mac's disk is full."]);

    // Liner Code goes in the middle of it: what it had written so far is there as it starts, and goes.
    writeFileSync(join(p.dir, b.id, "00000002.backup.w_1.tmp"), "half");
    writeFileSync(join(p.dir, b.id, "00000003.backup"), `${JSON.stringify({ ...p.open(b.id, had[0]).head, at: at + 5 })}\nhalf`);
    p.wire();
    await p.backups.start();
    assert.deepEqual([p.files(b.id).filter((f) => f.endsWith(".tmp")), p.of(b.id)?.at], [[], at]);

    p.clock.ms += HOUR;
    await p.met();
    assert.deepEqual([p.of(b.id)?.at, p.of(b.id)?.error], [p.clock.ms, undefined]);
    assert.ok(!p.said.join("\n").match(/Rina|blue|ENOSPC: no|\/backups/));
  } finally {
    await p.end();
  }
});

test("A bot that came home, moves, was deleted here or whose server was forgotten while it was copied gets no backup from it", async () => {
  for (const what of ["home", "moving", "deleted", "forgotten"] as const) {
    const p = await backed();
    try {
      const b = await p.mac.make();
      await p.moved(b.id);
      let open!: () => void;
      let there = false;
      const held = new Promise<void>((r) => (open = r));
      // The server's answer is on its way, from before what comes now.
      const real = p.servers.rpcVia;
      p.servers.rpcVia = async (id, m, x) => {
        const r = await real(id, m, x);
        if (m === "move.copy") await ((there = true), held);
        return r;
      };
      const line = p.met();
      await until(() => there, "it is being copied");
      assert.equal(p.of(b.id)?.copying, true);
      if (what === "home") {
        const m = await p.servers.move({ botId: b.id, serverId: SRV, dir: "from" });
        await until(() => p.servers.moves().find((x) => x.id === m.id)!.step === "done", "it came home");
      } else if (what === "moving") p.servers.moveOfBot = () => ({}) as never;
      else if (what === "deleted") {
        p.net.up = true;
        p.srv.store.removeBot(b.id);
        await p.mac.bots.removeCopy(b.id);
      } else p.servers["saved"].servers.length = 0;
      open();
      await line;
      await p.settle();
      assert.deepEqual([p.files(b.id), p.of(b.id)?.error], [[], undefined], what);
    } finally {
      await p.end();
    }
  }
});

test("A bot that comes home or sets out in the very last moment, as its file is flushed, gets no backup either", async () => {
  for (const what of ["home", "moving"] as const) {
    const p = await backed();
    const proto = await handles(p.dir);
    const { sync } = proto;
    try {
      const b = await p.mac.make();
      await p.moved(b.id);
      proto.sync = async function (this: unknown) {
        proto.sync = sync;
        if (what === "moving") p.servers.moveOfBot = () => ({}) as never;
        else {
          const m = await p.servers.move({ botId: b.id, serverId: SRV, dir: "from" });
          await until(() => p.servers.moves().find((x) => x.id === m.id)!.step === "done", "it came home");
        }
        return sync.call(this);
      };
      await p.met();
      await p.settle();
      assert.equal(awakeOn(p.mac, b.id), what === "home");
      assert.deepEqual([p.files(b.id), p.of(b.id)?.error], [[], undefined], what);
    } finally {
      proto.sync = sync;
      await p.end();
    }
  }
});

test("A bot that didn't change is copied anew all the same where its last backup isn't whole any more", async () => {
  const p = await backed();
  try {
    const b = await p.srv.make();
    await p.met();
    const [first] = p.copies(b.id);
    const file = join(p.dir, b.id, first);
    const raw = readFileSync(file);
    raw[raw.length - 200] ^= 0xff;
    writeFileSync(file, raw);
    p.clock.ms += DAY;
    await p.met();
    assert.deepEqual([p.copies(b.id), p.of(b.id)?.at], [["00000002.backup"], p.clock.ms]);
  } finally {
    await p.end();
  }
});

test("What a server sends of an older copy of the bot, or of another bot, is no backup, and the person is told so in words", async () => {
  const p = await backed();
  try {
    const b = await p.mac.make();
    await p.moved(b.id);
    await p.met();
    const good = p.copies(b.id);
    const real = p.servers.rpcVia;
    const answer = async (change: (c: Extract<BotCopy, { bundle: object }>) => unknown, want: string) => {
      p.servers.rpcVia = async (id, m, x) => (m === "move.copy" ? (change((await real(id, m, { botId: b.id })) as never) ?? null) : real(id, m, x));
      const [mine] = await p.servers.backUp({ id: SRV });
      assert.deepEqual([mine.error, p.copies(b.id), mine.at !== undefined], [want, good, true]);
    };
    const odd = "harbor sent something that isn't a backup, so it wasn't kept.";
    const as = (c: Extract<BotCopy, { bundle: object }>, x: object) => ({ ...c, bundle: { ...c.bundle, ...x } });
    // The Mac's record says 0, and the last backup 1.
    p.mac.store.putBot({ ...p.mac.store.bot(b.id), epoch: 0 });
    await answer((c) => as(c, { bots: [{ ...c.bundle.bots[0], epoch: 0 }] }), "harbor has an older Rook than this Mac, so it wasn't copied.");
    p.mac.store.putBot({ ...p.mac.store.bot(b.id), epoch: undefined });
    p.backups["copies"].get(b.id)![0].head.epoch = 5;
    await answer((c) => c, "harbor has an older Rook than the last backup, so it wasn't copied.");
    p.backups["copies"].get(b.id)![0].head.epoch = 1;
    await answer((c) => as(c, { bots: [{ ...c.bundle.bots[0], id: "bot_other" }] }), odd);
    await answer((c) => as(c, { bots: [c.bundle.bots[0], c.bundle.bots[0]] }), odd);
    await answer((c) => as(c, { threads: [{ ...c.bundle.threads[0], bot: "bot_other" }] }), odd);
    await answer(() => ({ same: true, mark: "0".repeat(64) }), odd);
    await answer(() => undefined, odd);
    p.servers.rpcVia = async (id, m, x) => {
      if (m === "move.copy") throw new Error("ENOENT: no such file or directory, open '/home/me/.liner-server/bots/x/memory.json'");
      return real(id, m, x);
    };
    assert.equal((await p.servers.backUp({ id: SRV }))[0].error, "harbor couldn't make the copy.");
    p.servers.rpcVia = real;
    assert.equal((await p.servers.backUp({ id: SRV }))[0].error, undefined);
  } finally {
    await p.end();
  }
});

test("A copy that failed is tried again an hour later by itself, at once when the person presses, and at once after Liner Code there was updated", async () => {
  const p = await backed();
  try {
    const b = await p.mac.make();
    await p.moved(b.id);
    const real = p.servers.rpcVia;
    let asked = 0;
    let old = true;
    p.servers.rpcVia = async (id, m, x) => {
      if (m === "move.copy") {
        asked++;
        if (old) throw new Error("Unknown method move.copy");
      }
      return real(id, m, x);
    };
    await p.met();
    assert.deepEqual([asked, p.of(b.id)?.error, p.of(b.id)?.errorAt], [1, "Update Liner Code on harbor first, then it can be backed up.", p.clock.ms]);
    p.clock.ms += HOUR - 1;
    await p.met();
    assert.equal(asked, 1);
    p.clock.ms += 1;
    await p.met();
    assert.equal(asked, 2);
    await p.servers.backUp({ id: SRV });
    assert.equal(asked, 3);
    old = false;
    p.servers["saved"].servers[0].version = "99.0.0";
    p.servers["saved"].servers[0].facts = undefined;
    await p.met();
    assert.deepEqual([asked, p.of(b.id)?.error, p.of(b.id)?.at], [4, undefined, p.clock.ms]);
    p.net.up = false;
    await assert.rejects(p.servers.backUp({ id: SRV }), /harbor can't be reached right now/);
  } finally {
    await p.end();
  }
});

test("A customer who writes for the first time between two pages is in the next backup, with their card, and in none that lacks their chat", async () => {
  const p = await backed();
  try {
    const b = await p.srv.connected();
    p.tg.say({ from: "Rina", text: "Do you have the blue one?" });
    await p.srv.card(b.id);
    const real = p.srv.t.copyLine.bind(p.srv.t);
    p.srv.t.copyLine = (id) => {
      const l = real(id);
      return { ...l, customers: [...l.customers, "a12345"], cards: [...l.cards, { item: { ...l.cards[0].item, id: "it_new", customer: "a12345" } as Item }, { item: { ...l.cards[0].item, id: "it_next", ask: "ask_next" } as Item }] };
    };
    await p.met();
    const { lines } = p.open(b.id, p.copies(b.id)[0]);
    const [t] = (lines.at(-1) as BotCopyMore).telegram!;
    assert.deepEqual([t.customers.length, t.cards.length], [1, 1]);
    p.srv.t.copyLine = real;
    p.tg.say({ from: "Budi", text: "What does the red one cost?" });
    await p.srv.card(b.id, (a) => a.name === "Budi" && a.state === "waiting");
    p.clock.ms += DAY;
    await p.met();
    assert.equal(((p.open(b.id, p.copies(b.id)[1]).lines.at(-1) as BotCopyMore).telegram![0]).customers.length, 2);
  } finally {
    await p.end();
  }
});

test("An idle bot with customers answers that it is the same a day later, though Telegram was asked all the while", async () => {
  const p = await backed();
  try {
    const b = await p.srv.connected();
    p.tg.say({ from: "Rina", text: "Do you have the blue one?" });
    await p.srv.card(b.id);
    await until(() => !p.srv.t.busy(b.id), "nothing is on its way");
    await p.met();
    const l = p.srv.t["lines"].get(b.id)!;
    p.srv.t["noteLink"](l, { worked: 12345, heard: 12345, offset: 999 });
    p.clock.ms += DAY;
    await p.met();
    assert.deepEqual([p.copies(b.id).length, p.of(b.id)?.at], [1, p.clock.ms]);
    p.tg.say({ from: "Rina", text: "And the red one?" });
    await p.srv.card(b.id, (a) => a.said.includes("And the red one?"));
    p.clock.ms += DAY;
    await p.met();
    assert.equal(p.copies(b.id).length, 2);
  } finally {
    await p.end();
  }
});

test("The backups go once the bot is awake here or is deleted, and those of a bot made on a server once that server answered without it on thirty days, but never for its silence", async () => {
  const p = await backed();
  try {
    const b = await p.mac.make();
    await p.moved(b.id);
    const q = await p.srv.make("Quill");
    await p.met();
    assert.deepEqual([p.copies(b.id).length, p.copies(q.id).length], [1, 1]);
    p.net.up = false;
    p.clock.ms += 90 * DAY;
    p.wire();
    await p.backups.start();
    assert.equal(p.copies(q.id).length, 1, "it only doesn't answer");
    p.net.up = true;
    p.srv.store.removeBot(q.id);
    // Days on which it answered, not days that went by: this Mac was shut for a year after the first, and the clock went back once.
    await p.met();
    p.clock.ms += 365 * DAY;
    await p.met();
    p.clock.ms -= 5 * DAY;
    await p.met();
    p.clock.ms += 5 * DAY;
    for (let day = 3; day <= 30; day++) {
      p.clock.ms += DAY;
      await p.met();
      await p.met();
    }
    assert.equal(p.copies(q.id).length, 1);
    p.clock.ms += DAY;
    await p.met();
    assert.deepEqual([p.files(q.id), p.of(q.id)], [[], undefined]);
    const m = await p.servers.move({ botId: b.id, serverId: SRV, dir: "from" });
    await until(() => p.servers.moves().find((x) => x.id === m.id)!.step === "done", "it came home");
    await p.settle();
    assert.deepEqual([awakeOn(p.mac, b.id), existsSync(join(p.dir, b.id)), p.of(b.id)], [true, false, undefined]);
    assert.deepEqual(readdirSync(p.dir), ["state.json"]);
  } finally {
    await p.end();
  }
});

test("The app hears of a backup as it begins, as it stands and as it fails, and the bot's own words are in none of it", async () => {
  const p = await backed();
  try {
    const seen: Extract<EngineEvent, { type: "server.backups" }>["backups"][] = [];
    p.mac.store.on((e) => void (e.type === "server.backups" && seen.push(structuredClone(e.backups))));
    const b = await p.srv.make();
    await talk(p.srv, b, "A secret of mine.");
    await p.met();
    p.net.cut = (m) => (m === "move.copy" ? "before" : undefined);
    await p.servers.backUp({ id: SRV });
    const of = seen.map((l) => l.find((x) => x.botId === b.id)).filter((x) => x !== undefined);
    assert.deepEqual([of.some((x) => x.copying && x.at === undefined), of.some((x) => !x.copying && x.at === p.clock.ms && !x.error), of.at(-1)!.error], [true, true, "harbor can't be reached right now."]);
    assert.ok(!JSON.stringify(seen).includes("secret"));
  } finally {
    await p.end();
  }
});

test("A bot too big to copy says so, and only a server gives a copy of one", async () => {
  const p = await backed();
  try {
    const b = await p.srv.make();
    p.srv.bots.move.bundleMax = 1000;
    await p.met();
    assert.match(p.of(b.id)?.error ?? "", /^Rook's chat and files are too big to back up \(about 1 MB, at most 0 MB\)/);
    const mine = await p.mac.make("Keel");
    await assert.rejects(p.mac.call("move.copy", { botId: mine.id }), /Only a bot on a server/);
    await assert.rejects(p.mac.call("move.copyChats", { botId: mine.id }), /Only a bot on a server/);
    assert.deepEqual(words(p.srv, b.id).filter((x) => /back/.test(x)), []);
  } finally {
    await p.end();
  }
});

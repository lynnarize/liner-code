/*
  The person's presses around the backups on this Mac (engine/src/bot-backups.ts, servers.ts): two at once settle a bot once, a bot made on a server
  that has it no more is never lost by a press that doesn't say so or by a list of servers that can't be read, and nothing a server sent breaks a
  backup only as it is needed.
*/
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import type { Bot, BotCopy, MoveBundle } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { BotBackups } from "../src/bot-backups.ts";
import { restoreError } from "../src/bot-move.ts";
import { Servers } from "../src/servers.ts";
import { awakeOn, backed, type Backed, DAY, routines, SRV, talk, words } from "./bot-backups-rig.ts";
import { until } from "./telegram-line-rig.ts";

const forget = async (p: Backed, bots: Record<string, "here" | "delete">) => p.servers.forget({ id: SRV, anyway: true, bots });
/** The server answers the call that Forget asks first, as one with a line that stands does. */
const answers = (p: Backed) => {
  p.servers["links"].set(SRV, { alive: true, stopped: false, answered: true, stop() {} } as never);
  p.servers["viaLink"] = async () => ({});
};
const lines = (p: Backed, id: string) => words(p.mac, id).filter((x) => /back on this Mac/.test(x));

test("Two presses on Forget wake a bot once and whole, and the second says that the first is at it", async () => {
  for (const later of [0, 1, 4]) {
    const p = await backed();
    try {
      const b = await p.mac.connected();
      await p.moved(b.id);
      await talk(p.srv, b, "Said on the server.");
      p.tg.say({ from: "Rina", text: "Do you have the blue one?" });
      await p.srv.card(b.id);
      await p.met();
      p.net.up = false;
      const one = forget(p, { [b.id]: "here" });
      await new Promise((r) => setTimeout(r, later));
      await assert.rejects(forget(p, { [b.id]: "delete" }), { message: "harbor is being forgotten already. Look again in a moment." });
      await one;
      assert.ok(awakeOn(p.mac, b.id) && words(p.mac, b.id).includes("Said on the server."));
      assert.deepEqual([lines(p, b.id).length, p.mac.cards(b.id).length], [1, 1]);
      assert.match(p.mac.cards(b.id)[0].note ?? "", /may have had an answer/);
    } finally {
      await p.end();
    }
  }
});

test("While a bot is being woken here no other press wakes or deletes it, and each says why", async () => {
  const p = await backed();
  try {
    const b = await p.mac.make();
    await p.moved(b.id);
    await talk(p.srv, b, "Said on the server.");
    await p.met();
    p.srv.store.removeBot(b.id);
    const busy = { message: "That bot is being woken or deleted already. Look again in a moment." };
    const one = p.servers.wakeHere({ botId: b.id });
    await assert.rejects(p.servers.wakeHere({ botId: b.id }), busy);
    await assert.rejects(p.mac.bots.removeCopy(b.id), busy);
    p.net.up = true;
    await assert.rejects(forget(p, { [b.id]: "delete" }), busy);
    await one;
    assert.ok(awakeOn(p.mac, b.id));
    assert.deepEqual([lines(p, b.id).length, p.servers.has(SRV)], [1, true]);
    await assert.rejects(p.backups.wake(b.id, 1), /awake on this Mac already/);
  } finally {
    await p.end();
  }
});

test("A bot in the middle of coming back from its backup is woken by nothing else, not even past the presses", async () => {
  const p = await backed();
  try {
    const b = await p.mac.make();
    await p.moved(b.id);
    await p.met();
    const { bundle } = (await p.srv.call("move.copy", { botId: b.id })) as { bundle: MoveBundle };
    const inside: string[] = [];
    const tried = async (work: () => unknown) => inside.push(await Promise.resolve().then(work).then(() => "went", (e: Error) => e.message));
    await p.mac.bots.move.restore({
      bundle,
      from: { id: SRV, name: "harbor" },
      at: p.clock.ms,
      above: 5,
      more: async function* () {
        await tried(() => p.mac.bots.move.own({ bots: [{ id: b.id, above: 1 }] }));
        await tried(() => p.backups.wake(b.id, 1));
        await tried(() => p.mac.bots.move.reclaim({ moveId: "mv_other", bundle: { ...bundle, moveId: "mv_other" }, projects: {}, from: { id: SRV, name: "harbor" } }));
        inside.push(String(awakeOn(p.mac, b.id)));
      },
    });
    const now = "Rook is being woken from its backup now. Look again in a moment.";
    assert.deepEqual(inside, [now, now, now, "false"]);
    assert.ok(awakeOn(p.mac, b.id));
  } finally {
    await p.end();
  }
});

/** Quill, made on the server and backed up, and gone from there as from a server set up afresh. */
async function wiped() {
  const p = await backed();
  const b = await p.srv.make("Quill");
  await talk(p.srv, b, "Said on the server.");
  await p.met();
  return { p, b, wipe: () => (p.srv.store.removeBot(b.id), p.met()) };
}

test("A bot made on a server that has it no more wakes here from its backup, and never while that server runs it", async () => {
  const { p, b, wipe } = await wiped();
  try {
    await assert.rejects(p.servers.wakeHere({ botId: b.id }), { message: "Quill lives on harbor. Move it to this Mac instead." });
    await wipe();
    assert.ok(p.of(b.id)?.at);
    p.net.up = false;
    await assert.rejects(p.servers.wakeHere({ botId: b.id }), /can't be reached/);
    p.net.up = true;
    await p.servers.wakeHere({ botId: b.id });
    assert.ok(awakeOn(p.mac, b.id) && words(p.mac, b.id).includes("Said on the server."));
    await p.settle();
    assert.deepEqual([p.files(b.id), p.servers.has(SRV)], [[], true]);
  } finally {
    await p.end();
  }
});

test("Deleting a bot that only this Mac's backups know deletes those, once its server says it has it no more", async () => {
  const { p, b, wipe } = await wiped();
  try {
    const api = createApi(p.mac.store, p.mac.runtime, { PATH: "/usr/bin:/bin" }, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {}, bots: p.mac.bots, servers: p.servers } as never);
    await assert.rejects(api.call("bots.remove", { id: b.id }), { message: "Quill lives on harbor. Delete it there instead." });
    assert.equal(p.copies(b.id).length, 1);
    await wipe();
    await api.call("bots.remove", { id: b.id });
    assert.deepEqual([p.files(b.id), p.of(b.id)], [[], undefined]);
    await assert.rejects(api.call("bots.remove", { id: b.id }), /no such bot/i);
  } finally {
    await p.end();
  }
});

test("Forget is refused while a bot its server has no more is in this Mac's backups, and then goes by what the person picks though the server answers", async () => {
  for (const pick of ["here", "delete"] as const) {
    const { p, b, wipe } = await wiped();
    try {
      answers(p);
      await assert.rejects(forget(p, { [b.id]: pick }), /harbor answers\. Move its bots to this Mac or delete them there/);
      await wipe();
      await assert.rejects(async () => p.servers.forget({ id: SRV }), { message: "harbor doesn't have a bot any more that this Mac has a backup of. Forget it anyway, and say what becomes of it here." });
      await assert.rejects(forget(p, {}), /Say first what becomes of Quill/);
      // Any other bot that runs there keeps it.
      const other = await p.srv.make("Nova");
      await assert.rejects(forget(p, { [b.id]: pick }), /harbor answers/);
      p.srv.store.removeBot(other.id);
      assert.deepEqual([p.copies(b.id).length, p.servers.has(SRV)], [1, true]);
      const shut: string[] = [];
      p.servers.shuts = async (id) => void shut.push(id);
      await forget(p, { [b.id]: pick });
      await p.settle();
      assert.deepEqual([awakeOn(p.mac, b.id), p.files(b.id), p.servers.has(SRV), shut], [pick === "here", [], false, [SRV]]);
    } finally {
      await p.end();
    }
  }
});

test("A list of servers that is lost or can't be read deletes no backup, and each bot can still be woken here or deleted", async () => {
  for (const how of ["broken", "missing"] as const) {
    const { p, b, wipe } = await wiped();
    let servers: Servers | undefined;
    try {
      const q = await p.srv.make("Nova");
      await p.met();
      await wipe();
      p.backups.stop();
      p.servers["save"]();
      if (how === "broken") writeFileSync(p.servers["file"], '{"v":1,"serv');
      else rmSync(p.servers["file"], { force: true });
      servers = new Servers({ home: p.mac.home, env: { HOME: p.mac.home, PATH: "/usr/bin:/bin" }, move: p.mac.bots.move, emit: () => {} });
      assert.equal(servers.list().servers.length, 0);
      const backups = new BotBackups({ store: p.mac.store, servers, move: p.mac.bots.move, emit: () => {}, now: () => p.clock.ms });
      servers.copies = backups;
      await backups.start();
      await p.settle();
      assert.deepEqual([p.copies(b.id).length, p.copies(q.id).length], [1, 1]);
      await servers.wakeHere({ botId: b.id });
      assert.ok(awakeOn(p.mac, b.id) && words(p.mac, b.id).includes("Said on the server."));
      assert.equal(await servers.removeBackup(q.id), true);
      assert.deepEqual([p.files(q.id), await servers.removeBackup(q.id)], [[], false]);
      backups.stop();
    } finally {
      servers?.stop();
      await p.end();
    }
  }
});

test("A routine that waits for the plan's week keeps the reset its tool named, by a move home and by a backup, and is never run early", async () => {
  for (const how of ["home", "backup", "late backup"] as const) {
    const p = await backed();
    try {
      const b = await p.mac.make();
      await p.moved(b.id);
      const { id } = await p.srv.call<{ id: string }>("bots.addRoutine", { botId: b.id, title: "Use the rest", what: "Spend what is left.", when: { kind: "reset" } });
      const due = Date.now() + 5 * DAY;
      p.srv.store.putRoutine({ ...p.srv.store.botRoutines.find((r) => r.id === id)!, armed: true, nextAt: due });
      if (how === "home") {
        const m = await p.servers.move({ botId: b.id, serverId: SRV, dir: "from" });
        await until(() => p.servers.moves().find((x) => x.id === m.id)!.step === "done", "it came home");
      } else {
        await p.met();
        p.net.up = false;
        if (how === "late backup") p.clock.ms += 6 * DAY;
        await forget(p, { [b.id]: "here" });
      }
      const [r] = routines(p.mac, b.id);
      if (how === "late backup") assert.ok(r.armed === undefined && r.nextAt! > p.clock.ms, "the reset it knew has passed: the tool is asked for the next");
      else assert.deepEqual([r.armed, r.nextAt], [true, due], how);
    } finally {
      await p.end();
    }
  }
});

test("What would break as a bot wakes is refused as the copy is made, and set aside where such a backup is there already", async () => {
  const p = await backed();
  try {
    const b: Bot = await p.srv.make();
    const real = p.servers.rpcVia;
    let change: (x: MoveBundle) => unknown = () => {};
    p.servers.rpcVia = async (id, m, x) => {
      const got = (await real(id, m, x)) as BotCopy;
      if (m === "move.copy" && !got.same) change(got.bundle);
      return got;
    };
    const chat = b.threadId;
    const wrong: ((x: MoveBundle) => unknown)[] = [
      (x) => (x.bots[0].folders = 5 as never), (x) => (x.bots[0].folders = [{}] as never), (x) => (x.bots[0].name = 5 as never), (x) => (x.bots[0].face = null as never),
      (x) => (x.items[chat] = [null] as never), (x) => (x.items[chat] = {} as never), (x) => (x.items = [] as never),
      (x) => (x.kit = 5 as never), (x) => (x.kit = { [b.id]: "x" }), (x) => (x.memory = null as never), (x) => (x.memory = { [b.id]: 5 }), (x) => (x.work = [null] as never), (x) => (x.threads[0].usage = 5 as never),
    ];
    for (const [i, w] of wrong.entries()) {
      change = w;
      assert.equal((await p.servers.backUp({ id: SRV }))[0].error, "harbor sent something that isn't a backup, so it wasn't kept.", String(i));
      assert.equal(p.copies(b.id).length, 0);
    }
    // One from a Liner Code that didn't look.
    change = wrong[0];
    const { sound } = p.mac.bots.move;
    p.mac.bots.move.sound = () => {};
    await p.servers.backUp({ id: SRV });
    p.mac.bots.move.sound = sound;
    assert.equal(p.copies(b.id).length, 1);
    p.net.up = false;
    await assert.rejects(forget(p, { [b.id]: "here" }), { message: "The newest backup of Rook is damaged, so it was set aside and nothing else was changed. There is no other copy of it here." });
    assert.deepEqual([p.copies(b.id).length, p.servers.has(SRV)], [0, true]);
  } finally {
    await p.end();
  }
});

test("Nothing a program says of itself reaches the person where a bot couldn't come back, and a full disk is said only of a full disk", async () => {
  const p = await backed();
  const quiet = console.error;
  console.error = () => {};
  try {
    const b = await p.mac.make();
    await p.moved(b.id);
    await p.met();
    p.net.up = false;
    const code = (c: string) => Object.assign(new Error(`${c}: no, open '/Users/me/.liner-code/bots/x'`), { code: c, syscall: "open" });
    const odd = "Something in the backup couldn't be taken in on this Mac, so nothing came back from it.";
    const real = p.mac.bots.kit.unpack;
    for (const [e, want] of [
      [code("ENOTDIR"), "What is in the backup couldn't be read or written on this Mac, so nothing came back from it."],
      [code("EDQUOT"), "There isn't enough room on this Mac for the files of Rook, so it stays on harbor."],
      [new TypeError("Cannot read properties of null (reading 'name')"), odd],
      [new Error("A bot here is called Rook already. Rename one of them first."), "A bot here is called Rook already. Rename one of them first."],
    ] as const) {
      p.mac.bots.kit.unpack = () => {
        throw e;
      };
      await assert.rejects(forget(p, { [b.id]: "here" }), { message: want });
      assert.equal(p.mac.store.bot(b.id).lives?.state, "gone");
    }
    p.mac.bots.kit.unpack = real;
    assert.equal(restoreError(code("ENOSPC")).message, "This Mac's disk is full, so nothing came back from the backup.");
    // Wrapped in words of its own on the way, as what comes beside the bundle is.
    assert.equal(restoreError(new Error("x is not iterable", { cause: new TypeError("x is not iterable") })).message, odd);
    await forget(p, { [b.id]: "here" });
    assert.ok(awakeOn(p.mac, b.id));
  } finally {
    console.error = quiet;
    await p.end();
  }
});

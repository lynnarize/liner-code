/*
  The backups over a real tunnel (servers.ts pingLink): the Mac's own Servers and the stand-in ssh of servers-fake.ts. A server that answers has its
  bots copied with nobody asking, that is waited for by nothing else, one that dies between two pages leaves no half file, and no window reaches
  what is only between the two engines.
*/
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { MoveState } from "../../contracts/src/index.ts";
import { BotBackups } from "../src/bot-backups.ts";
import { startServer } from "../src/server.ts";
import { rig, until } from "./always-on-rig.ts";
import { dropAnswer } from "./servers-fake.ts";

/** Ada on the server, moved by the person, with the backups wired as main.ts wires them. */
async function there() {
  const r = await rig({ bots: ["Ada"] });
  r.keeper.stop();
  const id = await r.add();
  const clock = { ms: Date.now() };
  const backups = new BotBackups({ store: r.store, servers: r.servers, move: r.e.bots.move, emit: (e) => r.store.emit(e), now: () => clock.ms, log: () => {} });
  const calls = () => readFileSync(join(r.f.liner, "calls.jsonl"), "utf8").trim().split("\n").map((l) => (JSON.parse(l) as { method: string }).method);
  const move = async () => {
    const m = await r.servers.move({ botId: r.id("Ada"), serverId: id, dir: "to" });
    await until(() => (r.moves().find((x) => x.id === m.id) as MoveState).step === "done", 10_000, "the move");
  };
  const dir = join(r.f.macLiner, "backups", r.id("Ada"));
  return { ...r, r, id, clock, backups, calls, move, files: () => (existsSync(dir) ? readdirSync(dir) : []), of: () => r.servers.backups({}).find((b) => b.botId === r.id("Ada")), end: () => (backups.stop(), r.end()) };
}

test("A server that answers has its bots copied by itself, page after page, and again only a day later", async () => {
  const t = await there();
  try {
    await t.move();
    t.r.servers.copies = t.backups;
    await until(() => t.files().length === 1, 10_000, "the backup");
    await until(() => !t.of()?.copying, 5000, "its end");
    assert.deepEqual([t.of()?.at, t.of()?.error, t.calls().filter((m) => m.startsWith("move.copy"))], [t.clock.ms, undefined, ["move.copy", "move.copyChats", "move.copyChats", "move.copyChats"]]);
    const pings = t.calls().filter((m) => m === "server.facts").length;
    await until(() => t.calls().filter((m) => m === "server.facts").length > pings + 3, 5000, "more pings");
    assert.equal(t.calls().filter((m) => m === "move.copy").length, 1);
    t.clock.ms += 25 * 3_600_000;
    await until(() => t.of()?.at === t.clock.ms, 5000, "asked again a day later");
    assert.equal(t.files().length, 1);
  } finally {
    t.end();
  }
});

test("A server that dies between two pages leaves no half file, and the pings go on while a copy hangs", async () => {
  const t = await there();
  try {
    await t.move();
    dropAnswer(t.f.liner, "move.copyChats", "before");
    t.r.servers.copies = t.backups;
    await until(() => t.of()?.error, 10_000, "the copy to fail");
    assert.deepEqual([t.files(), t.of()?.at], [[], undefined]);
    assert.match(t.of()!.error!, /^harbor (?:can't be reached right now|stopped answering)\.$/);
    // One that never ends holds up no ping, no list and no other call.
    const real = t.r.servers.rpcVia.bind(t.r.servers);
    let hung = false;
    t.r.servers.rpcVia = (id, m, p, ms) => (m === "move.copy" ? ((hung = true), new Promise(() => {})) : real(id, m, p, ms));
    t.clock.ms += 3_600_000;
    await until(() => hung, 5000, "the next try");
    const pings = t.calls().filter((m) => m === "server.facts").length;
    await until(() => t.calls().filter((m) => m === "server.facts").length > pings + 3, 5000, "the pings to go on");
    assert.deepEqual((await t.r.servers.bots({ id: t.id })).map((b) => b.name), ["Ada"]);
  } finally {
    t.end();
  }
});

test("A window can't ask a server for a copy of a bot, over its own port or through the Mac: only the Mac's engine can", async () => {
  const t = await there();
  const token = "liner-test";
  const s = await startServer({ store: t.store, api: t.e.api, token, port: 0, snapshot: async () => ({}) as never });
  try {
    for (const method of ["move.copy", "move.copyChats"]) {
      const res = await fetch(`http://127.0.0.1:${s.port}/rpc`, { method: "POST", headers: { "content-type": "application/json", "x-liner-token": token, "x-liner-engine": "1" }, body: JSON.stringify({ method, params: { botId: t.id } }) });
      assert.deepEqual(await res.json(), { ok: false, error: "That is only between two of your computers." });
    }
  } finally {
    (s as { close?: () => void }).close?.();
    t.end();
  }
});

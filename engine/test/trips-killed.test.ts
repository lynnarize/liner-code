/*
  A trip with one of the two engines killed at each write it makes to its disk, right before it and right after: whatever the write, the
  session ends on one computer with the same files, the work done once, and nothing left on the server. Both engines are real, on the disks
  the killed one left (trips-rig.ts). About two minutes each.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tripOpen } from "../../contracts/src/index.ts";
import { tick, until } from "./bots-stand-in.ts";
import { crashAt, rig, step, think } from "./trips-rig.ts";

/**
  A session whose turn was cut on the Mac, both computers' disks saved: sent from there again and again, with one engine killed at one
  write. The work is one file, made by whoever gets to it first.
*/
async function cut(t: { after(f: () => unknown): void }) {
  const r = await rig(t, { begin: 30 });
  await r.mac.call("settings.save", { continueAfterRestart: false });
  const made: string[] = [];
  r.f.work = async ({ sink, signal, side, cwd, n }) => {
    if (side === "mac" && n === 1) {
      writeFileSync(join(cwd, "a.txt"), "changed here\n");
      await step(sink, signal, "npm test");
      return think(signal);
    }
    if (existsSync(join(cwd, "made.txt"))) return sink.text("It is made already.");
    await step(sink, signal, "make it", () => (writeFileSync(join(cwd, "made.txt"), "made once\n"), made.push(side)));
    sink.text("Made it.");
  };
  const id = await r.session();
  await until(() => r.items(id).some((x) => x.kind === "tool" && x.status === "done"), "the step");
  await r.mac.runtime.cutBetween(id, { ms: 5000, at: "now" });
  const saved = r.save(true);
  /** The same leaving with one engine killed at its `n`th write, and the person bringing it back however it stands. */
  const go = async (who: "mac" | "server", n: number, when: "before" | "after") => {
    r.restartServer(saved);
    r.restartMac(saved);
    made.length = 0;
    r.link.calls.length = 0;
    const at = crashAt(who === "mac" ? r.mac.store : r.server.store, n, when);
    await r.mac.call("trips.send", { threadId: id }).catch(() => {});
    /** No trip of it is under way, from the press on. */
    const rest = () => !r.thread(id).lives && !r.mac.store.trips.some((x) => x.threadId === id && (x.step === "packing" || tripOpen(x)));
    const settled = () => ["home", "aside", "kept"].includes(r.trip(id)?.step ?? "") && !r.thread(id).lives;
    // Called back once it is there and has begun, or as the crash left it.
    await until(() => at.dead || settled() || r.guest(id)?.status === "done", "it to get somewhere", 1500);
    if (!at.dead && !settled()) await r.mac.call("trips.back", { threadId: id }).catch(() => {});
    await until(() => at.dead || settled(), "it to come back", 1500);
    const again = async () => {
      await new Promise((ok) => setTimeout(ok, 60));
      if (who === "mac") r.restartMac();
      else r.restartServer();
      // Pressed for as long as it is away. One that still got ready to go as the server was killed goes on to it once it is back, and is called home after that: it is at rest only when no step of a trip is under way.
      for (let i = 0; i < 2500 && !rest(); i++) {
        if (r.thread(id).lives && i % 25 === 0) await r.mac.call("trips.back", { threadId: id }).catch(() => {});
        await tick(10);
      }
      assert.ok(rest(), `it to come back: ${JSON.stringify(r.trip(id))}`);
    };
    let back = at.dead;
    if (back) await again();
    // The last write, that the server was told, comes after the session is home: an engine killed there starts again as any other.
    await until(() => (at.dead && !back) || !r.trip(id)?.owes, "nothing to be owed", 2500);
    if (at.dead && !back) (back = true), await again();
    await until(() => !r.trip(id)?.owes, "nothing to be owed", 2500);
    await r.quiet(id);
    // Where it was cut and nothing took it up (carrying on is off in Settings here), the person's own press does.
    if (!existsSync(join(r.dir, "made.txt"))) {
      await r.mac.call("thread.send", { id, text: "Go on" });
      await until(() => existsSync(join(r.dir, "made.txt")), "the work to be done here", 1500);
      await r.quiet(id);
    }
    return { died: at.dead, made: made.length };
  };
  const every = async (who: "mac" | "server") => {
    let tried = 0;
    for (let n = 1; ; n++) {
      let died = false;
      for (const when of ["before", "after"] as const) {
        const say = `${who}, write ${n}, killed ${when} it`;
        // Whatever ends it, an error of an engine's too, says at which write and how the session stood.
        const x = await go(who, n, when).catch((e: Error) => assert.fail(`${say}: ${e.stack ?? e}\ntrip ${JSON.stringify(r.trip(id))}\nthere ${JSON.stringify(r.guest(id)?.guest)}\nlast calls ${r.link.calls.slice(-8).join(" ")}`));
        assert.deepEqual(r.f.twice, [], say);
        assert.equal(r.read("made.txt"), "made once\n", say);
        assert.equal(r.read("a.txt"), "changed here\n", say);
        assert.equal(r.items(id).filter((y) => y.kind === "user" && y.text === "Do the work").length, 1, say);
        // That the very step it was killed in had ended may be lost, as with any crash: then the turn after it finds the work done, or, called
        // back before there was one, that turn's changes name the file.
        assert.ok(r.items(id).some((y) => (y.kind === "tool" && y.title === "Run make it" && y.status === "done") || (y.kind === "text" && y.text === "It is made already.") || (y.kind === "checkpoint" && y.turn > 1 && y.files.some((f) => f.path === "made.txt"))), `${say}: the chat says what was done`);
        assert.equal(x.made, 1, `${say}: it was done once`);
        assert.equal(r.server.store.threads.length, 0, `${say}: the server let go of it`);
        if (x.died) (died = true), tried++;
      }
      if (!died) return tried;
    }
  };
  return { r, every };
}

test("The server killed at any write of a trip ends in the same files and the same chat, and the session never runs twice", { timeout: 600_000 }, async (t) => {
  const { every } = await cut(t);
  const tried = await every("server");
  assert.ok(tried >= 14, `${tried} crashes`);
});

test("The Mac killed at any write of a trip ends in the same files and the same chat, and the session never runs twice", { timeout: 600_000 }, async (t) => {
  const { every } = await cut(t);
  const tried = await every("mac");
  assert.ok(tried >= 14, `${tried} crashes`);
});

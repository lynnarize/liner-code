/*
  The real engine in server mode (LINER_SERVER=1), installed and started by the six steps through the stand-in ssh
  (servers-fake.ts) from the package packed on the fly from this repo, reached through the tunnel, and a bot moved to it and
  back with both engines' own move halves (bot-move.ts), the Mac's through its api as the app calls it.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Bot, EngineEvent, MoveBundle, MovePlan, MoveProject, MoveState, ServerRun } from "../../contracts/src/index.ts";
import { fileSha256, Servers, stageServer, tarFolder, type MoveSide } from "../src/servers.ts";
import { VERSION } from "../src/version.ts";
import { boot, fake, face, git, repo } from "./bots-stand-in.ts";
import { fakeServerSsh, until } from "./servers-fake.ts";

/** The Mac engine's own half of moves, through its api as the app's calls go. */
const macSide = (call: <T>(method: string, params: unknown) => Promise<T>): MoveSide => ({
  plan: (p) => call<MovePlan>("move.plan", p),
  prepare: (p: { projects: MoveProject[] }) => call("move.prepare", p),
  out: (p) => call<MoveBundle>("move.out", p),
  adopt: (p) => call<{ adopted: string[] }>("move.adopt", p),
  gone: (p) => call("move.gone", p),
  live: (p) => call("move.live", p),
  holds: (p) => call("move.holds", p),
  keep: (p) => call("move.keep", p),
  disown: (p) => call("move.disown", p),
  letGo: (p) => call("move.letGo", p),
});

/** The package packed now from this repo, never one an earlier release left in dist (servers.ts serverPackage would take that first). */
async function packed() {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), "lc-srv-pack-")));
  const file = join(tmp, "server.tgz");
  await tarFolder(stageServer(join(tmp, "server")), file);
  return { file, version: VERSION, sha256: fileSha256(file) };
}

test("The real engine in server mode is installed, started and reached through the tunnel, its events stream through the proxy, and a bot moves there and back", { timeout: 240_000 }, async (t) => {
  const f = fakeServerSsh();
  // Claude Code faked on this Mac only: the bot is made here; the server's engine finds its own tools, as a real one does.
  const fk = fake();
  t.after(() => fk.restore());
  const e = boot(realpathSync(mkdtempSync(join(tmpdir(), "lc-srv-mac-"))));
  const events: EngineEvent[] = [];
  const s = new Servers({ home: e.home, env: f.env, move: { ...macSide(e.call), reclaim: (p) => e.bots.move.reclaim(p), freeze: (p) => e.bots.move.freeze(p), own: (p) => e.bots.move.own(p), remove: (p) => e.bots.move.remove(p) }, emit: (x) => events.push(x), zone: "UTC", package: packed, retryMs: { first: 200, max: 1000 }, waits: { upMs: 60_000, pollMs: 500 } });
  t.after(() => (s.stop(), f.cleanup()));
  // Installed with the repo's node_modules linked in.
  const { runId } = s.add({ target: "harbor" });
  const run = await until(() => ((r: ServerRun) => (r.serverId || r.problem ? r : undefined))(s.run({ runId })), 180_000, "the run");
  assert.ok(run.serverId, run.problem?.message);
  const id = run.serverId;
  const facts = await s.facts({ id });
  assert.equal(facts.stale, false);
  assert.equal(facts.facts?.zone, "UTC");
  // No TCP listener of the server's own is reached: only the socket, through the tunnel.
  assert.ok(readFileSync(join(f.liner, "token"), "utf8").trim().length >= 32);

  // Its events through the proxy, as the window reads them.
  const { createServer } = await import("node:http");
  const door = createServer((req, res) => {
    const m = /^\/remote\/([^/]+)\/([^?]*)/.exec(req.url ?? "");
    if (m) s.proxy(req, res, m[1], m[2]);
    else res.writeHead(404).end();
  });
  await new Promise<void>((r) => door.listen(0, "127.0.0.1", r));
  t.after(() => door.close());
  const port = (door.address() as { port: number }).port;
  const hello = await new Promise<string>((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path: `/remote/${id}/events` }, (res) => {
      res.once("data", (c: Buffer) => (resolve(c.toString("utf8").split("\n")[0]), req.destroy()));
    });
    req.on("error", reject);
    req.end();
  });
  assert.equal((JSON.parse(hello) as { type: string }).type, "hello");

  // A bot with a project whose origin the server can clone (a bare repository on this computer).
  const dir = await repo();
  const bare = join(realpathSync(mkdtempSync(join(tmpdir(), "lc-srv-origin-"))), "app.git");
  execFileSync("git", ["clone", "-q", "--bare", dir, bare]);
  await git(dir, "remote", "add", "origin", bare);
  await e.call("project.add", { path: dir });
  const bot = await e.call<Bot>("bots.create", { name: "Keel", face, agent: "@claude:claude-opus-5-5", job: "Look after the tests." });
  // A new server has no Claude Code, so the bot stays; installed and signed in there (a stand-in), it can go at once, with nothing else pressed.
  assert.equal((await s.planMove({ botId: bot.id, serverId: id, dir: "to" })).why, "Claude Code isn't on harbor yet. Install it in Where bots live first, then move Keel.");
  mkdirSync(join(f.remoteHome, ".local", "bin"), { recursive: true });
  mkdirSync(join(f.remoteHome, ".claude"));
  writeFileSync(join(f.remoteHome, ".claude", ".credentials.json"), "{}");
  writeFileSync(join(f.remoteHome, ".local", "bin", "claude"), '#!/bin/sh\ncase "$1" in\n--version) echo "2.9.0 (Claude Code)";;\nauth) echo \'{"loggedIn":true}\';;\n*) exit 1;;\nesac\n', { mode: 0o755 });
  const plan = await s.planMove({ botId: bot.id, serverId: id, dir: "to" });
  assert.ok(plan.can, plan.why);
  assert.equal(plan.signIn, undefined);
  const m = await s.move({ botId: bot.id, serverId: id, dir: "to" });
  const done = await until(() => s.moves().find((x: MoveState) => x.id === m.id && (x.step === "done" || x.step === "failed" || x.step === "stuck")), 60_000, "the move");
  assert.equal(done.step, "done", done.error);
  assert.ok((await s.bots({ id })).some((b) => b.id === bot.id), "the bot lives on the server");
  assert.equal(e.store.bots.find((b) => b.id === bot.id)?.lives?.state, "gone");
  const back = await s.move({ botId: bot.id, serverId: id, dir: "from" });
  const home = await until(() => s.moves().find((x: MoveState) => x.id === back.id && (x.step === "done" || x.step === "failed" || x.step === "stuck")), 60_000, "the move back");
  assert.equal(home.step, "done", home.error);
  assert.ok(!(await s.bots({ id })).some((b) => b.id === bot.id));
});

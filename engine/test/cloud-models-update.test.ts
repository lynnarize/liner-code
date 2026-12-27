/*
  This Mac's Liner Code put on a computer that has an older one (engine/src/ssh-env.ts update): copied whatever version is there, the old one
  stopped and the new one started on the pairing it has, with its sessions and their numbering carried on; refused while a session works there,
  by what this Mac knows and by that computer's own word; and at Instabox, woken for it, kept awake meanwhile and let go of after. Against the
  stand-ins of ssh-env-fake.ts and instabox-fake.ts, with this repo's own headless on the other end; nothing reaches a real server.
  Run with `node --test engine/test/cloud-models-update.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { SshRun } from "../../contracts/src/index.ts";
import { Computers } from "../src/computers.ts";
import { quitScript, SshEnv } from "../src/ssh-env.ts";
import { Store } from "../src/store.ts";
import { VERSION } from "../src/version.ts";
import { instaboxRig } from "./instabox-fake.ts";
import { until } from "./servers-fake.ts";
import { fakeSsh, tarball } from "./ssh-env-fake.ts";
import { tmpdir } from "./temp.ts";

const ended = (envs: SshEnv, runId: string) => until(() => ((r: SshRun) => (r.computerId || r.problem ? r : undefined))(envs.run(runId)), 90_000, "the run to end");
const json = (file: string) => JSON.parse(readFileSync(file, "utf8")) as Record<string, never>;

test("Liner Code is updated on a server with its pairing, its keys and its sessions kept, and what it sends after is still taken", { timeout: 180_000 }, async (t) => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-update-")));
  const store = new Store(home);
  store.setSettings({ endpoints: [{ id: "or", label: "OpenRouter", url: "https://openrouter.example.invalid/v1", protocol: "chat", models: ["m"] }] });
  const pack = tarball(home, VERSION);
  const computers = new Computers({ store, key: () => "or-key-123456", door: () => ({ on: false, port: 0 }), env: { HOME: home }, pack, inboxWaitMs: 500 });
  const fake = fakeSsh();
  let ahead = 0;
  const envs = new SshEnv({ computers, store, env: fake.env, log: () => {}, now: () => Date.now() + ahead });
  const L = join(fake.remoteHome, ".liner-headless");
  const pid = () => json(join(L, "headless.json")).pid as number;
  t.after(() => {
    envs.stop();
    try {
      process.kill(pid(), "SIGTERM");
    } catch {
      // gone
    }
  });
  const id = (await ended(envs, envs.add("devbox").runId)).computerId!;
  assert.ok(id);
  await until(() => Boolean(computers.list()[0].facts?.tools?.length), 30_000, "what it can run");
  computers.update(id, { access: "edits", name: "My box" });
  // Nothing runs there, as OpenCode can't be fetched in a test: the session is made all the same, and says so.
  const begun = async (text: string) => {
    const m = (await computers.startFor({ computerId: id, message: text, title: text, folder: "tide" }))!;
    await until(() => store.timeline(m.id).some((x) => x.kind === "error") && store.thread(m.id).status === "error", 30_000, `${text} to come back`);
    return m.id;
  };
  const one = await begun("First");
  // Written down there a moment after this Mac answered.
  const said = () => json(join(L, "reporter.json")) as unknown as { epoch: string; acked: number };
  await until(() => said().acked > 0, 10_000, "its numbering to be kept");
  const was = { pid: pid(), pairing: readFileSync(join(L, "pairing.json"), "utf8"), said: said() };

  store.patchThread(one, { status: "running" });
  assert.throws(() => envs.update(id), /A session works on My box now, and an update would end its turn/);
  store.patchThread(one, { status: "waiting" });
  assert.throws(() => envs.update(id), /A session works on My box now/, "one that waits for an answer would end as well");
  assert.equal(pid(), was.pid);
  // Its sessions as they stand here say nothing of a computer that is silent: it is asked itself, which has none at work.
  ahead = 10 * 60_000;

  const { runId } = envs.update(id);
  assert.equal(envs.update(id).runId, runId, "pressed twice it is the one run");
  ahead = 0;
  store.patchThread(one, { status: "error" });
  const run = await ended(envs, runId);
  assert.equal(run.problem, undefined, JSON.stringify(run));
  assert.equal(run.computerId, id);
  assert.deepEqual(run.steps.map((s) => s.state), ["done", "done", "done", "done", "done", "done"]);
  assert.match(run.steps.find((s) => s.key === "copy")!.fact!, /checksum matches/, "copied though that version was there");
  assert.equal(run.steps.find((s) => s.key === "pair")!.fact, "Already paired with this Mac");
  assert.equal(readFileSync(join(fake.remoteHome, "npm-calls.jsonl"), "utf8").trim().split("\n").length, 2);
  assert.notEqual(pid(), was.pid, "another one runs there now");
  assert.throws(() => process.kill(was.pid, 0), "and the old one doesn't");
  assert.equal(readFileSync(join(L, "pairing.json"), "utf8"), was.pairing);
  assert.deepEqual([json(join(L, "installed.json")).version, json(join(L, "installed.json")).sha256], [VERSION, createHash("sha256").update(readFileSync(pack)).digest("hex")]);
  assert.deepEqual(computers.list().map((c) => [c.id, c.name, c.access, c.endpoints]), [[id, "My box", "edits", ["or"]]]);
  assert.ok(existsSync(join(L, "keys.json")));
  assert.equal(store.thread(one).title, "First");
  // The same numbering goes on: started again from nothing in it, all of this would read as repeats and be dropped.
  await begun("Second");
  await until(() => said().acked > was.said.acked, 10_000, "it to count on");
  assert.equal(said().epoch, was.said.epoch);
  assert.equal(envs.linkStates()[id].state, "connected");

  // One that stops halfway leaves it running: the Liner there is started again, and calls in once the line holds.
  const mid = pid();
  fake.set({ tunnelDiesMs: 1 });
  const broke = await ended(envs, envs.update(id).runId);
  assert.equal(broke.problem?.kind, "unreachable", JSON.stringify(broke));
  assert.equal(computers.list().length, 1);
  await until(() => {
    try {
      return existsSync(join(L, "headless.json")) && pid() !== mid && process.kill(pid(), 0);
    } catch {
      return false;
    }
  }, 30_000, "it to run there again");
  fake.set({ tunnelDiesMs: undefined });
  await until(() => envs.linkStates()[id].state === "connected", 60_000, "it to call in again");
});

test("One that this Mac can't reach by itself, or that isn't linked to it any more, isn't updated, and says why", { timeout: 60_000 }, async (t) => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-update-")));
  const store = new Store(home);
  const computers = new Computers({ store, key: () => undefined, door: () => ({ on: false, port: 0 }), env: { HOME: home }, pack: tarball(home, VERSION) });
  const fake = fakeSsh();
  const envs = new SshEnv({ computers, store, env: fake.env, log: () => {} });
  t.after(() => envs.stop());
  const port = await envs.openDoor();
  const pair = async (name: string) => ((await (await fetch(`http://127.0.0.1:${port}/computers/v1/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: computers.pairCode(name), name, facts: {} }) })).json()) as { computerId: string }).computerId;
  const bots = await pair("Bot's computer");
  assert.throws(() => envs.update(bots), /can't reach Bot's computer by itself/);
  assert.throws(() => envs.update("c_gone"), /isn't paired/);
  const box = await pair("devbox");
  computers.setSsh(box, { target: "devbox", socket: join(fake.remoteHome, ".liner-headless", "mac.sock") });
  mkdirSync(join(fake.remoteHome, ".liner-headless"), { recursive: true });
  writeFileSync(join(fake.remoteHome, ".liner-headless", "pairing.json"), `${JSON.stringify({ to: "unix:/x", computerId: "c_another", key: "k" }, null, 2)}\n`);
  const run = await ended(envs, envs.update(box).runId);
  assert.match(run.problem!.message, /isn't linked to this Mac any more, so nothing was changed there/);
  assert.equal(run.steps[0].state, "failed");
  assert.ok(!existsSync(join(fake.remoteHome, "npm-calls.jsonl")), "nothing was installed");
  assert.equal(computers.list().length, 2, "it is still in the list");
});

test("The Liner there is asked itself, at the last moment, whether a session works: one that does isn't stopped, nor one that can't tell", () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-quit-")));
  const bin = join(home, ".liner-headless", "app", "node_modules", ".bin");
  mkdirSync(bin, { recursive: true });
  const says = (status: string) => {
    writeFileSync(join(home, "status"), status);
    writeFileSync(join(home, "quits"), "");
    writeFileSync(join(bin, "liner"), `#!/bin/sh\ncase "$1" in status) cat "$HOME/status";; quit) echo quit >> "$HOME/quits"; echo '{"ok":true,"up":false}' > "$HOME/status";; esac\n`);
    chmodSync(join(bin, "liner"), 0o755);
    const r = spawnSync("sh", ["-s"], { input: quitScript(false), env: { HOME: home, PATH: `${join(process.execPath, "..")}:/usr/bin:/bin` }, encoding: "utf8" });
    return [r.stdout.trim(), readFileSync(join(home, "quits"), "utf8").trim()];
  };
  assert.deepEqual(says('{"ok":true,"up":true,"running":["th_a","th_b"]}'), ["LINER busy=2", ""]);
  assert.deepEqual(says('{"ok":false,"error":"Liner headless stopped answering."}'), ["LINER busy=?", ""]);
  assert.deepEqual(says("no such thing"), ["LINER busy=?", ""]);
  assert.deepEqual(says('{"ok":true,"up":true,"running":[]}'), ["LINER quit=1", "quit"]);
  assert.deepEqual(says('{"ok":true,"up":false}'), ["LINER quit=1", ""], "one that doesn't run has nothing to stop");
});

test("At Instabox one that sleeps is woken for its update, kept awake until it is done with nothing else done to it, and let go of", { timeout: 180_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  assert.equal((await r.made())!.done, true);
  const b = r.state().boxes[0];
  const m = [...r.api.machines.values()][0];
  await until(() => r.environments.heardFrom(b.computerId!), 15_000, "it to be heard");
  r.boxes.start();
  await r.boxes.sleep({ id: b.id });
  assert.equal(m.state, "suspended");
  const from = r.api.calls.length;
  const { runId } = r.environments.update(b.computerId!);
  await until(() => r.environments.run(runId).steps[2].state !== "waiting", 60_000, "the copy to begin");
  assert.equal(m.state, "running");
  assert.ok(r.api.calls.slice(from).some((c) => c.method === "PUT" && /activity-leases/.test(c.path)), "held awake");
  await assert.rejects(async () => r.boxes.finish({ id: b.id }), /being updated/);
  await assert.rejects(async () => r.boxes.sleep({ id: b.id }), /being set up/);
  const run = await ended(r.environments as SshEnv, runId);
  assert.equal(run.problem, undefined, JSON.stringify(run));
  assert.equal(run.computerId, b.computerId);
  await until(() => r.api.calls.slice(from).some((c) => c.method === "DELETE" && /activity-leases/.test(c.path)), 10_000, "the lease to be let go of");
  await until(() => r.environments.linkStates()[b.computerId!]?.state === "connected" || r.environments.linkStates()[b.computerId!]?.resting === true, 15_000, "its line as before");
  assert.equal(r.state().boxes[0].setUp, true);
  // Free to sleep again once nothing uses it.
  await r.boxes.sleep({ id: b.id });
  assert.equal(m.state, "suspended");
});

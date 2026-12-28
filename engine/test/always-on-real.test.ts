/*
  Always on with two real engines (engine/src/main.ts), the Mac's and the server's, each a process of its own, through the stand-in ssh
  (servers-fake.ts) and the package packed from this repo: a bot goes there by itself once a server is added with the pop-up's word on it,
  what is written to it on the way arrives, it answers there with the Mac's engine stopped, and its whole chat is back when it is switched off.
  Codex is a small script on both sides that answers what it is asked.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AlwaysOn, Bot, Item, ServerRun, Snapshot } from "../../contracts/src/index.ts";
import { fileSha256, stageServer, tarFolder } from "../src/servers.ts";
import { VERSION } from "../src/version.ts";
import { fakeServerSsh, until } from "./servers-fake.ts";
import { shortTmpdir } from "./temp.ts";

/** Codex speaking its app server: each turn says where it ran and the last line it was asked. */
const codex = (side: string) => `#!${process.execPath}
const args = process.argv.slice(2);
if (args[0] === "--version") { console.log("codex-cli 0.200.0"); process.exit(0); }
if (args[0] === "login") { console.log("Logged in using an API key"); process.exit(0); }
if (args[0] === "debug") { console.log(JSON.stringify({ models: [{ slug: "gpt-test", display_name: "Test", visibility: "list", priority: 1 }] })); process.exit(0); }
if (args[1] === "--help") process.exit(0);
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
const id = "th-" + process.pid;
let n = 0, buf = "";
process.stdin.on("end", () => process.exit(0));
process.stdin.on("data", (d) => {
  buf += d;
  for (let i; (i = buf.indexOf("\\n")) >= 0; ) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    if (m.method === "thread/start" || m.method === "thread/resume") send({ id: m.id, result: { thread: { id } } });
    else if (m.method === "thread/backgroundTerminals/list") send({ id: m.id, result: { data: [] } });
    else if (m.method === "turn/start") {
      const turn = "turn-" + process.pid + "-" + ++n, asked = m.params.input.map((x) => x.text || "").join("\\n").trim().split("\\n").at(-1);
      send({ id: m.id, result: { turn: { id: turn } } });
      setTimeout(() => {
        send({ method: "item/completed", params: { threadId: id, turnId: turn, item: { type: "agentMessage", id: "m" + turn, text: "On the ${side}: " + asked } } });
        send({ method: "turn/completed", params: { threadId: id, turn: { id: turn, status: "completed", items: [] } } });
      }, 200);
    } else if (m.id !== undefined && m.method) send({ id: m.id, result: {} });
  }
});
`;

test("Two real engines: a bot goes to the server by itself with its whole chat, answers there while the Mac's engine is off, and comes back with all of it", { timeout: 300_000 }, async (t) => {
  const f = fakeServerSsh();
  const tmp = realpathSync(mkdtempSync(join(shortTmpdir(), "lc-always-pack-")));
  const pack = join(tmp, "server.tgz");
  await tarFolder(stageServer(join(tmp, "server")), pack);
  assert.ok(VERSION && fileSha256(pack));
  const bin = join(f.root, "mac-bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "codex"), codex("Mac"), { mode: 0o755 });
  mkdirSync(join(f.remoteHome, ".local", "bin"), { recursive: true });
  writeFileSync(join(f.remoteHome, ".local", "bin", "codex"), codex("server"), { mode: 0o755 });
  mkdirSync(join(f.remoteHome, ".codex"));
  writeFileSync(join(f.remoteHome, ".codex", "auth.json"), "{}");

  const token = "t".repeat(32);
  let engine: ChildProcess;
  let port = "";
  let err = "";
  const start = async () => {
    engine = spawn(process.execPath, [join(import.meta.dirname, "..", "src", "main.ts"), "--port", "0"], { env: { ...f.env, PATH: `${bin}:${f.env.PATH}`, LINER_HOME: f.macLiner, LINER_TOKEN: token, LINER_SERVER_PACK: pack, TMPDIR: f.root }, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    engine.stdout!.on("data", (d: Buffer) => void (out += d));
    engine.stderr!.on("data", (d: Buffer) => void (err += d));
    port = await until(() => /LINER_READY \{"port":(\d+)/.exec(out)?.[1], 60_000, "the engine");
  };
  t.after(() => (engine.kill("SIGKILL"), f.cleanup()));
  const call = async <T>(method: string, params: unknown = {}, at = ""): Promise<T> => {
    const r = await fetch(`http://127.0.0.1:${port}${at}/rpc`, { method: "POST", headers: { "content-type": "application/json", "x-liner-token": token }, body: JSON.stringify({ method, params }) });
    const j = (await r.json()) as { ok: boolean; result: T; error?: string };
    if (!j.ok) throw new Error(`${method}: ${j.error}`);
    return j.result;
  };
  await start();
  // As with the screen locked: no look for updates leaves this test.
  await call("maintenance.power", { locked: true });

  const bot = await call<Bot>("bots.create", { name: "Social", face: { shape: "round", tint: "teal" }, agent: "@codex:gpt-test", job: "Plan posts." });
  const texts = async (at = "") => (await call<Item[]>("thread.items", { id: bot.threadId }, at)).flatMap((x) => (x.kind === "user" || x.kind === "text" || x.kind === "botline" ? [x.text] : []));
  await call("thread.send", { id: bot.threadId, text: "Remember the harbour photo." });
  await until(async () => (await texts()).includes("On the Mac: Remember the harbour photo."), 60_000, "its answer here");

  const { runId } = await call<{ runId: string }>("servers.add", { target: "harbor", told: true });
  const added = await until(async () => ((r: ServerRun) => (r.serverId || r.problem ? r : undefined))(await call<ServerRun>("servers.run", { runId })), 180_000, "the server to be added");
  assert.ok(added.serverId, added.problem?.message);
  const at = `/remote/${added.serverId}`;
  const state = () => call<AlwaysOn>("alwaysOn.state");
  const is = async () => (await state()).bots.find((b) => b.id === bot.id);
  // Its own half minute of quiet first.
  await until(async () => (await is())?.is === "moving", 90_000, `it to set out (${JSON.stringify(await state())} ${err.slice(-1500)})`);
  await call("alwaysOn.hold", { botId: bot.id, text: "Are you there?" });
  await until(async () => (await is())?.is === "on", 60_000, `it to be there (${err.slice(-1500)})`);
  await until(async () => (await texts(at)).includes("On the server: Are you there?"), 60_000, `its answer there (${err.slice(-1500)})`);
  const s = await state();
  assert.deepEqual([s.held, s.lacks, s.went?.bots.map((b) => b.name)], [[], undefined, ["Social"]]);
  const there = await texts(at);
  assert.ok(there.includes("Remember the harbour photo.") && there.includes("On the Mac: Remember the harbour photo."), "with all that was said here");
  assert.equal((await call<Snapshot>("state.get")).bots?.find((b) => b.id === bot.id)?.lives?.state, "gone");

  // Asked something, and the Mac goes off before the answer.
  await call("thread.send", { id: bot.threadId, text: "Go on without me" }, at);
  const over = new Promise((r) => engine.once("exit", r));
  engine!.kill("SIGTERM");
  await over;
  await start();
  await call("maintenance.power", { locked: true });
  await until(async () => (await texts(at).catch(() => [] as string[])).includes("On the server: Go on without me"), 60_000, "what it said meanwhile");
  assert.equal((await is())?.is, "on");

  await call("alwaysOn.off", { botId: bot.id });
  await until(async () => (await is())?.is === "here", 60_000, `it to be back (${JSON.stringify(await is())} ${err.slice(-1500)})`);
  const back = await texts();
  for (const x of ["Remember the harbour photo.", "On the Mac: Remember the harbour photo.", "Are you there?", "On the server: Are you there?", "Go on without me", "On the server: Go on without me"]) assert.equal(back.filter((y) => y === x).length, 1, `“${x}” once: ${JSON.stringify(back)}`);
  const mine = (await call<Snapshot>("state.get")).bots?.find((b) => b.id === bot.id);
  assert.deepEqual([mine?.lives, mine?.staysHere], [undefined, true]);
});

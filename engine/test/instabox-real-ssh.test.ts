/*
  The whole of it with a real ssh and a real sshd: the Mac's engine as a process of its own (main.ts), the stand-in for Instabox's API
  (instabox-fake.ts), and a machine that is this computer behind an sshd of the test's own on 127.0.0.1, which trusts only certificates its
  authority signed and shows a host key that authority signed, refuses to forward anything, as Instabox's gateway refuses it from there to
  here, and gives every command a home of its own in the test's folder. The engine there is this repo's, installed by the app's own steps,
  and a bot on it answers through a scripted Codex. Nothing reaches Instabox, ~/.ssh or any account. Skipped where no sshd can run.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { userInfo } from "node:os";
import { join } from "node:path";
import type { Bot, InstaboxState, Item } from "../../contracts/src/index.ts";
import { fileSha256, stageServer, tarFolder } from "../src/servers.ts";
import { VERSION } from "../src/version.ts";
import { face } from "./bots-stand-in.ts";
import { fakeInstabox, KEY } from "./instabox-fake.ts";
import { fakeSsh, tarball } from "./ssh-env-fake.ts";
import { fakeServerSsh, until } from "./servers-fake.ts";

const SSHD = "/usr/sbin/sshd";

/** Codex as a small script speaking its app server: every turn says one sentence with what it was told last. */
const codex = `#!${process.execPath}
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
      const turn = "turn-" + process.pid + "-" + ++n, text = m.params.input.map((x) => x.text || "").join("\\n");
      send({ id: m.id, result: { turn: { id: turn } } });
      send({ method: "item/completed", params: { threadId: id, turnId: turn, item: { type: "agentMessage", id: "m" + turn, text: /tide/.test(text) ? "The tide fix is safe." : "Good morning." } } });
      send({ method: "turn/completed", params: { threadId: id, turn: { id: turn, status: "completed", items: [] } } });
    } else if (m.id !== undefined && m.method) send({ id: m.id, result: {} });
  }
});
`;

test("With a real ssh: a computer is made and set up, a bot there answers, it sleeps, a message wakes it, and it is deleted", { timeout: 400_000, skip: existsSync(SSHD) && process.platform === "darwin" ? false : "no sshd to run here" }, async (t) => {
  const f = fakeServerSsh();
  const h = fakeSsh();
  const states = join(f.root, "states.json");
  const all: Record<string, string> = {};
  const d = join(f.root, "sshd");
  mkdirSync(d);
  const keygen = (...a: string[]) => execFileSync("ssh-keygen", ["-q", ...a], { stdio: ["ignore", "ignore", "pipe"] });
  keygen("-t", "ed25519", "-N", "", "-f", join(d, "ca"));
  keygen("-t", "ed25519", "-N", "", "-f", join(d, "host"));
  keygen("-s", join(d, "ca"), "-I", "gateway", "-h", "-n", "127.0.0.1", join(d, "host.pub"));
  const user = userInfo().username;
  const port = await new Promise<number>((ok) => {
    const s = createServer().listen(0, "127.0.0.1", () => ((p) => s.close(() => ok(p)))((s.address() as { port: number }).port));
  });
  const api = await fakeInstabox({
    onState: (m) => writeFileSync(states, JSON.stringify(((all[m.id] = m.state), all))),
    connect: (m, publicKey) => {
      writeFileSync(join(d, "user.pub"), `${publicKey}\n`);
      keygen("-s", join(d, "ca"), "-I", m.id, "-n", m.id, "-V", "+10m", join(d, "user.pub"));
      return { host: "127.0.0.1", port, username: user, certificate: readFileSync(join(d, "user-cert.pub"), "utf8").trim(), hostTrust: { type: "ca", publicKey: readFileSync(join(d, "ca.pub"), "utf8").trim(), principals: ["127.0.0.1"] } };
    },
  });
  // The machine: a command runs in its own home while it runs, and ends as it pauses.
  const machine = join(d, "machine");
  writeFileSync(
    machine,
    `#!${process.execPath}
const fs = require("fs"), { spawn } = require("child_process");
const runs = () => Object.values(JSON.parse(fs.readFileSync(${JSON.stringify(states)}, "utf8"))).includes("running");
if (!runs()) process.exit(255);
const c = spawn("sh", ["-c", process.env.SSH_ORIGINAL_COMMAND], { stdio: "inherit", env: { HOME: ${JSON.stringify(f.remoteHome)}, PATH: ${JSON.stringify(`${f.remoteBin}:/usr/bin:/bin`)}, USER: ${JSON.stringify(user)}, LINER_OPENCODE_RELEASES: "http://127.0.0.1:9" } });
c.on("close", (x) => process.exit(x == null ? 1 : x));
setInterval(() => { try { if (runs()) return; } catch { return; } c.kill("SIGKILL"); process.exit(255); }, 50);
process.on("SIGHUP", () => { c.kill("SIGKILL"); process.exit(1); });
`,
    { mode: 0o755 },
  );
  // A principal is the machine's id, as Instabox signs it: known here only as those the API made.
  const principals = join(d, "principals");
  writeFileSync(principals, "");
  writeFileSync(
    join(d, "sshd_config"),
    [`Port ${port}`, "ListenAddress 127.0.0.1", `HostKey "${join(d, "host")}"`, `HostCertificate "${join(d, "host-cert.pub")}"`, `TrustedUserCAKeys "${join(d, "ca.pub")}"`, `AuthorizedPrincipalsFile "${principals}"`, "AuthorizedKeysFile none", "PasswordAuthentication no", "KbdInteractiveAuthentication no", "UsePAM no", "StrictModes no", "PidFile none", "DisableForwarding yes", "PrintMotd no", `ForceCommand "${machine}"`, ""].join("\n"),
  );
  const sshd = spawn(SSHD, ["-D", "-e", "-f", join(d, "sshd_config")], { stdio: ["ignore", "ignore", "pipe"] });
  let sshdSaid = "";
  sshd.stderr.on("data", (b: Buffer) => void (sshdSaid += b));

  // Its npm is the server's for one package and the headless's for the other, as in instabox-fake.ts; its Codex a script.
  writeFileSync(join(f.remoteBin, "npm-server"), readFileSync(join(f.remoteBin, "npm")));
  writeFileSync(join(f.remoteBin, "npm"), `#!/bin/sh\ncase "$*" in *--prefix*) exec ${process.execPath} ${join(h.remoteBin, "npm")} "$@";; esac\nexec ${process.execPath} ${join(f.remoteBin, "npm-server")} "$@"\n`, { mode: 0o755 });
  mkdirSync(join(f.remoteHome, ".local", "bin"), { recursive: true });
  writeFileSync(join(f.remoteHome, ".local", "bin", "codex"), codex, { mode: 0o755 });
  mkdirSync(join(f.remoteHome, ".codex"));
  writeFileSync(join(f.remoteHome, ".codex", "auth.json"), "{}");

  const pack = join(f.root, "server.tgz");
  await tarFolder(stageServer(join(f.root, "server")), pack);
  assert.ok(fileSha256(pack));
  const token = "t".repeat(32);
  const engine = spawn(process.execPath, [join(import.meta.dirname, "..", "src", "main.ts"), "--port", "0"], { env: { HOME: f.macHome, PATH: "/usr/bin:/bin", TMPDIR: f.root, LINER_HOME: f.macLiner, LINER_TOKEN: token, LINER_SERVER_PACK: pack, LINER_HEADLESS_PACK: tarball(f.root, VERSION), LINER_INSTABOX_URL: api.url }, stdio: ["pipe", "pipe", "pipe"] });
  let out = "";
  let err = "";
  engine.stdout.on("data", (b: Buffer) => void (out += b));
  engine.stderr.on("data", (b: Buffer) => void (err += b));
  t.after(() => {
    engine.kill("SIGKILL");
    sshd.kill("SIGKILL");
    api.close();
    try {
      process.kill((JSON.parse(readFileSync(join(f.remoteHome, ".liner-headless", "headless.json"), "utf8")) as { pid: number }).pid, "SIGKILL");
    } catch {
      // never started
    }
    f.cleanup();
    rmSync(join(h.bin, ".."), { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  const at = await until(() => /LINER_READY \{"port":(\d+)/.exec(out)?.[1], 60_000, "the engine");
  const call = async <T>(method: string, params: unknown = {}, base = ""): Promise<T> => {
    const r = await fetch(`http://127.0.0.1:${at}${base}/rpc`, { method: "POST", headers: { "content-type": "application/json", "x-liner-token": token }, body: JSON.stringify({ method, params }) });
    const j = (await r.json()) as { ok: boolean; result: T; error?: string };
    if (!j.ok) throw new Error(`${method}: ${j.error}`);
    return j.result;
  };
  await call("instabox.key", { key: KEY });
  // The one principal the machine will have is known before it is asked for: the stand-in counts them.
  writeFileSync(principals, "m_abcdefghijklmnopqrstuvwxya\n");
  await call("instabox.make", { name: "cloud", size: "medium", staysOn: false });
  const state = await until(async () => ((s) => (s.run?.done || s.run?.problem ? s : undefined))(await call<InstaboxState>("instabox.state")), 240_000, "it to be set up");
  assert.equal(state.run?.problem, undefined, `${JSON.stringify(state.run)}\n${sshdSaid.slice(-1500)}\n${err.slice(-1500)}`);
  const box = state.boxes[0];
  assert.equal(box.setUp, true);
  assert.equal(state.run!.steps[3].fact, "Codex");
  assert.ok(existsSync(join(f.liner, "run", "engine.sock")));
  assert.equal(statSync(join(f.remoteHome, ".liner-headless", "mac.sock")).mode & 0o777, 0o600);

  // A bot made there answers there.
  const there = `/remote/${box.serverId}`;
  const bot = await call<Bot>("bots.create", { name: "Keel", face, agent: "@codex:gpt-test", job: "Look after the tests." }, there);
  const texts = async () => (await call<{ items: Item[] }>("thread.load", { id: bot.threadId }, there)).items.flatMap((x) => (x.kind === "text" ? [x.text] : []));
  await call("thread.send", { id: bot.threadId, text: "Is the tide fix safe to land?" }, there);
  await until(async () => (await texts()).some((x) => x.includes("The tide fix is safe.")), 90_000, `the bot's answer\n${err.slice(-1500)}`);
  // Made there a moment ago, it is on no list of this Mac's yet: the computer is asked before anything is deleted.
  await assert.rejects(call("instabox.delete", { id: box.id, name: "cloud" }), /A bot lives on cloud/);
  await assert.rejects(call("instabox.forget", { id: box.id }), /A bot lives on cloud/);

  // Let sleep by the person, its chat is still there to read, and nothing of that wakes it.
  const slept = await call<{ stands: string }>("instabox.sleep", { id: box.id });
  assert.equal(slept.stands, "asleep");
  assert.ok((await texts()).some((x) => x.includes("The tide fix is safe.")));
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal([...api.machines.values()][0].state, "suspended");
  assert.deepEqual(api.woken, []);
  // A message does, and is answered.
  await call("thread.send", { id: bot.threadId, text: "Good morning" }, there);
  await until(async () => (await texts()).some((x) => x.includes("Good morning.")), 90_000, "the answer after it woke");
  assert.equal([...api.machines.values()][0].state, "running");

  // Deleted, once the bot is gone from there.
  await call("bots.remove", { id: bot.id }, there);
  assert.equal(await call("instabox.delete", { id: box.id, name: "cloud" }), null);
  assert.equal(api.machines.size, 0);
  assert.deepEqual((await call<InstaboxState>("instabox.state")).boxes, []);
  assert.ok(!/ibk_/.test(err + out + sshdSaid));
});

/*
  A server added with its password (engine/src/vps/), with a real ssh and a real sshd on 127.0.0.1: the sshd is the test's own, with its own
  settings and host keys, and so are the accounts that sign in, which go when the tests end. Run as root on Linux where sshd is installed, and
  skipped elsewhere: only root may make an account and let one in by its password. What root does on a server that is added is not run here
  (scripts.ts readyScript changes the system); the accounts here may not change it.
*/
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { chownSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { systemTmpdir } from "./temp.ts";
import { filesIn, states, until, vpsRig, wait } from "./vps-rig.ts";

const SSHD = "/usr/sbin/sshd";
const can = process.platform === "linux" && process.getuid?.() === 0 && existsSync(SSHD) && ["/usr/sbin/useradd", "/usr/sbin/chpasswd"].every((f) => existsSync(f));
const skip = can ? false : "only root on Linux with an sshd can run this";

const run = (cmd: string, args: string[], input?: string) => execFileSync(cmd, args, { input, stdio: ["pipe", "pipe", "pipe"], encoding: "utf8" });
const freePort = () => new Promise<number>((ok) => ((s) => s.listen(0, "127.0.0.1", () => ((p) => s.close(() => ok(p)))((s.address() as { port: number }).port)))(createServer()));

const LONG = "x1Y-".repeat(50);
const PASSWORDS = { plain: "correct-horse-7", odd: `it's a "test" $HOME \`id\` \\n %s *`, unicode: "sandi-kåta-日本語-🐋", long: LONG };
let dir = "";
const sshds: ChildProcess[] = [];
const accounts: string[] = [];
let n = 0;
/** An account of the test's own, with a password. */
function account(password: string) {
  const name = `lcvps${process.pid}x${++n}`;
  run("useradd", ["-m", "-d", join(dir, name), "-s", "/bin/sh", name]);
  accounts.push(name);
  run("chpasswd", [], `${name}:${password}\n`);
  return { name, home: join(dir, name), password };
}
async function sshd(more: string[], port?: number) {
  const at = port ?? (await freePort());
  const d = mkdtempSync(join(dir, "sshd-"));
  run("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", join(d, "host")]);
  writeFileSync(join(d, "config"), [`Port ${at}`, "ListenAddress 127.0.0.1", `HostKey ${join(d, "host")}`, "AuthorizedKeysFile .ssh/authorized_keys", "PidFile none", "PrintMotd no", "UsePAM yes", ...more, ""].join("\n"));
  const child = spawn(SSHD, ["-D", "-e", "-f", join(d, "config")], { stdio: ["ignore", "ignore", "pipe"] });
  let said = "";
  child.stderr.on("data", (b: Buffer) => void (said += b));
  sshds.push(child);
  await until(() => /listening on/i.test(said) || child.exitCode !== null, 10_000, "sshd");
  assert.equal(child.exitCode, null, said);
  return { port: at, child, print: run("ssh-keygen", ["-lf", join(d, "host.pub")]).split(" ")[1], said: () => said };
}

before(() => {
  if (!can) return;
  mkdirSync("/run/sshd", { recursive: true });
  // Not in the tests' own folder, which no other account may enter.
  dir = mkdtempSync(join(systemTmpdir(), "lc-vps-sshd-"));
  execFileSync("chmod", ["755", dir]);
});
after(() => {
  for (const s of sshds) s.kill("SIGKILL");
  for (const a of accounts) {
    try {
      run("pkill", ["-KILL", "-u", a]);
    } catch {
      // nothing of its runs
    }
    run("userdel", ["-f", a]);
  }
  if (dir) rmSync(dir, { recursive: true, force: true });
});

/** What every process here has on its command line and in its environment, looked at as often as it can be while `work` goes. */
async function seen<T>(work: Promise<T>, secrets: string[]): Promise<{ value: T; found: string[]; looks: number; asks: number }> {
  const found = new Set<string>();
  let looks = 0;
  let asks = 0;
  let over = false;
  const value = work.finally(() => (over = true));
  while (!over) {
    for (const pid of readdirSync("/proc").filter((x) => /^\d+$/.test(x) && Number(x) !== process.pid))
      for (const f of ["cmdline", "environ"])
        try {
          const text = readFileSync(`/proc/${pid}/${f}`, "utf8");
          if (f === "environ" && text.includes("SSH_ASKPASS=")) asks++;
          for (const s of secrets) if (text.includes(s)) found.add(`${f} of ${readFileSync(`/proc/${pid}/cmdline`, "utf8").replaceAll("\0", " ").slice(0, 80)}`);
        } catch {
          // it ended
        }
    looks++;
    await wait(0);
  }
  return { value: await value, found: [...found], looks, asks };
}

test("The right password signs in once, the key is put there and proven, and the password is on no command line, in no environment, file, log or answer", { skip }, async (t) => {
  const s = await sshd(["PasswordAuthentication yes", "KbdInteractiveAuthentication no"]);
  for (const [kind, password] of Object.entries(PASSWORDS)) {
    const a = account(password);
    const r = vpsRig();
    t.after(r.cleanup);
    const look = await r.vps.look({ address: `127.0.0.1:${s.port}`, user: a.name });
    assert.ok("lookId" in look, JSON.stringify(look));
    assert.equal(look.fingerprint, s.print);
    assert.equal(look.known, false);
    assert.ok(!existsSync(join(r.home, "vps", "known_hosts")), "nothing is kept before the yes");
    const { runId } = r.vps.start({ lookId: look.lookId, password });
    // The home of the run is looked through as it goes, the pipe's folder with it.
    const left = new Set<string>();
    const watch = setInterval(() => filesIn(r.root).forEach((f) => f.text.includes(Buffer.from(password).toString("latin1")) && left.add(f.path)), 5);
    const got = await seen(r.ended(runId), [password]);
    clearInterval(watch);
    const run1 = got.value;
    assert.ok(states(run1).startsWith("done done done"), `${kind}: ${JSON.stringify(run1)}\n${s.said().slice(-800)}`);
    assert.deepEqual(got.found, [], kind);
    assert.ok(got.looks > 3 && got.asks > 0, "ssh was looked at while it ran");
    assert.deepEqual([...left], [], kind);
    const bytes = Buffer.from(password).toString("latin1");
    assert.deepEqual(filesIn(r.root).filter((f) => f.text.includes(bytes)).map((f) => f.path), []);
    assert.ok(!JSON.stringify(run1).includes(password) && !JSON.stringify(run1).includes(JSON.stringify(password).slice(1, -1)) && !r.log.join("\n").includes(password));
    assert.deepEqual(readdirSync(join(r.home, "vps")).filter((f) => f.startsWith("ask-")), [], "the folder it was handed over in is gone");
    const keys = readFileSync(join(a.home, ".ssh", "authorized_keys"), "utf8");
    assert.equal(keys, `${readFileSync(join(r.home, "vps", "liner_ed25519.pub"), "utf8").trim()} liner-code\n`);
    assert.equal(r.mode(join(a.home, ".ssh")), 0o700);
    assert.equal(r.mode(join(a.home, ".ssh", "authorized_keys")), 0o600);
    // An account with no rights runs Liner Code itself.
    assert.deepEqual(r.calls[0], { what: "servers.add", p: { target: `${a.name}@127.0.0.1`, fetchNode: true } });
    assert.equal(r.mode(join(r.home, "vps")), 0o700);
    for (const f of filesIn(join(r.home, "vps"))) assert.equal(r.mode(f.path), 0o600, f.path);
  }
});

test("A wrong password is told as one, and the right one typed after it goes on in the same run", { skip }, async (t) => {
  const s = await sshd(["PasswordAuthentication yes"]);
  const a = account("the-right-one-1");
  const r = vpsRig();
  t.after(r.cleanup);
  const id = await r.go(`127.0.0.1:${s.port}`, a.name, "the-wrong-one-1");
  const no = await r.ended(id);
  assert.equal(no.problem?.kind, "password", JSON.stringify(no));
  assert.equal(no.needsPassword, true);
  assert.equal(states(no), "failed waiting waiting waiting waiting waiting");
  assert.ok(!JSON.stringify(no).includes("the-wrong-one-1") && !r.log.join().includes("the-wrong-one-1"));
  assert.throws(() => r.vps.again({ runId: id }), /again/);
  assert.equal(r.vps.again({ runId: id, password: "the-right-one-1" }).runId, id);
  const yes = await r.ended(id);
  assert.ok(states(yes).startsWith("done done done"), JSON.stringify(yes));
  assert.equal(yes.needsPassword, undefined);
});

test("A server that takes only keys says so, and the person's line in its console lets the key in", { skip }, async (t) => {
  const s = await sshd(["PasswordAuthentication no", "KbdInteractiveAuthentication no"]);
  const a = account("never-asked-for-1");
  const r = vpsRig();
  t.after(r.cleanup);
  const at = `127.0.0.1:${s.port}`;
  assert.equal((await r.ended(await r.go(at, a.name, "never-asked-for-1"))).problem?.kind, "keys-only");
  const refused = await r.ended(await r.go(at, a.name));
  assert.equal(refused.problem?.kind, "key");
  assert.equal(refused.way, "key");
  assert.equal(refused.needsPassword, undefined);
  // Pasted, as that account's own shell runs it, over a file whose last line has no end.
  mkdirSync(join(a.home, ".ssh"));
  writeFileSync(join(a.home, ".ssh", "authorized_keys"), "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEtheirs theirs");
  const id = Number(run("id", ["-u", a.name]));
  for (const f of [join(a.home, ".ssh"), join(a.home, ".ssh", "authorized_keys")]) chownSync(f, id, id);
  run("su", ["-s", "/bin/sh", "-c", r.vps.line().line, a.name]);
  const { runId } = r.vps.again({ runId: refused.id });
  const yes = await r.ended(runId);
  assert.ok(states(yes).startsWith("done done done"), JSON.stringify(yes));
});

test("A server that asks through its own questions gets the password there, and nothing for a code", { skip }, async (t) => {
  const s = await sshd(["PasswordAuthentication no", "KbdInteractiveAuthentication yes"]);
  const a = account("asked-by-pam-1");
  const r = vpsRig();
  t.after(r.cleanup);
  const yes = await r.ended(await r.go(`127.0.0.1:${s.port}`, a.name, "asked-by-pam-1"));
  assert.ok(states(yes).startsWith("done done done"), JSON.stringify(yes));
});

test("An expired password is told as one, whichever way the server asks", { skip }, async (t) => {
  for (const more of [["PasswordAuthentication yes", "KbdInteractiveAuthentication no"], ["PasswordAuthentication no", "KbdInteractiveAuthentication yes"]]) {
    const s = await sshd(more);
    const a = account("ran-out-long-ago-1");
    run("chage", ["-d", "0", a.name]);
    const r = vpsRig();
    t.after(r.cleanup);
    const no = await r.ended(await r.go(`127.0.0.1:${s.port}`, a.name, "ran-out-long-ago-1"));
    assert.equal(no.problem?.kind, "expired", `${more}: ${JSON.stringify(no)}\n${s.said().slice(-500)}`);
    assert.ok(!existsSync(join(a.home, ".ssh")));
  }
});

test("The key goes on a line of its own after one with no end, once however often it is added, and one behind options doesn't count", { skip }, async (t) => {
  const s = await sshd(["PasswordAuthentication yes"]);
  const a = account("twice-over-1");
  const r = vpsRig();
  t.after(r.cleanup);
  const key = r.own.key();
  const f = join(a.home, ".ssh", "authorized_keys");
  mkdirSync(join(a.home, ".ssh"));
  writeFileSync(f, `command="echo no" ${key} cloud\nssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEtheirs theirs`);
  const id = Number(run("id", ["-u", a.name]));
  for (const x of [join(a.home, ".ssh"), f]) chownSync(x, id, id);
  const at = `127.0.0.1:${s.port}`;
  await r.ended(await r.go(at, a.name, "twice-over-1"));
  await r.ended(await r.go(at, a.name, "twice-over-1").catch(() => ""), 10).catch(() => undefined);
  const text = readFileSync(f, "utf8");
  assert.equal(text, `command="echo no" ${key} cloud\nssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEtheirs theirs\n${key} liner-code\n`);
});

test("A server with another host key than the one said yes to is refused before anything is sent", { skip }, async (t) => {
  const s = await sshd(["PasswordAuthentication yes"]);
  const a = account("not-for-them-1");
  const r = vpsRig();
  t.after(r.cleanup);
  const at = `127.0.0.1:${s.port}`;
  const look = await r.vps.look({ address: at, user: a.name });
  assert.ok("lookId" in look);
  s.child.kill("SIGKILL");
  await until(() => s.child.exitCode !== null || s.child.signalCode !== null);
  const other = await sshd(["PasswordAuthentication yes"], s.port);
  // Changed between the yes and the sign-in: ssh itself refuses, and the password is never asked for.
  const run1 = await r.ended(r.vps.start({ lookId: look.lookId, password: "not-for-them-1" }).runId);
  assert.equal(run1.problem?.kind, "changed", JSON.stringify(run1));
  assert.ok(!/password/i.test(other.said()), other.said());
  // Looked at again, with nothing in the list there, it is a new server, asked about by its own fingerprint.
  const again = await r.vps.look({ address: at, user: a.name });
  assert.ok("lookId" in again && !again.known && again.fingerprint === other.print, JSON.stringify(again));
});

test("A server that takes the connection and says nothing is waited for only so long, and Cancel ends the wait with nothing left", { skip }, async (t) => {
  const s = await sshd(["PasswordAuthentication yes"]);
  const a = account("waits-and-waits-1");
  const r = vpsRig({ waits: { signInMs: 2500, scanSec: 2 } });
  t.after(r.cleanup);
  const at = `127.0.0.1:${s.port}`;
  const look = await r.vps.look({ address: at, user: a.name });
  assert.ok("lookId" in look);
  s.child.kill("SIGKILL");
  await until(() => s.child.exitCode !== null || s.child.signalCode !== null);
  const mute = createServer(() => {}).listen(s.port, "127.0.0.1");
  t.after(() => mute.close());
  await until(() => mute.listening);
  const mutely = await r.vps.look({ address: at, user: "root" });
  assert.ok("problem" in mutely && mutely.problem.kind === "reach", JSON.stringify(mutely));
  const { runId } = r.vps.start({ lookId: look.lookId, password: "waits-and-waits-1" });
  assert.equal((await r.ended(runId, 8000)).problem?.kind, "reach");
  const b = r.vps.again({ runId, password: "waits-and-waits-1" });
  await until(() => readdirSync(join(r.home, "vps")).some((f) => f.startsWith("ask-")));
  await wait(300);
  r.vps.cancel(b);
  assert.equal(r.vps.run(b).problem?.message, "Stopped.");
  assert.equal(r.vps.run(b).needsPassword, true);
  assert.deepEqual(readdirSync(join(r.home, "vps")).filter((f) => f.startsWith("ask-")), []);
  await until(() => !readdirSync("/proc").some((p) => /^\d+$/.test(p) && (() => { try { return readFileSync(`/proc/${p}/cmdline`, "utf8").includes(r.home); } catch { return false; } })()), 5000, "the end of its ssh");
});

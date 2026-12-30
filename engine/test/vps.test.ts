/*
  A server added with its address, a username and a password (engine/src/vps/, contracts/src/vps.ts), against a stand-in for ssh (vps-fake.ts):
  what may be typed, what is asked and in what order, what each no is told as, how a run goes on, and that the password is nowhere it shouldn't
  be. vps-real-ssh.test.ts does the sign-in against a real sshd, vps-docker.test.ts what root does on a real server.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keyPlace } from "../src/providers/acp.ts";
import { ALONE, ownProblem, SshEnv } from "../src/ssh-env.ts";
import { Servers } from "../src/servers.ts";
import { handOver, okPassword } from "../src/vps/ask.ts";
import { addressOf, fingerprint, OwnSsh, scanned } from "../src/vps/own.ts";
import { keysOnlyScript, undoScript } from "../src/vps/scripts.ts";
import { cheapest, Vps } from "../src/vps/vps.ts";
import { tmpdir } from "./temp.ts";
import { type Cfg, fakeVps, HOST_KEY } from "./vps-fake.ts";
import { filesIn, states, until, vpsRig, wait } from "./vps-rig.ts";

const windows = process.platform === "win32" && "a PC adds no server of this kind";
const PW = `the "one" pa$$'word`;
const ACCOUNT = { useradd: "LINER updates=12\nLINER account=liner" };

function rig(t: { after(f: () => void): void }, cfg: Partial<Cfg> = {}, o: Parameters<typeof vpsRig>[0] = {}) {
  const root = mkdtempSync(join(tmpdir(), "vps-"));
  // systemd as the account sees it, so `stay` finds what it looks for.
  const bin = join(root, "there");
  mkdirSync(bin);
  writeFileSync(join(bin, "systemctl"), '#!/bin/sh\ncase "$*" in *is-enabled*) echo enabled;; *is-active*) echo active;; esac\n', { mode: 0o755 });
  writeFileSync(join(bin, "loginctl"), "#!/bin/sh\necho Linger=yes\n", { mode: 0o755 });
  // A server's package program, which the Mac these tests may run on has none of.
  writeFileSync(join(bin, "apt-get"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const f = fakeVps(root, { passwords: { root: PW, ubuntu: PW }, root: ACCOUNT, bin, ...cfg });
  const r = vpsRig({ ...o, env: { PATH: `${f.bin}:/usr/bin:/bin`, ...(o.env ?? {}) } });
  t.after(r.cleanup);
  return { ...r, f };
}

test("An address is a name, an IPv4 or an IPv6, with a port where one is written, and nothing ssh could read as something else", () => {
  assert.deepEqual(addressOf(" 203.0.113.25 "), { host: "203.0.113.25", port: 22 });
  assert.deepEqual(addressOf("VPS.Example.com:2222"), { host: "vps.example.com", port: 2222 });
  assert.deepEqual(addressOf("2001:DB8:0:0::1"), { host: "2001:db8::1", port: 22 });
  assert.deepEqual(addressOf("[2001:db8::1]:2200"), { host: "2001:db8::1", port: 2200 });
  for (const no of ["", " ", "-oProxyCommand=x", "a b", "root@1.2.3.4", "ssh://1.2.3.4", "1.2.3.4:0", "1.2.3.4:70000", "1.2.3.4:22:22", "1.2.3", "1.2.3.400", "0x7f000001", "[1.2.3.4]", "[::1", "fe80::1%eth0", "a..b", "$(id)", "a;b", "é.com", undefined, 5]) assert.equal(addressOf(no), undefined, String(no));
});

test("A look says what is wrong with what was typed, names a server that is in the list, and asks the server for nothing but its key", { skip: windows }, async (t) => {
  const r = rig(t, {}, { listed: { servers: [{ id: "s_a", name: "Bots", target: "me@203.0.113.7" }], computers: [{ id: "c_a", name: "Work", target: "devbox" }] }, hosts: [{ alias: "devbox", hostname: "Dev.Example.com" }] });
  const no = async (address: unknown, user: unknown) => ((x) => ("problem" in x ? [x.problem.kind, x.problem.message] : ["none"]))(await r.vps.look({ address, user }));
  assert.equal((await no("not an address", "root"))[0], "address");
  for (const user of ["", "-l", "a b", "a@b", "é", "$(id)", "x".repeat(33), undefined]) assert.equal((await no("203.0.113.9", user))[0], "user", String(user));
  assert.deepEqual(await no("203.0.113.7", "root"), ["listed", "Bots"]);
  assert.deepEqual(await no("dev.example.com", "root"), ["listed", "Work"]);
  assert.deepEqual(r.f.scans(), []);
  const look = await r.vps.look({ address: "203.0.113.9:2222", user: " root " });
  assert.ok("lookId" in look);
  assert.deepEqual([look.address, look.user, look.known], ["203.0.113.9:2222", "root", false]);
  assert.equal(look.fingerprint, fingerprint({ type: "ssh-ed25519", key: HOST_KEY }));
  assert.match(look.fingerprint, /^SHA256:[A-Za-z0-9+/]{43}$/);
  assert.deepEqual(r.f.scans(), [["-T", "3", "-p", "2222", "--", "203.0.113.9"]]);
  assert.deepEqual(r.f.calls(), [], "no ssh before the yes");
  assert.ok(!existsSync(join(r.home, "vps")));
  r.f.set({ hostKey: undefined });
  assert.equal((await no("203.0.113.9", "root"))[0], "reach");
});

test("A server of ours that got only one of its two parts may be added again, and one that has both is in the list", { skip: windows }, async (t) => {
  const r = rig(t, {}, { listed: { servers: [{ id: "s_a", name: "203.0.113.7", target: "liner@203.0.113.7" }] } });
  r.own.keep({ target: "liner@203.0.113.7", host: "203.0.113.7", port: 22, admin: "root" });
  assert.ok("lookId" in (await r.vps.look({ address: "203.0.113.7", user: "root" })));
  r.computers.push({ id: "c", name: "203.0.113.7", target: "liner@203.0.113.7" });
  const no = await r.vps.look({ address: "203.0.113.7", user: "root" });
  assert.ok("problem" in no && no.problem.kind === "listed");
});

test("A host key said yes to isn't asked again, and another one in its place is refused, of whatever kind", { skip: windows }, async (t) => {
  const r = rig(t);
  r.down.environments = { kind: "other", message: "npm fell over." };
  await r.ended(await r.go("203.0.113.9", "root", PW));
  // Half of it is in the list: it may be gone on with, on that very server alone.
  const known = await r.vps.look({ address: "203.0.113.9", user: "root" });
  assert.ok("lookId" in known && known.known);
  for (const hostKey of [`ssh-ed25519 ${HOST_KEY.replace("zGz", "xXx")}`, `ssh-rsa ${HOST_KEY}`]) {
    r.f.set({ hostKey });
    const other = await r.vps.look({ address: "203.0.113.9", user: "root" });
    assert.ok("problem" in other && other.problem.kind === "changed", hostKey);
    assert.ok(!/quit|open it again/i.test(other.problem.message));
  }
});

test("A server that was set up afresh and isn't in the list is asked about as a new one, and what was begun on the old one is over", { skip: windows }, async (t) => {
  const r = rig(t, { keysOnly: true });
  const old = await r.go("203.0.113.9", "root", PW);
  await r.ended(old);
  // The same one still: the yes holds while the run may go on.
  const same = await r.vps.look({ address: "203.0.113.9", user: "root" });
  assert.ok("lookId" in same && same.known);
  r.f.set({ keysOnly: false, hostKey: `ssh-ed25519 ${HOST_KEY.replace("zGz", "xXx")}` });
  const fresh = await r.vps.look({ address: "203.0.113.9", user: "root" });
  assert.ok("lookId" in fresh && !fresh.known, JSON.stringify(fresh));
  assert.equal((await r.ended(r.vps.start({ lookId: fresh.lookId, password: PW }).runId)).problem, undefined);
  assert.throws(() => r.vps.again({ runId: old, password: PW }), /over/);
});

test("What is kept to reach a server goes with a cancelled run, and with a server that is forgotten once that has heard so", { skip: windows }, async (t) => {
  const r = rig(t, { keysOnly: true });
  const kept = () => [readFileSync(join(r.home, "vps", "known_hosts"), "utf8"), r.own.all().length, readdirSync(join(r.home, "vps")).filter((f) => f.endsWith(".conf")).length];
  const id = await r.go("203.0.113.9", "root", PW);
  await r.ended(id);
  assert.deepEqual(kept(), [`203.0.113.9 ssh-ed25519 ${HOST_KEY}\n`, 0, 1]);
  r.vps.cancel({ runId: id });
  assert.deepEqual(kept(), ["", 0, 0]);
  r.f.set({ keysOnly: false });
  await r.ended(await r.go("203.0.113.9", "root", PW));
  assert.deepEqual(kept().slice(1), [1, 2]);
  // Forgotten for sessions first, which its Liner there is still being told; then for bots.
  r.computers.length = 0;
  r.leaving.add("liner@203.0.113.9");
  r.servers.length = 0;
  r.own.left("liner@203.0.113.9");
  assert.equal(kept()[1], 1, "the way there stays while it is used");
  r.leaving.clear();
  r.own.left("liner@203.0.113.9");
  assert.deepEqual(kept(), ["", 0, 0]);
  r.f.set({ hostKey: `ssh-ed25519 ${HOST_KEY.replace("zGz", "xXx")}` });
  const again = await r.vps.look({ address: "203.0.113.9", user: "root" });
  assert.ok("lookId" in again && !again.known);
});

test("The strongest of the keys a server shows is the one asked about, and lines that are no keys are left out", () => {
  const keys = scanned(`# host:22 SSH-2.0-x\nhost ssh-rsa ${HOST_KEY}\nhost ecdsa-sha2-nistp256 ${HOST_KEY}\nhost ssh-ed25519 ${HOST_KEY}\nhost ssh-ed25519 $(id)\nhost ssh-dss ${HOST_KEY}\n`);
  assert.deepEqual(keys.map((k) => k.type), ["ssh-rsa", "ecdsa-sha2-nistp256", "ssh-ed25519"]);
});

test("The password's program answers the account's password alone, once, and what else is asked gets nothing", { skip: windows }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "ask-"));
  const said = async (prompts: string[], password = PW) => {
    const ask = await handOver(dir, Buffer.from(password), process.env);
    try {
      assert.ok(!JSON.stringify(ask.env).includes(password));
      assert.ok(filesIn(dir).every((f) => !f.text.includes(Buffer.from(password).toString("latin1"))));
      return { out: prompts.map((p) => spawnSync(ask.env.SSH_ASKPASS, [p], { encoding: "utf8", timeout: 5000 }).stdout), asked: ask.asked() };
    } finally {
      ask.end();
      assert.deepEqual(readdirSync(dir), []);
    }
  };
  for (const yes of ["root@203.0.113.9's password: ", "newton@new.example.com's password: ", "(root@h) Password: ", "(root@h) Password:", "Password: ", "password:", "Password for root@h:"]) assert.deepEqual(await said([yes, yes]), { out: [`${PW}\n`, ""], asked: "password" }, yes);
  for (const no of ["(root@h) New password: ", "(root@h) Current password: ", "(current) UNIX password: ", "Enter root@h's old password: ", "Enter root@h's new password: ", "(root@h) Retype new password: "]) assert.deepEqual(await said([no]), { out: [""], asked: "new" }, no);
  for (const no of ["(root@h) Verification code: ", "Are you sure you want to continue connecting (yes/no/[fingerprint])? ", "Enter passphrase for key '/x': ", "One-time password: ", ""]) assert.deepEqual(await said([no]), { out: [""], asked: "other" }, no);
  // The code after the password: the password is given, and what it stopped at is known.
  assert.deepEqual(await said(["(root@h) Password: ", "(root@h) Verification code: "]), { out: [`${PW}\n`, ""], asked: "other" });
  for (const odd of ["back\\slash\\n", "  spaces around  ", "%s %d *", "日本語-🐋", "y".repeat(200)]) assert.equal((await said(["Password: "], odd)).out[0], `${odd}\n`);
  assert.ok(!okPassword("two\nlines") && !okPassword("") && !okPassword("é".repeat(600)) && !okPassword(undefined) && okPassword("x".repeat(1000)));
});

test("A password signs in once, a key and an account of Liner Code's own take over, and it is in no argument, environment, file or answer", { skip: windows }, async (t) => {
  const r = rig(t, {}, { tools: [{ id: "e", kind: "endpoint", label: "E", models: [{ ref: "opencode.e:big-pro", label: "Big" }, { ref: "opencode.e:big-flash", label: "Flash" }] }], answer: " Hello from\nyour VPS. " });
  const id = await r.go("203.0.113.9:2222", "root", PW);
  const run = await r.ended(id);
  assert.equal(states(run), "done done done done done done", JSON.stringify(run));
  assert.deepEqual(run.ready, { computerId: "c1", serverId: "s_1", system: run.ready!.system, cores: run.ready!.cores, ...(run.ready!.memory ? { memory: run.ready!.memory } : {}), sessions: 2, bots: 3, hello: { text: "Hello from your VPS.", model: "big-flash", label: "Flash" }, safer: { at: "ask", updates: 12 } });
  const calls = r.f.calls();
  const conf = (c: (typeof calls)[number]) => readFileSync(c.args[c.args.indexOf("-F") + 1], "utf8");
  // One connection with the password; each other on the key alone, with nobody to ask.
  assert.equal(calls.filter((c) => c.args.includes("PubkeyAuthentication=no")).length, 1);
  assert.ok(calls[0].args.includes("PubkeyAuthentication=no") && calls[0].args.includes("NumberOfPasswordPrompts=1") && calls[0].args.includes("PreferredAuthentications=password,keyboard-interactive"));
  for (const c of calls) {
    assert.equal(c.args[0], "-F");
    for (const line of ["HostName 203.0.113.9", "Port 2222", "StrictHostKeyChecking yes", "GlobalKnownHostsFile /dev/null", "IdentitiesOnly yes", "IdentityAgent none", "UpdateHostKeys no", "ForwardAgent no", "ProxyCommand none", "ControlMaster no", "PermitLocalCommand no", "CanonicalizeHostname no"]) assert.ok(conf(c).split("\n").includes(line), line);
    if (c !== calls[0]) assert.ok(c.args.includes("BatchMode=yes") && !c.args.includes("BatchMode=no") && !c.env.SSH_ASKPASS);
    assert.ok(![...c.args, ...Object.values(c.env)].some((x) => x.includes(PW)));
    assert.ok(!c.input?.includes(PW), "an account that needs no sudo is sent it nowhere else");
  }
  assert.equal(readFileSync(join(r.home, "vps", "known_hosts"), "utf8"), `[203.0.113.9]:2222 ssh-ed25519 ${HOST_KEY}\n`);
  assert.deepEqual(filesIn(r.root).filter((f) => f.text.includes(PW)), []);
  assert.ok(!JSON.stringify(run).includes("pa$$") && !r.log.join().includes("pa$$"));
  // Both parts under the account made there, never root, and the bots' part says nothing of bots.
  assert.deepEqual(r.calls.filter((c) => c.what.endsWith(".add")), [{ what: "servers.add", p: { target: "liner@203.0.113.9", fetchNode: true } }, { what: "environments.add", p: "liner@203.0.113.9" }]);
  // The hello may only read, tells nobody, and leaves nothing.
  const start = r.calls.find((c) => c.what === "startFor")!.p as Record<string, unknown>;
  assert.deepEqual([start.access, start.hush, start.agent], ["read", true, "opencode.e:big-flash"]);
  assert.deepEqual(r.threads, []);
  // Files of ours only we may read.
  assert.equal(r.mode(join(r.home, "vps")), 0o700);
  for (const f of filesIn(join(r.home, "vps"))) assert.equal(r.mode(f.path), 0o600, f.path);
});

test("Each way a sign-in is refused is told as what it is", { skip: windows }, async (t) => {
  const kinds: [string, Partial<Cfg>, string][] = [
    ["a wrong password for root", { passwords: { root: "another" } }, "root-password"],
    ["only keys", { keysOnly: true }, "keys-only"],
    ["an expired one, by the server's words", { says: "WARNING: Your password has expired.\nPassword change required but no TTY available." }, "expired"],
    ["an expired one, by what it asks", { prompts: ["(root@h) Password: ", "(root@h) Current password: "], passwords: { root: "never" } }, "expired"],
    ["a code besides", { prompts: ["(root@h) Password: ", "(root@h) Verification code: "], passwords: { root: "never" } }, "other"],
    ["no answer", { says: "ssh: connect to host 203.0.113.9 port 22: Connection timed out" }, "reach"],
    ["nobody there", { says: "ssh: connect to host 203.0.113.9 port 22: Connection refused" }, "reach"],
    ["cut off", { says: "Connection closed by 203.0.113.9 port 22" }, "dropped"],
    ["another host key", { says: "@@@@\n@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @\nHost key verification failed." }, "changed"],
  ];
  for (const [what, cfg, kind] of kinds) {
    const r = rig(t, cfg);
    const run = await r.ended(await r.go("203.0.113.9", "root", PW));
    assert.equal(run.problem?.kind, kind, `${what}: ${JSON.stringify(run)}`);
    assert.equal(run.needsPassword, true, what);
    assert.equal(run.ready, undefined);
    assert.deepEqual(r.calls, []);
    assert.ok(!run.problem!.message.includes(PW) && !run.problem!.command);
  }
  const other = rig(t, { passwords: { ubuntu: "another" } });
  assert.equal((await other.ended(await other.go("203.0.113.9", "ubuntu", PW))).problem?.kind, "password", "an account that isn't root");
  const r = rig(t);
  const run = await r.ended(await r.go("203.0.113.9", "root"));
  assert.deepEqual([run.way, run.problem?.kind, run.needsPassword], ["key", "key", undefined]);
});

test("A run that dropped goes on from its step, with the password again only where the server needs it", { skip: windows }, async (t) => {
  for (const [sudo, anew] of [["free", undefined], ["asks", true]] as const) {
    const r = rig(t, { sudo, drops: "useradd -m" });
    const id = await r.go("203.0.113.9", "ubuntu", PW);
    const no = await r.ended(id);
    assert.deepEqual([states(no), no.problem?.kind, no.needsPassword], ["done done failed waiting waiting waiting", "dropped", anew], sudo);
    r.f.set({ drops: undefined });
    const before = r.f.calls().length;
    if (anew) assert.throws(() => r.vps.again({ runId: id }), /password again/);
    r.vps.again({ runId: id, ...(anew ? { password: PW } : {}) });
    const yes = await r.ended(id);
    assert.equal(states(yes), "done done done done done done", JSON.stringify(yes));
    assert.ok(r.f.calls().slice(before).every((c) => !c.args.includes("PubkeyAuthentication=no")), "nobody signs in with a password twice");
    // sudo's password goes over stdin, before a mark that what isn't the script never passes.
    const roots = r.f.calls().filter((c) => c.input?.includes("useradd -m"));
    assert.ok(roots.length && roots.every((c) => (anew ? c.input!.startsWith(`${PW}\n#LINER-BEGIN\n`) && !c.remote!.join(" ").includes(PW) : !c.input!.includes(PW))));
    // What needed the password can't be made safer by itself later.
    assert.equal(Boolean(yes.ready?.safer), !anew);
  }
});

test("A part that doesn't go in stops the run in its words, and Try again doesn't put the other in twice", { skip: windows }, async (t) => {
  const r = rig(t);
  r.down.environments = { kind: "unreachable", message: "It stopped answering." };
  const id = await r.go("203.0.113.9", "root", PW);
  const no = await r.ended(id);
  assert.deepEqual([no.problem, no.needsPassword], [{ kind: "dropped", message: "It stopped answering." }, undefined]);
  r.down.environments = undefined;
  r.vps.again({ runId: id });
  assert.equal(states(await r.ended(id)), "done done done done done done");
  assert.equal(r.calls.filter((c) => c.what === "servers.add").length, 1);
  assert.throws(() => r.vps.again({ runId: id }), /ready already/);
});

test("A problem with a line to paste says only why, as the screen says what to do with it", { skip: windows }, async (t) => {
  const says = async (r: ReturnType<typeof rig>, user = "root") => (await r.ended(await r.go("203.0.113.9", user, PW))).problem!;
  const linger = rig(t);
  linger.down.servers = { kind: "linger", message: "systemd on it would stop Liner Code when you log out there. Run this once on it, then try again.", command: "sudo loginctl enable-linger liner" };
  const all = [
    await says(linger),
    await says(rig(t, { root: { useradd: "LINER fail=tools" } })),
    await says(rig(t, { missing: " git curl" }), "ubuntu"),
  ];
  for (const p of all) {
    assert.ok(p.command, p.message);
    assert.ok(!/run this|paste|console|try again/i.test(p.message) && p.message.endsWith("."), p.message);
  }
});

test("Agents never run as root: where no other account can be made, or none is let in, nothing is put there", { skip: windows }, async (t) => {
  const barred = rig(t, { barred: ["liner"] });
  const run = await barred.ended(await barred.go("203.0.113.9", "root", PW));
  assert.match(run.problem?.message ?? "", /never run as root/);
  assert.deepEqual(barred.calls, []);
  // A person's account that may use sudo goes on as itself, kept on while nobody is signed in.
  const own = rig(t, { barred: ["liner"], sudo: "free", root: { useradd: ACCOUNT.useradd, "enable-linger 'ubuntu'": "LINER done=1" } });
  await own.ended(await own.go("203.0.113.9", "ubuntu", PW));
  assert.deepEqual(own.calls[0].p, { target: "ubuntu@203.0.113.9", fetchNode: true });
  assert.ok(own.f.calls().some((c) => c.input?.includes("enable-linger 'ubuntu'")));
});

const SAFER = { ...ACCOUNT, "PasswordAuthentication no": "LINER off=1", "LINER kept=no": "LINER kept=yes", "liner-updates": "LINER started=1", "LINER code=": "LINER code=0\nLINER count=12\nLINER done=1" };
const saferEnd = (r: ReturnType<typeof rig>, id: string) => until(() => ((s) => s && ["done", "failed"].includes(s.at) && s)(r.vps.run({ runId: id }).ready?.safer), 20_000, "the end");

test("Make it safer keeps passwords off only once the key was seen to work after it, and then puts the updates in", { skip: windows }, async (t) => {
  const r = rig(t, { root: SAFER }, { waits: { updatesPollMs: 5 } });
  const id = await r.go("203.0.113.9", "root", PW);
  await r.ended(id);
  // The stand-in shows what a server says it takes from the settings it was left with.
  r.f.set({ keysOnly: true });
  const before = r.f.calls().length;
  assert.equal(r.vps.safer({ runId: id }), null);
  assert.deepEqual(await saferEnd(r, id), { at: "done", keysOnly: true, updates: 12 });
  const order = r.f.calls().slice(before).map((c) => (c.failed ? "asks what it takes" : c.input!.includes("PasswordAuthentication no'") ? "off" : c.input!.includes("LINER kept=yes") ? "keeps it" : c.input!.includes("work() {") ? "updates" : `${c.args.at(-3)} signs in`));
  assert.deepEqual(order, ["root@203.0.113.9 signs in", "liner@203.0.113.9 signs in", "off", "root@203.0.113.9 signs in", "liner@203.0.113.9 signs in", "asks what it takes", "asks what it takes", "keeps it", "updates", "updates"]);
});

test("A server that is forgotten while it is made safer is still reached until that is over, and then let go of", { skip: windows }, async (t) => {
  const r = rig(t, { root: SAFER }, { waits: { updatesPollMs: 200 } });
  const id = await r.go("203.0.113.9", "root", PW);
  await r.ended(id);
  r.f.set({ keysOnly: true });
  r.vps.safer({ runId: id });
  r.servers.length = 0;
  r.computers.length = 0;
  r.own.left("liner@203.0.113.9");
  assert.equal(r.own.all().length, 1);
  assert.equal((await saferEnd(r, id)).at, "done");
  await until(() => r.own.all().length === 0, 5000, "its key gone");
});

test("A restart the updates want is left out while something works there, and said to be owed", { skip: windows }, async (t) => {
  const r = rig(t, { root: { ...SAFER, "LINER code=": "LINER code=0\nLINER count=12\nLINER restart=1\nLINER done=1" } }, { waits: { updatesPollMs: 5, idleMs: 50 } });
  const id = await r.go("203.0.113.9", "root", PW);
  await r.ended(id);
  r.f.set({ keysOnly: true });
  r.down.busy = 1;
  r.vps.safer({ runId: id });
  assert.deepEqual(await saferEnd(r, id), { at: "done", keysOnly: true, updates: 12, restartOwed: true });
  assert.ok(!r.f.calls().some((c) => c.input?.includes("systemctl reboot")));
});

test("Where sudo doesn't want it the password is gone as the key works, and where it does, at the end of that step however it ends", { skip: windows }, async (t) => {
  const has = (r: ReturnType<typeof rig>) => Boolean([...(r.vps as unknown as { runs: Map<string, { secret?: Buffer }> }).runs.values()][0].secret);
  for (const [cfg, during] of [[{ sudo: "free" }, false], [{ sudo: "asks" }, true], [{ sudo: "asks", root: { "useradd -m": "LINER fail=account" } }, true]] as [Partial<Cfg>, boolean][]) {
    const r = rig(t, cfg);
    const id = await r.go("203.0.113.9", "ubuntu", PW);
    const at = (i: number) => r.vps.run({ runId: id }).steps[i].state;
    await until(() => at(2) === "working");
    assert.equal(has(r), during, JSON.stringify(cfg));
    await until(() => at(2) !== "working");
    assert.equal(has(r), false, JSON.stringify(cfg));
    await r.ended(id);
  }
});

test("A key that doesn't work before the change means no change, and passwords that still work after it mean it is undone", { skip: windows }, async (t) => {
  const r = rig(t, { root: { ...SAFER, "LINER undone=": "LINER passwords=on\nLINER undone=yes" } }, { waits: { proveMs: 300 } });
  const id = await r.go("203.0.113.9", "root", PW);
  await r.ended(id);
  r.f.set({ barred: ["liner"] });
  r.vps.safer({ runId: id });
  const no = await saferEnd(r, id);
  assert.equal(no.at, "failed");
  assert.ok(!r.f.calls().some((c) => c.input?.includes("PasswordAuthentication no'")));
  r.f.set({ barred: [] });
  // Still `publickey,password`.
  r.vps.safer({ runId: id });
  const still = await until(() => ((s) => s?.at === "failed" && /still takes/.test(s.problem!.message) && s)(r.vps.run({ runId: id }).ready?.safer), 20_000, "the second no");
  assert.equal(still.keysOnly, undefined);
  assert.deepEqual([still.returning, still.unsure], [undefined, undefined]);
});

test("What is said after a change that went wrong is what the server says of itself, and a yes whose answer was lost is a yes", { skip: windows }, async (t) => {
  const undone = (says: string) => ({ ...SAFER, "LINER undone=": says });
  const cases: [string, Record<string, string>, boolean, Record<string, unknown>][] = [
    ["put back", undone("LINER passwords=on\nLINER undone=yes"), false, { at: "failed" }],
    ["put back, and off by other settings", undone("LINER passwords=off\nLINER undone=yes"), false, { at: "failed", keysOnly: true }],
    ["couldn't be put back yet", undone("LINER passwords=off\nLINER undone=no"), false, { at: "failed", returning: true }],
    ["another computer's change stands there", undone("LINER passwords=off\nLINER undone=other"), false, { at: "failed", unsure: true }],
    ["no answer, never asked to stay", undone("nothing"), false, { at: "failed", returning: true }],
    ["no answer, asked to stay", { ...undone("nothing"), "LINER kept=no": "nothing" }, true, { at: "failed", unsure: true }],
    ["kept, and the key works", { ...undone("LINER exceptions=1\nLINER kept=yes"), "LINER kept=no": "nothing" }, true, { at: "done", keysOnly: true, exceptions: true }],
    ["off before", { ...SAFER, "PasswordAuthentication no": "LINER exceptions=1\nLINER already=1" }, true, { at: "done", keysOnly: true, exceptions: true }],
    ["off before, and it still takes them", { ...SAFER, "PasswordAuthentication no": "LINER already=1" }, false, { at: "failed", keysOnly: true }],
    ["no way back stands there", { ...undone("nothing"), "PasswordAuthentication no": "LINER fail=undo" }, false, { at: "failed" }],
    ["no copy could be made", { ...undone("nothing"), "PasswordAuthentication no": "LINER fail=backup" }, false, { at: "failed" }],
    ["no settings there", { ...undone("nothing"), "PasswordAuthentication no": "LINER fail=noconfig" }, false, { at: "failed" }],
    ["something else has it in hand", { ...undone("LINER fail=busy"), "PasswordAuthentication no": "LINER fail=busy" }, false, { at: "failed", unsure: true }],
    ["something else had it, and is done", { ...undone("LINER passwords=on\nLINER undone=yes"), "PasswordAuthentication no": "LINER fail=busy" }, false, { at: "failed" }],
  ];
  for (const [what, root, keysOnly, says] of cases) {
    const r = rig(t, { root: { ...root, useradd: "LINER account=liner" } }, { waits: { proveMs: 50, askMs: 50 } });
    const id = await r.go("203.0.113.9", "root", PW);
    await r.ended(id);
    r.f.set({ keysOnly });
    r.vps.safer({ runId: id });
    const { problem, ...safer } = await saferEnd(r, id);
    assert.deepEqual(safer, says, `${what}: ${problem?.message}`);
    // The message says why alone: how passwords stand is the fields', which the app words.
    if (problem) assert.ok(/^[^.]*(\.\d+)*[^.]*\.$/.test(problem.message.replaceAll("203.0.113.9", "it")) && !/password sign-in/.test(problem.message), `${what}: ${problem.message}`);
    // What was proven isn't changed twice.
    const n = r.f.calls().filter((c) => c.input?.includes("PasswordAuthentication no'")).length;
    r.vps.safer({ runId: id });
    if (says.at === "done") assert.equal(r.f.calls().filter((c) => c.input?.includes("PasswordAuthentication no'")).length, n);
    await saferEnd(r, id);
  }
});

test("While the server stays away a second press doesn't say that passwords are on, only that nobody knows", { skip: windows }, async (t) => {
  const r = rig(t, { root: { ...SAFER, "LINER undone=": "nothing" } }, { waits: { proveMs: 50, askMs: 50 } });
  const id = await r.go("203.0.113.9", "root", PW);
  await r.ended(id);
  r.vps.safer({ runId: id });
  assert.equal((await saferEnd(r, id)).returning, true);
  r.f.set({ says: "ssh: connect to host 203.0.113.9 port 22: Connection timed out" });
  for (let i = 0; i < 2; i++) {
    r.vps.safer({ runId: id });
    const { problem: _, ...now } = await saferEnd(r, id);
    assert.deepEqual(now, { at: "failed", updates: 12, unsure: true });
  }
  // It answers again.
  r.f.set({ says: undefined, keysOnly: true });
  r.vps.safer({ runId: id });
  assert.deepEqual(await saferEnd(r, id), { at: "done", keysOnly: true, updates: 12 });
});

test("What runs on the server is bounded, each change is called off by a mark of its own, and the way back clears all it may find", () => {
  const [a, b] = ["a".repeat(16), "b".repeat(16)];
  const off = keysOnlyScript(300, a);
  for (const line of off.split("\n")) if (/(^|[ ;{(])(systemctl|sync) /.test(line)) assert.ok(/most \d+ (systemctl|sync)/.test(line), line);
  assert.ok(off.includes(`"$M/cancelled.${a}"`) && undoScript(b).includes(`"$M/cancelled.${b}"`) && !undoScript(b).includes(a));
  assert.match(undoScript(b), /cancelled\.\*' -mtime \+0 -exec rm/);
  const undo = off.slice(off.indexOf("#!/bin/sh"), off.indexOf("\nLINER_UNDO\n"));
  assert.match(undo, /^rm -f .*"\$C\.liner-new" "\$N\.new"/m);
});

test("A server that only took keys before anyone pressed says so with the offer", { skip: windows }, async (t) => {
  const r = rig(t, { root: { useradd: "LINER updates=3\nLINER keysonly=1\nLINER account=liner" } });
  assert.deepEqual((await r.ended(await r.go("203.0.113.9", "root", PW))).ready?.safer, { at: "ask", keysOnly: true, updates: 3 });
});

test("An account that is signed in and may run nothing is told as that, not as a line that dropped", { skip: windows }, async (t) => {
  for (const password of [PW, undefined]) {
    const r = rig(t, { shell: "echo 'This account is currently not available.'; exit 1" });
    if (!password) mkdirSync(join(r.f.dir, "ubuntu", ".ssh"), { recursive: true }), writeFileSync(join(r.f.dir, "ubuntu", ".ssh", "authorized_keys"), `${r.own.key()} liner-code\n`);
    const run = await r.ended(await r.go("203.0.113.9", "ubuntu", password));
    assert.equal(run.problem?.kind, "other");
    assert.match(run.problem!.message, /signed in to 203\.0\.113\.9, but it runs no commands for that account/);
  }
});

test("Two servers at one address are never taken for one: the half that is in the list is gone on with at its own port alone", { skip: windows }, async (t) => {
  const r = rig(t);
  r.down.environments = { kind: "other", message: "npm fell over." };
  await r.ended(await r.go("203.0.113.9:2201", "root", PW));
  assert.ok("lookId" in (await r.vps.look({ address: "203.0.113.9:2201", user: "root" })));
  const other = await r.vps.look({ address: "203.0.113.9:2202", user: "root" });
  assert.ok("problem" in other && other.problem.kind === "listed", JSON.stringify(other));
  // And while one goes, the other waits.
  const s = rig(t);
  await s.go("203.0.113.9:2201", "root", PW);
  const now = await s.vps.look({ address: "203.0.113.9:2202", user: "root" });
  assert.ok("problem" in now && /being added now/.test(now.problem.message), JSON.stringify(now));
});

test("The ready screen may stand open for hours: what it offers works as long as its server is in the list", { skip: windows }, async (t) => {
  let now = 1_000_000;
  const r = rig(t, {}, { now: () => now });
  const id = await r.go("203.0.113.9", "root", PW);
  await r.ended(id);
  now += 9 * 60 * 60_000;
  r.f.set({ root: SAFER, keysOnly: true });
  r.vps.safer({ runId: id });
  assert.equal((await saferEnd(r, id)).at, "done");
  now += 9 * 60 * 60_000;
  r.vps.done({ runId: id, bots: true });
  await until(() => r.calls.some((c) => c.what === "alwaysOn.on"));
  // The app started anew under that screen: Done finds the server by what is written down, and the other says why it can't.
  const next = r.make(new OwnSsh(r.home));
  next.done({ runId: id, bots: true });
  await until(() => r.calls.filter((c) => c.what === "alwaysOn.on").length === 2);
  assert.throws(() => next.safer({ runId: id }), /was restarted after/);
  assert.throws(() => next.safer({ runId: "vr_nobody" }), /over/);
  // Forgotten, it is over an hour later.
  r.servers.length = 0;
  r.computers.length = 0;
  now += 61 * 60_000;
  assert.throws(() => r.vps.run({ runId: id }), /over/);
  assert.throws(() => r.vps.done({ runId: "vr_nobody", bots: true }), /over/);
});

test("Whose account the agents work as is said where it is the person's own", { skip: windows }, async (t) => {
  const own = rig(t);
  assert.equal((await own.ended(await own.go("203.0.113.9", "ubuntu", PW))).ownAccount, true);
  const made = rig(t);
  assert.equal((await made.ended(await made.go("203.0.113.9", "root", PW))).ownAccount, undefined);
});

test("A list of servers that can't be read is kept, nothing is swept for it, and a server that was in it is refused with why, never given to the person's own ssh", { skip: windows }, (t) => {
  const r = rig(t);
  r.own.accept("203.0.113.9", 22, { type: "ssh-ed25519", key: HOST_KEY });
  r.own.keep({ target: "liner@203.0.113.9", host: "203.0.113.9", port: 22, admin: "root" });
  r.own.keep({ target: "ubuntu@vps.example.com", host: "vps.example.com", port: 2222, admin: "ubuntu" });
  r.own.accept("vps.example.com", 2222, { type: "ssh-ed25519", key: HOST_KEY });
  const file = join(r.home, "vps", "list.json");
  const whole = readFileSync(file, "utf8");
  for (const bad of [whole.slice(0, whole.length / 2), "", "null", whole.replace('"port": 2222', '"port": "x"')]) {
    writeFileSync(file, bad);
    const own = new OwnSsh(r.home);
    own.mend(["liner@203.0.113.9", "ubuntu@vps.example.com"]);
    own.sweep(() => true);
    assert.match(readFileSync(join(r.home, "vps", "known_hosts"), "utf8"), /203\.0\.113\.9[\s\S]*vps\.example\.com/);
    const envs = new SshEnv({ computers: { list: () => [] } as never, store: {} as never, env: { PATH: `${r.f.bin}:/usr/bin:/bin` }, own });
    const servers = new Servers({ home: r.home, env: {}, move: {} as never, emit: () => {}, own });
    for (const x of [envs, servers]) {
      assert.match(x.lost("ubuntu@vps.example.com") ?? "", /Forget vps\.example\.com here, then add it again/);
      assert.equal(x.lost("devbox"), undefined);
      assert.equal(x.lost("me@203.0.113.40"), undefined, "the person's own go on");
    }
  }
  assert.deepEqual(r.f.calls(), []);
  // Added again, it is reached; the rest is remembered as lost until that was done for each, over a restart too.
  const own = new OwnSsh(r.home);
  own.keep({ target: "liner@203.0.113.9", host: "203.0.113.9", port: 22, admin: "root" });
  const next = new OwnSsh(r.home);
  next.mend(["liner@203.0.113.9", "ubuntu@vps.example.com"]);
  assert.ok(next.args("liner@203.0.113.9") && next.lost("ubuntu@vps.example.com"));
  next.mend(["liner@203.0.113.9"]);
  assert.equal(new OwnSsh(r.home).lost("ubuntu@vps.example.com"), undefined);
});

test("A server in a damaged list is never asked over ssh", { skip: windows }, async (t) => {
  const r = rig(t);
  mkdirSync(join(r.home, "vps"));
  writeFileSync(join(r.home, "vps", "list.json"), "{");
  const own = new OwnSsh(r.home);
  const envs = new SshEnv({ computers: { list: () => [] } as never, store: {} as never, env: { PATH: `${r.f.bin}:/usr/bin:/bin` }, own });
  t.after(() => envs.stop());
  assert.match((await envs.prepare("liner@203.0.113.9")) ?? "", /is damaged/);
  const servers = new Servers({ home: r.home, env: { PATH: `${r.f.bin}:/usr/bin:/bin` }, move: {} as never, emit: () => {}, own });
  assert.match((await servers.checkFar("liner@203.0.113.9", "It")) ?? "", /is damaged/);
  assert.deepEqual(r.f.calls(), []);
});

test("The password's program ends by itself where the engine was killed before ssh asked", { skip: windows, timeout: 40_000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ask-"));
  const ask = await handOver(dir, Buffer.from(PW), process.env);
  // The pipe as a killed engine leaves it: there, and nobody at its other end.
  const pipe = join(ask.env.SSH_ASKPASS, "..", "pw");
  rmSync(pipe);
  assert.equal(spawnSync("mkfifo", [pipe]).status, 0);
  t.after(ask.end);
  const from = Date.now();
  const p = spawn(ask.env.SSH_ASKPASS, ["root@h's password: "], { stdio: ["ignore", "pipe", "ignore"] });
  let out = "";
  p.stdout.on("data", (b) => (out += b));
  await until(() => p.signalCode !== null || p.exitCode !== null, 25_000, "its end");
  assert.ok(Date.now() - from > 5000);
  assert.equal(out, "");
});

test("Done with the bots waits until a server that is made safer won't restart any more, and is kept over a restart of the app", { skip: windows }, async (t) => {
  const r = rig(t, { root: SAFER }, { waits: { updatesPollMs: 400 } });
  const id = await r.go("203.0.113.9", "root", PW);
  assert.throws(() => r.vps.done({ runId: id, bots: true }), /isn't ready/);
  await r.ended(id);
  assert.equal(r.vps.done({ runId: id, bots: false }), null);
  r.f.set({ keysOnly: true });
  r.vps.safer({ runId: id });
  r.vps.done({ runId: id, bots: true });
  await until(() => r.vps.run({ runId: id }).ready?.safer?.at === "updates");
  assert.ok(!r.calls.some((c) => c.what === "alwaysOn.on"));
  // The app quits now: the next one finds the press.
  const next = new OwnSsh(r.home);
  assert.equal(next.of("liner@203.0.113.9")?.bots, true);
  await saferEnd(r, id);
  await until(() => r.calls.some((c) => c.what === "alwaysOn.on"));
  assert.deepEqual(r.calls.filter((c) => c.what === "alwaysOn.on"), [{ what: "alwaysOn.on", p: { serverId: "s_1" } }]);
  assert.equal(r.own.of("liner@203.0.113.9")?.bots, undefined);
  const later = r.make(next);
  later.resume();
  await wait(50);
  assert.equal(r.calls.filter((c) => c.what === "alwaysOn.on").length, 2);
});

test("With no model there the server is ready all the same, and the one that answers is the cheapest that works", { skip: windows }, async (t) => {
  const r = rig(t);
  assert.deepEqual((await r.ended(await r.go("203.0.113.9", "root", PW))).ready?.hello, { none: "no-model" });
  const m = (ref: string) => ({ ref, label: ref });
  const tool = (id: string, kind: "endpoint" | "signin", refs: string[], more = {}) => ({ id, kind, label: id, models: refs.map(m), ...more });
  assert.equal(cheapest([tool("claude", "signin", ["claude:claude-haiku-4-5"]), tool("e", "endpoint", ["opencode.e:claude-opus-5-6", "opencode.e:deepseek-v4.1-flash"])])?.ref, "opencode.e:deepseek-v4.1-flash");
  assert.equal(cheapest([tool("e", "endpoint", ["opencode.e:x"], { why: "refused" }), tool("claude", "signin", ["claude:claude-opus-5-6", "claude:claude-haiku-4-5"])])?.ref, "claude:claude-haiku-4-5");
  assert.equal(cheapest([]), undefined);
});

test("A run is stopped by Cancel, and one that nobody knows is over", { skip: windows }, async (t) => {
  const r = rig(t);
  const id = await r.go("203.0.113.9", "root", PW);
  // A second press while it goes is the same run.
  assert.equal(await r.go("203.0.113.9", "root", PW), id);
  r.vps.cancel({ runId: id });
  assert.deepEqual([r.vps.run({ runId: id }).problem?.message, r.vps.run({ runId: id }).needsPassword], ["Stopped.", true]);
  await wait(300);
  assert.deepEqual(r.calls, []);
  assert.deepEqual(readdirSync(join(r.home, "vps")).filter((f) => f.startsWith("ask-")), []);
  assert.throws(() => r.vps.run({ runId: "vr_nobody" }), /over/);
  assert.throws(() => r.vps.start({ lookId: "vl_nobody" }), /Connect once more/);
});

test("What was looked at is good for ten minutes, and a password that can't be one is refused without a word of it", { skip: windows }, async (t) => {
  let now = 1_000_000;
  const r = rig(t, {}, { now: () => now });
  const look = await r.vps.look({ address: "203.0.113.9", user: "root" });
  assert.ok("lookId" in look);
  assert.throws(() => r.vps.start({ lookId: look.lookId, password: "secret\nword" }), (e: Error) => !e.message.includes("secret"));
  now += 11 * 60_000;
  assert.throws(() => r.vps.start({ lookId: look.lookId, password: PW }), /Connect once more/);
  assert.deepEqual(r.f.calls(), []);
});

test("The line for the provider's console puts the key in a file with no end to its last line, and the file is the account's alone", { skip: windows }, (t) => {
  const r = rig(t);
  const home = mkdtempSync(join(tmpdir(), "console-"));
  mkdirSync(join(home, ".ssh"));
  writeFileSync(join(home, ".ssh", "authorized_keys"), "ssh-rsa AAAA theirs");
  const { line } = r.vps.line();
  assert.equal(line.split("\n").length, 1);
  assert.equal(spawnSync("sh", ["-c", line], { env: { HOME: home, PATH: "/usr/bin:/bin" } }).status, 0);
  assert.equal(readFileSync(join(home, ".ssh", "authorized_keys"), "utf8"), `ssh-rsa AAAA theirs\n${r.own.key()} liner-code\n`);
  assert.deepEqual([r.mode(join(home, ".ssh")), r.mode(join(home, ".ssh", "authorized_keys"))], [0o700, 0o600]);
  assert.equal(r.vps.line().line, line, "the same key each time");
});

test("A server of ours is reached with our config after a restart too, by sessions and bots alike, and nobody is sent to a terminal for it", { skip: windows }, (t) => {
  const r = rig(t);
  r.own.accept("203.0.113.9", 2222, { type: "ssh-ed25519", key: HOST_KEY });
  r.own.keep({ target: "liner@203.0.113.9", host: "203.0.113.9", port: 2222, admin: "root", root: "root" });
  r.own.accept("203.0.113.10", 22, { type: "ssh-ed25519", key: HOST_KEY });
  r.own.keep({ target: "liner@203.0.113.10", host: "203.0.113.10", port: 22, admin: "root" });
  mkdirSync(join(r.home, "vps", "ask-left"));
  const own = new OwnSsh(r.home);
  own.sweep((x) => x === "liner@203.0.113.9");
  assert.equal(own.args("liner@203.0.113.10"), undefined, "one nothing uses went");
  assert.equal(readFileSync(join(r.home, "vps", "known_hosts"), "utf8"), `[203.0.113.9]:2222 ssh-ed25519 ${HOST_KEY}\n`);
  assert.ok(!existsSync(join(r.home, "vps", "ask-left")));
  const envs = new SshEnv({ computers: { list: () => [] } as never, store: {} as never, env: r.f as never, own });
  const servers = new Servers({ home: r.home, env: {}, move: {} as never, emit: () => {}, own });
  for (const x of [envs, servers]) {
    const args = x.before("liner@203.0.113.9");
    assert.equal(args[0], "-F");
    assert.match(readFileSync(args[1], "utf8"), /^User liner$/m);
    assert.deepEqual([x.before("devbox"), x.before("root@203.0.113.9")], [[], []], "the person's own stay as they are");
    assert.equal(x.route("liner@203.0.113.9"), undefined, "its line is tried again by itself, as any");
    for (const stderr of ["Host key verification failed.", "liner@h: Permission denied (publickey).", "Connection refused"]) {
      const p = x.why("liner@203.0.113.9", { code: 255, stderr });
      assert.ok(!p.command && !/ssh-copy-id|Terminal/.test(p.message), p.message);
    }
    assert.match(x.why("devbox", { code: 255, stderr: "Host key verification failed." }).command ?? "", /^ssh devbox$/);
  }
  assert.equal(ownProblem("liner@h", { code: 255, stderr: "Connection refused" }).kind, "unreachable");
});

test("A computer that is forgotten is told so first, and only then is what reaches it let go", { skip: windows }, async (t) => {
  const r = rig(t, { says: "ssh: connect to host h port 22: Connection refused" });
  const left: string[] = [];
  const envs = new SshEnv({ computers: { list: () => [] } as never, store: {} as never, env: { PATH: `${r.f.bin}:/usr/bin:/bin` }, own: { args: (x) => r.own.way(x.split("@")[0], "203.0.113.9", 22), left: (x) => void left.push(x) }, forgetHoldMs: 30, log: () => {} });
  t.after(() => envs.stop());
  envs.forgotten("c1", { target: "liner@203.0.113.9", socket: "/home/liner/.liner-headless/mac.sock" });
  assert.ok(envs.leaving("liner@203.0.113.9"));
  assert.deepEqual(left, []);
  await until(() => left.length);
  assert.deepEqual(left, ["liner@203.0.113.9"]);
  assert.equal(r.f.calls().length, 1);
  assert.ok(!envs.leaving("liner@203.0.113.9"));
});

test("The folder of keys is one no agent reads unasked, and a computer that can't have servers for bots says so before anything", async (t) => {
  assert.ok(keyPlace("/Users/me/.liner-code/vps/liner_ed25519") && keyPlace("/Users/me/.liner-code/vps/known_hosts"));
  const own = new OwnSsh(mkdtempSync(join(tmpdir(), "pc-")));
  const vps = new Vps({ own, env: {}, store: {} as never, computers: () => ({}) as never, environments: () => ({}) as never, servers: () => ({ cant: "Not from this PC." }) as never, alwaysOn: () => undefined });
  t.after(() => vps.stop());
  await assert.rejects(vps.look({ address: "203.0.113.9", user: "root" }), /Not from this PC/);
});

test("An install whose line dropped is ended by the next one, and a program that only has its number now is left alone", { skip: windows || (spawnSync("pgrep", ["-V"]).error ? "no pgrep here" : false) }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), "alone-"));
  mkdirSync(join(home, ".liner-server"));
  const pid = join(home, ".liner-server", "installing.pid");
  const env = { HOME: home, PATH: "/usr/bin:/bin" };
  const alone = ['L="$HOME/.liner-server"', ...ALONE].join("\n");
  const first = spawn("sh", ["-s"], { env, stdio: ["pipe", "ignore", "ignore"], detached: true });
  const other = spawn("sleep", ["30"], { stdio: "ignore" });
  t.after(() => void other.kill("SIGKILL"));
  first.stdin.end(`${alone}\nsleep 30\necho late > "$L/late"\n`);
  await until(() => existsSync(pid) && readFileSync(pid, "utf8").trim() === String(first.pid));
  await until(() => spawnSync("pgrep", ["-P", String(first.pid)]).status === 0);
  const child = spawnSync("pgrep", ["-P", String(first.pid)], { encoding: "utf8" }).stdout.trim();
  assert.equal(spawnSync("sh", ["-s"], { env, input: `${alone}\n:\n` }).status, 0);
  await until(() => first.signalCode === "SIGKILL");
  assert.equal(spawnSync("ps", ["-p", child, "-o", "stat="], { encoding: "utf8" }).stdout.trim().replace(/^Z.*/, ""), "", "what it ran ended with it");
  assert.ok(!existsSync(join(home, ".liner-server", "late")) && !existsSync(pid));
  writeFileSync(pid, String(other.pid));
  assert.equal(spawnSync("sh", ["-s"], { env, input: `${alone}\n:\n` }).status, 0);
  await wait(50);
  assert.equal(other.signalCode, null);
});

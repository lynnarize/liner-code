/*
  What root does on a server that is added with its password (engine/src/vps/scripts.ts), on real ones: Ubuntu 24.04 with systemd, its own sshd and
  sudo, each in a container of its own that goes when its test ends. Only with LINER_VPS_DOCKER=1, before a release that changed any of
  it: it wants docker, the network for apt, and a few minutes. The parts that put Liner Code there are stand-ins here (vps-rig.ts); they have
  tests of their own.
*/
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { keysOnlyScript } from "../src/vps/scripts.ts";
import type { VpsSafer } from "../../contracts/src/vps.ts";
import { states, until, vpsRig, wait } from "./vps-rig.ts";

const skip = process.env.LINER_VPS_DOCKER === "1" ? false : "only with LINER_VPS_DOCKER=1";
const IMAGE = "liner-vps-test";
const PW = { root: `Root pa$$ "word" 1`, ubuntu: `Ubuntu pa'ss 2`, cloud: "Cloud-word-4", plain: "Plain-word-3" };
const FILE = `FROM ubuntu:24.04
RUN DEBIAN_FRONTEND=noninteractive apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq systemd systemd-sysv dbus dbus-user-session openssh-server sudo libpam-systemd cron >/dev/null 2>&1 && mkdir -p /run/sshd && rm -rf /var/lib/apt/lists/*
RUN useradd -m -s /bin/bash -G sudo ubuntu 2>/dev/null; usermod -aG sudo ubuntu; useradd -m -s /bin/bash cloud; useradd -m -s /bin/bash plain; echo 'cloud ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/90-cloud; printf 'PasswordAuthentication yes\\nPermitRootLogin yes\\n' > /etc/ssh/sshd_config.d/50-cloud-init.conf
CMD ["/sbin/init"]
`;
const docker = (args: string[], input?: string) => execFileSync("docker", args, { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], maxBuffer: 1e8 }).trim();
const vms: string[] = [];
let n = 0;
/** A server of its own, `before` its first sign-in. Its first process is systemd unless another is named. */
async function server(before = "true", init: string[] = []) {
  const name = `liner-vps-${process.pid}-${++n}`;
  // One that stays the same over a restart.
  const port = await new Promise<number>((ok) => ((x) => x.listen(0, "127.0.0.1", () => ((p) => x.close(() => ok(p)))((x.address() as { port: number }).port)))(createServer()));
  vms.push(name);
  docker(["run", "-d", "--name", name, "--hostname", "vps", "--privileged", "--cgroupns=host", "-v", "/sys/fs/cgroup:/sys/fs/cgroup:rw", "--tmpfs", "/run", "--tmpfs", "/tmp", "-p", `127.0.0.1:${port}:22`, IMAGE, ...init]);
  const sh = (line: string) => {
    try {
      return docker(["exec", name, "bash", "-c", `umask 022; ${line}`]);
    } catch (e) {
      return String((e as { stdout?: string }).stdout ?? "").trim();
    }
  };
  const up = () => (init.length ? wait(1500) : until(() => /running|degraded/.test(sh("systemctl is-system-running")), 60_000, "the server's start"));
  await up();
  docker(["exec", "-i", name, "chpasswd"], Object.entries(PW).map(([u, p]) => `${u}:${p}\n`).join(""));
  sh(before);
  return { name, sh, at: `127.0.0.1:${port}`, restart: async () => (docker(["restart", "-t", "3", name]), await up()) };
}
before(() => {
  if (!skip) docker(["build", "-q", "-t", IMAGE, "-"], FILE);
});
after(() => {
  if (vms.length) docker(["rm", "-f", ...vms]);
});
const KEYS = "/home/liner/.ssh/authorized_keys";
/** What any process of this machine or the servers on it has on its command line or in its environment, but for this one. */
function spy(secret: string) {
  const found = new Set<string>();
  const t = setInterval(() => {
    for (const pid of readdirSync("/proc").filter((x) => /^\d+$/.test(x) && Number(x) !== process.pid))
      for (const f of ["cmdline", "environ"])
        try {
          if (readFileSync(`/proc/${pid}/${f}`, "utf8").includes(secret)) found.add(`${f}: ${readFileSync(`/proc/${pid}/cmdline`, "utf8").replaceAll("\0", " ").slice(0, 100)}`);
        } catch {
          // it ended
        }
  }, 2);
  return () => (clearInterval(t), [...found]);
}

test("On a server signed in to as root, agents get an account of their own with no password and no rights, twice added to once made", { skip, timeout: 240_000 }, async (t) => {
  const s = await server();
  const r = vpsRig();
  t.after(r.cleanup);
  const seen = spy(PW.root);
  const run = await r.ended(await r.go(s.at, "root", PW.root), 200_000);
  assert.deepEqual(seen(), []);
  assert.ok(run.steps[2].state === "done", JSON.stringify(run));
  assert.deepEqual(r.calls[0], { what: "servers.add", p: { target: "liner@127.0.0.1", fetchNode: true } });
  assert.match(s.sh("id liner"), /^uid=1\d+\(liner\) gid=\d+\(liner\) groups=\d+\(liner\)$/);
  assert.match(s.sh("sudo -l -U liner"), /not allowed to run sudo/);
  assert.equal(s.sh("getent shadow liner | cut -d: -f2"), "*");
  assert.equal(s.sh(`stat -c '%a %U' /home/liner /home/liner/.ssh ${KEYS}`), "700 liner\n700 liner\n600 liner");
  assert.equal(s.sh("ls /var/lib/systemd/linger"), "liner");
  assert.match(s.sh("which git curl"), /git[\s\S]*curl/);
  assert.equal(s.sh("grep -rlF 'Root pa' /root /home /var/lib /var/log /etc /tmp 2>/dev/null"), "");
  // Again, from another app that knows nothing of it: the same account, with that one's key beside the first.
  const other = vpsRig();
  t.after(other.cleanup);
  await other.ended(await other.go(s.at, "root", PW.root), 200_000);
  assert.deepEqual(other.calls[0].p, { target: "liner@127.0.0.1", fetchNode: true });
  assert.equal(s.sh(`wc -l < ${KEYS}`), "2");
  assert.equal(s.sh("ls /home"), "cloud\nliner\nplain\nubuntu");
});

test("An account called liner that Liner Code didn't make is left alone", { skip, timeout: 240_000 }, async (t) => {
  const s = await server("useradd -m -G sudo liner");
  const r = vpsRig();
  t.after(r.cleanup);
  await r.ended(await r.go(s.at, "cloud", PW.cloud), 200_000);
  assert.deepEqual(r.calls[0].p, { target: "liner2@127.0.0.1", fetchNode: true });
  assert.equal(s.sh(`test -e ${KEYS} && echo there`), "");
});

test("sudo that wants the password gets it with no trace, a wrong one is told, and a try that begins there asks for it again", { skip, timeout: 240_000 }, async (t) => {
  const s = await server("useradd() { :; }; mv /usr/sbin/useradd /usr/sbin/useradd.away; printf '#!/bin/sh\\nexit 1\\n' > /usr/sbin/useradd; chmod 755 /usr/sbin/useradd");
  const r = vpsRig();
  t.after(r.cleanup);
  const seen = spy(PW.ubuntu);
  const id = await r.go(s.at, "ubuntu", PW.ubuntu);
  const no = await r.ended(id, 200_000);
  assert.equal(states(no), "done done failed waiting waiting waiting", JSON.stringify(no));
  assert.equal(no.needsPassword, true);
  s.sh("mv /usr/sbin/useradd.away /usr/sbin/useradd");
  r.vps.again({ runId: id, password: "not-that-one-9" });
  const wrong = await r.ended(id, 60_000);
  assert.equal(wrong.problem?.kind, "password", JSON.stringify(wrong));
  assert.equal(wrong.needsPassword, true);
  r.vps.again({ runId: id, password: PW.ubuntu });
  const yes = await r.ended(id, 200_000);
  assert.equal(yes.steps[2].state, "done", JSON.stringify(yes));
  assert.deepEqual(seen(), []);
  assert.deepEqual(r.calls[0].p, { target: "liner@127.0.0.1", fetchNode: true });
  assert.equal(r.own.of("liner@127.0.0.1")?.root, undefined, "with nobody's password it may change nothing there");
  assert.equal(s.sh("grep -rlF \"Ubuntu pa'ss\" /root /home /var/lib /var/log /etc /tmp 2>/dev/null; journalctl --no-pager | grep -cF \"pa'ss\""), "0");
});

test("Where only some accounts may sign in, the person's own is used, but never root's", { skip, timeout: 240_000 }, async (t) => {
  const s = await server("echo 'AllowUsers root cloud' > /etc/ssh/sshd_config.d/10-allow.conf");
  const r = vpsRig();
  t.after(r.cleanup);
  const root = await r.ended(await r.go(s.at, "root", PW.root), 200_000);
  assert.match(root.problem?.message ?? "", /Agents never run as root/);
  assert.equal(r.calls.length, 0);
  await r.ended(await r.go(s.at, "cloud", PW.cloud), 200_000);
  assert.deepEqual(r.calls[0].p, { target: "cloud@127.0.0.1", fetchNode: true });
  assert.match(s.sh("ls /var/lib/systemd/linger"), /cloud/);
});

test("An account with no rights is used as it is, and one with no Git is told what to run", { skip, timeout: 240_000 }, async (t) => {
  const s = await server();
  const r = vpsRig();
  t.after(r.cleanup);
  const id = await r.go(s.at, "plain", PW.plain);
  const no = await r.ended(id, 60_000);
  assert.match(no.problem?.command ?? "", /^sudo apt-get update && sudo apt-get install -y git curl/);
  assert.equal(no.needsPassword, undefined);
  s.sh(no.problem!.command!.replaceAll("sudo ", ""));
  r.vps.again({ runId: id });
  const yes = await r.ended(id, 60_000);
  assert.equal(yes.steps[2].state, "done", JSON.stringify(yes));
  assert.deepEqual(r.calls[0].p, { target: "plain@127.0.0.1", fetchNode: true });
});

const effective = "mkdir -p /run/sshd; sshd -T | grep -E '^(passwordauthentication|kbdinteractiveauthentication|permitrootlogin) ' | sort | tr '\\n' ' '";
/** A run that got to ready on stand-ins: `stay` looks at services that aren't there, so they are made to look so. */
const STANDS = "mkdir -p /opt/fake; printf '#!/bin/sh\\ncase \"$*\" in *is-enabled*) echo enabled;; *is-active*liner-server*|*is-active*liner-headless*) echo active;; *) exec /usr/bin/systemctl \"$@\";; esac\\n' > /usr/local/bin/systemctl; chmod 755 /usr/local/bin/systemctl";
async function ready(s: Awaited<ReturnType<typeof server>>, r: ReturnType<typeof vpsRig>, user: keyof typeof PW) {
  const id = await r.go(s.at, user, PW[user]);
  const run = await r.ended(id, 200_000);
  assert.ok(run.ready?.safer, JSON.stringify(run));
  return id;
}
/** Failed, and passwords are on as before: nothing is said of them. */
const leftOn = (s: VpsSafer) => assert.deepEqual([s.at, s.keysOnly, s.returning, s.unsure], ["failed", undefined, undefined, undefined], JSON.stringify(s));
const saferEnd = (r: ReturnType<typeof vpsRig>, id: string, ms = 200_000) => until(() => ((s) => s && ["done", "failed"].includes(s.at) && s)(r.vps.run({ runId: id }).ready?.safer), ms, "the end of make it safer");

test("Password sign-in goes off, whichever way the settings are laid out, and the way back is taken off with the key proven", { skip, timeout: 400_000 }, async (t) => {
  const plainFile = "printf 'Port 22\\nPasswordAuthentication yes\\nPermitRootLogin yes\\nUsePAM yes\\nSubsystem sftp /usr/lib/openssh/sftp-server\\n' > /etc/ssh/sshd_config";
  const late = "printf 'PasswordAuthentication yes\\nInclude /etc/ssh/sshd_config.d/*.conf\\nPermitRootLogin yes\\nUsePAM yes\\n' > /etc/ssh/sshd_config";
  for (const [kind, before, where] of [["the folder first", "true", "/etc/ssh/sshd_config.d/00-liner-code.conf"], ["one file, a service of its own", `${plainFile}; systemctl disable --now ssh.socket; systemctl enable --now ssh.service`, "/etc/ssh/sshd_config"], ["the folder too late", late, "/etc/ssh/sshd_config"]]) {
    const s = await server(`${STANDS}; ${before}`);
    const r = vpsRig({ waits: { undoSec: 25 } });
    t.after(r.cleanup);
    const id = await ready(s, r, "root");
    r.vps.safer({ runId: id });
    const safer = await saferEnd(r, id);
    assert.equal(safer.at, "done", `${kind}: ${JSON.stringify(safer)}`);
    assert.equal(safer.keysOnly, true);
    assert.equal(s.sh(effective), "kbdinteractiveauthentication no passwordauthentication no permitrootlogin without-password", kind);
    assert.match(s.sh(`cat ${where}`), /Liner Code: only keys sign in|Written by Liner Code/);
    assert.equal(s.sh("systemctl is-active liner-undo-keys-only.timer; ls /var/lib/liner-code/undo.sh 2>/dev/null"), "inactive");
    await wait(27_000);
    assert.match(s.sh(effective), /passwordauthentication no/, `${kind}: it stays off after the time of the way back`);
    const fresh = vpsRig();
    t.after(fresh.cleanup);
    assert.equal((await fresh.ended(await fresh.go(s.at, "root", PW.root))).problem?.kind, "keys-only", kind);
  }
});

test("When the key stops working after the change, the server itself lets passwords in again", { skip, timeout: 400_000 }, async (t) => {
  // The key goes the moment the change is there, for every account: nobody can reach the server to undo it.
  const s = await server(`${STANDS}; systemd-run --quiet --unit=thief /bin/sh -c 'while [ ! -e /etc/ssh/sshd_config.d/00-liner-code.conf ]; do sleep 0.02; done; rm -rf /home/*/.ssh /root/.ssh'`);
  const r = vpsRig({ waits: { undoSec: 25, proveMs: 6000, askMs: 3000 } });
  t.after(r.cleanup);
  const id = await ready(s, r, "cloud");
  const from = Date.now();
  r.vps.safer({ runId: id });
  const safer = await saferEnd(r, id);
  assert.equal(safer.at, "failed", JSON.stringify(safer));
  assert.equal(safer.keysOnly, undefined);
  assert.equal(safer.returning, true, JSON.stringify(safer));
  assert.match(s.sh(effective), /passwordauthentication no/, "nobody could undo it yet");
  await until(() => /passwordauthentication yes/.test(s.sh(effective)), 40_000, "the way back");
  assert.ok(Date.now() - from > 20_000);
  const again = vpsRig();
  t.after(again.cleanup);
  assert.equal((await again.ended(await again.go(s.at, "cloud", PW.cloud), 200_000)).steps[1].state, "done");
});

test("When only the agents' account loses its key, the change is undone at once", { skip, timeout: 400_000 }, async (t) => {
  const s = await server(`${STANDS}; systemd-run --quiet --unit=thief /bin/sh -c 'while [ ! -e /etc/ssh/sshd_config.d/00-liner-code.conf ]; do sleep 0.02; done; rm -rf /home/liner/.ssh'`);
  const r = vpsRig({ waits: { undoSec: 300, proveMs: 4000 } });
  t.after(r.cleanup);
  const id = await ready(s, r, "cloud");
  r.vps.safer({ runId: id });
  const safer = await saferEnd(r, id);
  leftOn(safer);
  assert.equal(s.sh(effective), "kbdinteractiveauthentication no passwordauthentication yes permitrootlogin yes");
  assert.equal(s.sh("systemctl is-active liner-undo-keys-only.timer; ls /var/lib/liner-code/undo.sh /etc/ssh/sshd_config.d/00-liner-code.conf 2>/dev/null"), "inactive");
});

type Rig = ReturnType<typeof vpsRig>;
type Said = { said: Record<string, string> };
/** Stands between a rig and root's shell there: `f` gets which of the three it is, and `go`, which does it. */
function between(r: Rig, f: (what: "off" | "keep" | "undo", go: () => Promise<Said>) => Promise<Said>) {
  const v = r.vps as unknown as { rooted(l: unknown, script: string, ms: number): Promise<Said> };
  const real = v.rooted.bind(v);
  v.rooted = (l, script, ms) => {
    const what = script.includes("LINER undone=") ? "undo" : script.includes("kept.new") ? "keep" : script.includes("LINER off=1") ? "off" : undefined;
    return what ? f(what, () => real(l, script, ms)) : real(l, script, ms);
  };
}
const lost = () => Promise.reject(new Error("The line dropped."));
/** All that a change leaves while it isn't proven. */
const LEFT = "ls -d /etc/systemd/system/liner-undo* /etc/systemd/system/*/liner-undo* /etc/cron.d/liner* /var/lib/liner-code/undo* /etc/ssh/*liner-undo /etc/ssh/*liner-new /etc/ssh/sshd_config.d/*.new 2>/dev/null; systemctl list-units --all --plain --no-legend 2>/dev/null | grep liner-undo";
const on = (s: { sh(l: string): string }) => /passwordauthentication yes/.test(s.sh(effective));
const NOKEYS = "rm -rf /root/.ssh /home/*/.ssh";

test("A restart of the server before the key was proven brings passwords back by itself, and one after it changes nothing", { skip, timeout: 400_000 }, async (t) => {
  const s = await server(STANDS);
  const r = vpsRig({ waits: { undoSec: 25 } });
  t.after(r.cleanup);
  const id = await ready(s, r, "root");
  // The app quits as the change is in, the key is lost and the server restarts.
  between(r, async (what, go) => ((x) => (what === "off" && r.vps.stop(), x))(await go()));
  r.vps.safer({ runId: id });
  await saferEnd(r, id);
  assert.ok(!on(s));
  s.sh(NOKEYS);
  await s.restart();
  assert.match(s.sh(effective), /passwordauthentication no/, "not yet: its time runs from the start");
  await until(() => on(s), 60_000, "the way back after a restart");
  await until(() => s.sh(LEFT) === "", 10_000, "nothing left of it");
  const b = vpsRig();
  t.after(b.cleanup);
  const again = await ready(s, b, "root");
  // Restarted between the change and the proof, with the key in place: it is proven after that and stays, also over the next restart.
  let first = true;
  between(b, async (what, go) => {
    const x = await go();
    if (what === "off" && first) (first = false), await s.restart();
    return x;
  });
  b.vps.safer({ runId: again });
  const safer = await saferEnd(b, again);
  assert.deepEqual([safer.at, safer.keysOnly], ["done", true], JSON.stringify(safer));
  assert.equal(s.sh(LEFT), "");
  await s.restart();
  await wait(5000);
  assert.equal(s.sh(effective), "kbdinteractiveauthentication no passwordauthentication no permitrootlogin without-password");
});

test("Whichever answer is lost, what is said is what stands there", { skip, timeout: 400_000 }, async (t) => {
  const s = await server(STANDS);
  const r = vpsRig({ waits: { undoSec: 30, proveMs: 8000, askMs: 4000 } });
  t.after(r.cleanup);
  const id = await ready(s, r, "root");
  const press = async (f: Parameters<typeof between>[1]) => {
    between(r, f);
    r.vps.safer({ runId: id });
    return saferEnd(r, id);
  };
  // That the change is in: taken back at once.
  const a = await press((what, go) => (what === "off" ? go().then(lost) : go()));
  leftOn(a);
  assert.ok(on(s) && s.sh(LEFT) === "");
  // The same, and nobody can be asked: it comes back by itself.
  (r.vps as unknown as { rooted?: unknown }).rooted = Object.getPrototypeOf(r.vps).rooted;
  const b = await press((what, go) => (what === "off" ? go().then(lost) : what === "undo" ? lost() : go()));
  assert.deepEqual([b.at, b.returning, b.keysOnly], ["failed", true, undefined], JSON.stringify(b));
  assert.ok(!on(s));
  await until(() => on(s), 60_000, "the way back");
  // Its time came while the key was being looked at: it can't be kept any more.
  (r.vps as unknown as { rooted?: unknown }).rooted = Object.getPrototypeOf(r.vps).rooted;
  const c = await press(async (what, go) => (what === "keep" && (await until(() => on(s), 60_000, "its time")), go()));
  leftOn(c);
  assert.match(c.problem!.message, /went back to its settings of before\.$/);
  // Asked to stay, and nobody can be asked how it went: it is said that this isn't known.
  (r.vps as unknown as { rooted?: unknown }).rooted = Object.getPrototypeOf(r.vps).rooted;
  const d = await press((what, go) => (what === "keep" ? go().then(lost) : what === "undo" ? lost() : go()));
  assert.deepEqual([d.at, d.unsure, d.returning, d.keysOnly], ["failed", true, undefined, undefined], JSON.stringify(d));
  assert.ok(!on(s) && s.sh(LEFT) === "", "it was kept");
  // That it stays: asked again, it says so, and the next press finds it off and proves it.
  s.sh("rm /etc/ssh/sshd_config.d/00-liner-code.conf; systemctl reload ssh");
  (r.vps as unknown as { rooted?: unknown }).rooted = Object.getPrototypeOf(r.vps).rooted;
  let once = true;
  const e = await press((what, go) => (what === "keep" && once ? ((once = false), go().then(lost)) : what === "keep" ? lost() : go()));
  assert.deepEqual([e.at, e.keysOnly, e.problem], ["done", true, undefined], JSON.stringify(e));
  assert.equal(s.sh(effective), "kbdinteractiveauthentication no passwordauthentication no permitrootlogin without-password", "root's part too, however often it was taken back before");
  assert.equal(s.sh(LEFT), "");
});

test("A way back that can't put the settings back says so and goes on trying until it can", { skip, timeout: 400_000 }, async (t) => {
  const s = await server(`${STANDS}; printf 'PasswordAuthentication yes\nPermitRootLogin yes\nUsePAM yes' > /etc/ssh/sshd_config; cp /etc/ssh/sshd_config /root/orig; systemctl reload ssh`);
  const r = vpsRig({ waits: { undoSec: 10, proveMs: 3000, askMs: 3000 } });
  t.after(r.cleanup);
  const id = await ready(s, r, "root");
  between(r, async (what, go) => ((x) => (what === "off" && s.sh("chattr +i /etc/ssh/sshd_config; rm -rf /home/liner/.ssh"), x))(await go()));
  r.vps.safer({ runId: id });
  const safer = await saferEnd(r, id);
  assert.deepEqual([safer.at, safer.returning, safer.keysOnly], ["failed", true, undefined], JSON.stringify(safer));
  await wait(35_000);
  assert.ok(!on(s) && /undo\.sh/.test(s.sh(LEFT)), "it stands as long as it isn't done");
  s.sh("chattr -i /etc/ssh/sshd_config");
  await until(() => on(s), 60_000, "the way back");
  await until(() => s.sh(LEFT) === "", 10_000, "nothing left of it");
  assert.equal(s.sh("cmp /root/orig /etc/ssh/sshd_config && echo same"), "same");
});

test("A disk with no room leaves sshd's settings whole, before the change and after it", { skip, timeout: 400_000 }, async (t) => {
  const small = "mkdir /root/ssh && cp -a /etc/ssh/. /root/ssh/ && rm /root/ssh/moduli && mount -t tmpfs -o size=128k tmpfs /etc/ssh && cp -a /root/ssh/. /etc/ssh/ && printf 'PasswordAuthentication yes\nPermitRootLogin yes\nUsePAM yes\n' > /etc/ssh/sshd_config && cp /etc/ssh/sshd_config /root/orig && systemctl reload ssh";
  const fill = "cat /dev/zero > /etc/ssh/full 2>/dev/null; true";
  const s = await server(`${STANDS}; ${small}; ${fill}`);
  const r = vpsRig({ waits: { undoSec: 300, proveMs: 3000, askMs: 3000 } });
  t.after(r.cleanup);
  const id = await ready(s, r, "root");
  const same = () => s.sh("cmp /root/orig /etc/ssh/sshd_config && echo same");
  r.vps.safer({ runId: id });
  const before = await saferEnd(r, id);
  leftOn(before);
  assert.ok(same() === "same" && on(s) && s.sh(LEFT) === "", s.sh(LEFT));
  s.sh("rm /etc/ssh/full");
  between(r, async (what, go) => ((x) => (what === "off" && s.sh(`${fill}; rm -rf /home/liner/.ssh`), x))(await go()));
  r.vps.safer({ runId: id });
  const after = await saferEnd(r, id);
  leftOn(after);
  assert.ok(same() === "same" && on(s) && s.sh(LEFT) === "", s.sh(LEFT));
});

test("Two computers that make one server safer never take each other's work back unsaid", { skip, timeout: 400_000 }, async (t) => {
  const s = await server(STANDS);
  const [a, b] = [vpsRig({ waits: { proveMs: 4000, askMs: 3000 } }), vpsRig({ waits: { proveMs: 4000, askMs: 3000 } })];
  t.after(() => (a.cleanup(), b.cleanup()));
  const ia = await ready(s, a, "root");
  const ib = await ready(s, b, "root");
  // The second comes while the first one's change waits for its proof: the first is taken back, finds them off by the second's, and proves its key on that.
  let done: Promise<unknown> | undefined;
  between(a, async (what, go) => {
    if (what === "keep") {
      b.vps.safer({ runId: ib });
      await (done = saferEnd(b, ib));
    }
    return go();
  });
  a.vps.safer({ runId: ia });
  const first = await saferEnd(a, ia);
  assert.equal(((await done) as { at: string }).at, "done", JSON.stringify(b.vps.run({ runId: ib }).ready?.safer));
  assert.deepEqual([first.at, first.keysOnly, first.problem], ["done", true, undefined], JSON.stringify(first));
  assert.ok(!on(s) && s.sh(LEFT) === "");
  // One that finds them off, and whose agents' key is gone, says that they are off and leaves them so.
  const file = s.sh("cat /etc/ssh/sshd_config.d/00-liner-code.conf");
  s.sh("cp -a /home/liner/.ssh /root/keep; rm -rf /home/liner/.ssh");
  const c = vpsRig({ waits: { proveMs: 3000, askMs: 2000 } });
  t.after(c.cleanup);
  s.sh(`echo '${c.own.key()} liner-code' >> /root/.ssh/authorized_keys; cp -a /root/keep /home/liner/.ssh`);
  const ic = await c.go(s.at, "root");
  const ready3 = await c.ended(ic, 100_000);
  assert.equal(ready3.ready?.safer?.keysOnly, true, JSON.stringify(ready3));
  between(c, async (what, go) => ((x) => (what === "off" && s.sh("rm -rf /home/liner/.ssh"), x))(await go()));
  c.vps.safer({ runId: ic });
  const third = await saferEnd(c, ic);
  assert.deepEqual([third.at, third.keysOnly], ["failed", true], JSON.stringify(third));
  assert.equal(s.sh("cat /etc/ssh/sshd_config.d/00-liner-code.conf"), file);
  assert.equal(s.sh(LEFT), "");
});

test("Accounts that sshd's own settings let in with a password all the same are told of and left as they are", { skip, timeout: 400_000 }, async (t) => {
  for (const [kind, before, says] of [
    ["in the settings", "printf '\nMatch User plain\n  PasswordAuthentication yes\n' >> /etc/ssh/sshd_config", true],
    ["in a file they name", "printf 'Match User plain\n  PasswordAuthentication=yes\n' > /etc/ssh/sshd_config.d/70-mine.conf", true],
    ["a block that lets nobody in", "printf '\nMatch User plain\n  X11Forwarding no\n' >> /etc/ssh/sshd_config", undefined],
  ] as const) {
    const s = await server(`${STANDS}; ${before}; systemctl reload ssh`);
    const r = vpsRig();
    t.after(r.cleanup);
    const id = await ready(s, r, "root");
    r.vps.safer({ runId: id });
    const safer = await saferEnd(r, id);
    assert.deepEqual([safer.at, safer.exceptions], ["done", says], `${kind}: ${JSON.stringify(safer)}`);
    if (says) assert.match(s.sh("sshd -T -C user=plain,host=x,addr=192.0.2.4 | grep ^passwordauth"), /yes/, kind);
    // And to the next one, who finds them off.
    const b = vpsRig();
    t.after(b.cleanup);
    s.sh(`echo '${b.own.key()} liner-code' >> /root/.ssh/authorized_keys`);
    const ib = await b.go(s.at, "root");
    await b.ended(ib, 100_000);
    b.vps.safer({ runId: ib });
    assert.equal((await saferEnd(b, ib)).exceptions, says, kind);
  }
});

test("An account Liner Code made and somebody changed since is theirs: it is left as it is, and the next name is taken", { skip, timeout: 400_000 }, async (t) => {
  const changes: [string, string][] = [
    ["made anew with the same number", "U=$(id -u liner); pkill -KILL -u liner; userdel -rf liner 2>/dev/null; useradd -m -u $U -s /bin/bash -G sudo -c 'Lena Iner' liner; echo liner:Mine-1 | chpasswd"],
    ["given a password", "echo liner:Mine-1 | chpasswd"],
    ["given sudo", "usermod -aG sudo liner"],
  ];
  for (const [what, change] of changes) {
    const s = await server();
    const a = vpsRig();
    t.after(a.cleanup);
    await a.ended(await a.go(s.at, "root", PW.root), 200_000);
    assert.deepEqual(a.calls[0].p, { target: "liner@127.0.0.1", fetchNode: true });
    s.sh(change);
    const look = "getent shadow liner; id liner; getent passwd liner; cat /home/liner/.ssh/authorized_keys";
    const was = s.sh(look);
    const b = vpsRig();
    t.after(b.cleanup);
    await b.ended(await b.go(s.at, "root", PW.root), 200_000);
    assert.deepEqual(b.calls[0].p, { target: "liner2@127.0.0.1", fetchNode: true }, what);
    assert.equal(s.sh(look), was, what);
  }
});

test("Root's right password is told as root's where the server never takes one from root", { skip, timeout: 120_000 }, async (t) => {
  const s = await server("printf 'PasswordAuthentication yes\n' > /etc/ssh/sshd_config.d/50-cloud-init.conf; systemctl reload ssh; usermod -s /usr/sbin/nologin plain");
  const r = vpsRig();
  t.after(r.cleanup);
  const root = await r.ended(await r.go(s.at, "root", PW.root), 60_000);
  assert.equal(root.problem?.kind, "root-password", JSON.stringify(root));
  const plain = await r.ended(await r.go(s.at, "plain", PW.plain), 60_000);
  assert.match(plain.problem?.message ?? "", /runs no commands for that account/, JSON.stringify(plain));
});

test("While the server is away a second press says that nobody knows how passwords stand, and one after it is back proves the key", { skip, timeout: 300_000 }, async (t) => {
  const s = await server(STANDS);
  const r = vpsRig({ waits: { undoSec: 60, proveMs: 2000, askMs: 2000 } });
  t.after(r.cleanup);
  const id = await ready(s, r, "root");
  between(r, async (what, go) => ((x) => (what === "off" && docker(["pause", s.name]), x))(await go()));
  r.vps.safer({ runId: id });
  const a = await saferEnd(r, id);
  assert.deepEqual([a.at, a.returning], ["failed", true], JSON.stringify(a));
  r.vps.safer({ runId: id });
  const b = await saferEnd(r, id);
  assert.deepEqual([b.at, b.unsure, b.returning, b.keysOnly], ["failed", true, undefined, undefined], JSON.stringify(b));
  docker(["unpause", s.name]);
  (r.vps as unknown as { rooted?: unknown }).rooted = Object.getPrototypeOf(r.vps).rooted;
  r.vps.safer({ runId: id });
  const c = await saferEnd(r, id);
  assert.deepEqual([c.at, c.keysOnly, c.unsure], ["done", true, undefined], JSON.stringify(c));
  assert.ok(!on(s) && s.sh(LEFT) === "");
});

test("A program that hangs in the middle of a change doesn't keep the way back from its time", { skip, timeout: 400_000 }, async () => {
  // sync hangs once the change is in, as on a dead network disk.
  const hangs = "mkdir -p /root/b; printf '#!/bin/sh\nif grep -rqs \"PasswordAuthentication no\" /etc/ssh/sshd_config.d; then sleep 1000; fi\nexec /usr/bin/sync \"$@\"\n' > /root/b/sync; chmod 755 /root/b/sync";
  const id = "0123456789abcdef";
  // With `timeout` the change goes on without it; with none, the script that holds the lock is ended by the way back, and nothing else is.
  for (const [none, ms] of [["", 60_000], ["; rm /usr/bin/timeout", 130_000]] as const) {
    const s = await server(`${hangs}${none}`);
    docker(["exec", "-i", s.name, "sh", "-c", "cat > /root/off"], keysOnlyScript(8, id));
    // A shell that is nobody's business has the number of an earlier holder in the file beside it.
    s.sh("mkdir -p /var/lib/liner-code; setsid sh -c 'sleep 900; :' > /dev/null 2>&1 & echo $! > /root/other; echo \"$(cat /root/other) 1 1 $(cat /proc/sys/kernel/random/boot_id)\" > /var/lib/liner-code/holder.in");
    s.sh("PATH=/root/b:$PATH setsid sh /root/off > /root/out 2>&1 &");
    await until(() => /passwordauthentication no/.test(s.sh(effective)), 20_000, "the change");
    const from = Date.now();
    await until(() => on(s), ms, `the way back${none}`);
    if (none) assert.ok(Date.now() - from > 50_000, "not before a minute");
    await until(() => s.sh(LEFT) === "", 40_000, "nothing left of it");
    assert.equal(s.sh("kill -0 $(cat /root/other) && echo runs"), "runs");
  }
});

const BARE = "printf '#!/bin/sh\\ncase \"$*\" in *is-enabled*liner-*) echo enabled;; *is-active*liner-server) echo active;; *show-environment*) ;; *) exit 1;; esac\\n' > /usr/local/bin/systemctl; chmod 755 /usr/local/bin/systemctl; mkdir -p /var/lib/systemd/linger; touch /var/lib/systemd/linger/liner";
const bare = (cron: boolean) => ["/bin/sh", "-c", `mkdir -p /run/sshd; /usr/sbin/sshd; ${cron ? "cron; " : ""}exec sleep infinity`];

test("With no systemd the way back is cron's, over a restart too, and with neither nothing is changed", { skip, timeout: 600_000 }, async (t) => {
  const none = await server(BARE, bare(false));
  const n = vpsRig();
  t.after(n.cleanup);
  const ni = await ready(none, n, "root");
  n.vps.safer({ runId: ni });
  const no = await saferEnd(n, ni);
  leftOn(no);
  assert.match(no.problem!.message, /found no way/);
  assert.ok(on(none) && none.sh(LEFT) === "", none.sh(LEFT));

  const s = await server(BARE, bare(true));
  const r = vpsRig({ waits: { undoSec: 20, proveMs: 3000, askMs: 3000 } });
  t.after(r.cleanup);
  const id = await ready(s, r, "root");
  between(r, async (what, go) => ((x) => (what === "off" && (r.vps.stop(), s.sh(NOKEYS)), x))(await go()));
  r.vps.safer({ runId: id });
  const quit = await saferEnd(r, id);
  assert.ok(!on(s), `${JSON.stringify(quit)} ${s.sh(LEFT)}`);
  await s.restart();
  await until(() => on(s), 100_000, "cron's way back after a restart");
  await until(() => s.sh(LEFT) === "", 10_000, "nothing left of it");
  // With the key in place it stays off.
  const b = vpsRig({ waits: { undoSec: 20 } });
  t.after(b.cleanup);
  const ib = await ready(s, b, "root");
  b.vps.safer({ runId: ib });
  const kept = await saferEnd(b, ib);
  assert.equal(kept.at, "done", JSON.stringify(kept));
  assert.equal(s.sh(LEFT), "");
  await wait(65_000);
  assert.ok(!on(s));
});

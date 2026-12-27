/*
  The headless side of an environment added over SSH: `liner service install|remove` (headless/service.ts), which brings
  Liner headless back after the server restarts without sudo, and `liner update` on a Liner installed into a folder of its
  own (npm install --prefix ~/.liner-headless/app), which updates it there rather than as a global install. systemctl and
  loginctl are stood in for; every file goes to a temp home. Run with `node --test engine/test/ssh-env-service.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { localPrefix, main } from "../src/headless/cli.ts";
import { filesOf, writeJson } from "../src/headless/home.ts";
import { agentPath, installService, removeService, unitPath } from "../src/headless/service.ts";
import { fakeDoor } from "./headless-fake-door.ts";
import { tarball } from "./ssh-env-fake.ts";

const temp = () => realpathSync(mkdtempSync(join(tmpdir(), "lc-service-")));

/** systemctl and loginctl as a Linux with user services would answer, lingering off until enable-linger. */
function linux(o: { systemd?: boolean; lingerAllowed?: boolean } = {}) {
  const calls: string[][] = [];
  let linger = false;
  const run = async (cmd: string, args: string[]) => {
    calls.push([cmd, ...args]);
    if (cmd === "systemctl") return { code: o.systemd === false ? 1 : 0, stdout: "" };
    if (args[0] === "show-user") return { code: 0, stdout: `Linger=${linger ? "yes" : "no"}\n` };
    if (args[0] === "enable-linger") {
      if (o.lingerAllowed === false) return { code: 1, stdout: "" };
      linger = true;
      return { code: 0, stdout: "" };
    }
    return { code: 1, stdout: "" };
  };
  return { calls, run };
}

test("liner service install writes a user service that starts the daemon with this Node and Liner's home, enables it and turns lingering on, never with sudo", async () => {
  const home = temp();
  const env = { HOME: home, USER: "me", PATH: "/usr/bin:/bin" };
  const l = linux();
  const r = await installService(join(home, ".liner-headless"), { env, self: "/opt/liner/engine/src/liner.js", node: "/opt/node/bin/node", platform: "linux", run: l.run });
  assert.equal(r.kind, "systemd");
  assert.equal(r.linger, true);
  assert.match(r.said, /comes back after a restart/);
  const unit = readFileSync(unitPath(env), "utf8");
  assert.equal(unitPath(env), join(home, ".config", "systemd", "user", "liner-headless.service"));
  assert.match(unit, /^ExecStart="\/opt\/node\/bin\/node" "\/opt\/liner\/engine\/src\/liner\.js" __daemon$/m);
  assert.ok(unit.includes(`Environment="LINER_HOME=${join(home, ".liner-headless")}"`));
  assert.ok(unit.includes('Environment="PATH=/opt/node/bin:/usr/bin:/bin"'));
  assert.ok(unit.includes("WantedBy=default.target"));
  // A daemon that exits not paired (3) isn't started again every 10 seconds: nothing it does then can pair it.
  assert.match(unit, /^Restart=on-failure$/m);
  assert.match(unit, /^RestartPreventExitStatus=3$/m);
  assert.deepEqual(l.calls.filter((c) => c[0] === "systemctl").map((c) => c.slice(1)), [["--user", "show-environment"], ["--user", "daemon-reload"], ["--user", "enable", "liner-headless.service"]]);
  assert.ok(l.calls.some((c) => c.join(" ") === "loginctl enable-linger me"));
  assert.ok(!l.calls.flat().includes("sudo"));
  assert.ok(!l.calls.some((c) => c.includes("start")), "the daemon that runs now isn't started a second time");

  const removed = await removeService({ env, self: "x", platform: "linux", run: l.run });
  assert.deepEqual(removed.files, [unitPath(env)]);
  assert.ok(!existsSync(unitPath(env)));
  assert.ok(l.calls.some((c) => c.join(" ") === "systemctl --user disable liner-headless.service"));
});

test("Without lingering allowed the user service says it comes back at sign-in; without user services, macOS gets a launch agent and anything else nothing", async () => {
  const home = temp();
  const env = { HOME: home, USER: "me" };
  const noLinger = await installService(join(home, ".liner-headless"), { env, self: "/l.js", node: "/n", platform: "linux", run: linux({ lingerAllowed: false }).run });
  assert.equal(noLinger.kind, "systemd");
  assert.equal(noLinger.linger, false);
  assert.match(noLinger.said, /when you sign in/);
  const none = await installService(join(home, ".liner-headless"), { env: { HOME: temp() }, self: "/l.js", node: "/n", platform: "linux", run: linux({ systemd: false }).run });
  assert.equal(none.kind, "none");
  assert.match(none.said, /won't come back by itself/);
  const mac = await installService(join(home, ".liner-headless"), { env, self: "/l.js", node: "/n", platform: "darwin", run: linux().run });
  assert.equal(mac.kind, "launchd");
  const plist = readFileSync(agentPath(env), "utf8");
  assert.ok(plist.includes("<string>/n</string><string>/l.js</string><string>__daemon</string>"));
  assert.ok(plist.includes(`<key>LINER_HOME</key><string>${join(home, ".liner-headless")}</string>`));
  assert.ok(plist.includes("<key>RunAtLoad</key><true/>"));
  assert.ok(!plist.includes("KeepAlive"), "launchd starts it at sign-in only, never again after it exits");
  assert.deepEqual((await removeService({ env, self: "x", platform: "darwin" })).files.includes(agentPath(env)), true);
  assert.ok(!existsSync(agentPath(env)));
});

test("liner service install answers in JSON for Liner Code to read, and the bot's help is left as it was", async () => {
  const home = temp();
  const out: string[] = [];
  const io = { out: (l: string) => out.push(l), err: () => {}, env: { HOME: home, LINER_HOME: join(home, ".liner-headless") }, cwd: home, self: "/l.js", platform: "darwin" as const };
  assert.equal(await main(["service", "install", "--json"], io), 0);
  const said = JSON.parse(out[0]) as { ok: boolean; kind: string; files: string[] };
  assert.equal(said.ok, true);
  assert.equal(said.kind, "launchd");
  assert.equal(await main(["service", "start"], io), 1);
  out.length = 0;
  await main(["help", "--bot"], io);
  assert.ok(!out.join("\n").includes("liner service"));
  assert.ok(out.join("\n").split("\n").length <= 25);
});

test("A Liner installed into a folder of its own is found as such, and a global or other install isn't", () => {
  assert.equal(localPrefix("/home/me/.liner-headless/app/node_modules/.bin/liner"), "/home/me/.liner-headless/app");
  assert.equal(localPrefix("/home/me/.liner-headless/app/node_modules/@liner-code/headless/engine/src/liner.js"), "/home/me/.liner-headless/app");
  assert.equal(localPrefix("/usr/local/lib/node_modules/@liner-code/headless/engine/src/liner.js"), undefined, "a global install under lib/");
  assert.equal(localPrefix("/usr/local/bin/liner"), undefined);
  assert.equal(localPrefix("/home/me/src/liner/engine/src/headless/liner.ts"), undefined);
});

test("liner update on a Liner installed with --prefix installs the new package into that folder, not globally", async () => {
  const home = temp();
  const door = await fakeDoor();
  try {
    door.pkg = readFileSync(tarball(home, "9.9.9"));
    const lh = join(home, ".liner-headless");
    writeJson(filesOf(lh).pairing, { to: door.url, computerId: "cmp_test", key: door.key, name: "devbox", pairedAt: Date.now() });
    const asked: string[][] = [];
    const out: string[] = [];
    const err: string[] = [];
    const code = await main(["update", "--json"], { out: (l) => out.push(l), err: (l) => err.push(l), env: { HOME: home, LINER_HOME: lh }, cwd: home, self: join(lh, "app", "node_modules", ".bin", "liner"), npm: async (a) => (asked.push(a), { code: 0, stderr: "" }) });
    assert.equal(code, 0, err.join("\n"));
    assert.equal(asked.length, 1);
    assert.deepEqual(asked[0].slice(0, 3), ["install", "--prefix", join(lh, "app")]);
    assert.ok(!asked[0].includes("-g"));
    assert.equal((JSON.parse(out.at(-1)!) as { version: string }).version, "9.9.9");
  } finally {
    await door.close();
  }
});

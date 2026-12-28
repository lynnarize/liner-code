/*
  Starting the server engine without systemd (servers.ts serverStartScript): it runs in a session of its own, so it outlives
  the shell ssh ran even where there is no setsid (a Mac), and its PATH reaches /usr/sbin and /sbin, where a Mac keeps lsof.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { dirname, join } from "node:path";
import { serverStartScript } from "../src/servers.ts";
import { until } from "./servers-fake.ts";

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test("Without systemd the server engine starts in a session of its own, outlives the shell that started it, and finds /usr/sbin and /sbin", async (t) => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-start-")));
  const liner = join(home, ".liner-server");
  const main = join(liner, "app", "current", "engine", "src", "main.ts");
  mkdirSync(dirname(main), { recursive: true });
  writeFileSync(main, `import { writeFileSync } from "node:fs";\nwriteFileSync(process.env.LINER_HOME + "/seen.json", JSON.stringify({ path: process.env.PATH, server: process.env.LINER_SERVER }));\nsetInterval(() => {}, 60_000);\n`);
  // No systemd here, whatever this computer has: a systemctl that fails comes first.
  const bin = join(home, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "systemctl"), "#!/bin/sh\nexit 1\n");
  chmodSync(join(bin, "systemctl"), 0o755);
  chmodSync(home, 0o700);
  let pid = 0;
  t.after(() => {
    if (pid && alive(pid)) process.kill(pid, "SIGKILL");
    rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  // The shell ssh runs, in a process group of its own, as sshd gives it.
  const sh = spawn("/bin/sh", ["-c", serverStartScript({ zone: "UTC", ownNode: false })], { env: { HOME: home, PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin` }, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  sh.stdout.on("data", (c: Buffer) => (out += c.toString()));
  sh.stderr.on("data", (c: Buffer) => (out += c.toString()));
  await new Promise((r) => sh.on("exit", r));
  assert.match(out, /LINER kind=nohup/, out);
  await until(() => existsSync(join(liner, "seen.json")), 10_000, "the engine to start");
  pid = Number(readFileSync(join(liner, "run", "engine.pid"), "utf8"));
  assert.ok(pid > 0 && alive(pid));
  // The session ends, as when ssh's command and its process group go.
  try {
    process.kill(-sh.pid!, "SIGKILL");
  } catch {
    // its group may be gone already
  }
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(alive(pid), "the engine outlived the shell that started it");
  const seen = JSON.parse(readFileSync(join(liner, "seen.json"), "utf8")) as { path: string; server: string };
  assert.equal(seen.server, "1");
  assert.ok(seen.path.split(":").includes("/usr/sbin") && seen.path.split(":").includes("/sbin"), seen.path);
});

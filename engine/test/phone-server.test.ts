/*
  The door as main.ts puts it into an engine: a server's has one, shut, that the Mac asks over the server's socket, and the calls that are
  the Mac's own are refused there; an engine that is no server has none.
  Run with `node --test engine/test/phone-server.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { callSocket } from "../src/servers.ts";
import { boot, until } from "./bots-stand-in.ts";
import { shortTmpdir } from "./temp.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

test("A server's engine has a door that is shut, asked over its socket alone, and an engine that is no server has none", { timeout: 60_000 }, async () => {
  const home = realpathSync(mkdtempSync(join(shortTmpdir(), "p-")));
  const child = spawn(process.execPath, [join(root, "engine/src/main.ts")], { cwd: root, env: { PATH: "/usr/bin:/bin", HOME: home, LINER_SERVER: "1", TZ: "UTC" }, stdio: ["pipe", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (c) => (out += String(c)));
  child.stderr.resume();
  try {
    await until(() => out.includes("LINER_READY") || child.exitCode !== null, "the engine to be ready", 3000);
    const there = join(home, ".liner-server");
    const token = readFileSync(join(there, "token"), "utf8").trim();
    const ask = (method: string, params: unknown = {}) => callSocket(join(there, "run", "engine.sock"), token, method, params, 10_000);
    assert.deepEqual(await ask("phone.state"), { open: false, phones: [] });
    await assert.rejects(ask("phone.code"), /Nothing leads to this computer yet/);
    await assert.rejects(ask("phones.state", { serverId: "s_12345678" }), /Phones aren't available here/);
    assert.equal(existsSync(join(there, "phone")), false, "nothing is written for a door nobody opened");
  } finally {
    child.kill("SIGKILL");
  }
  await assert.rejects(boot().call("phone.state", {}), /No phone comes in on this computer/);
});

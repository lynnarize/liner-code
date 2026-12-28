/*
  The bridge that carries connections over one ssh command (engine/src/instabox/bridge.ts), against a stand-in ssh that runs its last
  argument here with `sh -c`: both ways, large bodies, a connection nobody reads, and an end that says what ours never says.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, get, request } from "node:http";
import { connect } from "node:net";
import { join } from "node:path";
import { bridge, bridgeCommand } from "../src/instabox/bridge.ts";
import { until } from "./servers-fake.ts";
import { shortTmpdir } from "./temp.ts";

const rig = (t: { after(f: () => void): void }) => {
  const dir = realpathSync(mkdtempSync(join(shortTmpdir(), "lc-br-")));
  // A login that greets first, as a computer's own shell files may.
  writeFileSync(join(dir, "ssh"), `#!/bin/sh\necho "Welcome to the cloud"\nfor a; do :; done\nexec sh -c "$a"\n`, { mode: 0o755 });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { dir, ssh: join(dir, "ssh"), env: { HOME: dir, PATH: `${join(process.execPath, "..")}:/usr/bin:/bin` } };
};
const ask = (socketPath: string, path: string, body?: Buffer) =>
  new Promise<Buffer>((resolve, reject) => {
    const r = request({ socketPath, path, method: body ? "POST" : "GET" }, (res) => {
      const got: Buffer[] = [];
      res.on("data", (c: Buffer) => got.push(c));
      res.on("end", () => resolve(Buffer.concat(got)));
      res.on("error", reject);
    });
    r.on("error", reject);
    r.end(body);
  });

test("Connections to a socket here reach the one there through one ssh command, whole and many at once, and one that nobody reads stops none of the others", { timeout: 60_000 }, async (t) => {
  const r = rig(t);
  const far = join(r.dir, "far.sock");
  const here = join(r.dir, "here.sock");
  const server = createServer((req, res) => {
    if (req.url === "/flood") return void (function more() { while (res.write(Buffer.alloc(64 * 1024))); res.once("drain", more); })();
    const got: Buffer[] = [];
    req.on("data", (c: Buffer) => got.push(c));
    req.on("end", () => res.end(Buffer.concat([Buffer.from(`${req.url} `), ...got])));
  });
  await new Promise<void>((ok) => server.listen(far, ok));
  const b = bridge({ ssh: r.ssh, args: [], env: r.env, way: "to", here, far });
  t.after(() => (b.kill("SIGKILL"), server.closeAllConnections(), server.close()));
  await until(() => existsSync(here), 10_000, "the socket here");
  assert.equal(statSync(here).mode & 0o777, 0o600);
  // An answer that is never read.
  const stuck = get({ socketPath: here, path: "/flood" }, (res) => res.pause());
  stuck.on("error", () => {});
  const big = Buffer.alloc(20 * 1024 * 1024, 7);
  const all = await Promise.all([ask(here, "/big", big), ...Array.from({ length: 20 }, (_, i) => ask(here, `/n${i}`))]);
  assert.ok(all[0].subarray(5).equals(big));
  assert.deepEqual(all.slice(1).map(String), Array.from({ length: 20 }, (_, i) => `/n${i} `));
  stuck.destroy();
  b.kill("SIGTERM");
  await until(() => !existsSync(here), 10_000, "the socket gone");
});

test("Connections made there come to the one port here, and the socket there is the person's alone", { timeout: 60_000 }, async (t) => {
  const r = rig(t);
  const far = join(r.dir, "mac.sock");
  // One left by a line that dropped is replaced.
  writeFileSync(far, "");
  const door = createServer((req, res) => res.end(`door ${req.url}`));
  await new Promise<void>((ok) => door.listen(0, "127.0.0.1", ok));
  const b = bridge({ ssh: r.ssh, args: [], env: r.env, way: "from", here: (door.address() as { port: number }).port, far });
  t.after(() => (b.kill("SIGKILL"), door.closeAllConnections(), door.close()));
  assert.equal(String(await until(() => ask(far, "/x").catch(() => undefined), 10_000, "the door")), "door /x");
  assert.equal(statSync(far).mode & 0o777, 0o600);
});

test("An end that opens connections it wasn't given, or says what ours never says, reaches nothing here and is let go", { timeout: 60_000 }, async (t) => {
  const r = rig(t);
  const here = join(r.dir, "here.sock");
  const frame = (kind: number, id: number, body = "") => {
    const h = Buffer.alloc(9);
    h.writeUInt8(kind, 0);
    h.writeUInt32BE(id, 1);
    h.writeUInt32BE(body.length, 5);
    return Buffer.concat([h, Buffer.from(body)]).toString("base64");
  };
  // One towards this side, which gave it nowhere to go; a kind there isn't; a piece longer than any of ours.
  for (const odd of [frame(1, 2), frame(9, 2), frame(2, 1, "x".repeat(65_537))]) {
    writeFileSync(join(r.dir, "says"), Buffer.concat([Buffer.from("LINER-BRIDGE-1\n"), Buffer.from(odd, "base64")]));
    writeFileSync(r.ssh, `#!/bin/sh\ncat ${join(r.dir, "says")}\nexec sleep 20\n`, { mode: 0o755 });
    const b = bridge({ ssh: r.ssh, args: [], env: r.env, way: "to", here, far: "/tmp/none.sock" });
    t.after(() => b.kill("SIGKILL"));
    const began = Date.now();
    await new Promise((ok) => b.on("exit", ok));
    assert.ok(Date.now() - began < 10_000);
  }
  await assert.rejects(new Promise((ok, no) => connect(here).on("connect", ok).on("error", no)));
  // Nothing but a plain path goes into the command.
  for (const bad of ["/tmp/x'; id", "relative", "/tmp/../etc/x", "/tmp/a b", "/tmp/$(id)"]) assert.throws(() => bridgeCommand("to", bad));
});

test("An end that sends on and on past what this one has taken is let go of before it fills the memory", { timeout: 60_000 }, async (t) => {
  const r = rig(t);
  const here = join(r.dir, "here.sock");
  // Waits for one connection, then sends 600 MB on it, heeding nothing.
  writeFileSync(
    r.ssh,
    `#!${process.execPath}
const fs = require("fs");
process.stdout.write("LINER-BRIDGE-1\\n");
let had = Buffer.alloc(0), go = false;
process.stdin.on("data", (b) => {
  had = Buffer.concat([had, b]);
  if (go || had.length < 9 || had[0] !== 1) return;
  go = true;
  const h = Buffer.alloc(9);
  h.writeUInt8(2, 0); h.writeUInt32BE(had.readUInt32BE(1), 1); h.writeUInt32BE(65536, 5);
  const p = Buffer.concat([h, Buffer.alloc(65536, 97)]);
  let n = 0;
  const more = () => { while (n < 9600) { n++; if (!process.stdout.write(p)) return process.stdout.once("drain", more); } fs.writeFileSync(${JSON.stringify(join(r.dir, "all"))}, ""); };
  more();
});
`,
    { mode: 0o755 },
  );
  const b = bridge({ ssh: r.ssh, args: [], env: r.env, way: "to", here, far: "/tmp/none.sock" });
  t.after(() => b.kill("SIGKILL"));
  await until(() => existsSync(here), 10_000, "the socket");
  const before = process.memoryUsage().rss;
  const s = connect(here);
  s.on("error", () => {});
  s.pause();
  s.write("GET");
  await new Promise((ok) => b.on("exit", ok));
  assert.ok(!existsSync(join(r.dir, "all")), "not all of it was taken in");
  assert.ok(process.memoryUsage().rss - before < 200e6, `${Math.round((process.memoryUsage().rss - before) / 1e6)} MB`);
});

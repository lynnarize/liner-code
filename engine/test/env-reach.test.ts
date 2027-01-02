/*
  A Terminal and a site on a computer reached over SSH (engine/src/env-reach.ts), against a stand-in for ssh that really carries the port.
  The real ssh and sshd were tried by hand; what is held here is what goes to ssh, and that a line is one, is let go of, and says why it failed.
*/
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { tmpdir } from "./temp.ts";
import { noLeaks } from "./leaks.ts";
import { EnvReach, shellThere, type ReachVia } from "../src/env-reach.ts";
import { Proxies } from "../src/proxy.ts";
import { Store } from "../src/store.ts";
import { Terminals } from "../src/surfaces.ts";

noLeaks();

const box = { name: "devbox", ssh: { target: "devbox" } } as Parameters<EnvReach["site"]>[1];
const until = async (ok: () => boolean, ms = 10_000) => {
  for (const end = Date.now() + ms; !ok(); await new Promise((r) => setTimeout(r, 25))) if (Date.now() > end) throw new Error("timed out");
};

/** `ssh` here: it writes down what it was given, and with -L carries that port to this computer's own, as the server's localhost. */
function reach(t: TestContext, o: { fails?: string } = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "lc-reach-")));
  const calls = join(dir, "calls");
  writeFileSync(
    join(dir, "ssh"),
    `#!${process.execPath}
const net = require("net"), args = process.argv.slice(2);
require("fs").appendFileSync(${JSON.stringify(calls)}, JSON.stringify(args) + "\\n");
${o.fails ? `console.error(${JSON.stringify(o.fails)}); process.exit(255);` : ""}
const [, port, , to] = args[args.indexOf("-L") + 1].split(":");
net.createServer((s) => { const u = net.connect(Number(to), "127.0.0.1"); s.pipe(u).pipe(s); s.on("error", () => u.destroy()); u.on("error", () => s.destroy()); }).listen(Number(port), "127.0.0.1");
`,
    { mode: 0o755 },
  );
  const via: ReachVia = {
    sshBin: join(dir, "ssh"),
    env: process.env,
    route: (x) => (x === "boxed" ? {} : undefined),
    before: () => [],
    lost: () => undefined,
    why: (_x, r) => ({ kind: "unreachable", message: `devbox couldn't be reached: ${r.stderr.trim()}` }) as ReturnType<ReachVia["why"]>,
  };
  const r = new EnvReach(via);
  t.after(() => r.stop());
  return { r, dir, calls: () => (existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n").map((l) => JSON.parse(l) as string[]) : []) };
}
const site = async (t: TestContext, body: string) => {
  const s = createServer((_q, res) => res.end(body)).listen(0, "127.0.0.1");
  await new Promise((ok) => s.once("listening", ok));
  t.after(() => (s.closeAllConnections(), s.close()));
  return (s.address() as AddressInfo).port;
};
const get = (url: string, host?: string) =>
  new Promise<{ status?: number; body: string }>((ok, no) => {
    const u = new URL(url);
    request({ host: "127.0.0.1", port: u.port, path: u.pathname, agent: false, headers: { host: host ?? u.host } }, (r) => {
      let body = "";
      r.on("data", (d) => (body += d)).on("end", () => ok({ status: r.statusCode, body }));
    }).on("error", no).end();
  });

test("A Terminal on another computer starts in the session's folder, and a folder's name can never run anything there", { skip: process.platform === "win32" }, (t) => {
  const { dir } = reach(t);
  const said = (folder?: string) => execFileSync("/bin/sh", ["-c", shellThere(folder)], { env: { ...process.env, HOME: dir, SHELL: join(dir, "shell") }, encoding: "utf8" }).trim();
  writeFileSync(join(dir, "shell"), "#!/bin/sh\npwd\n", { mode: 0o755 });
  const odd = join(dir, `it's "$(touch ${"pwned"})" ; touch pwned`);
  mkdirSync(odd);
  assert.equal(said(odd), odd);
  assert.equal(existsSync(join(dir, "pwned")) || existsSync(join(odd, "pwned")), false);
  assert.equal(said(join(dir, "gone")), dir, "one that is gone starts at home");
  assert.equal(shellThere("-rf"), shellThere(undefined), "not a folder's path");
  assert.equal(shellThere("/a\nrm -rf /"), shellThere(undefined));
});

test("A Terminal there is ssh itself with a terminal asked for, and it ends as ssh ends, never leaving a shell of this Mac's", { skip: process.platform === "win32" }, async (t) => {
  const { r, dir, calls } = reach(t, { fails: "Connection closed" });
  const program = r.terminal(box, "/srv/shore");
  assert.ok(program.indexOf("RequestTTY=force") > 0 && program.indexOf("RequestTTY=force") < program.indexOf("RequestTTY=no"), "ssh goes by the first it is given");
  assert.deepEqual(program.slice(-3, -1), ["--", "devbox"]);
  const store = new Store(join(dir, "home"));
  const terms = new Terminals(store, { ...process.env, SHELL: "/bin/sh" });
  t.after(() => terms.closeAll());
  let ended: number | undefined;
  store.on((e) => void (e.type === "term.exit" && (ended = e.code)));
  terms.open(dir, 80, 24, undefined, "th_1", "devbox", program);
  await until(() => ended !== undefined);
  assert.equal(ended, 255);
  assert.deepEqual(calls(), [program.slice(1)]);
});

test("A site another computer serves to itself opens here over one ssh line, the same one each time, and that line goes when the computer is forgotten", async (t) => {
  const { r, calls } = reach(t);
  const there = await site(t, "tides");
  const port = await r.site("c1", box, there);
  assert.equal((await get(`http://127.0.0.1:${port}/`)).body, "tides");
  const [again, twice] = await Promise.all([r.site("c1", box, there), r.site("c1", box, there)]);
  assert.deepEqual([again, twice], [port, port]);
  assert.equal(calls().length, 1);
  const l = calls()[0];
  assert.equal(l[l.indexOf("-L") + 1], `127.0.0.1:${port}:localhost:${there}`, "it listens on this Mac alone");
  assert.ok(l.includes("ExitOnForwardFailure=yes") && l.includes("-N"));
  r.leave("c1");
  let gone = false;
  for (const end = Date.now() + 5000; !gone && Date.now() < end; await new Promise((ok) => setTimeout(ok, 50))) gone = await get(`http://127.0.0.1:${port}/`).then(() => false, () => true);
  assert.ok(gone, "the line stayed up");
});

test("Only a page's port on a computer ssh reaches is opened, and a line that fails says why", async (t) => {
  const { r, calls } = reach(t, { fails: "Permission denied" });
  for (const p of [22, 80, 0, -1, 70_000, 1.5, "8080", undefined]) await assert.rejects(r.site("c1", box, p), /isn't a port on devbox/, String(p));
  await assert.rejects(r.site("c1", { name: "box", ssh: { target: "boxed" } } as typeof box, 8080), /isn't reached over SSH/);
  await assert.rejects(r.site("c1", { name: "coded" } as typeof box, 8080), /isn't reached over SSH/);
  await assert.rejects(r.site("c1", { name: "x", ssh: { target: "-oProxyCommand=id" } } as typeof box, 8080));
  assert.equal(calls().length, 0, "nothing was asked of ssh");
  assert.deepEqual([r.can("devbox"), r.can("boxed"), r.can("-oProxyCommand=id")], [true, false, false]);
  await assert.rejects(r.site("c1", box, 8080), /Permission denied/);
});

test("Another computer's page has a site of its own in the Browser, so it is never sent the cookies of this Mac's pages, and answers to no other name", async (t) => {
  const p = new Proxies();
  t.after(() => p.closeAll());
  const port = await site(t, "<p>tides</p>");
  const url = await p.url(port, "c1");
  assert.equal(new URL(url).hostname, "c1.localhost");
  assert.match((await get(url)).body, /tides/);
  assert.equal((await get(url, "evil.example")).status, 403);
  assert.equal((await get(url, `c2.localhost:${new URL(url).port}`)).status, 403);
  await assert.rejects(p.url(port, "a.b"), /isn't a name/);
});

test("A computer forgotten while a site of it is opening leaves no ssh behind", async (t) => {
  const { r, calls } = reach(t);
  const port = await site(t, "hello");
  const opening = r.site("cmp_1", box, port);
  r.leave("cmp_1");
  await assert.rejects(opening, /closed before it opened/);
  assert.deepEqual(calls(), []);
});

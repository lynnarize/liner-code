/*
  The window's view of a server through this Mac's engine (/remote/<id>/…, servers.ts proxy), and the kept tunnel: the far
  folder checked before every tunnel, a stale socket here removed, a dropped tunnel tried again, and nothing passed on to a
  server that still owes a disown.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, request, type IncomingMessage } from "node:http";
import { join } from "node:path";
import type { ServerRun } from "../../contracts/src/index.ts";
import { okRest, Servers } from "../src/servers.ts";
import { dropAnswer, fakeServerSsh, Owner, standInPackage, until, type FakeServer } from "./servers-fake.ts";

const make = (f: FakeServer, pkg = standInPackage(f.root, "0.0.1")) =>
  new Servers({ home: f.macLiner, env: f.env, move: new Owner(join(f.root, "mac-owner.json"), "this Mac"), emit: () => {}, zone: "UTC", package: async () => pkg, retryMs: { first: 100, max: 400 }, waits: { rpcMs: 3000, upMs: 8000, idleMs: 20_000, pollMs: 100, pingMs: 60_000 } });

async function added(f: FakeServer) {
  const s = make(f);
  const { runId } = s.add({ target: "harbor" });
  const run = await until(() => ((r: ServerRun) => (r.serverId || r.problem ? r : undefined))(s.run({ runId })), 30_000, "the run");
  assert.ok(run.serverId, run.problem?.message);
  return { s, id: run.serverId };
}

/** The Mac engine's route, as server.ts calls it once the Mac's token is checked: the raw path after /remote/<id>/. */
async function door(s: Servers) {
  const server = createServer((req, res) => {
    const m = /^\/remote\/([^/]+)\/([^?]*)/.exec(req.url ?? "");
    if (!m) return void res.writeHead(404).end();
    s.proxy(req, res, m[1], m[2]);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  return { server, port };
}

function get(port: number, path: string, o: { method?: string; headers?: Record<string, string>; body?: string } = {}) {
  return new Promise<{ status: number; headers: IncomingMessage["headers"]; body: string }>((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method: o.method ?? "GET", headers: o.headers }, (res) => {
      let body = "";
      res.on("data", (c: Buffer) => (body += c.toString("utf8")));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on("error", reject);
    req.end(o.body);
  });
}

test("The proxy passes a call on with the server's token in place of the Mac's, and keeps the page's Origin, Cookie and hop-by-hop headers here", async (t) => {
  const f = fakeServerSsh();
  const { s, id } = await added(f);
  const d = await door(s);
  t.after(() => (d.server.close(), s.stop(), f.cleanup()));
  const token = readFileSync(join(f.liner, "token"), "utf8").trim();
  const r = await get(d.port, `/remote/${id}/echo?x=1&token=mac-token`, { method: "POST", headers: { "x-liner-token": "mac-token", origin: "http://127.0.0.1:5179", cookie: "c=1", referer: "http://127.0.0.1:5179/", connection: "keep-alive, x-secret", "x-secret": "1", "content-type": "application/json" }, body: '{"a":1}' });
  assert.equal(r.status, 200);
  const seen = JSON.parse(r.body) as { method: string; url: string; headers: Record<string, string>; body: string };
  assert.equal(seen.method, "POST");
  assert.equal(seen.body, '{"a":1}');
  assert.equal(seen.headers.host, "127.0.0.1");
  assert.equal(seen.headers["x-liner-token"], token);
  assert.equal(seen.url, `/echo?x=1&token=${token}`);
  for (const h of ["origin", "cookie", "referer", "x-secret"]) assert.equal(seen.headers[h], undefined, h);
  assert.equal(r.headers["set-cookie"], undefined, "the server sets no cookie on the Mac's engine");
  const rpc = await get(d.port, `/remote/${id}/rpc`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ method: "server.facts", params: {} }) });
  assert.equal((JSON.parse(rpc.body) as { result: { version: string } }).result.version, "0.0.1");
});

test("The proxy refuses servers not in the list, paths with .. in them, and passes no redirect on", async (t) => {
  const f = fakeServerSsh();
  const { s, id } = await added(f);
  const d = await door(s);
  t.after(() => (d.server.close(), s.stop(), f.cleanup()));
  assert.equal((await get(d.port, "/remote/s_0000000000/rpc")).status, 404);
  for (const bad of ["..%2Fx", "a/../rpc", "%2e%2e/rpc", "a//b", "a%5Cb", "./rpc"]) assert.equal((await get(d.port, `/remote/${id}/${bad}`)).status, 400, bad);
  const r = await get(d.port, `/remote/${id}/redirect`);
  assert.equal(r.status, 302);
  assert.equal(r.headers.location, undefined);
  assert.equal(okRest("events"), true);
  assert.equal(okRest("rpc"), true);
  assert.equal(okRest("../events"), false);
  assert.equal(okRest("/etc"), false);
});

test("The proxy answers 502 in a plain sentence when the server can't be reached", async (t) => {
  const f = fakeServerSsh();
  const { s, id } = await added(f);
  const d = await door(s);
  t.after(() => (d.server.close(), s.stop(), f.cleanup()));
  f.killEngine();
  const r = await get(d.port, `/remote/${id}/rpc`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal(r.status, 502);
  assert.match(r.body, /^harbor can't be reached right now/);
});

test("The event stream passes through as it comes and is closed on the server when the page goes, and here when the server ends it", async (t) => {
  const f = fakeServerSsh();
  const { s, id } = await added(f);
  const d = await door(s);
  t.after(() => (d.server.close(), s.stop(), f.cleanup()));
  const lines: string[] = [];
  const req = request({ host: "127.0.0.1", port: d.port, path: `/remote/${id}/events` });
  const res = await new Promise<IncomingMessage>((r) => req.on("response", r).end());
  res.on("data", (c: Buffer) => lines.push(...c.toString("utf8").split("\n").filter(Boolean)));
  await until(() => lines.length >= 3, 5000, "the hello and two ticks, while the stream is still open");
  assert.equal(JSON.parse(lines[0]).type, "hello");
  assert.equal(JSON.parse(lines[2]).type, "tick");
  req.destroy();
  await until(() => {
    try {
      return readFileSync(join(f.liner, "events-closed"), "utf8") === "1";
    } catch {
      return false;
    }
  }, 5000, "the stream there to close");
  const ends = await new Promise<boolean>((resolve) => {
    const r2 = request({ host: "127.0.0.1", port: d.port, path: `/remote/${id}/events?end=1` }, (res2) => {
      res2.resume();
      res2.on("end", () => resolve(true));
      res2.on("error", () => resolve(true));
    });
    r2.end();
  });
  assert.ok(ends);
});

test("A socket left here from a tunnel that dropped is removed before the next tunnel", async (t) => {
  const f = fakeServerSsh();
  const { s, id } = await added(f);
  s.stop();
  const sock = join(f.macLiner, "servers", `${id}.sock`);
  // A stale file at the socket's path: the stand-in ssh refuses to bind over it, as ssh does.
  writeFileSync(sock, "");
  const again = make(f);
  t.after(() => (again.stop(), f.cleanup()));
  again.start();
  await until(() => again.list().links[id].state === "connected", 10_000, "the tunnel again");
});

test("The far folder is checked before every tunnel: a run folder open to others there stops the tunnel until it is made 0700 again", async (t) => {
  const f = fakeServerSsh();
  const { s, id } = await added(f);
  s.stop();
  chmodSync(join(f.liner, "run"), 0o755);
  const before = f.calls().filter((c) => c.includes("-L")).length;
  const again = make(f);
  t.after(() => (again.stop(), f.cleanup()));
  again.start();
  await until(() => again.list().links[id].error?.includes("isn't yours alone"), 10_000, "the refusal");
  assert.notEqual(again.list().links[id].state, "connected");
  assert.equal(f.calls().filter((c) => c.includes("-L")).length, before, "no tunnel was opened");
  chmodSync(join(f.liner, "run"), 0o700);
  await until(() => again.list().links[id].state === "connected", 10_000, "the tunnel once it's 0700 again");
});

test("A tunnel that drops is opened again by itself", async (t) => {
  const f = fakeServerSsh();
  const { s, id } = await added(f);
  t.after(() => (s.stop(), f.cleanup()));
  const first = f.tunnels().at(-1)!;
  process.kill(first.pid, "SIGKILL");
  await until(() => s.list().links[id].state !== "connected", 5000, "the drop to be seen");
  await until(() => s.list().links[id].state === "connected" && f.tunnels().at(-1)!.pid !== first.pid, 10_000, "a new tunnel");
  assert.equal(((await s.facts({ id })) as { stale: boolean }).stale, false);
});

test("Nothing is passed on to a server that still owes a disown, and the next call tells it first", async (t) => {
  const f = fakeServerSsh();
  const { s, id } = await added(f);
  s.stop();
  // As if this Mac had taken bots back without it, and the first disown's answer is lost.
  const file = join(f.macLiner, "servers.json");
  const saved = JSON.parse(readFileSync(file, "utf8")) as { disown: { moveId: string; serverId: string }[] };
  saved.disown = [{ moveId: "mv_aaaaaaaaaaaa", serverId: id }];
  writeFileSync(file, JSON.stringify(saved));
  dropAnswer(f.liner, "move.disown", "before");
  const again = make(f);
  const d = await door(again);
  t.after(() => (d.server.close(), again.stop(), f.cleanup()));
  again.start();
  const heard = () => readFileSync(join(f.liner, "calls.jsonl"), "utf8").trim().split("\n").map((l) => (JSON.parse(l) as { method: string }).method);
  await until(() => heard().includes("move.disown"), 10_000, "the first disown");
  const before = heard().length;
  const r = await get(d.port, `/remote/${id}/echo`);
  assert.equal(r.status, 503);
  assert.match(r.body, /hasn't yet heard that its bots were taken back/);
  await until(() => (JSON.parse(readFileSync(file, "utf8")) as { disown: unknown[] }).disown.length === 0, 10_000, "the disown heard");
  assert.equal(heard().slice(before)[0], "move.disown", "the window's call asked for it first");
  assert.equal((await get(d.port, `/remote/${id}/echo`)).status, 200);
});

test("Of what a server answers only its type and how long to keep it reach the page, and a status no answer has ends the call with an error", { timeout: 60_000 }, async (t) => {
  const f = fakeServerSsh();
  const { s, id } = await added(f);
  const d = await door(s);
  t.after(() => (d.server.close(), s.stop(), f.cleanup()));
  const r = await get(d.port, `/remote/${id}/act`);
  assert.equal(r.headers["content-type"], "text/html");
  const ours = new Set(["content-type", "cache-control", "x-content-type-options", "content-security-policy", "date", "connection", "keep-alive", "transfer-encoding"]);
  assert.deepEqual(Object.keys(r.headers).filter((h) => !ours.has(h)), []);
  assert.equal(r.headers["content-security-policy"], "sandbox; default-src 'none'", "data, never a page of the app's origin");
  for (const status of ["099", "600", "999"]) assert.equal((await get(d.port, `/remote/${id}/status?s=${status}`)).status, 502, status);
  assert.equal((await get(d.port, `/remote/${id}/status?s=404`)).status, 404);
});

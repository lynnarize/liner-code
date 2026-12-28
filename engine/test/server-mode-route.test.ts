/*
  The engine's front door for your server (server.ts, step 5): /remote/<id>/… reaches the Mac's servers only with the app's token,
  and a server's engine answers on its Unix socket with the same protections, the Host its Mac's engine names included. Run with
  `node --test engine/test/server-mode-route.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { mkdtempSync, realpathSync, statSync } from "node:fs";
import { shortTmpdir } from "./temp.ts";
import { join } from "node:path";
import { startServer } from "../src/server.ts";
import { serverSocket, serverToken } from "../src/server-mode.ts";
import { Store } from "../src/store.ts";

const temp = (name: string) => realpathSync(mkdtempSync(join(shortTmpdir(), `lc-route-${name}-`)));

/** One request, over TCP or a socket; its status and body. */
function send(o: { port?: number; socket?: string; path: string; host: string; token?: string; body?: unknown }) {
  return new Promise<{ status: number; body: string }>((done, fail) => {
    const data = o.body === undefined ? undefined : JSON.stringify(o.body);
    const req = request({ ...(o.socket ? { socketPath: o.socket } : { host: "127.0.0.1", port: o.port }), path: o.path, method: data ? "POST" : "GET", headers: { host: o.host, ...(o.token ? { "x-liner-token": o.token } : {}), ...(data ? { "content-type": "application/json" } : {}) } }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => done({ status: res.statusCode ?? 0, body }));
    });
    req.on("error", fail);
    req.end(data);
  });
}

test("A request for one of the Mac's servers reaches them only with the app's token, with the server's id and the rest of its path", async () => {
  const seen: { id: string; rest: string }[] = [];
  const server = await startServer({ store: new Store(temp("home")), api: { call: async () => null, ready: Promise.resolve() }, snapshot: async () => ({}) as never, token: "t", port: 0, remote: (_req, res, id, rest) => (seen.push({ id, rest }), void res.writeHead(200).end("passed")) });
  try {
    const host = `127.0.0.1:${server.port}`;
    assert.equal((await send({ port: server.port, path: "/remote/srv_1/rpc", host, body: { method: "state.get" } })).status, 401);
    assert.equal((await send({ port: server.port, path: "/remote/srv_1/rpc", host, token: "wrong", body: {} })).status, 401);
    assert.equal((await send({ port: server.port, path: "/remote/srv_1/rpc", host: "evil.test", token: "t", body: {} })).status, 403);
    assert.deepEqual(seen, [], "nothing was passed on");
    const ok = await send({ port: server.port, path: "/remote/srv_1/events?from=1", host, token: "t" });
    assert.deepEqual(ok, { status: 200, body: "passed" });
    assert.deepEqual(seen, [{ id: "srv_1", rest: "events" }]);
  } finally {
    server.close();
  }
});

test("A server's engine answers on its socket, 0600 in a 0700 folder, with its token only, and only for the Host its Mac's engine names", async () => {
  const home = temp("server");
  const token = serverToken(home);
  assert.equal(statSync(join(home, "token")).mode & 0o777, 0o600);
  assert.equal(serverToken(home), token, "the same token each start");
  const socket = serverSocket(home);
  const calls: string[] = [];
  const server = await startServer({ store: new Store(home), api: { call: async (m) => (calls.push(m), "ran"), ready: Promise.resolve() }, snapshot: async () => ({}) as never, token, port: 0, socket });
  try {
    assert.equal(statSync(join(home, "run")).mode & 0o777, 0o700);
    assert.equal(statSync(socket).mode & 0o777, 0o600);
    assert.equal((await send({ socket, path: "/rpc", host: "127.0.0.1", body: { method: "server.facts" } })).status, 401);
    assert.equal((await send({ socket, path: "/rpc", host: "attacker.test", token, body: { method: "server.facts" } })).status, 403);
    const ok = await send({ socket, path: "/rpc", host: "127.0.0.1:7317", token, body: { method: "server.facts" } });
    assert.deepEqual([ok.status, JSON.parse(ok.body)], [200, { ok: true, result: "ran" }]);
    assert.deepEqual(calls, ["server.facts"]);
    // And on 127.0.0.1 as every engine does.
    assert.equal((await send({ port: server.port, path: "/rpc", host: `127.0.0.1:${server.port}`, token, body: { method: "x" } })).status, 200);
  } finally {
    server.close();
  }
  // A socket an engine that died left behind is taken away before the next one listens.
  const again = serverSocket(home);
  const next = await startServer({ store: new Store(home), api: { call: async () => null, ready: Promise.resolve() }, snapshot: async () => ({}) as never, token, port: 0, socket: again });
  next.close();
});

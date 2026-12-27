/*
  A call to a server through its tunnel (servers.ts callSocket) is lost when nothing of it moves any more, not when all of it took long: a
  session's files go over a slow line for minutes, and were given up on after one.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { shortTmpdir, tmpdir } from "./temp.ts";
import { join } from "node:path";
import { callSocket, Lost } from "../src/servers.ts";

/** An engine there that reads a call as `read` lets it, and answers it with its size. */
async function there(t: { after(f: () => unknown): void }, gap: number, answers = true) {
  const dir = mkdtempSync(join(shortTmpdir(), "lc-line-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const at = join(dir, "s.sock");
  const server = createServer((req, res) => {
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      req.pause();
      setTimeout(() => req.resume(), gap);
    });
    req.on("end", () => answers && res.end(JSON.stringify({ ok: true, result: size })));
  });
  await new Promise<void>((ok) => server.listen(at, ok));
  t.after(() => (server.closeAllConnections(), server.close()));
  return at;
}

test("A large call on a slow line goes on for as long as some of it moves, and one that nobody answers is lost once nothing does", { timeout: 60_000 }, async (t) => {
  const files = "x".repeat(12_000_000);
  const slow = await there(t, 1);
  const began = performance.now();
  assert.ok(((await callSocket(slow, "k", "trip.put", { files }, 600)) as number) > 12_000_000);
  assert.ok(performance.now() - began > 700, `longer than its wait: ${Math.round(performance.now() - began)} ms`);
  const deaf = await there(t, 0, false);
  const asked = performance.now();
  await assert.rejects(callSocket(deaf, "k", "trip.held", {}, 300), Lost);
  assert.ok(performance.now() - asked < 900, "and no longer than it says");
  await assert.rejects(callSocket(join(tmpdir(), "nothing.sock"), "k", "x", {}, 300), Lost);
});

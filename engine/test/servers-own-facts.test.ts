/*
  What a server says about itself (server.facts) is checked and clipped before this Mac keeps it in servers.json or shows it
  (servers.ts cleanFacts): an engine there that isn't what it was can't fill either with anything else.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanFacts } from "../src/servers.ts";

test("A server's facts are kept only as facts: known fields of their kind, strings clipped, a few known tools", () => {
  const f = cleanFacts({ host: "h".repeat(10_000), os: "Debian\u0007 13", arch: 7, uptime: -5, memTotal: Number.NaN, memFree: 1e9, version: "0.4.0", zone: "UTC", tools: [...Array.from({ length: 50 }, () => ({ id: "claude", label: "Claude Code", installed: true, signedIn: "yes" })), { id: "rm -rf", installed: true }], bots: 2, busy: 1, restarting: "soon", extra: { big: "x".repeat(1e6) } })!;
  assert.equal(f.host.length, 120);
  assert.equal(f.os, "Debian  13");
  assert.equal(f.arch, "");
  assert.equal(f.uptime, 0);
  assert.equal(f.memTotal, 0);
  assert.equal(f.memFree, 1e9);
  assert.equal(f.tools.length, 4);
  assert.deepEqual(f.tools[0], { id: "claude", label: "Claude Code", installed: true });
  assert.equal("restarting" in f, false);
  assert.equal("extra" in f, false);
  assert.equal(cleanFacts("not facts"), undefined);
  assert.equal(cleanFacts([1, 2]), undefined);
});

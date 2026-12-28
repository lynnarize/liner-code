/*
  Antigravity takes connections at an address from 1.5.22, though its mcpCapabilities don't say so: Liner Code hands them to it at
  Full access only, and only to a build its gate read as 1.5.22 or later. Against a small fake agent (acp-fake-agent.ts) behind a
  script that answers --version as agy does. Needs a check on a real agy: see the plan's item 31.
  Run with `node --test engine/test/agy-http-connections.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Access } from "../../contracts/src/index.ts";
import { ANTIGRAVITY, versionAtLeast } from "../src/providers/acp.ts";
import { fakeAgent, live, recorder } from "./acp-fake-agent.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();

const CONNECTIONS = [{ name: "docs", http: { url: "https://example.com/mcp", headers: {} } }, { name: "notes", stdio: { command: "notes-mcp", args: [], env: {} } }];

/** A turn of a fake agy that says it is `version`, at `access`: the servers its session/new named, and what the timeline said. */
async function agyAt(version: string, access: Access) {
  const agent = fakeAgent({});
  const bin = join(mkdtempSync(join(tmpdir(), "lc-agy-bin-")), "agy");
  writeFileSync(bin, `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "${version}"; exit 0; fi\nexec "${agent.file}" "$@"\n`, { mode: 0o755 });
  const s = agent.open({ access, connections: CONNECTIONS }, { ...ANTIGRAVITY, cmd: [bin, "acp"] }, "antigravity");
  const r = recorder();
  try {
    await s.turn("go", r.sink, live());
  } finally {
    await s.close();
  }
  const given = (agent.read().find((m) => m.method === "session/new")?.params?.mcpServers as { name: string }[]).map((c) => c.name).filter((n) => !n.startsWith("liner"));
  return { given, notices: r.notices };
}

test("A version line is read as at least another version only where its numbers say so", () => {
  assert.equal(versionAtLeast("1.5.22", "1.5.22"), true);
  assert.equal(versionAtLeast("agy 1.6.0", "1.5.22"), true);
  assert.equal(versionAtLeast("1.5.21", "1.5.22"), false);
  assert.equal(versionAtLeast("1.4.99", "1.5.22"), false);
  assert.equal(versionAtLeast(undefined, "1.5.22"), false);
});

test("Antigravity 1.5.22 at Full access is handed your connection at an address beside the one that runs as a command", async () => {
  const { given, notices } = await agyAt("1.5.22", "full");
  assert.deepEqual(given.sort(), ["docs", "notes"]);
  assert.ok(!notices.some((n) => /docs/.test(n)), notices.join(" | "));
});

test("Below Full, Antigravity 1.5.22 is handed no connection, and is told docs waits for Full access, not that it can't take it", async () => {
  const { given, notices } = await agyAt("1.5.22", "edits");
  assert.deepEqual(given, []);
  assert.ok(notices.some((n) => /docs, notes aren't in this session: .* only at Full access/.test(n)), notices.join(" | "));
  assert.ok(!notices.some((n) => /can't reach/.test(n)), notices.join(" | "));
});

test("Antigravity older than 1.5.22 at Full access still gets no connection at an address, and says so", async () => {
  const { given, notices } = await agyAt("1.5.21", "full");
  assert.deepEqual(given, ["notes"]);
  assert.ok(notices.some((n) => /Your connection docs can't reach/.test(n)), notices.join(" | "));
});

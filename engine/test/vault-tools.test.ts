/*
  The person's secrets in each tool's driver (engine/src/providers): what the tool is started with, what it isn't left to write down,
  and that a value is hidden before its output is cut short. Run with `node --test engine/test/vault-tools.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { keyPlace } from "../src/providers/acp.ts";
import { claudeMcp } from "../src/providers/claude.ts";
import { codexNoSnapshot, CodexServerSession } from "../src/providers/codex-server.ts";
import { keyPlaces } from "../src/providers/codex-keys.ts";
import type { OpenOptions, TurnSink } from "../src/providers/types.ts";

const sink = new Proxy({}, { get: () => () => undefined }) as unknown as TurnSink;

/** A stand-in for `codex app-server` that writes down how it was started and what it was sent, and answers each request. */
function fakeCodex() {
  const dir = mkdtempSync(join(tmpdir(), "lc-vault-codex-"));
  const seen = join(dir, "seen.jsonl");
  writeFileSync(
    join(dir, "codex"),
    `#!${process.execPath}
const fs = require("node:fs");
const note = (x) => fs.appendFileSync(${JSON.stringify(seen)}, JSON.stringify(x) + "\\n");
note({ argv: process.argv.slice(2), has: process.env.STRIPE_TEST_KEY });
require("node:readline").createInterface({ input: process.stdin }).on("line", (l) => {
  const m = JSON.parse(l);
  note(m);
  if (m.id === undefined) return;
  process.stdout.write(JSON.stringify({ id: m.id, result: m.method === "thread/start" ? { thread: { id: "th1" } } : m.method === "turn/start" ? { turn: { id: "tu1" } } : {} }) + "\\n");
});
`,
  );
  chmodSync(join(dir, "codex"), 0o755);
  // Whole lines only: it may be read while the stand-in is halfway through writing one, and half a line is no JSON.
  return { dir, lines: () => (existsSync(seen) ? readFileSync(seen, "utf8").split("\n").slice(0, -1).map((l) => JSON.parse(l) as { argv?: string[]; has?: string; method?: string; params?: { config?: Record<string, unknown> } }) : []) };
}

test("Codex never writes a session's secrets into its shell snapshots: they are off whenever it has any, whatever a config says", { skip: process.platform === "win32" }, async () => {
  for (const secrets of [{ STRIPE_TEST_KEY: "value-1" }, undefined]) {
    const f = fakeCodex();
    const s = new CodexServerSession({ cwd: f.dir, model: "gpt-6-sol", effort: "", access: "auto", soul: "", guard: true, env: { PATH: `${f.dir}:${process.env.PATH}`, HOME: f.dir }, config: { "features.shell_snapshot": true }, ...(secrets ? { secrets } : {}) } as OpenOptions);
    const stop = new AbortController();
    const turn = s.turn("hi", sink, stop.signal).catch(() => {});
    // Closed whatever happens here: a stand-in left open keeps this file, and the whole run with it, from ever ending.
    try {
      for (let i = 0; i < 300 && !f.lines().some((l) => l.method === "turn/start"); i++) await new Promise((r) => setTimeout(r, 10));
    } finally {
      stop.abort();
      s.close();
    }
    await Promise.race([turn, new Promise((r) => setTimeout(r, 1000))]);
    const [start, ...sent] = f.lines();
    const config = sent.find((l) => l.method === "thread/start")!.params!.config!;
    assert.equal(start.has, secrets?.STRIPE_TEST_KEY);
    assert.equal(config["features.shell_snapshot"], !secrets, "in the thread's settings");
    assert.equal(start.argv!.filter((a) => a.startsWith("features.shell_snapshot")).at(-1), `features.shell_snapshot=${!secrets}`, "and in the server's own");
    assert.ok(!JSON.stringify([start.argv, sent]).includes("value-1"), "and a value is on no command line and in no message to it");
  }
  assert.deepEqual([codexNoSnapshot({}), codexNoSnapshot(undefined)], [{}, {}]);
  assert.match(readFileSync(new URL("../src/providers/codex.ts", import.meta.url), "utf8"), /\{ \.\.\.o\.config, (?:\.\.\.\w+\(o\), )*\.\.\.codexNoSnapshot\(o\.secrets\) \}/, "the older way through codex exec too, after all else it is told, so nothing stands over it");
});

test("Codex's shell snapshots are a key place, for every tool and for Codex's own sandbox", () => {
  assert.equal(keyPlace("/Users/x/.codex/shell_snapshots/abc.sh"), true);
  assert.equal(keyPlace("/Users/x/.codex/shell_snapshots"), true);
  assert.equal(keyPlace("/Users/x/.codex/skills/a.md"), false);
  assert.ok(Object.keys(keyPlaces({ cwd: "/tmp/p", env: { HOME: "/Users/x" } })).includes("/Users/x/.codex/shell_snapshots"));
});

test("the MCP servers Liner Code hands to Claude Code are started with a session's secrets set empty, unless one is their own", () => {
  const out = claudeMcp({ secrets: { STRIPE_TEST_KEY: "value-1", LINEAR: "value-2" }, mcp: { command: "node", args: [], env: { LINER_SURFACE_URL: "u" } } }, [
    { name: "linear", stdio: { command: "npx", args: ["x"], env: { LINEAR: "its-own" } } },
    { name: "web", http: { url: "https://x.test", headers: {} } },
  ]) as Record<string, { env?: Record<string, string> }>;
  assert.deepEqual(out.liner.env, { STRIPE_TEST_KEY: "", LINEAR: "", LINER_SURFACE_URL: "u" });
  assert.deepEqual(out.linear.env, { STRIPE_TEST_KEY: "", LINEAR: "its-own" });
  assert.ok(!JSON.stringify(out).includes("value-"));
  assert.deepEqual((claudeMcp({ mcp: { command: "node", args: [], env: {} } }) as Record<string, { env?: object }>).liner.env, {}, "nothing added when there are none");
});

test("every driver hides values in a long output before it cuts it short, so no half of one is left at the edge", () => {
  const dir = new URL("../src/providers/", import.meta.url);
  let cuts = 0;
  for (const f of ["claude.ts", "codex-server.ts", "acp.ts", "opencode-server.ts"]) {
    const lines = readFileSync(new URL(f, dir), "utf8").split("\n");
    lines.forEach((l, i) => {
      if (!/\.slice\((?:0, |-)(?:20000|8000|OUTPUT_MAX|REPORT_MAX)\)/.test(l) || /^\s*(?:\/\/|\*)/.test(l)) return;
      cuts++;
      // Hidden on the line itself, or as the text it cuts was made, a few lines above.
      const from = /(\w+)\.slice\((?:0, |-)/.exec(l)?.[1];
      const made = lines.slice(Math.max(0, i - 40), i).join("\n");
      const above = from && new RegExp(`const ${from} = [^\\n]*(?:this\\.shown\\(|this\\.o\\.hide)`).test(made);
      assert.ok(/this\.shown\(|this\.o\.hide/.test(l) || above, `${f}:${i + 1} cuts a text that may hold a value: ${l.trim().slice(0, 120)}`);
    });
  }
  assert.ok(cuts >= 14, `${cuts} cuts looked at`);
  assert.ok(readdirSync(dir).length > 0);
});

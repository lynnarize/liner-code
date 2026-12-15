/*
  Reading OpenCode 2's event stream a piece at a time, and the context window its model list gives the meter.
  Run with `node --test engine/test/opencode-events-window.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { contextWindows, sseEvents } from "../src/providers/opencode-server.ts";

test("opencode-server: events split across pieces, a CRLF split between two included, come out whole and in order", () => {
  const take = sseEvents();
  const out = [...take('data: {"a":1}\r'), ...take("\n\r"), ...take('\ndata: {"b"'), ...take(':2}\n'), ...take("\n: ping\n\ndata: x\ndata: y\n\n")];
  assert.deepEqual(out, ['{"a":1}', '{"b":2}', "x\ny"]);
});

test("opencode-server: one very large event read in small pieces doesn't hold the engine up", () => {
  const take = sseEvents();
  const big = `data: ${JSON.stringify({ output: "x".repeat(4_000_000) })}\n\n`;
  const start = performance.now();
  const out: string[] = [];
  for (let i = 0; i < big.length; i += 1024) out.push(...take(big.slice(i, i + 1024)));
  const ms = performance.now() - start;
  assert.equal(out.length, 1);
  assert.equal(out[0].length, big.length - "data: \n\n".length);
  assert.ok(ms < 1000, `took ${Math.round(ms)} ms`);
});

test("opencode-server: a model with an input limit of its own is counted against that, not its whole window", () => {
  const windows = contextWindows([
    { id: "gpt-6.1", providerID: "openai", limit: { context: 400_000, input: 272_000, output: 128_000 } },
    { id: "deepseek-v4.1-flash", providerID: "opencode-go", limit: { context: 128_000 } },
    { id: "odd", providerID: "x", limit: { context: 64_000, input: 0 } },
  ]);
  assert.equal(windows.get("openai/gpt-6.1"), 272_000);
  assert.equal(windows.get("opencode-go/deepseek-v4.1-flash"), 128_000);
  assert.equal(windows.get("x/odd"), 64_000);
});

/*
  Compact under a session's message box, beside "N% of context", and the box's "Compact now" once the cache has run out:
  on every tool that compacts (all of them now, the Demo apart), pressed through the details card's one guarded press.
  The deciding part runs as pure functions (composer-rules.ts); the wiring is read from the source as written (precedent:
  stale-ui-state.test.ts). Run with `node --test engine/test/compact-button.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { coldCompact, coldHere, COLD_TOKENS, compactButton, compactsOn } from "../../ui/src/app/composer-rules.ts";
import { compactNote } from "../../ui/src/app/context-use.ts";

const source = (name: string) => readFileSync(new URL(`../../ui/src/app/${name}`, import.meta.url), "utf8");

test("Every tool compacts, a second account and an ACP agent as much as Claude Code, but the Demo does not", () => {
  for (const p of ["claude", "claude.work", "codex", "opencode", "hermes", "cursor", "grok", "antigravity", "acp.kimi"]) assert.equal(compactsOn(p), true, `${p} isn't offered Compact`);
  assert.equal(compactsOn("demo"), false);
});

test("The Compact button shows once the context holds something on a tool that compacts, and not on an empty one or the Demo", () => {
  const at = { running: false, compacting: false };
  assert.equal(compactButton({ provider: "opencode", contextTokens: 12_000, ...at }).shown, true);
  assert.equal(compactButton({ provider: "opencode", contextTokens: 0, ...at }).shown, false);
  assert.equal(compactButton({ provider: "opencode", ...at }).shown, false);
  assert.equal(compactButton({ provider: "demo", contextTokens: 12_000, ...at }).shown, false);
});

test("The Compact button can't be pressed while a turn runs or while a compact is on its way, and can otherwise", () => {
  const ctx = { provider: "codex", contextTokens: 50_000 };
  assert.equal(compactButton({ ...ctx, running: false, compacting: false }).disabled, false);
  assert.equal(compactButton({ ...ctx, running: true, compacting: false }).disabled, true);
  assert.equal(compactButton({ ...ctx, running: false, compacting: true }).disabled, true);
});

test("Compact now after the cache runs out is offered on any tool that compacts, not only on Claude Code and Codex", () => {
  const cold = { cacheUntil: 1_000, now: 2_000, contextTokens: COLD_TOKENS + 1 };
  for (const p of ["claude", "codex", "opencode", "hermes", "acp.kimi"]) assert.equal(coldCompact({ provider: p, ...cold }), true, `${p} isn't offered Compact now`);
  assert.equal(coldCompact({ provider: "demo", ...cold }), false);
  // Still only past the cache's end, on a long thread, and not once dismissed for this cache.
  assert.equal(coldCompact({ provider: "opencode", ...cold, now: 500 }), false);
  assert.equal(coldCompact({ provider: "opencode", ...cold, contextTokens: COLD_TOKENS }), false);
  assert.equal(coldCompact({ provider: "opencode", ...cold, seen: 1_000 }), false);
  assert.equal(coldCompact({ provider: "opencode", ...cold, cacheUntil: undefined }), false);
});

test("Nothing is offered once the session was moved to another tool: its next message hands that one a note, and reads nothing long again", () => {
  const cold = { cacheUntil: 1_000, now: 2_000, contextTokens: COLD_TOKENS + 1 };
  assert.equal(coldCompact({ provider: "codex", saved: "claude:abc", ...cold }), false);
  assert.equal(coldCompact({ provider: "claude", saved: "claude:abc", ...cold }), true);
  // Another account of the same tool is another tool to the session: it can't pick up what the first one kept.
  assert.equal(coldCompact({ provider: "claude.work", saved: "claude:abc", ...cold }), false);
});

test("Compact now is offered neither in a paused bot's chat nor over a turn that waits on the person, and is where only a question was left", () => {
  assert.equal(coldHere({ status: "done", mark: "done" }), true);
  assert.equal(coldHere({ status: "done", paused: true }), false);
  assert.equal(coldHere({ status: "waiting", mark: "running" }), false);
  assert.equal(coldHere({ status: "waiting", mark: "done" }), true);
  assert.equal(coldHere({ status: "running", mark: "running" }), false);
  assert.match(source("Composer.tsx"), /&& !busy && coldHere\(\{ paused: Boolean\(bot\?\.paused\), status: thread\?\.status, mark: markNow \}\) && coldCompact\(/);
});

test("Once the cache expired the message box compacts beside the chat, with Stop as a word in the offer's place, and the pop-up's Compact now is held meanwhile", () => {
  const box = source("Composer.tsx");
  const parts = source("DetailsParts.tsx");
  const beside = parts.slice(parts.indexOf("export function useCompactBeside("), parts.indexOf("export function ToolPreset("));
  assert.match(beside, /if \(!thread \|\| asked \|\| going\) return;/, "a second press isn't held");
  assert.match(beside, /rpc\("thread\.compact", \{ id: thread\.id \}\)/);
  assert.doesNotMatch(beside, /thread\.send/, "it is sent as a message");
  // Its Stop could reach a turn that began meanwhile, and a press whose compaction ended at once read as going for five seconds.
  assert.match(beside, /rpc\("thread\.compact", \{ id: thread\.id, stop: true \}\)/);
  assert.doesNotMatch(beside, /thread\.stop|5000/);
  assert.match(beside, /\.then\(\s*\(\) => void setTimeout\(\(\) => setAsked\(false\), 300\)/);
  assert.match(box, /const compaction = useCompactBeside\(thread\);/);
  assert.match(box, /<Unfold open=\{cold \|\| compaction\.going\}>/);
  const line = box.slice(box.indexOf("<Unfold open={cold || compaction.going}>"), box.indexOf("<DockPlace "));
  assert.match(line, /compaction\.going \? \([\s\S]*?<b>Compacting in the background<\/b> <span>You can keep writing\.<\/span>[\s\S]*?onClick=\{compaction\.stop\}/);
  assert.equal(line.split("I.close").length, 2, "the line that says it goes has an ✕");
  // What waits says why, and is not offered to go now.
  assert.match(box, /\{thread\?\.compacting && q\.at >= thread\.compacting\.at && \(\s*<span className="lc-queued-why"/, "a message Stop kept says that it goes too");
  assert.match(box, /!thread\?\.lives && !thread\?\.compacting && \(\s*busy && !bot \? \(\s*<button/);
  assert.match(parts, /return \{ compacting: compacting \|\| Boolean\(thread\?\.compacting\), compactNow \};/);
});

test("Compact is pressed through its guarded press in the context's pop-up, and no longer limited to two tools", () => {
  const box = source("Composer.tsx");
  assert.doesNotMatch(box, /\["claude", "codex"\]\.includes/, "the box still limits Compact to Claude Code and Codex");
  assert.doesNotMatch(box, /text: "\/compact"/, "the box has a send of /compact of its own");
  // Since 2026-12-06 the line under the box has no Compact of its own: the nearly-full context's pop-up holds the card's Context, Compact and all.
  const under = box.slice(box.indexOf("const under = "), box.indexOf("const ready = Boolean(text"));
  assert.doesNotMatch(under, /compactNow|compactBtn/, "the line under the box still has a Compact of its own");
  // The redesign (2026-12-22) gives the context a pill and a pop-up of its own (ContextPop.tsx), pressed through the same guard.
  assert.match(under, /<ContextPill thread=\{thread\} \/>/, "the context's pop-up isn't the way to Compact");
  const pop = source("ContextPop.tsx");
  assert.match(pop, /const \{ compacting, compactNow \} = useCompact\(thread\);/, "the pop-up sends /compact without the guard");
  assert.match(pop, /const why = compactNote\(\{ running, compacting, used: use\.used \}\);[\s\S]*<Row title="Compact now" note=\{info \? why : undefined\} keepNote=\{Boolean\(info && why\)\} disabled=\{!info \|\| why !== undefined\}/, "Compact now can be pressed in a turn, or twice, or with nothing to sum up");
  // No picture and no words of its own while it can be pressed; what stops it is said where it stands.
  assert.deepEqual([compactNote({ running: true, used: 5 }), compactNote({ running: true, compacting: true, used: 5 }), compactNote({ running: false, used: 0 }), compactNote({ running: false, used: 5 })], ["Once this turn ends.", "Compacting now.", "Nothing to sum up yet.", undefined]);
  assert.doesNotMatch(pop, /<Row title="Compact now"[^>]*icon=/);
  assert.match(pop, /compactsOn\(info\.provider\)/, "Compact now shows on a tool that can't");
  assert.match(source("DetailsParts.tsx"), /export function useCompact\(thread: Thread \| undefined\)/);
});

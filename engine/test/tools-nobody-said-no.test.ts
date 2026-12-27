/*
  Whose no a refused step is told as. Claude Code's driver tells the model "The user said no, and asks instead: …" and Codex's
  puts those words into the turn as the person's own, unless the answer is marked `level`: a no that no person said. A step that
  the person's rule, a routine's limits or the end of the turn refused was told as something they had just asked for. Run with
  `node --test engine/test/tools-nobody-said-no.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Access, Item, ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import type { OpenOptions, TurnSink } from "../src/providers/types.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { until } from "./bots-stand-in.ts";

type Said = { allow: boolean; reason?: string; level?: boolean };
const info: ProviderInfo = { id: "claude", label: "claude", available: true, adapter: true, login: "", models: [{ id: "claude-sonnet-5-5", label: "Sonnet", description: "" }], supports: { approvals: true, resume: true, effort: true, plan: true, compact: true } } as ProviderInfo;

/** A session whose agent asks for one command, and what its tool was answered. `after`: it asks again once its turn is over. */
async function asked(command: string, o: { access?: Access; rule?: boolean; alone?: boolean; side?: boolean; after?: boolean; apart?: (runtime: Runtime) => Promise<unknown>; say?: (runtime: Runtime, store: Store) => void } = {}) {
  const said: Said[] = [];
  let kept: TurnSink | undefined;
  const ask = (sink: TurnSink, signal: AbortSignal) => sink.approve({ key: "c", tool: "Bash", title: `Run ${command}`, risk: "low", fields: [{ label: "Command", value: command }], unjudged: true }, signal);
  const was = providers.claude;
  providers.claude = {
    id: "claude",
    detect: async () => info,
    open: (_o: OpenOptions) => ({
      turn: async (_text: string, sink: TurnSink, signal: AbortSignal) => {
        kept = sink;
        if (!o.after) said.push(await ask(sink, signal));
        sink.text("Done.");
      },
      update: async () => true,
      close() {},
    }),
  } as never;
  try {
    const store = new Store(mkdtempSync(join(tmpdir(), "lc-whose-no-")));
    store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-whose-no-dir-")), git: false, createdAt: Date.now() });
    store.putThread({ id: "t", projectId: "p", title: "New session", agent: "forge", status: "idle", access: o.access ?? "auto", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now(), ...(o.side ? { sideOf: "t0" } : {}) } as Thread);
    if (o.rule) store.setSettings({ permissionRules: [{ kind: "command", pattern: "npm *", action: "deny" }] as never });
    const runtime = new Runtime(store, process.env);
    runtime.providerInfo = [info];
    if (o.alone) (runtime as unknown as { unattended: Set<string> }).unattended.add("t");
    // A model asked outside the session's own turn, with a sink of the runtime's own.
    if (o.apart) {
      await o.apart(runtime).catch(() => {});
      return said[0];
    }
    void runtime.send("t", "go");
    if (o.say) {
      await until(() => store.timeline("t").some((x) => x.kind === "approval"), "the card");
      o.say(runtime, store);
    }
    await until(() => !runtime.isRunning("t"), "the turn ended");
    if (o.after) said.push(await ask(kept!, new AbortController().signal));
    return said[0];
  } finally {
    providers.claude = was;
  }
}

test("A step the person's permission rule refuses is told as the rule's no, not as something they said just now", async () => {
  const a = await asked("npm publish", { rule: true });
  assert.equal(a.allow, false);
  assert.match(a.reason ?? "", /^Denied by permission rule \(command: npm \*\)\.$/);
  assert.equal(a.level, true);
});

test("What a routine may not do with nobody there is told as its limits, not as the person's no", async () => {
  const a = await asked("git push", { alone: true });
  assert.equal(a.allow, false);
  assert.match(a.reason ?? "", /^Routines don't run commands/);
  assert.equal(a.level, true);
});

test("A step asked for once the turn is over is told that it ended, which no person said", async () => {
  assert.deepEqual(await asked("npm test", { after: true }), { allow: false, level: true, reason: "The turn has ended." });
});

test("The person's own no, with what they ask instead, is still told as theirs", async () => {
  const a = await asked("npm publish", {
    say: (runtime, store) => runtime.answer("t", store.timeline("t").find((x): x is Extract<Item, { kind: "approval" }> => x.kind === "approval")!.id, false, "Bump the version first"),
  });
  assert.deepEqual([a.allow, a.reason, a.level], [false, "Bump the version first", undefined]);
});

test("A side chat's step with nobody there, a Reviewer's and that of a model asked without tools are refused by Liner Code, not by the person", async () => {
  const ref = "claude:claude-sonnet-5-5";
  const signal = new AbortController().signal;
  for (const [o, reason] of [
    [{ side: true, alone: true }, "This turn only reads. Leave the change for the person."],
    [{ apart: (r: Runtime) => r.quiet("t", ref, tmpdir(), "review it", signal) }, "Reviewers only read."],
    [{ apart: (r: Runtime) => r.plain(ref, { prompt: "write a line", signal, as: "addon:x" }) }, "You have no tools here: answer from what you were given."],
    [{ apart: (r: Runtime) => r.apart(ref, { system: "write", prompt: "a line", signal, as: "telegram" }) }, "You have no tools here: answer from what you were given."],
  ] as const) assert.deepEqual(await asked("touch a.txt", o), { allow: false, level: true, reason });
});

/*
  Who checks a pull request or an issue (security-targets.ts readerOf), as the picker on its chip picks it: any model of a
  tool that is ready to scan, at a level that model lists, a security model only as its Specialist scan, and nothing of a
  tool that isn't ready. A stand-in for the rest of the engine: no gh, no tool, no account.
  Run with `node --test engine/test/security-target-reader.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { emptyUsage, scanReady, specialistModel } from "../../contracts/src/index.ts";
import { Security } from "../src/security.ts";
import { readerOf, readersOf, scanTarget } from "../src/security-targets.ts";
import { Store } from "../src/store.ts";

const temp = (name: string) => realpathSync(mkdtempSync(join(tmpdir(), `lc-reader-${name}-`)));
const LEVELS = [
  { id: "low", label: "low" },
  { id: "medium", label: "medium" },
  { id: "high", label: "high" },
  { id: "ultracode", label: "Ultracode", extra: true },
];
const tool = (id: ProviderInfo["id"], label: string, models: string[], more: Partial<ProviderInfo> = {}): ProviderInfo => ({ id, label, adapter: true, login: "", available: true, signedIn: true, models: models.map((m, i) => ({ id: m, label: m, description: "", efforts: id === "demo" ? [] : LEVELS, ...(i === 0 ? { isDefault: true } : {}) })), supports: { approvals: true, resume: true, effort: true, plan: true }, ...more });
const PROVIDERS = [
  tool("claude", "Claude Code", ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5", "claude-fable-5-2", "claude-mythos-1"]),
  tool("codex", "Codex", ["gpt-6.1-sol", "gpt-6-luna", "gpt-6-mini"]),
  tool("opencode", "OpenCode", ["zen/glm-5.3"], { signedIn: false }),
  tool("hermes", "Hermes", ["default"], { signedIn: undefined, modelsFrom: "builtin" }),
  tool("demo", "Demo", ["demo"]),
];

/** The Demo's own project ("p") and one of your own ("q"), with the Demo shown. */
function rig() {
  const store = new Store(temp("home"));
  store.setSettings({ showDemo: true });
  store.putProject({ id: "p", name: "foreshore", path: temp("project"), git: true, agent: "demo", createdAt: 1 });
  store.putProject({ id: "q", name: "mine", path: temp("mine"), git: true, agent: "@claude:claude-sonnet-5-5", createdAt: 2 });
  const sec = new Security(store, { PATH: "/nowhere" });
  const sent: { method: string; params: Record<string, unknown> }[] = [];
  let n = 0;
  sec.bind({
    call: (async (method: string, params: Record<string, unknown>) => {
      sent.push({ method, params });
      if (method === "thread.create") {
        const tag = params.security as Thread["security"];
        const now = Date.now();
        return store.putThread({ id: `th${++n}`, projectId: String(params.projectId), title: String(params.title ?? ""), agent: String(params.agent ?? ""), status: "idle", access: "read", ...(tag ? { security: tag } : {}), turns: 0, usage: emptyUsage(), createdAt: now, updatedAt: now });
      }
      if (method.startsWith("worklists.")) throw new Error("not here");
      return null;
    }) as never,
    runtime: { stop: () => {}, isRunning: () => false, quiet: async () => "" } as never,
    providers: () => PROVIDERS,
    refreshProviders: async () => PROVIDERS,
  });
  return { sec, sent };
}

test("Who checks may pick any model of a ready tool, not only the few the old menu listed", () => {
  const { sec } = rig();
  const listed = readersOf({ providers: PROVIDERS, specialists: [], own: "@claude:claude-sonnet-5-5" }).map((r) => r.id);
  // Neither was on the old menu (two more of the default's tool, and each other tool's own default): both read now.
  for (const id of ["@claude:claude-fable-5-2", "@codex:gpt-6-mini"]) {
    assert.ok(!listed.includes(id), `${id} wasn't on the old menu`);
    assert.deepEqual(readerOf(sec, "q", id), { kind: "own", agent: id });
  }
});

test("A model of a tool that isn't ready, a model its tool doesn't list, and the Demo on a project of your own are refused", () => {
  const { sec } = rig();
  assert.throws(() => readerOf(sec, "q", "@opencode:zen/glm-5.3"), /OpenCode isn't ready to scan/);
  assert.throws(() => readerOf(sec, "q", "@hermes:default"), /Hermes isn't ready to scan/);
  assert.throws(() => readerOf(sec, "q", "@cursor:auto"), /isn't ready to scan/);
  assert.throws(() => readerOf(sec, "q", "@claude:claude-made-up"), /Claude Code doesn't list claude-made-up/);
  assert.throws(() => readerOf(sec, "q", "@demo:demo"), /Demo isn't ready to scan/);
  // On its own sample the Demo reads as before.
  assert.deepEqual(readerOf(sec, "p", "@demo:demo"), { kind: "own", agent: "@demo:demo" });
  // A security model is still its Specialist scan, never a plain reader.
  assert.deepEqual(readerOf(sec, "q", "@claude:claude-mythos-1"), { kind: "specialist", source: "cli:claude:claude-mythos-1", model: "" });
});

test("The level picked runs the scan only when its model lists it as a level of its own, never an extra or a guess", () => {
  const { sec } = rig();
  assert.deepEqual(readerOf(sec, "q", "@codex:gpt-6-mini", "high"), { kind: "own", agent: "@codex:gpt-6-mini", effort: "high" });
  assert.deepEqual(readerOf(sec, "q", "@codex:gpt-6-mini", "max"), { kind: "own", agent: "@codex:gpt-6-mini" });
  // Ultracode lets the model run workflows, which a scan denies: it is an extra, not a level.
  assert.deepEqual(readerOf(sec, "q", "@claude:claude-opus-5-5", "ultracode"), { kind: "own", agent: "@claude:claude-opus-5-5" });
  // The project's default reads at the level picked for it too, when no other model was picked.
  assert.deepEqual(readerOf(sec, "q", undefined, "low"), { kind: "own", agent: "@claude:claude-sonnet-5-5", effort: "low" });
  // The Demo lists no levels: none is sent.
  assert.deepEqual(readerOf(sec, "p", undefined, "high"), { kind: "own", agent: "@demo:demo" });
});

test("A check started at a level opens its scan session at that level", async () => {
  const { sec, sent } = rig();
  await scanTarget(sec, { target: { kind: "pr", projectId: "p", number: 131 }, reader: "@claude:claude-opus-5-5", effort: "medium" });
  const made = sent.find((s) => s.method === "thread.create")!.params;
  assert.equal(made.agent, "@claude:claude-opus-5-5");
  assert.equal(made.effort, "medium");
});

test("Ready to scan and a security model are decided by the one rule the picker and the engine share", () => {
  assert.deepEqual(PROVIDERS.filter(scanReady).map((p) => p.id), ["claude", "codex", "demo"]);
  assert.equal(specialistModel("claude", "claude-mythos-1"), true);
  assert.equal(specialistModel("codex", "gpt-cyber-1"), true);
  // A maker's name alone isn't one: only the tool that lists it under that name.
  assert.equal(specialistModel("opencode", "mythos"), false);
  assert.equal(specialistModel("claude", "claude-opus-5-5"), false);
});

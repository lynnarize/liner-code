/*
  Who checks a pull request or an issue, the picker on its chip (ui/src/app/security/who-checks.ts): it offers the tools
  the engine lets read, every model of them but a security model, which is its Specialist scan; the chip runs with the pick
  while it is still offered, else the default; and a Check sends the level picked only for a model of a tool. Run with
  `node --test engine/test/who-checks.test.ts`.
*/
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ProviderInfo, ScanReaderChoice } from "../../contracts/src/index.ts";
import { hiddenModel, lookTool, scanAsk, shownReader, specialEnd, tickedRef, whoTools } from "../../ui/src/app/security/who-checks.ts";
import { ADD_TOOL_PLACE } from "../../ui/src/app/picker.ts";

const tool = (id: ProviderInfo["id"], label: string, models: string[], more: Partial<ProviderInfo> = {}): ProviderInfo => ({ id, label, adapter: true, login: "", available: true, signedIn: true, models: models.map((m, i) => ({ id: m, label: m, description: "", ...(i === 0 ? { isDefault: true } : {}) })), supports: { approvals: true, resume: true, effort: true, plan: true }, ...more });
const PROVIDERS = [
  tool("claude", "Claude Code", ["claude-opus-5-5", "claude-sonnet-5-5", "claude-mythos-1"]),
  tool("codex", "Codex", ["gpt-6.1-sol", "gpt-6-mini"]),
  tool("opencode", "OpenCode", ["zen/glm-5.3"], { signedIn: false }),
  tool("demo", "Demo", ["demo"]),
];
const READERS: ScanReaderChoice[] = [
  { id: "@claude:claude-opus-5-5", label: "Claude Code · claude-opus-5-5", brand: "claude", default: true },
  { id: "@codex:gpt-6.1-sol", label: "Codex · gpt-6.1-sol", brand: "codex" },
  { id: "cli:claude:claude-mythos-1", label: "Claude Mythos", brand: "claude", note: "through Claude Code", specialist: true },
  { id: "look:codex:gpt-6.1-sol", label: "Double-check", brand: "codex", note: "Codex", look: true },
];

test("Who checks offers every tool that is ready to scan, the Demo only on its own sample, and no security model as a plain reader", () => {
  assert.deepEqual(PROVIDERS.filter(whoTools(READERS)).map((p) => p.id), ["claude", "codex"]);
  const demoDefault: ScanReaderChoice[] = [{ id: "@demo:demo", label: "Demo", brand: "demo", default: true }];
  assert.deepEqual(PROVIDERS.filter(whoTools(demoDefault)).map((p) => p.id), ["claude", "codex", "demo"]);
  assert.equal(hiddenModel("claude:claude-mythos-1"), true);
  assert.equal(hiddenModel("claude:claude-sonnet-5-5"), false);
  assert.equal(hiddenModel("codex:gpt-cyber-1"), true);
});

test("The chip runs with the model picked for the project, any model of a ready tool, and its mark is that tool's", () => {
  const r = shownReader({ picked: "@codex:gpt-6-mini", readers: READERS, providers: PROVIDERS });
  assert.deepEqual(r, { id: "@codex:gpt-6-mini", tool: "codex", specialist: false, isDefault: false });
  assert.equal(tickedRef(r), "codex:gpt-6-mini");
  const s = shownReader({ picked: "cli:claude:claude-mythos-1", readers: READERS, providers: PROVIDERS });
  assert.deepEqual(s, { id: "cli:claude:claude-mythos-1", tool: "claude", specialist: true, isDefault: false });
  assert.equal(tickedRef(s), undefined);
});

test("A pick the picker no longer offers falls back to the default, and nothing shows before who can read is known", () => {
  const def = { id: "@claude:claude-opus-5-5", tool: "claude", specialist: false, isDefault: true };
  // Its tool signed out, its model gone from its list, a security model, a Specialist scan no longer listed.
  for (const picked of ["@opencode:zen/glm-5.3", "@codex:gpt-gone", "@claude:claude-mythos-1", "cli:codex:gpt-cyber-1"]) assert.deepEqual(shownReader({ picked, readers: READERS, providers: PROVIDERS }), def, picked);
  assert.deepEqual(shownReader({ readers: READERS, providers: PROVIDERS }), def);
  assert.equal(shownReader({ readers: null, providers: PROVIDERS }), undefined);
  assert.equal(shownReader({ readers: [], providers: PROVIDERS }), undefined);
});

test("A Check sends the reader unless it is the default, and the level picked only for a model of a tool, never the tool's own default", () => {
  const levels: Record<string, string> = { "claude:claude-opus-5-5": "high", "codex:gpt-6-mini": "", "claude:claude-mythos-1": "max" };
  const of = (ref: string) => levels[ref];
  assert.deepEqual(scanAsk(shownReader({ readers: READERS, providers: PROVIDERS }), of), { effort: "high" });
  assert.deepEqual(scanAsk(shownReader({ picked: "@codex:gpt-6-mini", readers: READERS, providers: PROVIDERS }), of), { reader: "@codex:gpt-6-mini" });
  assert.deepEqual(scanAsk(shownReader({ picked: "cli:claude:claude-mythos-1", readers: READERS, providers: PROVIDERS }), of), { reader: "cli:claude:claude-mythos-1" });
  assert.deepEqual(scanAsk(undefined, of), {});
});

test("Specialist scan's row ends with the one picked, else how many; Double-check names another maker's tool for the reader picked", () => {
  const specials = READERS.filter((r) => r.specialist);
  assert.equal(specialEnd(specials), "1 model");
  assert.equal(specialEnd([...specials, { ...specials[0], id: "cli:claude:x", label: "X" }]), "2 models");
  assert.equal(specialEnd(specials, "cli:claude:claude-mythos-1"), "Claude Mythos");
  const claude = shownReader({ readers: READERS, providers: PROVIDERS });
  assert.equal(lookTool(claude, PROVIDERS, {}), "Codex");
  const codex = shownReader({ picked: "@codex:gpt-6-mini", readers: READERS, providers: PROVIDERS });
  assert.equal(lookTool(codex, PROVIDERS, {}), "Claude Code");
  assert.equal(lookTool({ id: "@demo:demo", tool: "demo", specialist: false, isDefault: true }, PROVIDERS, {}), "Demo");
  // One of your agents: the engine's own word for the default's second look.
  assert.equal(lookTool({ id: "helm", tool: "other", specialist: false, isDefault: true }, PROVIDERS, {}, "Codex"), "Codex");
});

test("Add a tool on the picker's rail opens Settings at Agent tools' Add more", async () => {
  // Read as a place name the way Settings reads one (settings/places.ts placeOf): a name it didn't know would open General.
  const { placeOf } = await import("../../ui/src/app/settings/places.ts");
  assert.deepEqual(placeOf(ADD_TOOL_PLACE), { page: "tools", at: "add" });
});

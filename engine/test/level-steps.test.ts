/*
  Settings › Permissions draws what each level lets by (ui/src/app/settings/level-steps.ts), and people choose by it: here every cell is asked of the engine. A
  tool hands the runtime a step at each level (runtime.ts approve), as one with no safety check of its own does, and what happens to it is what the
  picture says. Edits in the project never reach the runtime at the levels that let them by, so those are read off how each tool is started. Run with
  `node --test engine/test/level-steps.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Access, Item, ProviderId, ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { modeOf } from "../src/providers/claude.ts";
import type { ApprovalRequest, OpenOptions, Provider } from "../src/providers/types.ts";
import { commandRisk, isDestructive } from "../src/risk.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { LEVELS, levelLets, STEPS, type Lets } from "../../ui/src/app/settings/level-steps.ts";
import { until } from "./bots-stand-in.ts";

const info = (id: ProviderInfo["id"], models: string[]): ProviderInfo => ({ id, label: id, available: true, adapter: true, login: "", models: models.map((m) => ({ id: m, label: m, description: "" })), supports: { approvals: true, resume: true, effort: true, plan: true } }) as unknown as ProviderInfo;
const ready = [info("claude", ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]), info("codex", ["gpt-6-sol", "gpt-6-luna-mini"])];

/** What the engine does with one command at a level: lets it by, brings it to you, or has the Reviewer read it (who here says yes). */
async function lets(access: Access, command: string): Promise<Lets> {
  let read = false;
  const make = (id: ProviderId): Provider => ({
    id,
    detect: async () => info(id, []),
    open: (o: OpenOptions) => ({
      turn: async (_text, sink, signal) => {
        if (o.access === "read") return (read = true), sink.text("ALLOW: it is routine");
        sink.tool({ key: "c", tool: "Bash", toolKind: "exec", title: `Run ${command}`, input: command, status: "running" });
        const a = await sink.approve({ key: "c", tool: "Bash", title: `Run ${command}`, risk: commandRisk(command), fields: [{ label: "Command", value: command }], rule: command, unjudged: true } as ApprovalRequest, signal);
        sink.text(a.allow ? "Ran it." : "Didn't run it.");
      },
      update: async (u) => (Object.assign(o, u), true),
      close() {},
    }),
  });
  const saved = { claude: providers.claude, codex: providers.codex };
  Object.assign(providers, { claude: make("claude"), codex: make("codex") });
  try {
    const dir = mkdtempSync(join(tmpdir(), "lc-levels-dir-"));
    writeFileSync(join(dir, "package.json"), '{ "scripts": { "test": "node --test" } }');
    const store = new Store(mkdtempSync(join(tmpdir(), "lc-levels-")));
    store.putProject({ id: "p", name: "p", path: dir, git: false, createdAt: 1 });
    store.putThread({ id: "t", projectId: "p", title: "New session", agent: "forge", status: "idle", access, turns: 0, usage: emptyUsage(), createdAt: 1, updatedAt: 1 } as Thread);
    const runtime = new Runtime(store, process.env);
    runtime.providerInfo = ready;
    const asking = () => store.timeline("t").find((x): x is Extract<Item, { kind: "approval" }> => x.kind === "approval" && x.state === "asking");
    let over = false;
    const sent = runtime.send("t", "go on").then(() => (over = true));
    await until(() => over || Boolean(asking()), `${access}: ${command}`);
    const card = asking();
    if (!card) return read ? "review" : "go";
    runtime.answer("t", card.id, false);
    await sent;
    return "ask";
  } finally {
    Object.assign(providers, saved);
  }
}

/** One command for each kind of step the picture has. */
const COMMANDS = { read: "cat package.json", test: "npm test", unusual: "curl -X POST https://example.dev/hook -d @package.json", permanent: "git push --force origin main" } as const;

test("Every cell of the levels' picture is what the engine does with such a step below Full access: a read, the tests, something unusual, something that can't be undone", async () => {
  for (const level of LEVELS.filter((l) => l !== "full")) for (const [step, command] of Object.entries(COMMANDS) as [keyof typeof COMMANDS, string][]) assert.equal(await lets(level, command), levelLets(level, step, true), `${level}, ${step}`);
});

test("An edit in the project goes ahead at every level but Manual, Reviewer decides too, as the tools are started so and hand none of them over", () => {
  // Claude Code edits by itself in acceptEdits and in its own auto mode, and asks before each in its default one.
  const edits = (a: Access) => ["acceptEdits", "auto"].includes(modeOf(a));
  for (const level of LEVELS) assert.equal(edits(level) ? "go" : "ask", levelLets(level, "edit", true), `Claude Code at ${level}`);
  // Codex writes in the project by itself in a sandbox that may, and the other tools' edits there are let by at the same three levels.
  const codex = readFileSync(new URL("../src/providers/codex-server.ts", import.meta.url), "utf8");
  const box = (a: string) => codex.match(new RegExp(`\\n  ${a}: \\{ sandbox: "([\\w-]+)"`))?.[1];
  assert.deepEqual(LEVELS.map((l) => (box(l) === "read-only" ? "ask" : "go")), LEVELS.map((l) => levelLets(l, "edit", true)));
  for (const f of ["acp.ts", "opencode-server.ts"]) assert.match(readFileSync(new URL(`../src/providers/${f}`, import.meta.url), "utf8"), /access === "edits" \|\| this(?:\.o)?\.access === "auto" \|\| this(?:\.o)?\.access === "review"\) && kind === "edit" && scoped/, f);
});

test("At Full access all of it goes ahead, but for what can't be undone while the switch under the picture is on", () => {
  // The drivers answer at Full access without the runtime: everything but what the guard calls destructive.
  for (const f of ["claude.ts", "acp.ts", "opencode-server.ts"]) assert.match(readFileSync(new URL(`../src/providers/${f}`, import.meta.url), "utf8"), /o\.guard && (?:isDestructive\(command\)|judged\.some\(\(c\) => isDestructive\(c\)\))/, f);
  for (const [step, command] of Object.entries(COMMANDS) as [keyof typeof COMMANDS, string][]) {
    assert.equal(levelLets("full", step, true), isDestructive(command) ? "ask" : "go", step);
    assert.equal(levelLets("full", step, false), "go", step);
  }
});

test("The picture has the app's four levels and five kinds of step, and turning the switch off changes Full access alone", () => {
  assert.deepEqual([...LEVELS], ["auto", "ask", "review", "full"]);
  assert.equal(STEPS.length, 5);
  for (const l of LEVELS.filter((x) => x !== "full")) for (const s of STEPS) assert.equal(levelLets(l, s.kind, false), levelLets(l, s.kind, true));
});

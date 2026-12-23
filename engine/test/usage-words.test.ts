/*
  The line under Plan usage that says what your bots do as a plan nears its limit (ui/src/app/usage-words.ts): each bot by what the
  engine would do with it (bot-backup.ts, bot-wakes.ts), and nothing where no bot has a plan that says how full it is.
  Run with `node --test engine/test/usage-words.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Bot, ToolLimits } from "../../contracts/src/index.ts";
import { botsAtLine } from "../../ui/src/app/usage-words.ts";

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const CODEX = "@codex:gpt-5.5";
const bot = (name: string, o: Partial<Bot> = {}) => ({ id: name, name, agent: "@claude:claude-opus-5-5", ...o }) as Bot;
const plan = (provider: string, usedPercent: number, resetsAt = NOW + HOUR): ToolLimits => ({ provider, label: provider, windows: [{ label: "Weekly", usedPercent, resetsAt }], at: NOW }) as ToolLimits;
const tools = [{ id: "claude", available: true, signedIn: true }, { id: "codex", available: true, signedIn: true }] as Parameters<typeof botsAtLine>[0]["providers"];
const line = (bots: Bot[], o: Partial<Parameters<typeof botsAtLine>[0]> = {}) => botsAtLine({ bots, limits: [plan("claude", 62), plan("codex", 40)], providers: tools, ...o }, NOW);

test("The line says which bots go on with a backup at 90% and whose routines stop", () => {
  assert.equal(line([bot("Pilot", { backup: CODEX })]), "At 90% Pilot switches to its backup.");
  assert.equal(line([bot("Pilot")]), "At 90% Pilot’s routines stop until the plan resets.");
  assert.equal(line([bot("Pilot"), bot("Keel")], { backup: CODEX }), "At 90% bots switch to their backup.");
  assert.equal(line([bot("Pilot"), bot("Keel")]), "At 90% bots’ routines stop until the plan resets.");
  assert.equal(line([bot("Pilot", { backup: CODEX }), bot("Keel"), bot("Quill")]), "At 90% Pilot switches to its backup; Keel and Quill’s routines stop until the plan resets.");
  // Its own None comes before the backup every bot has.
  assert.equal(line([bot("Pilot", { backup: "none" }), bot("Keel")], { backup: CODEX }), "At 90% Keel switches to its backup; Pilot’s routines stop until the plan resets.");
});

test("A bot on its backup now is said to be, and what the others do beside it", () => {
  const on = { onBackup: { model: CODEX, since: NOW - HOUR, why: "plan" } } as Partial<Bot>;
  assert.equal(line([bot("Pilot", { backup: CODEX, ...on })]), "Pilot is on its backup now.");
  assert.equal(line([bot("Pilot", { backup: CODEX, ...on }), bot("Keel")]), "At 90% Keel’s routines stop until the plan resets. Pilot is on its backup now.");
});

test("A backup that couldn't take the bot is not promised: on the same plan, itself at 90%, signed out, gone, or switched back by you", () => {
  const waits = "At 90% Pilot’s routines stop until the plan resets.";
  assert.equal(line([bot("Pilot", { backup: "@claude:claude-sonnet-5-5" })]), waits);
  assert.equal(line([bot("Pilot", { backup: CODEX })], { limits: [plan("claude", 62), plan("codex", 93)] }), waits);
  assert.equal(line([bot("Pilot", { backup: CODEX })], { limits: [plan("claude", 62), plan("codex", 93, NOW - 1)] }), "At 90% Pilot switches to its backup.", "a window that has reset is empty");
  assert.equal(line([bot("Pilot", { backup: CODEX })], { providers: [tools[0], { ...tools[1], signedIn: false }] }), waits);
  assert.equal(line([bot("Pilot", { backup: CODEX })], { providers: [tools[0]] }), waits);
  assert.equal(line([bot("Pilot", { backup: CODEX, backupOff: NOW + HOUR })]), waits);
});

test("Nothing is said with no bot, or of a paused bot, one that lives elsewhere, or one whose tool reports no limit", () => {
  assert.equal(line([]), undefined);
  assert.equal(line([bot("Pilot", { paused: true }), bot("Gone", { retired: 1 }), bot("Far", { lives: { on: "s", name: "harbor", state: "gone" } as unknown as Bot["lives"] })]), undefined);
  assert.equal(line([bot("Pilot")], { limits: [plan("codex", 40)] }), undefined);
});

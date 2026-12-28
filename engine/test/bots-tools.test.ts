/*
  A bot's own tools (engine/src/bot-tools.ts): offered only in its chat, and there nothing else of Liner's; refused anywhere
  else; small enough that every tool keeps them. Run with `node --test engine/test/bots-tools.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { BOT_TOOL_NAMES, TOOLS as BOT_TOOLS } from "../src/bot-tools.ts";
import { MAIN_TOOL_NAMES, MAIN_TOOLS } from "../src/bot-main-tools.ts";
import { OWN_CHAT_TOOL_NAMES } from "../src/bot-wake-tools.ts";
import { BOT_ENV, PAIR_ENV, SECURITY_ENV, SUBAGENT_ENV, SWARM_ENV, TOOLS, toolsFor } from "../src/liner-tools.ts";
import { AgentTools, linerTitle } from "../src/agent-tools.ts";
import { Store } from "../src/store.ts";
import { addProject, boot, fake, makeBot, repo } from "./bots-stand-in.ts";

const names = (env: Record<string, string>) => toolsFor(env).map((t) => t.name);

test("A bot's chat is offered its own tools and nothing else of Liner's, and only the main bot's chat its three more", () => {
  assert.deepEqual(names({ [BOT_ENV]: "main" }).sort(), [...OWN_CHAT_TOOL_NAMES].sort());
  assert.deepEqual(names({ [BOT_ENV]: "1" }).sort(), OWN_CHAT_TOOL_NAMES.filter((n) => !MAIN_TOOL_NAMES.includes(n)).sort());
});

test("No session but a bot's chat is offered a bot's tools: not a plain one, a pair's lead, a team, a subagent or a security scan", () => {
  const envs: Record<string, string>[] = [{}, { [PAIR_ENV]: "1" }, { [SUBAGENT_ENV]: "1" }, { [SWARM_ENV]: "coordinator" }, { [SWARM_ENV]: "worker" }, { [SECURITY_ENV]: "scan" }, { [SECURITY_ENV]: "read" }];
  for (const env of envs) {
    const offered = names(env);
    assert.deepEqual(offered.filter((n) => OWN_CHAT_TOOL_NAMES.includes(n)), [], JSON.stringify(env));
  }
  assert.ok(names({}).includes("browser_open"), "a plain session keeps its tools");
});

test("Every bot tool is listed among Liner's tools, so each agent tool tells them apart, and each stays under a kilobyte with a description under 900 characters", () => {
  for (const t of [...BOT_TOOLS, ...MAIN_TOOLS]) {
    assert.ok(TOOLS.some((x) => x.name === t.name), t.name);
    assert.ok(Buffer.byteLength(JSON.stringify(t)) < 1000, `${t.name} is ${Buffer.byteLength(JSON.stringify(t))} B`);
    assert.ok(t.description.length < 900, t.name);
  }
  assert.deepEqual(BOT_TOOLS.map((t) => t.name), BOT_TOOL_NAMES);
});

test("A bot's chat's server is told it is a bot's, even when its caller didn't say so", () => {
  const home = mkdtempSync(join(tmpdir(), "lc-bots-tools-"));
  const store = new Store(home);
  store.putProject({ id: "pr_h", name: "Keel", path: home, git: false, kind: "bot", createdAt: 1 });
  store.putThread({ id: "th_chat", projectId: "pr_h", title: "Keel", agent: "@claude:x", status: "idle", access: "read", bot: "bot_1", turns: 0, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, costUsd: 0 }, createdAt: 1, updatedAt: 1 });
  store.putThread({ id: "th_other", projectId: "pr_h", title: "Other", agent: "@claude:x", status: "idle", access: "auto", turns: 0, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, costUsd: 0 }, createdAt: 1, updatedAt: 1 });
  const tools = new AgentTools(store, {});
  tools.url = "http://127.0.0.1:1";
  const chat = tools.serverFor("th_chat", { pair: true, subagent: true })!;
  assert.equal(chat.env[BOT_ENV], "1");
  assert.equal(chat.env[PAIR_ENV], undefined, "nothing else of Liner's goes with it");
  assert.equal(chat.env[SUBAGENT_ENV], undefined);
  assert.equal(readFileSync(chat.env.LINER_SURFACE_KEY_FILE, "utf8"), chat.key);
  assert.equal(tools.serverFor("th_other")!.env[BOT_ENV], undefined);
});

test("In a bot's chat any other tool of Liner's is refused, and a bot's tool is refused in any other session", async () => {
  const f = fake();
  try {
    const e = boot();
    const dir = await repo();
    const p = await addProject(e, dir);
    const bot = await makeBot(e);
    const tools = new AgentTools(e.store, {});
    tools.bots = e.bots;
    const no = await tools.call(bot.threadId, "show_page", { html: "<p>hi</p>", title: "x" });
    assert.equal(no.isError, true);
    assert.match(no.content[0].type === "text" ? no.content[0].text : "", /isn't used in a bot's chat/);
    assert.ok(!e.store.timeline(bot.threadId).some((x) => x.kind === "page"));
    const t = await e.call<{ id: string }>("thread.create", { projectId: p.id, agent: "@claude:claude-opus-5-5" });
    const out = await tools.call(t.id, "bot_job", { job: "Take over." });
    assert.equal(out.isError, true);
    assert.match(out.content[0].type === "text" ? out.content[0].text : "", /only for a bot, in its own chat/);
    const ok = await tools.call(bot.threadId, "bot_status", {});
    assert.equal(ok.isError, undefined);
    assert.match(ok.content[0].type === "text" ? ok.content[0].text : "", /You have no work yet/);
  } finally {
    f.restore();
  }
});

test("A bot's tool calls read as plain steps on the timeline", () => {
  assert.equal(linerTitle("bot_work", { title: "Fix the login" }), "Start work: Fix the login");
  assert.equal(linerTitle("bot_remember", { fact: "Tests run with npm test." }), "Remember: Tests run with npm test.");
  assert.equal(linerTitle("bot_ask", { question: "Which first?" }), "Ask: Which first?");
});

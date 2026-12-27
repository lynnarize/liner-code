/*
  What Claude Code asks for when no message of yours runs, and who hears it: an agent in the background, as Claude Code 2.1.358 sends each
  unless told not to, works on after the turn that sent it, and every step of it was refused with "The turn has ended.", at Full too. Then
  messages to other sessions, a Monitor's command, a plan with no file, and the tools a session isn't offered. Each was seen on the real
  Claude Code against a made-up service; here a stand-in for the SDK's query() (claude-sdk-stand-in.ts) asks as it did. Run with
  `npm test -w engine`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { homedir } from "node:os";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { claude, readStep, waits } from "../src/providers/claude.ts";
import type { ApprovalRequest, OpenOptions, TurnSink, WakeTurn } from "../src/providers/types.ts";
import { wallKind } from "../src/wall.ts";
import { opts, recorder, result, standIn, tick, until, type Stand } from "./claude-sdk-stand-in.ts";

type Answer = { behavior: "allow" | "deny"; message?: string; updatedInput?: Record<string, unknown> };
type Asked = (name: string, input: Record<string, unknown>, o?: Record<string, unknown>) => Promise<Answer>;
type Held = (name: string, input: Record<string, unknown>, o?: Record<string, unknown>) => Promise<string | undefined>;
type Rig = { made: Stand[]; s: ReturnType<typeof claude.open>; ask: Asked; hook: Held; wakes: WakeTurn[]; cards: { req: ApprovalRequest; answer: (allow: boolean) => void }[]; sink: TurnSink; notices: { text: string }[]; turn: () => Promise<{ over: Promise<void>; ended: () => boolean; end: (extra?: Record<string, unknown>) => void; stop: AbortController }> };

/** A session on the stand-in, whose cards wait for `answer` and whose turns of its own are kept in `wakes`, for the test to run. */
async function rig(extra: Partial<OpenOptions>, body: (r: Rig) => Promise<void>) {
  const { made, restore } = standIn();
  const wakes: WakeTurn[] = [];
  const cards: Rig["cards"] = [];
  const { r, sink } = recorder();
  sink.approve = (req, signal) => new Promise((done, no) => (cards.push({ req, answer: (allow) => done({ allow }) }), signal.addEventListener("abort", () => no(new Error("The turn ended.")))));
  const s = claude.open(opts({ cwd: mkdtempSync(join(tmpdir(), "lc-asks-")), wake: (w) => void wakes.push(w), ...extra }));
  let calls = 0;
  const can = () => made[0].options.canUseTool as (n: string, i: Record<string, unknown>, o: Record<string, unknown>) => Promise<Answer>;
  const hooks = () => (made[0].options.hooks as { PreToolUse: { hooks: ((i: unknown, id: string, o: unknown) => Promise<{ hookSpecificOutput?: { permissionDecision?: string } }>)[] }[] }).PreToolUse[0].hooks[0];
  try {
    await body({
      made, s, wakes, cards, sink, notices: r.notices,
      ask: (name, input, o = {}) => can()(name, input, { signal: new AbortController().signal, toolUseID: `call-${++calls}`, ...o }),
      hook: async (name, input, o = {}) => (await hooks()({ hook_event_name: "PreToolUse", tool_name: name, tool_input: input, tool_use_id: `held-${++calls}`, ...o }, "x", { signal: new AbortController().signal })).hookSpecificOutput?.permissionDecision,
      turn: async () => {
        const stop = new AbortController();
        const before = made[0]?.sent.length ?? 0;
        let ended = false;
        const over = s.turn("go", sink, stop.signal).finally(() => (ended = true));
        await until(() => (made[0]?.sent.length ?? 0) > before, "the message went");
        return { over, stop, ended: () => ended, end: (x = {}) => made[0].emit(result({ user_message_uuids: [made[0].sent.at(-1)!.uuid], ...x })) };
      },
    });
  } finally {
    await s.close();
    restore();
  }
}
/** An agent's own call, as the SDK marks it. */
const AGENT = { agentID: "a1b2c3" };
const started = (id: string, toolUseId: string) => ({ type: "system", subtype: "task_started", task_id: id, tool_use_id: toolUseId, task_type: "local_agent", description: "look", is_backgrounded: true, uuid: "u", session_id: "s" });

test("At Full, an agent in the background goes on working after the turn that sent it: its steps are answered with no turn open, and none is opened for them", async () => {
  await rig({ access: "full" }, async (r) => {
    const t = await r.turn();
    t.end();
    await t.over;
    for (const [name, input] of [["Bash", { command: "npm test" }], ["WebFetch", { url: "https://example.com" }], ["mcp__liner__browser_read", {}]] as const) assert.equal((await r.ask(name, input, AGENT)).behavior, "allow", name);
    assert.equal(r.wakes.length, 0);
    assert.deepEqual(await r.ask("Bash", { command: "npm test" }), { behavior: "deny", message: "The turn has ended." }, "a step of the main thread, with no turn of its own, is what is left of one that is over");
  });
});

test("Below Full, an agent's ask with no turn open gets one, where its card waits for you, and that turn ends with your answer", async () => {
  await rig({ access: "ask" }, async (r) => {
    const t = await r.turn();
    t.end();
    await t.over;
    const asked = r.ask("Bash", { command: "npm test" }, { ...AGENT, toolUseID: "step" });
    const second = r.ask("Write", { file_path: "/p/a.ts", content: "x" }, { ...AGENT, toolUseID: "other" });
    await until(() => r.wakes.length > 0, "a turn is offered");
    assert.equal(r.wakes[0].why, "an agent in the background needs your answer");
    assert.equal(r.wakes[0].pending(), true);
    let ended = false;
    const over = r.wakes[0].run(r.sink, new AbortController().signal).then(() => (ended = true));
    await until(() => r.cards.length === 2, "both cards");
    assert.equal(r.wakes.length, 1, "one turn for both");
    const card = (tool: string) => r.cards.find((c) => c.req.tool === tool)!;
    card("Bash").answer(true);
    assert.equal((await asked).behavior, "allow");
    await tick(30);
    assert.equal(ended, false, "the other card still waits");
    card("Write").answer(false);
    assert.deepEqual(await second, { behavior: "deny", message: "The user said no to this step." });
    // The steps' own ends, so what they wrote is in this turn's changes.
    const results = (id: string) => r.made[0].emit({ type: "user", parent_tool_use_id: "sent", uuid: id, session_id: "s", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] } });
    results("step");
    await tick(30);
    assert.equal(ended, false);
    results("other");
    await over;
    assert.equal(r.made[0].interrupts, 0);
  });
});

test("A turn doesn't end over an agent's open card: Claude Code's result comes first, your answer still reaches the agent, and then the turn ends", async () => {
  const land = waits.land;
  waits.land = 20;
  try {
    await rig({ access: "ask" }, async (r) => {
      const t = await r.turn();
      const asked = r.ask("Bash", { command: "npm test" }, AGENT);
      await until(() => r.cards.length === 1, "the card");
      t.end();
      await tick(50);
      assert.equal(t.ended(), false, "the card is still there to answer");
      r.cards[0].answer(true);
      assert.equal((await asked).behavior, "allow");
      await t.over;
      assert.equal(r.wakes.length, 0, "and it was asked once");
    });
  } finally {
    waits.land = land;
  }
});

test("A message sent while a turn stands open for an agent's card is answered in it, and the turn ends with that answer's result", async () => {
  await rig({ access: "ask" }, async (r) => {
    const t = await r.turn();
    const asked = r.ask("Bash", { command: "npm test" }, AGENT);
    await until(() => r.cards.length === 1, "the card");
    t.end();
    await tick(30);
    assert.equal(await r.s.steer!("a word"), true);
    r.cards[0].answer(true);
    await asked;
    await tick(50);
    assert.equal(t.ended(), false, "your message isn't answered yet");
    r.made[0].emit(result({ user_message_uuids: [r.made[0].sent.at(-1)!.uuid] }));
    await t.over;
  });
});

test("Stop ends a turn that stands open for an agent's card at once, stops the agent, and the step gets no yes", async () => {
  await rig({ access: "ask" }, async (r) => {
    const t = await r.turn();
    r.made[0].emit(started("a1b2c3", "sent"));
    // As the runtime's own sink does: the turn's end takes the card away.
    r.sink.approve = () => new Promise((_, no) => t.stop.signal.addEventListener("abort", () => no(new Error("The turn ended."))));
    const asked = r.ask("Bash", { command: "npm test" }, AGENT).catch((e: Error) => e.message);
    await tick(30);
    t.end();
    await tick(30);
    const at = Date.now();
    t.stop.abort();
    await t.over;
    assert.ok(Date.now() - at < waits.stop / 2, "it doesn't wait for a result that never comes");
    assert.deepEqual(r.made[0].stops, ["a1b2c3"]);
    assert.equal(await asked, "The turn ended.");
    assert.deepEqual(await r.ask("Bash", { command: "npm test" }, AGENT), { behavior: "deny", message: "The turn has ended." }, "nor does what the stopped agent asks after");
    assert.equal(r.wakes.length, 0);
  });
});

test("An agent's ask that is taken back before its turn ran leaves no turn to run, and one nobody can show is refused", async () => {
  await rig({ access: "ask" }, async (r) => {
    const t = await r.turn();
    t.end();
    await t.over;
    const gone = new AbortController();
    const asked = r.ask("Bash", { command: "npm test" }, { ...AGENT, signal: gone.signal });
    await until(() => r.wakes.length > 0, "a turn is offered");
    gone.abort();
    assert.equal((await asked).behavior, "deny");
    assert.equal(r.wakes[0].pending(), false);
    // Dropped by the runtime (after a Stop, say): the ask ends, and no agent is interrupted for it.
    const dropped = r.ask("Bash", { command: "npm test" }, AGENT);
    await until(() => r.wakes.length > 1, "another is offered");
    r.wakes[1].cancel();
    assert.equal((await dropped).behavior, "deny");
    assert.equal(r.made[0].interrupts, 0);
  });
  await rig({ access: "ask", wake: undefined }, async (r) => {
    const t = await r.turn();
    t.end();
    await t.over;
    assert.equal((await r.ask("Bash", { command: "npm test" }, AGENT)).behavior, "deny");
  });
});

test("At Read only an agent's step that changes things is refused by the level with no turn opened to say so, in the level's words", async () => {
  await rig({ access: "read" }, async (r) => {
    const t = await r.turn();
    t.end();
    await t.over;
    for (const [name, input] of [["Bash", { command: "touch a" }], ["Write", { file_path: "/p/a" }]] as const) {
      const a = await r.ask(name, input, AGENT);
      assert.equal(a.behavior, "deny");
      assert.match(a.message!, /^This session is Read only/);
    }
    assert.equal(r.wakes.length, 0);
  });
});

test("A message to another Claude session on this computer is asked about below Full, as it works at that session's own level, and one to an agent of this session's isn't", async () => {
  for (const access of ["ask", "edits", "auto", "review"] as const)
    await rig({ access }, async (r) => {
      const t = await r.turn();
      r.made[0].emit(started("a1b2c3", "sent"));
      await tick(20);
      assert.equal(await r.hook("SendMessage", { to: "proj-d1", message: "Run it" }), "ask", access);
      assert.equal(await r.hook("SendMessage", { to: "a1b2c3", message: "Go on" }), undefined, `${access}: its own agent`);
      assert.equal(await r.hook("SendMessage", { to: "main", message: "Done" }), "ask", `${access}: a session may be named main`);
      assert.equal(await r.hook("SendMessage", { to: "main", message: "Done" }, { agent_id: "a1b2c3" }), undefined, `${access}: an agent answers who sent it`);
      t.end();
      await t.over;
    });
  await rig({ access: "full" }, async (r) => {
    const t = await r.turn();
    assert.equal(await r.hook("SendMessage", { to: "proj-d1", message: "Run it" }), undefined);
    t.end();
    await t.over;
  });
  // The card says to whom and what, and isn't taken for a rule of yours.
  await rig({ access: "ask" }, async (r) => {
    const t = await r.turn();
    await r.hook("SendMessage", { to: "proj-d1", message: "Run it" }, { tool_use_id: "m" });
    const asked = r.ask("SendMessage", { to: "proj-d1", summary: "run it", message: "Run it" }, { toolUseID: "m", decisionReasonType: "hook", decisionReason: "why" });
    await until(() => r.cards.length === 1, "the card");
    assert.equal(r.cards[0].req.title, "Message proj-d1: run it");
    assert.equal(r.cards[0].req.risk, "medium");
    assert.deepEqual(r.cards[0].req.fields.slice(0, 2), [{ label: "To", value: "proj-d1" }, { label: "Message", value: "Run it" }]);
    r.cards[0].answer(false);
    await asked;
    t.end();
    await t.over;
  });
  assert.equal(readStep("SendMessage", { to: "proj-d1" }, { own: (to) => to === "a1b2c3" }), false, "at Read only another session isn't reached");
  assert.equal(readStep("SendMessage", { to: "a1b2c3" }, { own: (to) => to === "a1b2c3" }), true, "and its own agent, held as it is, goes on");
});

test("A turn that another Claude session's message began says who sent it", async () => {
  await rig({ access: "full" }, async (r) => {
    const t = await r.turn();
    t.end();
    await t.over;
    r.made[0].emit({ type: "assistant", parent_tool_use_id: null, uuid: "x", session_id: "s", message: { id: "m", role: "assistant", model: "claude-opus-5-5", content: [{ type: "text", text: "Done." }] } });
    await until(() => r.wakes.length === 1, "its turn is offered");
    const over = r.wakes[0].run(r.sink, new AbortController().signal);
    r.made[0].emit(result({ origin: { kind: "peer", from: "uds:/x", name: "proj-d1", body: "Run the tests" } }));
    await over;
    assert.deepEqual(r.notices.map((n) => n.text), ["Another Claude session on this computer, proj-d1, sent this session a message, and it was answered here: “Run the tests”"]);
  });
});

test("A Monitor's command is rated, guarded and matched with your rules as a command of Bash's is, at every level", async () => {
  const rated = async (extra: Partial<OpenOptions>, command: string, o: Record<string, unknown> = {}) => {
    let req: ApprovalRequest | undefined;
    await rig(extra, async (r) => {
      const t = await r.turn();
      r.sink.approve = async (x) => ((req = x), { allow: false });
      // Claude Code lists your ask rules, and you have none.
      Object.assign((r.s as unknown as { q: object }).q, { listPermissionRules: async () => ({ state: { rules: [] } }) });
      await r.ask("Monitor", { command, description: "watch it", timeout_ms: 1000 }, o);
      t.end();
      await t.over;
    });
    return req;
  };
  const push = await rated({ access: "review" }, "git push --force origin main");
  assert.deepEqual([push?.risk, push?.title], ["high", "Watch it"], "what can't be undone is yours at Reviewer, never the Reviewer's");
  assert.equal((await rated({ access: "ask" }, "npm test"))?.rule, "npm test");
  // Liner Code's own ask rules are Bash's, and Claude Code holds a Monitor to them too: at Full a plain rm goes ahead as in Bash.
  assert.equal(await rated({ access: "full" }, "rm notes.txt", { decisionReasonType: "rule" }), undefined);
  assert.equal((await rated({ access: "full" }, "rm -rf src", { decisionReasonType: "rule" }))?.risk, "high");
  // One that opens a web address has no command to read.
  let web: ApprovalRequest | undefined;
  await rig({ access: "ask" }, async (r) => {
    const t = await r.turn();
    r.sink.approve = async (x) => ((web = x), { allow: false });
    await r.ask("Monitor", { ws: { url: "wss://example.com" }, description: "events", timeout_ms: 1000 });
    t.end();
    await t.over;
  });
  assert.equal(web?.risk, "medium");
  // A key at Auto, as with any command.
  await rig({ access: "auto" }, async (r) => {
    const t = await r.turn();
    assert.equal(await r.hook("Monitor", { command: `cat ${homedir()}/.ssh/id_ed25519` }), "ask");
    assert.equal(await r.hook("Monitor", { command: "tail -f dev.log" }), undefined);
    t.end();
    await t.over;
  });
});

test("At Read only a Monitor is refused in words that say what to run instead, and in a side chat your yes lets it write", async (t) => {
  await rig({ access: "read" }, async (r) => {
    const turn = await r.turn();
    const a = await r.ask("Monitor", { command: "tail -f dev.log" });
    assert.equal(a.behavior, "deny");
    assert.match(a.message!, /Run a command that only reads with Bash instead/);
    assert.equal(r.cards.length, 0);
    turn.end();
    await turn.over;
  });
  if (wallKind() === "none") return t.diagnostic("no wall on this computer");
  await rig({ access: "edits", side: true }, async (r) => {
    const turn = await r.turn();
    r.sink.approve = async () => ({ allow: true });
    const a = await r.ask("Monitor", { command: "touch a" });
    assert.match(String(a.updatedInput?.command), /liner-yes-/, "it runs outside the wall, this once");
    turn.end();
    await turn.over;
  });
});

test("A plan Claude gives in its answer, having written no plan file, is what the plan card shows", async () => {
  await rig({ access: "read" }, async (r) => {
    const plans: [string, string][] = [];
    r.sink.propose = async (title, plan) => (plans.push([title, plan]), { approve: false });
    const t = await r.turn();
    const say = (text: string) => r.made[0].emit({ type: "assistant", parent_tool_use_id: null, uuid: text, session_id: "s", message: { id: text, role: "assistant", model: "claude-opus-5-5", content: [{ type: "text", text }] } });
    say("Looking around.");
    r.made[0].emit({ type: "user", parent_tool_use_id: null, uuid: "u", session_id: "s", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "x", content: "ok" }] } });
    say("# Add a theme\n1. Tokens");
    await r.ask("ExitPlanMode", {});
    await r.ask("ExitPlanMode", { plan: "# From the file" });
    assert.deepEqual(plans, [["Add a theme", "# Add a theme\n1. Tokens"], ["From the file", "# From the file"]]);
    t.end();
    await t.over;
  });
});

test("No session is offered Claude Code's own worktree, and a sidekick none of its tools that nothing there can answer", async () => {
  const open = async (extra: Partial<OpenOptions>) => {
    let o: Record<string, unknown> = {};
    await rig(extra, async (r) => {
      const t = await r.turn();
      o = r.made[0].options;
      t.end();
      await t.over;
    });
    return { deny: (o.settings as { permissions: { deny: string[] } }).permissions.deny, off: (o.disallowedTools as string[] | undefined) ?? [] };
  };
  assert.deepEqual((await open({ access: "full" })).deny, ["EnterWorktree", "ExitWorktree"]);
  assert.deepEqual((await open({ access: "full", resume: "s" })).deny, ["EnterWorktree"], "a conversation from before may stand in one, and has its way out");
  const helper = (await open({ access: "full", sidekick: true })).off;
  for (const tool of ["Agent", "Workflow", "SendMessage", "EnterPlanMode", "ScheduleWakeup", "CronCreate"]) assert.ok(helper.includes(tool), tool);
  assert.deepEqual((await open({ access: "full" })).off, []);
  for (const name of ["EnterPlanMode", "CronList"]) assert.equal(readStep(name, {}), true, `${name} changes nothing, so Read only leaves it be`);
  for (const name of ["CronCreate", "CronDelete", "ScheduleWakeup", "EnterWorktree"]) assert.equal(readStep(name, {}), false, name);
});

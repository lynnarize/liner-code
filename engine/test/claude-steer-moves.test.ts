/*
  A steer to Claude Code never stops the build or the tests that are running: a command or subagent in the foreground is moved
  to the background once Claude Code can move it, and Claude reads the steer while it goes on. Stop still stops everything.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { claude, sdk, waits } from "../src/providers/claude.ts";
import { opts, recorder, result, standIn, tick, until } from "./claude-sdk-stand-in.ts";

const bash = (id: string, input: Record<string, unknown> = { command: "npm test" }) => ({ type: "assistant", parent_tool_use_id: null, uuid: `a-${id}`, session_id: "s", message: { id: `m-${id}`, model: "claude-opus-5-5", content: [{ type: "tool_use", id, name: "Bash", input }] } });

async function quick<T>(run: () => Promise<T>) {
  const was = { ...waits };
  Object.assign(waits, { steer: 60, steerEvery: 15, steerFor: 120 });
  try {
    return await run();
  } finally {
    Object.assign(waits, was);
  }
}

test("A steer while a command runs goes as next and moves the command to the background once it has run a while, so the tests keep running", () =>
  quick(async () => {
    const { made, restore } = standIn();
    try {
      const s = claude.open(opts());
      const { sink } = recorder();
      const turn = s.turn("run the tests", sink, new AbortController().signal);
      await until(() => made[0]?.sent.length === 1, "your message went");
      const q = made[0];
      q.emit(bash("tests"));
      await tick(5);
      assert.equal(s.steer!("and then lint"), true);
      await until(() => q.sent.length === 2, "the steer went");
      assert.equal(q.sent[1].priority, "next", "now would stop the tests");
      await tick(20);
      assert.deepEqual(q.moves, [], "not before Claude Code can have registered it");
      await until(() => q.moves.length === 1, "the command moved");
      assert.deepEqual(q.moves, ["tests"]);
      await tick(60);
      assert.deepEqual(q.moves, ["tests"], "moved once");
      assert.equal(q.interrupts, 0, "nothing was stopped");
      q.emit(result({ user_message_uuids: [q.sent[0].uuid, q.sent[1].uuid] }));
      await turn;
      s.close();
    } finally {
      restore();
    }
  }));

test("A command Claude Code hasn't registered yet is asked for again until it has, and given up after a while", () =>
  quick(async () => {
    const { made, restore } = standIn(async (_id, tries) => tries >= 3);
    try {
      const s = claude.open(opts());
      const { sink } = recorder();
      const turn = s.turn("build it", sink, new AbortController().signal);
      await until(() => made[0]?.sent.length === 1, "your message went");
      const q = made[0];
      q.emit(bash("build", { command: "npm run build" }));
      q.emit(bash("slow", { command: "sleep 600" }));
      await tick(5);
      s.steer!("use the release flag");
      await until(() => q.moves.filter((x) => x === "build").length === 3, "asked until it moved");
      await tick(60);
      assert.equal(q.moves.filter((x) => x === "build").length, 3, "no more once it moved");
      q.emit(result({ user_message_uuids: [q.sent[0].uuid, q.sent[1].uuid] }));
      await turn;
      s.close();
    } finally {
      restore();
    }
  }));

test("A steer stops moving commands once its time is up, while Claude Code never registers one", () =>
  quick(async () => {
    const { made, restore } = standIn(async () => false);
    try {
      const s = claude.open(opts());
      const { sink } = recorder();
      const turn = s.turn("build it", sink, new AbortController().signal);
      await until(() => made[0]?.sent.length === 1, "your message went");
      const q = made[0];
      q.emit(bash("build", { command: "npm run build" }));
      await tick(5);
      s.steer!("use the release flag");
      await tick(60 + 120 + 80);
      const asked = q.moves.length;
      assert.ok(asked >= 2 && asked <= 12, `asked a few times, not for good (${asked})`);
      await tick(60);
      assert.equal(q.moves.length, asked);
      q.emit(result({ user_message_uuids: [q.sent[0].uuid, q.sent[1].uuid] }));
      await turn;
      s.close();
    } finally {
      restore();
    }
  }));

test("A command the steer waited on that returns before it could be moved is left alone", () =>
  quick(async () => {
    const { made, restore } = standIn();
    try {
      const s = claude.open(opts());
      const { sink } = recorder();
      const turn = s.turn("run the tests", sink, new AbortController().signal);
      await until(() => made[0]?.sent.length === 1, "your message went");
      const q = made[0];
      q.emit(bash("tests"));
      await tick(5);
      s.steer!("and then lint");
      await until(() => q.sent.length === 2, "the steer went");
      q.emit({ type: "user", parent_tool_use_id: null, session_id: "s", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tests", content: "12 passed" }] } });
      await tick(120);
      assert.deepEqual(q.moves, []);
      q.emit(result({ user_message_uuids: [q.sent[0].uuid, q.sent[1].uuid] }));
      await turn;
      s.close();
    } finally {
      restore();
    }
  }));

test("Stop after a steer stops the command and never moves it to the background", () =>
  quick(async () => {
    const { made, restore } = standIn();
    try {
      const s = claude.open(opts());
      const { sink } = recorder();
      const stop = new AbortController();
      const turn = s.turn("run the tests", sink, stop.signal);
      await until(() => made[0]?.sent.length === 1, "your message went");
      const q = made[0];
      q.emit(bash("tests"));
      await tick(5);
      s.steer!("and then lint");
      stop.abort();
      await tick(5);
      assert.ok(q.interrupts >= 1, "Stop interrupts");
      q.emit(result({ user_message_uuids: [q.sent[0].uuid], terminal_reason: "aborted_tools" }));
      await turn;
      await tick(120);
      assert.deepEqual(q.moves, [], "Stop stops it; it never goes on in the background");
      s.close();
    } finally {
      restore();
    }
  }));

test("A steer still waiting for a subagent to move isn't sent once Stop is pressed", () =>
  quick(async () => {
    let moved!: (ok: boolean) => void;
    const { made, restore } = standIn(() => new Promise<boolean>((r) => (moved = r)));
    try {
      const s = claude.open(opts());
      const { sink } = recorder();
      const stop = new AbortController();
      const turn = s.turn("delete the old files", sink, stop.signal);
      await until(() => made[0]?.sent.length === 1, "your message went");
      const q = made[0];
      const call = (id: string, name: string, input: Record<string, unknown>) => ({ type: "assistant", parent_tool_use_id: null, uuid: `a-${id}`, session_id: "s", message: { id: `m-${id}`, model: "claude-opus-5-5", content: [{ type: "tool_use", id, name, input }] } });
      // A subagent beside a call that can't be moved, so the steer waits for the subagent.
      q.emit(call("agent", "Agent", { description: "Look round", prompt: "Look round", subagent_type: "general-purpose" }));
      q.emit(call("page", "WebFetch", { url: "https://example.com", prompt: "read it" }));
      q.emit({ type: "system", subtype: "task_started", task_id: "k1", tool_use_id: "agent", description: "Look round", task_type: "local_agent", uuid: "t1", session_id: "s" });
      await tick(5);
      const steered = Promise.resolve(s.steer!("and the backups"));
      await until(() => q.moves.length === 1, "the subagent is asked to move");
      stop.abort();
      await tick(5);
      moved(true);
      assert.equal(await steered, false, "the message stays with you");
      assert.equal(q.sent.length, 1, "and Claude Code never hears it");
      q.emit(result({ user_message_uuids: [q.sent[0].uuid], terminal_reason: "aborted_tools" }));
      await turn;
      s.close();
    } finally {
      restore();
    }
  }));

/** The stand-in with some of a Claude Code's own answers in place of its. */
function standInWith(answers: Record<string, unknown>) {
  const stand = standIn();
  const query = sdk.query;
  sdk.query = ((x: Parameters<typeof query>[0]) => Object.assign(query(x), answers)) as typeof sdk.query;
  return stand;
}
const words = (m: { message: { content: unknown } }) => (typeof m.message.content === "string" ? m.message.content : (m.message.content as { text?: string }[]).map((c) => c.text ?? "").join("\n"));

test("A steer Claude Code hasn't read as you press Stop is taken back, so it starts nothing by itself, and goes in front of your next message, once", () =>
  quick(async () => {
    const asked: unknown[] = [];
    // As 2.1.357 answers: what it took back, by id.
    const { made, restore } = standInWith({ interrupt: async (o?: { cancelQueued?: boolean }) => (asked.push(o), { still_queued: [], ...(o?.cancelQueued ? { cancelled: made[0].sent.slice(2).map((m) => m.uuid) } : {}) }) });
    try {
      const s = claude.open(opts());
      const { sink } = recorder();
      const stop = new AbortController();
      const turn = s.turn("run the tests", sink, stop.signal, [], { own: "run the tests" });
      await until(() => made[0]?.sent.length === 1, "your message went");
      const q = made[0];
      q.emit({ type: "system", subtype: "init", session_id: "s", uuid: "i" });
      q.emit(bash("tests"));
      await tick(5);
      // The first is read before Stop, the second isn't.
      assert.equal(s.steer!("in the api folder"), true);
      assert.equal(s.steer!("and then lint"), true);
      await until(() => q.sent.length === 3, "the steers went");
      stop.abort();
      await until(() => asked.length === 1, "Stop asks");
      q.emit(result({ user_message_uuids: [q.sent[0].uuid, q.sent[1].uuid], terminal_reason: "aborted_tools" }));
      await turn;
      assert.deepEqual(asked, [{ cancelQueued: true }]);
      assert.equal(await s.settled!(), false, "closed for idleness now, it would forget them");
      const say = async (text: string) => {
        const n = q.sent.length;
        const going = s.turn(text, sink, new AbortController().signal, [], { own: text });
        await until(() => q.sent.length === n + 1, `${text} went`);
        q.emit(result({ user_message_uuids: [q.sent[n].uuid] }));
        await going;
        return words(q.sent[n]);
      };
      assert.equal(await say("/context"), "/context", "nothing goes in front of a command");
      assert.match(await say("only the unit tests"), /<earlier>\nand then lint\n<\/earlier>\n\nonly the unit tests$/);
      assert.equal(await say("thanks"), "thanks");
      assert.equal(await s.settled!(), true);
      // A Stop with no steer waiting asks for nothing more than before.
      const again = new AbortController();
      const last = s.turn("one more", sink, again.signal, [], { own: "one more" });
      await until(() => q.sent.length === 7, "it went");
      again.abort();
      q.emit(result({ user_message_uuids: [q.sent[6].uuid], terminal_reason: "aborted_streaming" }));
      await last;
      assert.deepEqual(asked, [{ cancelQueued: true }, undefined]);
      s.close();
    } finally {
      restore();
    }
  }));

test("A message stopped while Claude Code was still starting goes in front of your next one, once", async () => {
  let up!: () => void;
  const started = new Promise<object>((r) => (up = () => r({})));
  const { made, restore } = standInWith({ initializationResult: () => started });
  try {
    const s = claude.open(opts({ resume: "s-1" }));
    const { sink } = recorder();
    const stop = new AbortController();
    const first = s.turn("Rename the module", sink, stop.signal, [], { own: "Rename the module" });
    await until(() => made.length === 1, "it starts");
    stop.abort();
    await first;
    assert.equal(made[0].sent.length, 0, "it was given nothing");
    up();
    const second = s.turn("and its tests", sink, new AbortController().signal, [], { own: "and its tests" });
    await until(() => made.at(-1)!.sent.length === 1, "your message went");
    const q = made.at(-1)!;
    assert.match(words(q.sent[0]), /<earlier>\nRename the module\n<\/earlier>\n\nand its tests$/);
    q.emit(result({ user_message_uuids: [q.sent[0].uuid] }));
    await second;
    s.close();
  } finally {
    restore();
  }
});

test("A command already running in the background is never moved for a steer", () =>
  quick(async () => {
    const { made, restore } = standIn();
    try {
      const s = claude.open(opts());
      const { sink } = recorder();
      const turn = s.turn("start the server", sink, new AbortController().signal);
      await until(() => made[0]?.sent.length === 1, "your message went");
      const q = made[0];
      q.emit(bash("dev", { command: "npm run dev", run_in_background: true }));
      await tick(5);
      s.steer!("on port 3000");
      await until(() => q.sent.length === 2, "the steer went");
      await tick(120);
      assert.deepEqual(q.moves, []);
      q.emit(result({ user_message_uuids: [q.sent[0].uuid, q.sent[1].uuid] }));
      await turn;
      s.close();
    } finally {
      restore();
    }
  }));

test("A steer while a call that can't be moved runs (a web fetch, an MCP tool, a sidekick) goes in now rather than waiting behind it", () =>
  quick(async () => {
    const { made, restore } = standIn();
    try {
      const s = claude.open(opts());
      const { sink } = recorder();
      const turn = s.turn("look it up", sink, new AbortController().signal);
      await until(() => made[0]?.sent.length === 1, "your message went");
      const q = made[0];
      q.emit(bash("tests"));
      q.emit({ type: "assistant", parent_tool_use_id: null, uuid: "a-f", session_id: "s", message: { id: "m-f", model: "claude-opus-5-5", content: [{ type: "tool_use", id: "pair", name: "mcp__liner__sidekick", input: { task: "review" } }] } });
      await tick(5);
      assert.equal(await s.steer!("never mind"), true);
      await until(() => q.sent.length === 2, "the steer went");
      assert.equal(q.sent[1].priority, "now");
      await tick(120);
      assert.deepEqual(q.moves, [], "the step is cut short, as before");
      q.emit(result({ user_message_uuids: [q.sent[0].uuid, q.sent[1].uuid] }));
      await turn;
      s.close();
    } finally {
      restore();
    }
  }));

test("A command Claude starts after the steer (the tests it was asked to run) is never moved", () =>
  quick(async () => {
    const { made, restore } = standIn();
    try {
      const s = claude.open(opts());
      const { sink } = recorder();
      const turn = s.turn("fix the bug", sink, new AbortController().signal);
      await until(() => made[0]?.sent.length === 1, "your message went");
      const q = made[0];
      q.emit(bash("first", { command: "git log" }));
      await tick(5);
      s.steer!("and run the tests after");
      q.emit({ type: "user", parent_tool_use_id: null, session_id: "s", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "first", content: "ok" }] } });
      // Claude Code folds the steer in at the step's end and stamps no mid-turn frame with it: the next call is the tests it asked for.
      q.emit(bash("tests", { command: "npm test" }));
      await tick(160);
      assert.deepEqual(q.moves, []);
      q.emit(result({ user_message_uuids: [q.sent[0].uuid, q.sent[1].uuid] }));
      await turn;
      s.close();
    } finally {
      restore();
    }
  }));

test("A move that lands just after Stop was pressed has its command stopped, so nothing outlives Stop", () =>
  quick(async () => {
    let land: (v: boolean) => void = () => {};
    const { made, restore } = standIn(() => new Promise<boolean>((r) => (land = r)));
    try {
      const s = claude.open(opts());
      const { sink } = recorder();
      const stop = new AbortController();
      const turn = s.turn("run the tests", sink, stop.signal);
      await until(() => made[0]?.sent.length === 1, "your message went");
      const q = made[0];
      q.emit(bash("tests"));
      await tick(5);
      s.steer!("and then lint");
      await until(() => q.moves.length === 1, "the move was asked for");
      stop.abort();
      // Claude Code registers the command as the move takes it, after Stop already looked for tasks to stop.
      q.emit({ type: "system", subtype: "task_started", task_id: "b-tests", tool_use_id: "tests", description: "npm test", task_type: "local_bash", is_backgrounded: false, uuid: "x", session_id: "s" });
      await tick(5);
      land(true);
      await until(() => q.stops.includes("b-tests"), "the moved command was stopped");
      q.emit(result({ user_message_uuids: [q.sent[0].uuid], terminal_reason: "aborted_tools" }));
      await turn;
      s.close();
    } finally {
      restore();
    }
  }));

test("A steer while Claude only writes goes in now and moves nothing", () =>
  quick(async () => {
    const { made, restore } = standIn();
    try {
      const s = claude.open(opts());
      const { sink } = recorder();
      const turn = s.turn("explain it", sink, new AbortController().signal);
      await until(() => made[0]?.sent.length === 1, "your message went");
      const q = made[0];
      s.steer!("shorter");
      await until(() => q.sent.length === 2, "the steer went");
      assert.equal(q.sent[1].priority, "now");
      await tick(80);
      assert.deepEqual(q.moves, []);
      q.emit(result({ user_message_uuids: [q.sent[0].uuid, q.sent[1].uuid] }));
      await turn;
      s.close();
    } finally {
      restore();
    }
  }));

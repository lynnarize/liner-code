/*
  Two access holes in the ACP driver that T3 Code fixed in its 0.1.11 to 0.1.14 nightlies (plans/t3-nightly-2026-11-28.md, items
  1 and 2): an edit that names a file outside the project only in its diff, its input or an earlier update, which Edits, Auto
  and Reviewer let through by its in-project locations (T3 Code #43046); and an agent that leaves its plan mode by itself
  during a Read only turn, which nothing put back (T3 Code #40818). Against small fake agents (acp-t3-fake.ts).
  Run with `node --test engine/test/acp-t3-access.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Access } from "../../contracts/src/index.ts";
import { changedPaths, setSwitchMs } from "../src/providers/acp.ts";
import { fakeAgent, live, opts, recorder, tick } from "./acp-t3-fake.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();

const outside = join(mkdtempSync(join(tmpdir(), "lc-t3-outside-")), "notes.md");

/** An agent whose prompt sends `updates` for its call "e1", then asks to run it, and logs the answer. */
function editor(updates: unknown[], toolCall: Record<string, unknown> = {}) {
  return fakeAgent({
    prompt: `
      for (const u of ${JSON.stringify(updates)}) up({ toolCallId: "e1", ...u });
      await ask("session/request_permission", { toolCall: { toolCallId: "e1", ...${JSON.stringify(toolCall)} }, options: [{ optionId: "yes", kind: "allow_once", name: "Allow" }, { optionId: "no", kind: "reject_once", name: "Reject" }] });`,
  });
}

async function run(updates: (cwd: string) => unknown[], access: Access, toolCall: (cwd: string) => Record<string, unknown> = () => ({})) {
  const o = opts({ access });
  const agent = editor(updates(o.cwd), toolCall(o.cwd));
  const s = agent.open(o);
  const r = recorder(false);
  try {
    await s.turn("edit it", r.sink, live());
  } finally {
    await s.close();
  }
  const answer = agent.read().find((m) => m.id === 1000 && !m.method)?.result as { outcome?: { optionId?: string } } | undefined;
  return { ...r, answer: answer?.outcome?.optionId };
}

test("At Edits, an edit whose places are in the project but whose diff writes a file outside it brings a card", async () => {
  const r = await run((cwd) => [{ sessionUpdate: "tool_call", title: "Edit", kind: "edit", status: "pending", locations: [{ path: join(cwd, "a.ts") }], content: [{ type: "diff", path: outside, oldText: "", newText: "x" }] }], "edits");
  assert.equal(r.cards.length, 1, "it went by itself on its places alone");
  assert.equal(r.cards[0].risk, "high", "a file outside the project is the person's each time, Auto's and the Reviewer's too");
  assert.equal(r.answer, "no");
});

test("An edit that named a file outside the project in an earlier update still brings a card once a later update names only one inside", async () => {
  const r = await run(
    (cwd) => [
      { sessionUpdate: "tool_call", title: "Edit", kind: "edit", status: "pending", locations: [{ path: outside }] },
      { sessionUpdate: "tool_call_update", locations: [{ path: join(cwd, "a.ts") }] },
    ],
    "edits",
  );
  assert.equal(r.cards.length, 1, "the later update's places replaced the earlier ones");
  assert.match(r.cards[0].fields.find((f) => f.label === "File")?.value ?? "", /notes\.md$/, "the card names the file outside");
});

test("An edit's input path outside the project brings a card at Edits and Reviewer decides, and at Auto unless it's in a temporary folder", async () => {
  // `outside` here is in the temporary folder, which Auto writes in by itself since the owner asked it to ask less
  // (auto-reach.test.ts holds Auto to a write in the home folder).
  const temp = await run((cwd) => [{ sessionUpdate: "tool_call", title: "Write notes", kind: "edit", status: "pending", locations: [{ path: join(cwd, "a.ts") }], rawInput: { file_path: outside, content: "x" } }], "auto");
  assert.equal(temp.cards.length, 0, "auto: a temporary folder is as good as the project");
  for (const access of ["edits", "review"] as const) {
    const r = await run((cwd) => [{ sessionUpdate: "tool_call", title: "Write notes", kind: "edit", status: "pending", locations: [{ path: join(cwd, "a.ts") }], rawInput: { file_path: outside, content: "x" } }], access);
    assert.equal(r.cards.length, 1, `${access}: it went by itself`);
    assert.equal(r.cards[0].risk, "high", `${access}: not left to Auto or the Reviewer`);
  }
});

test("An edit with a diff that names no file asks, whatever its places say", async () => {
  const r = await run((cwd) => [{ sessionUpdate: "tool_call", title: "Edit", kind: "edit", status: "pending", locations: [{ path: join(cwd, "a.ts") }], content: [{ type: "diff", oldText: "", newText: "x" }] }], "edits");
  assert.equal(r.cards.length, 1);
  assert.equal(r.cards[0].description, "The agent didn't say which files this changes.");
});

test("An edit whose every file is in the project, by its places, its diff and its input, still goes by itself at Edits", async () => {
  const r = await run((cwd) => [{ sessionUpdate: "tool_call", title: "Edit", kind: "edit", status: "pending", locations: [{ path: join(cwd, "a.ts") }], content: [{ type: "diff", path: join(cwd, "b.ts"), oldText: "", newText: "x" }], rawInput: { filePath: "c.ts" } }], "edits");
  assert.deepEqual(r.cards, []);
  assert.equal(r.answer, "yes");
});

test("The ask's own diff counts, for an agent that names the call's files only in its ask", async () => {
  const r = await run(
    (cwd) => [{ sessionUpdate: "tool_call", title: "Edit", kind: "edit", status: "pending", locations: [{ path: join(cwd, "a.ts") }] }],
    "edits",
    () => ({ kind: "edit", content: [{ type: "diff", path: outside, oldText: "", newText: "x" }] }),
  );
  assert.equal(r.cards.length, 1);
});

test("changedPaths reads places, diffs, a diff's changes and the input's path keys, and says when a part names none it can check", () => {
  assert.deepEqual(changedPaths({ locations: [{ path: "/p/a" }], content: [{ type: "content", content: { type: "text", text: "hi" } }, { type: "diff", path: "/p/b" }], rawInput: { path: "c", filePath: "d", file_path: "e" } }), ["/p/a", "/p/b", "c", "d", "e"]);
  assert.deepEqual(changedPaths({ content: [{ type: "diff", changes: [{ operation: "move", oldPath: "/p/x", path: "/q/y" }, { operation: "modify", path: "/p/z" }] }] }), ["/p/x", "/q/y", "/p/z"]);
  assert.equal(changedPaths({ locations: [{}] }), null, "a place with no path");
  assert.equal(changedPaths({ content: [{ type: "diff", oldText: "", newText: "" }] }), null, "a diff with no path");
  assert.equal(changedPaths({ content: [{ type: "image" }] }), null, "content of a kind it doesn't know");
  assert.equal(changedPaths({ content: [{ type: "diff", changes: [{ operation: "rewrite", path: "/p/a" }] }] }), null, "a change it doesn't know");
  for (const path of ["~/.zshrc", "file:///etc/hosts", "C:x", "a\\b", " ", "a\0b"]) assert.equal(changedPaths({ rawInput: { path } }), null, `${JSON.stringify(path)} isn't one it can check`);
  assert.equal(changedPaths({ locations: Array.from({ length: 257 }, (_, i) => ({ path: `/p/${i}` })) }), null, "too many to check one by one");
  assert.deepEqual(changedPaths({}), []);
});

/* Read only holds when the agent leaves its plan mode by itself. */

test("An agent that leaves its plan mode by itself during a Read only turn is put back in it before the turn ends, once, and the person is told", async () => {
  // Leaves it twice in the first turn: put back at once the first time, and the second time only as the next turn starts.
  const agent = fakeAgent({ modes: ["default", "plan"], start: "default", prompt: `if (turn === 1) { up({ sessionUpdate: "current_mode_update", currentModeId: "default" }); await wait(300); up({ sessionUpdate: "current_mode_update", currentModeId: "default" }); await wait(300); note("turn 1 ends"); }` });
  const s = agent.open({ access: "read" });
  const one = recorder();
  const two = recorder();
  try {
    await s.turn("plan it", one.sink, live());
    await s.turn("and now?", two.sink, live());
  } finally {
    await s.close();
  }
  const sent = agent.read().filter((m) => m.method === "session/set_mode" || m.method === "session/prompt" || "note" in m);
  const said = sent.map((m) => (m.method === "session/set_mode" ? `mode ${m.params?.modeId}` : m.method ? "prompt" : (m as { note?: string }).note));
  // Into plan as it starts (Read only), the first prompt, plan again inside it, none for the second drift, then plan before the second prompt.
  assert.deepEqual(said, ["mode plan", "prompt", "mode plan", "turn 1 ends", "mode plan", "prompt"]);
  assert.ok(one.notices.some((n) => /left its “plan” mode by itself, so Liner Code put it back at once, as Read only needs/.test(n)), JSON.stringify(one.notices));
  assert.ok(one.notices.some((n) => /left its “plan” mode by itself again in this turn, so Liner Code puts it back as your next message starts/.test(n)), JSON.stringify(one.notices));
  assert.ok(two.notices.some((n) => /left its “plan” mode by itself, so Liner Code put it back, as Read only needs/.test(n)), JSON.stringify(two.notices));
});

test("An agent that leaves its plan mode by itself with no turn open is put back in it as the next turn starts", async () => {
  const agent = fakeAgent({ modes: ["default", "plan"], start: "default", after: `if (turn === 1) { await wait(100); up({ sessionUpdate: "current_mode_update", currentModeId: "default" }); }` });
  const s = agent.open({ access: "read" });
  const one = recorder();
  const two = recorder();
  try {
    await s.turn("plan it", one.sink, live());
    await tick(400);
    await s.turn("and now?", two.sink, live());
  } finally {
    await s.close();
  }
  const sent = agent.read().filter((m) => m.method === "session/set_mode" || m.method === "session/prompt");
  assert.deepEqual(sent.map((m) => (m.method === "session/set_mode" ? `mode ${m.params?.modeId}` : "prompt")), ["mode plan", "prompt", "mode plan", "prompt"]);
  assert.ok(two.notices.some((n) => /left its “plan” mode by itself, so Liner Code put it back, as Read only needs/.test(n)), JSON.stringify(two.notices));
});

test("An agent that only says it is in the mode it was put in isn't switched again", async () => {
  const agent = fakeAgent({ modes: ["default", "plan"], start: "default", prompt: `up({ sessionUpdate: "current_mode_update", currentModeId: "plan" })` });
  const s = agent.open({ access: "read" });
  const r = recorder();
  try {
    await s.turn("one", r.sink, live());
    await s.turn("two", r.sink, live());
  } finally {
    await s.close();
  }
  assert.equal(agent.read().filter((m) => m.method === "session/set_mode").length, 1, "switched to plan again with nothing to put back");
  assert.ok(!r.notices.some((n) => /by itself/.test(n)));
});

test("An agent whose modes Liner Code knows is put back in the level's own mode when it leaves it by itself, as its mode option says", async () => {
  // Its modes as a config option (ACP's newer way), set and read back that way.
  const option = (now: string) => ({ id: "mode", category: "mode", type: "select", currentValue: now, options: [{ value: "default" }, { value: "plan" }] });
  const agent = fakeAgent({ opened: { configOptions: [option("default")] }, prompt: `if (turn === 1) up({ sessionUpdate: "config_option_update", configOptions: [${JSON.stringify(option("plan"))}] })` });
  const s = agent.open({ access: "edits" }, { modes: { read: "plan", ask: "default", edits: "default", auto: "default", review: "default", full: "default" } });
  const one = recorder();
  const two = recorder();
  try {
    await s.turn("one", one.sink, live());
    await s.turn("two", two.sink, live());
  } finally {
    await s.close();
  }
  const sent = agent.read().filter((m) => m.method === "session/set_config_option" || m.method === "session/prompt");
  // Put back inside the turn it left it in, through its mode option.
  assert.deepEqual(sent.map((m) => (m.method === "session/prompt" ? "prompt" : `${m.params?.configId} ${m.params?.value}`)), ["prompt", "mode default", "prompt"]);
  assert.ok(one.notices.some((n) => /left its “default” mode by itself, so Liner Code put it back at once, as Edits needs/.test(n)), JSON.stringify(one.notices));
  assert.ok(!two.notices.some((n) => /by itself/.test(n)), "said again in the next turn");
});

/* After review: a switch back that never lands, and a change of level. */

const AGY_LEVELS = { modes: { read: "plan", ask: "default", edits: "default", auto: "default", review: "default", full: "default" } } as const;

test("A switch back to plan mode the agent never answers doesn't hold the next message: that turn goes on and says so", async () => {
  setSwitchMs(300);
  try {
    // Answers the start's switch to plan, never the one back.
    const agent = fakeAgent({ modes: ["default", "plan"], start: "default", onRequest: `if (m.method === "session/set_mode" && calls[m.method] > 1) continue;`, prompt: `if (turn === 1) { up({ sessionUpdate: "current_mode_update", currentModeId: "default" }); await wait(100); }` });
    const s = agent.open({ access: "read" });
    const two = recorder();
    try {
      await s.turn("plan it", recorder().sink, live());
      const at = Date.now();
      const done = await Promise.race([s.turn("and now?", two.sink, live()).then(() => "done"), tick(5000).then(() => "held")]);
      assert.equal(done, "done", "the next message waited on the switch until Stop");
      assert.ok(Date.now() - at < 3000);
    } finally {
      await s.close();
    }
    assert.ok(two.notices.some((n) => /didn't answer a switch of its mode in time, so this turn goes on without it: what it wants to change still comes to you/.test(n)), JSON.stringify(two.notices));
  } finally {
    setSwitchMs(10_000);
  }
});

test("A mode the agent left by itself at Read only isn't put back, or said to be, once the level has changed", async () => {
  const agent = fakeAgent({ modes: ["default", "plan"], start: "default", after: `if (turn === 1) { await wait(100); up({ sessionUpdate: "current_mode_update", currentModeId: "default" }); }` });
  const s = agent.open({ access: "read" }, AGY_LEVELS);
  const two = recorder();
  try {
    await s.turn("plan it", recorder().sink, live());
    await tick(400);
    assert.equal(await s.setAccess!("edits"), true);
    await s.turn("now build it", two.sink, live());
  } finally {
    await s.close();
  }
  const modes = agent.read().filter((m) => m.method === "session/set_mode").map((m) => m.params?.modeId);
  assert.deepEqual(modes, ["plan"], "switched again, where it already is in the new level's mode");
  assert.ok(!two.notices.some((n) => /by itself/.test(n)), JSON.stringify(two.notices));
});

test("A switch back to plan mode that lands after the level moved on is followed by the new level's mode", async () => {
  // The switch back (its second set_mode) is answered late.
  const agent = fakeAgent({ modes: ["default", "plan"], start: "default", onRequest: `if (m.method === "session/set_mode" && calls[m.method] === 2) { const id = m.id; setTimeout(() => send({ id, result: {} }), 400); continue; }`, prompt: `if (turn === 1) { up({ sessionUpdate: "current_mode_update", currentModeId: "default" }); await wait(800); }` });
  const s = agent.open({ access: "read" }, AGY_LEVELS);
  const one = recorder();
  try {
    const running = s.turn("plan it", one.sink, live());
    for (let i = 0; i < 200 && agent.read().filter((m) => m.method === "session/set_mode").length < 2; i++) await tick();
    await s.setAccess!("edits");
    await running;
    await tick(100);
  } finally {
    await s.close();
  }
  const modes = agent.read().filter((m) => m.method === "session/set_mode").map((m) => m.params?.modeId);
  assert.deepEqual(modes, ["plan", "plan", "default"], "left in plan at Edits");
  assert.ok(!one.notices.some((n) => /put it back at once/.test(n)), "said it was put back for a level that's gone");
});

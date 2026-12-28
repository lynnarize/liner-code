/*
  Hermes over ACP, as its adapter's own code reads (acp_adapter, 1.0.6): an ask for a command or an edit comes under an id of its own
  and is closed there with a status and nothing else; a cancel is no answer to it, so its step waits on; its turns can begin by
  themselves and ask before Liner Code shows them; another window may move its edit mode; and a failed call of a server's tool starts
  with the tool's whole name. Hermes itself isn't run: small fake agents (acp-fake-agent.ts) do as it does.
  Run with `node --test engine/test/acp-hermes.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { dirname, join } from "node:path";
import { hermes, LIVE_LOG } from "../src/providers/acp.ts";
import type { OpenOptions, WakeTurn } from "../src/providers/types.ts";
import { fakeAgent, live, opts, recorder, tick, type FakeAgent } from "./acp-fake-agent.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();

/** The fake under the name `hermes`, opened as Liner Code opens the real one, with nothing of this Mac's Hermes within reach. */
function open(f: FakeAgent, { env, ...o }: Partial<OpenOptions> = {}) {
  const agent = fakeAgent(f);
  const bin = mkdtempSync(join(tmpdir(), "lc-hermes-bin-"));
  chmodSync(agent.file, 0o755);
  symlinkSync(agent.file, join(bin, "hermes"));
  const home = mkdtempSync(join(tmpdir(), "lc-hermes-home-"));
  return { agent, s: hermes.open(opts({ env: { PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, HERMES_HOME: join(home, ".hermes"), ...(env?.HERMES_HOME ? { HERMES_HOME: env.HERMES_HOME } : {}) }, ...o })) };
}
const OPTIONS = [{ optionId: "allow_once", kind: "allow_once" }, { optionId: "allow_session", kind: "allow_always" }, { optionId: "deny", kind: "reject_once" }];
const ask = (toolCall: object) => `ask("session/request_permission", ${JSON.stringify({ toolCall, options: OPTIONS })})`;
const RISKY = { toolCallId: "perm-check-1", kind: "execute", status: "pending", title: "recursive delete: rm -r old", rawInput: { command: "rm -r old", description: "recursive delete" } };
const closed = (id: string, status = "completed") => `up(${JSON.stringify({ sessionUpdate: "tool_call_update", toolCallId: id, status })});`;
const answers = (agent: ReturnType<typeof fakeAgent>) => agent.read().filter((m) => (m.id ?? 0) >= 1000 && !m.method).map((m) => (m.result as { outcome?: { optionId?: string; outcome?: string } })?.outcome).map((x) => x?.optionId ?? x?.outcome);

test("Hermes closing the card of an ask, an answered one or one it gave up on, draws no row of its own beside the step's", async () => {
  const step = `up({ sessionUpdate: "tool_call", toolCallId: "t1", kind: "execute", status: "pending", title: "terminal: rm -r old", content: [{ type: "content", content: { type: "text", text: "$ rm -r old" } }] });`;
  const { s } = open({ prompt: `${step} await ${ask(RISKY)}; ${closed("perm-check-1")} await ${ask({ toolCallId: "edit-approval-2", kind: "edit", title: "Approve edit: a.txt", locations: [{ path: "a.txt" }] })}; ${closed("edit-approval-2", "failed")} ${closed("t1")}` }, { access: "ask" });
  const r = recorder(true);
  await s.turn("go", r.sink, live());
  await s.close();
  assert.deepEqual([...new Set(r.tools.map((t) => t.key))], ["t1"]);
  assert.equal(r.cards.length, 2);
  assert.deepEqual(r.notices, [], "a command it asked about under another id is one it asked about");
});

test("A command Hermes runs without asking is said below Full access, by the command on its row", async () => {
  const run = (command: string) => `up({ sessionUpdate: "tool_call", toolCallId: "t-${command}", kind: "execute", status: "pending", title: "terminal: ${command}", content: [{ type: "content", content: { type: "text", text: "$ ${command}" } }] }); up({ sessionUpdate: "tool_call_update", toolCallId: "t-${command}", kind: "execute", status: "completed", content: [{ type: "content", content: { type: "text", text: "ok" } }] });`;
  const said = async (prompt: string) => {
    const { s } = open({ prompt }, { access: "ask" });
    const r = recorder();
    await s.turn("go", r.sink, live());
    await s.close();
    return r.notices;
  };
  assert.match((await said(run("ls src") + run("touch made"))).join("|"), /^hermes ran “touch made” without asking Liner Code, so Manual can't hold it/);
  assert.deepEqual(await said(run("ls src")), []);
  // Its other tools of the same kind are no command: a click in its browser, an agent it sends.
  assert.deepEqual(await said(`up({ sessionUpdate: "tool_call", toolCallId: "b1", kind: "execute", status: "pending", title: "browser_click: @e1" }); ${closed("b1")}`), []);
});

test("Hermes stays in the mode that asks before edits: one moved from another window is put back, and one opened in another goes into it", async () => {
  const modes = ["default", "accept_edits", "dont_ask"];
  const sent = (agent: ReturnType<typeof fakeAgent>) => agent.read().filter((m) => m.method === "session/set_mode").map((m) => m.params!.modeId);
  const moved = open({ modes, prompt: `up({ sessionUpdate: "current_mode_update", currentModeId: "dont_ask" }); await wait(80);` }, { access: "ask" });
  const r = recorder();
  await moved.s.turn("go", r.sink, live());
  await moved.s.close();
  assert.deepEqual(sent(moved.agent), ["default"]);
  assert.match(r.notices.join(), /hermes left its “default” mode by itself, so Liner Code put it back at once, as Manual needs/);
  const began = open({ modes, start: "dont_ask" }, { access: "ask" });
  await began.s.turn("go", recorder().sink, live());
  await began.s.close();
  assert.deepEqual(sent(began.agent), ["default"]);
});

test("What Hermes asks for at Read only goes to the runtime as before its mode was set, which refuses it in a session and brings a card in a side chat", async () => {
  const { s } = open({ modes: ["default", "accept_edits"], prompt: `await ${ask(RISKY)};` }, { access: "read", side: true });
  const r = recorder();
  await s.turn("go", r.sink, live());
  await s.close();
  assert.deepEqual([r.cards.length, r.notices], [1, ["hermes has no read-only mode and decides by itself which steps to ask about, so Read only stops only what it asks for."]]);
});

test("What Hermes asks for in a turn it began by itself waits until that turn shows, and is no card nobody sees", async () => {
  const { agent, s } = open(
    { after: `await wait(30); up({ sessionUpdate: "tool_call", toolCallId: "t1", kind: "execute", status: "pending", title: "terminal: rm -r old" }); await ${ask(RISKY)}; note("answered");` },
    { access: "ask", wake: (w) => void woken.push(w) },
  );
  const woken: WakeTurn[] = [];
  await s.turn("go", recorder().sink, live());
  for (let i = 0; i < 200 && !woken.length; i++) await tick();
  await tick(150);
  assert.deepEqual(answers(agent), [], "nothing is said for a person who hasn't seen it");
  const r = recorder(true);
  const stop = new AbortController();
  const shown = woken[0].run(r.sink, stop.signal);
  for (let i = 0; i < 200 && !answers(agent).length; i++) await tick();
  assert.deepEqual([r.cards.length, answers(agent)], [1, ["allow_once"]]);
  stop.abort();
  await shown;
  await s.close();
});

test("An ask of a turn Hermes began by itself that the person let go before it showed is a no", async () => {
  const woken: WakeTurn[] = [];
  const { agent, s } = open(
    { after: `await wait(30); up({ sessionUpdate: "tool_call", toolCallId: "t1", kind: "execute", status: "pending", title: "terminal: rm -r old" }); await ${ask(RISKY)};` },
    { access: "ask", wake: (w) => void woken.push(w) },
  );
  await s.turn("go", recorder().sink, live());
  for (let i = 0; i < 200 && !woken.length; i++) await tick();
  await tick(50);
  woken[0].cancel();
  for (let i = 0; i < 200 && !answers(agent).length; i++) await tick();
  await s.close();
  assert.deepEqual(answers(agent), ["deny"]);
});

test("A failed call of one of Liner Code's tools reads as what went wrong, without Hermes's name for the server", async () => {
  const name = "mcp__editor_liner_e15b7c30__browser_click";
  const row = async (text: string, title = name) => {
    const { s } = open({ prompt: `up({ sessionUpdate: "tool_call", toolCallId: "l1", kind: "other", status: "pending", title: ${JSON.stringify(title)}, rawInput: { ref: "e1" } }); up(${JSON.stringify({ sessionUpdate: "tool_call_update", toolCallId: "l1", status: "failed", content: [{ type: "content", content: { type: "text", text } }] })});` }, { access: "ask", mcp: { command: "liner", args: [], env: {} } });
    const r = recorder();
    await s.turn("go", r.sink, live());
    await s.close();
    return r.tools.at(-1)!;
  };
  const clicked = await row(`${name} failed: Nothing on the page is e1.`);
  assert.deepEqual([clicked.tool, clicked.output], ["liner.browser_click", "Nothing on the page is e1."]);
  assert.equal((await row(`✅ ${name} completed\n- **url:** index.html`)).output, "- **url:** index.html");
  assert.equal((await row("Nothing on the page is e1.")).output, "Nothing on the page is e1.");
  // Another server's tool is its own to name.
  const other = "mcp__editor_notes_e15b7c30__save";
  assert.equal((await row(`${other} failed: full`, other)).output, `${other} failed: full`);
});

test("The live log of an agent of Hermes's that was swapped for a link after it was looked at isn't followed to the file the link names", async () => {
  const was = { ...LIVE_LOG };
  Object.assign(LIVE_LOG, { everyMs: 30 });
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-hermes-live-")));
  const dir = join(home, "cache", "delegation", "live", "one"), log = join(dir, "task-0.log"), other = join(home, "other.log");
  mkdirSync(dir, { recursive: true });
  writeFileSync(log, "10:02:14 think | its own\n");
  writeFileSync(other, "10:02:14 think | its own\n10:02:15 think | another file's\n");
  const text = (t: string) => [{ type: "content", content: { type: "text", text: t } }];
  const { s } = open(
    { prompt: `up(${JSON.stringify({ sessionUpdate: "tool_call", toolCallId: "d1", kind: "execute", status: "in_progress", title: "delegate_task: 1 task", content: text("Delegating 1 task\n\n1. Look") })}); up(${JSON.stringify({ sessionUpdate: "tool_call_update", toolCallId: "d1", status: "completed", content: text(JSON.stringify({ status: "dispatched", live_transcripts: [log] })) })});` },
    { env: { HERMES_HOME: home } },
  );
  const r = recorder();
  try {
    await s.turn("go", r.sink, live());
    const steps = () => r.tools.filter((t) => t.key === "d1#0").at(-1)?.agent?.steps?.map((x) => x.title) ?? [];
    for (let i = 0; i < 200 && !steps().length; i++) await tick();
    assert.deepEqual(steps(), ["its own"]);
    renameSync(log, join(dir, "was.log"));
    symlinkSync(other, log);
    await tick(200);
    assert.deepEqual(steps(), ["its own"]);
  } finally {
    await s.close();
    Object.assign(LIVE_LOG, was);
  }
});

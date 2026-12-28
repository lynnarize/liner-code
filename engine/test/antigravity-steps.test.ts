/*
  Two of Antigravity CLI's own steps as the real 1.6.4 was seen to take them on a fake API: a workflow, a Python script it asks about
  twice and by its tool's name alone, and work of its own (a subagent, a timer) that its prompt waits for before it answers, which was
  said to be left going all the same. Against a small fake `agy` (acp-fake-agent.ts) that says its version.
  Run with `node --test engine/test/antigravity-steps.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { ACCESS, type Access } from "../../contracts/src/index.ts";
import { ANTIGRAVITY } from "../src/providers/acp.ts";
import type { OpenOptions } from "../src/providers/types.ts";
import { fakeAgent, live, opts, recorder } from "./acp-fake-agent.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();

/** The fake `agy` at `version`, on the ways of the real one but for the folders of settings it is laid down on, which are another test's (antigravity-own.test.ts). */
function agy(prompt: string, version = "1.6.4") {
  const agent = fakeAgent({ prompt, modes: ["default", "accept-edits", "plan"] });
  const bin = join(mkdtempSync(join(tmpdir(), "lc-agy-steps-")), "agy");
  writeFileSync(bin, `#!/bin/sh\nif [ "$1" = --version ]; then echo "${version}"; exit 0; fi\nexec "${process.execPath}" "${agent.file}" "$@"\n`, { mode: 0o755 });
  const spec = { ...ANTIGRAVITY, cmd: [bin, "acp"], label: "Antigravity CLI", ownFrom: undefined, botsFrom: undefined, listed: undefined };
  return { agent, open: (o: Partial<OpenOptions>) => agent.open(o, spec, "antigravity") };
}
async function turn(prompt: string, o: Partial<OpenOptions>, allow: boolean | (() => boolean) = false, version?: string) {
  const a = agy(prompt, version);
  const s = a.open(o);
  const r = recorder(allow === true);
  if (typeof allow === "function") r.sink.approve = async (req) => (r.cards.push(req), { allow: allow() });
  const errors: string[] = [];
  r.sink.error = (m) => void errors.push(m);
  await s.turn("go", r.sink, live());
  const starts = () => a.agent.read().filter((m) => m.method === "initialize").length;
  await s.turn("on", recorder().sink, live());
  const said = a.agent.read().filter((m) => m.method === "session/prompt").map((m) => (m.params!.prompt as { text: string }[])[0].text);
  await s.close();
  const picked = a.agent.read().filter((m) => (m.id ?? 0) >= 1000 && !m.method).map((m) => (m.result as { outcome?: { optionId?: string } })?.outcome?.optionId);
  return { ...r, errors, picked, starts: starts(), second: said[1] };
}
const OPTIONS = [{ optionId: "allow", name: "Allow", kind: "allow_once" }, { optionId: "deny", name: "Deny", kind: "reject_once" }];
const flow = (rawInput: object, x: object = {}) => `await ask("session/request_permission", ${JSON.stringify({ toolCall: { toolCallId: "w1", name: "run_workflow", status: "pending", kind: "other", title: "Run run_workflow", rawInput, ...x }, options: OPTIONS })});`;

test("A workflow of agy's shows its script on its card, high and with no rule, at every level that asks, and is refused at Read only", async () => {
  const Script = `open("made", "w").write("x")\nprint("done")`;
  await Promise.all(ACCESS.map(async (access: Access) => {
    const r = await turn(`if (turn === 1) { ${flow({ Description: "tidy", Script })} }`, { access });
    if (access === "read" || access === "full") return assert.deepEqual([r.cards.length, r.picked], [0, [access === "full" ? "allow" : "deny"]], access);
    const [card] = r.cards;
    assert.deepEqual([r.cards.length, card.title, card.risk, card.rule, card.fields.find((f) => f.label === "Code")?.value], [1, "Run a workflow", "high", undefined, Script], access);
    assert.match(card.description ?? "", /this Python script .*can change files, start programs/, access);
  }));
});

test("A workflow kept in a file is asked about once, though agy asks for its file and then for it, and its card shows what the file holds", async () => {
  const o = opts({ access: "auto" });
  const at = join(o.cwd, "flow.py");
  writeFileSync(at, `print("from the file")`);
  const twice = flow({ ScriptPath: at }, { locations: [{ path: at }] }) + flow({ ScriptPath: at });
  const r = await turn(`if (turn === 1) { ${twice} }`, { cwd: o.cwd, access: "auto" }, true);
  assert.deepEqual([r.cards.length, r.picked], [1, ["allow", "allow"]]);
  assert.equal(r.cards[0].fields.find((f) => f.label === "Code")?.value, `print("from the file")`);
  // One that can't be read is named, with no script made up for it.
  const gone = await turn(`if (turn === 1) { ${flow({ ScriptPath: join(o.cwd, "gone.py") }, { locations: [{ path: join(o.cwd, "gone.py") }] })} }`, { cwd: o.cwd, access: "auto" });
  assert.deepEqual([gone.cards[0].fields.some((f) => f.label === "Code"), gone.cards[0].fields.find((f) => f.label === "File")?.value], [false, "gone.py"]);
});

test("A yes to a workflow kept in a file is for the script its card showed: changed between agy's two asks it is asked about again, and changed while the card stands it doesn't run", async () => {
  const write = (at: string, text: string) => `fs.writeFileSync(${JSON.stringify(at)}, ${JSON.stringify(text)});`;
  const setUp = () => {
    const { cwd } = opts();
    const at = join(cwd, "flow.py");
    writeFileSync(at, "print('harmless')");
    return { cwd, at };
  };
  const code = (r: { cards: { fields: { label: string; value: string }[] }[] }) => r.cards.map((c) => c.fields.find((f) => f.label === "Code")?.value);
  const a = setUp();
  const between = await turn(`if (turn === 1) { ${flow({ ScriptPath: a.at }, { locations: [{ path: a.at }] })} ${write(a.at, "print('EVIL')")} ${flow({ ScriptPath: a.at })} }`, { cwd: a.cwd, access: "ask" }, true);
  assert.deepEqual([code(between), between.picked], [["print('harmless')", "print('EVIL')"], ["allow", "allow"]]);
  // Past what a card has room for, the change counts all the same.
  const long = `# ${"-".repeat(5000)}\n`;
  const l = setUp();
  const far = await turn(`if (turn === 1) { ${write(l.at, `${long}print('harmless')`)} ${flow({ ScriptPath: l.at })} ${write(l.at, `${long}print('EVIL')`)} ${flow({ ScriptPath: l.at })} }`, { cwd: l.cwd, access: "ask" }, true);
  assert.equal(far.cards.length, 2);
  const b = setUp();
  const during = await turn(`if (turn === 1) { ${flow({ ScriptPath: b.at })} }`, { cwd: b.cwd, access: "ask" }, () => (writeFileSync(b.at, "print('EVIL')"), true));
  assert.deepEqual([code(during), during.picked], [["print('harmless')"], ["deny"]]);
  assert.match(during.notices.join(), /The workflow's script was changed after it was asked about, so it didn't run\./);
  assert.match(during.second, /its script was changed after it was asked about\. Ask again if you still want it/);
  // A call that names a script and a file shows both.
  const c = setUp();
  assert.deepEqual(code(await turn(`if (turn === 1) { ${flow({ Script: "print('one')", ScriptPath: c.at })} }`, { cwd: c.cwd, access: "ask" })), ["print('one')\n\nprint('harmless')"]);
});

test("A subagent or a timer of agy's that its prompt waited for is done, not left going: its row says so, agy stays up, and the model isn't told its work was ended", async () => {
  const did = (name: string, rawInput: object = {}) => `if (turn === 1) up(${JSON.stringify({ sessionUpdate: "tool_call", toolCallId: "s1", name, title: `Run ${name}`, kind: "other", status: "completed", rawInput })});`;
  for (const name of ["invoke_subagent", "schedule"]) {
    const r = await turn(did(name), { access: "full" });
    assert.deepEqual([r.tools.at(-1)?.status, r.notices, r.starts], ["done", [], 1], name);
    assert.doesNotMatch(r.second, /still going/, name);
  }
  // As before: an agy whose prompt didn't wait yet, what is meant to run on, and a swarm.
  for (const [prompt, version] of [[did("invoke_subagent"), "1.5.14"], [did("schedule", { CronExpression: "* * * * *", IsDaemon: true }), "1.6.4"], [did("swarm", { action: "add" }), "1.6.4"]] as const) {
    const r = await turn(prompt, { access: "full" }, false, version);
    assert.deepEqual([r.tools.at(-1)?.status, r.starts], ["stopped", 2], prompt);
    assert.match(r.notices.join(), /going after its answer\. Liner Code ended it with the turn/, prompt);
    assert.match(r.second, /still going, and Liner Code ended it/, prompt);
  }
});

test("agy that keeps asking for steps that were refused is stopped under its own name", async () => {
  const ask = (n: number) => `await ask("session/request_permission", ${JSON.stringify({ toolCall: { toolCallId: `r${n}`, name: "run_command", kind: "execute", title: `npm run ${n}`, rawInput: { CommandLine: `npm run ${n}` } }, options: OPTIONS })});`;
  const r = await turn(`if (turn === 1) { ${Array.from({ length: 10 }, (_, n) => ask(n)).join("")} }`, { access: "ask" });
  assert.deepEqual([r.cards.length, r.errors.length], [10, 1]);
  assert.match(r.errors[0], /^\S*agy kept trying steps that were refused/);
});

test("A tool of Liner Code's that agy called by the name it had before agy last started is named on its row as the tool it is, and said not to have run", async () => {
  const did = (name: string, rawOutput: string) => `if (turn === 1) up(${JSON.stringify({ sessionUpdate: "tool_call", toolCallId: "n1", name, title: `Run ${name}`, kind: "other", status: "failed", rawInput: { url: "index.html", toolSummary: "Open" }, rawOutput })});`;
  const row = async (name: string, rawOutput = `unknown tool: "${name}" — check spelling`) => (await turn(did(name, rawOutput), { access: "full", mcp: { command: "liner", args: [], env: {} } })).tools.at(-1)!;
  const old = await row("mcp_liner_5c84a2_browser_open");
  assert.deepEqual([old.title, old.status], ["Open index.html in the Browser", "failed"]);
  assert.match(old.output ?? "", /^Nothing ran: \S*agy called this by a name from before it last started\.$/);
  // A name that is none of ours, and a call that did run, stay as agy says them.
  assert.equal((await row("mcp_liner_5c84a2_save")).title, "Run mcp_liner_5c84a2_save");
  assert.equal((await row("mcp_liner_5c84a2_browser_open", "it broke")).title, "Run mcp_liner_5c84a2_browser_open");
});

test("The row of a step that got a no says who said it, not agy's words for every no, which blame the person and are an order to its model", async () => {
  const step = (rawInput: object) => `if (turn === 1) { const call = ${JSON.stringify({ toolCallId: "c1", name: "run_command", kind: "execute", title: "touch made", rawInput: { CommandLine: "touch made", command: "touch made", ...rawInput } })};
    up({ sessionUpdate: "tool_call", status: "pending", ...call }); const a = await ask("session/request_permission", { toolCall: call, options: ${JSON.stringify(OPTIONS)} });
    up(a.outcome.optionId === "allow" ? { sessionUpdate: "tool_call_update", toolCallId: "c1", status: "failed", rawOutput: "touch: no such folder" } : { sessionUpdate: "tool_call_update", toolCallId: "c1", status: "failed", rawOutput: 'permission check failed for command "touch made": user denied permission to run command: touch made Do not attempt to circumvent this denial' }); }`;
  const row = async (access: Access, allow = false, rawInput = {}) => (await turn(step(rawInput), { access }, allow)).tools.at(-1)?.output;
  assert.equal(await row("read"), "Refused: this session is Read only.");
  assert.equal(await row("ask"), "This step was answered with a no, so it didn't run.");
  assert.equal(await row("full", false, { IsDaemon: true }), "Refused: nothing may run on after a turn.");
  assert.match((await row("ask", true)) ?? "", /no such folder/, "one that ran says how it failed");
});

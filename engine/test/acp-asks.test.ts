/*
  What an ACP agent's ask comes to when it isn't the usual one: only a yes that lasts, no way to say yes, options that say nothing of
  what they do, the same step asked about twice, an ask after Stop, one the agent gives up on, the words that go with a no, and its
  own file calls held to the level as the same step asked for is. Against small fake agents (acp-fake-agent.ts).
  Run with `node --test engine/test/acp-asks.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { basename, dirname, join } from "node:path";
import { ACCESS, emptyUsage, type Access } from "../../contracts/src/index.ts";
import { acpProvider, type AcpSpec } from "../src/providers/acp.ts";
import type { ApprovalRequest, OpenOptions } from "../src/providers/types.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { fakeAgent, live, recorder, tick } from "./acp-fake-agent.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();

const YES = { optionId: "yes", kind: "allow_once" }, NO = { optionId: "no", kind: "reject_once" }, ALWAYS = { optionId: "always", kind: "allow_always" };
const folder = (name: string) => realpathSync(mkdtempSync(join(tmpdir(), `lc-ask-${name}-`)));
const command = (line: string, x: object = {}) => ({ toolCallId: "c1", kind: "execute", title: line, rawInput: { command: line }, ...x });
const file = (kind: "read" | "edit", path: string, x: object = {}) => ({ toolCallId: "f1", kind, title: `${kind} ${path}`, locations: [{ path }], ...x });
/** The line of a fake agent that asks for a step, and waits for the answer. */
const asks = (toolCall: object, options: unknown = [YES, NO]) => `await ask("session/request_permission", ${JSON.stringify({ toolCall, options })});`;
const calls = (method: "fs/read_text_file" | "fs/write_text_file", path: string) => `await ask(${JSON.stringify(method)}, ${JSON.stringify({ path, content: "x" })});`;

type Reply = { id: number; result?: { outcome?: { outcome: string; optionId?: string }; content?: string }; error?: { code: number; message: string } };
type Approve = (r: ApprovalRequest, signal: AbortSignal) => Promise<{ allow: boolean; reason?: string }>;
/** One turn of an agent whose prompt does `prompt`: its cards, what was said, and what it was answered, in order. */
async function turn(prompt: string, o: Partial<OpenOptions> = {}, allow: boolean | Approve = false, spec: Partial<AcpSpec> = {}) {
  const agent = fakeAgent({ prompt });
  const s = agent.open(o, spec);
  const r = recorder(allow === true);
  if (typeof allow === "function") r.sink.approve = (req, signal) => (r.cards.push(req), allow(req, signal));
  try {
    await s.turn("go", r.sink, live());
  } finally {
    await s.close();
  }
  const replies = agent.read().filter((m) => (m.id ?? 0) >= 1000 && !m.method) as unknown as Reply[];
  return { ...r, replies, picked: replies.map((m) => m.result?.outcome?.optionId ?? m.result?.outcome?.outcome) };
}

test("An agent that offers only a yes that lasts is never given one unasked below Full access: the card says what a yes means, and has no rule", async () => {
  const read = file("read", "a.txt");
  await Promise.all(ACCESS.filter((a) => a !== "full").map(async (access) => {
    const r = await turn(asks(read, [ALWAYS, NO]), { access });
    assert.deepEqual([r.picked, r.cards.length], [["no"], 1], access);
    assert.match(r.cards[0].description ?? "", /only takes a yes that lasts/, access);
    assert.deepEqual([r.cards[0].risk, r.cards[0].rule], ["high", undefined], "nothing but the person says it");
  }));
  assert.deepEqual((await turn(asks(read, [ALWAYS, NO]), { access: "ask" }, true)).picked, ["always"], "the person's own yes goes");
  // One that offers both is given the one for this time, as before.
  assert.deepEqual((await turn(asks(read, [ALWAYS, YES, NO]), { access: "ask" })).picked, ["yes"]);
});

test("A yes that lasts, given at Full access where every step goes, is said once the level goes down, as the agent may not ask again", async () => {
  const agent = fakeAgent({ prompt: `if (turn === 1) { ${asks(command("npm test"), [ALWAYS, NO])} }` });
  const s = agent.open({ access: "full" });
  const [one, two, three] = [recorder(), recorder(), recorder()];
  await s.turn("go", one.sink, live());
  await s.setAccess!("ask");
  await s.turn("on", two.sink, live());
  await s.turn("on", three.sink, live());
  await s.close();
  assert.deepEqual([one.cards.length, one.notices.length], [0, 0]);
  assert.match(two.notices.join(), /took a yes that lasts for “npm test” at Full access, so it may not ask about steps like it now/);
  assert.equal(three.notices.length, 0, "once");
});

test("An ask with no way to say yes brings no card that could do nothing: it is cancelled, and the timeline says why", async () => {
  for (const access of ["ask", "full"] as Access[])
    await Promise.all(([[NO], [], null, [{ optionId: "a", name: "Allow" }, { optionId: "b", name: "Reject" }], [{ optionId: "a", kind: "proceed" }], "odd", [null, 7, { kind: "allow_once" }]]).map(async (options) => {
      const r = await turn(asks(command("npm test"), options), { access }, true);
      assert.deepEqual([r.picked, r.cards.length], [["cancelled"], 0], `${access}: ${JSON.stringify(options)}`);
      assert.match(r.notices.join(), /asked for “npm test” with no way to say yes to it, so it couldn't go ahead/);
    }));
});

test("The same step asked about twice is one card, whether the second ask comes after the first or beside it, and its answer is given to both", async () => {
  const step = asks(command("npm publish"));
  const place = asks(command("npm publish", { locations: [{ path: "a.txt" }] }));
  assert.deepEqual(await turn(step + step, { access: "ask" }, true).then((r) => [r.picked, r.cards.length]), [["yes", "yes"], 1]);
  assert.deepEqual(await turn(step + step, { access: "ask" }).then((r) => [r.picked, r.cards.length]), [["no", "no"], 1]);
  const beside = `await Promise.all([1, 2].map(async () => { ${step} }));`;
  assert.deepEqual(await turn(beside, { access: "ask" }, () => tick(30).then(() => ({ allow: true }))).then((r) => [r.picked, r.cards.length]), [["yes", "yes"], 1]);
  assert.equal((await turn(place + step, { access: "ask" }, true)).cards.length, 1, "asked again with less said of it");
  // Anything else under the same id is another step: another command, another place, and the same one once the first has run.
  assert.equal((await turn(step + asks(command("npm publish --tag next")), { access: "ask" }, true)).cards.length, 2);
  assert.equal((await turn(step + place, { access: "ask" }, true)).cards.length, 2);
  assert.equal((await turn(`${step} up({ sessionUpdate: "tool_call_update", toolCallId: "c1", status: "completed" }); ${step}`, { access: "ask" }, true)).cards.length, 2);
  assert.equal((await turn(step + asks(command("npm publish", { toolCallId: "c2" })), { access: "ask" }, true)).cards.length, 2, "another call");
  // A step with no id can't be told from another.
  const nameless = asks({ kind: "execute", title: "npm publish", rawInput: { command: "npm publish" } });
  assert.equal((await turn(nameless + nameless, { access: "ask" }, true)).cards.length, 2);
});

test("What an agent asks for after Stop, before it hears of it or after its turn, is answered cancelled at every level, and nothing is written for it", async () => {
  for (const access of ["edits", "full"] as Access[]) {
    const cwd = folder("stop");
    const late = `${asks(command("ls"))} ${asks(file("edit", join(cwd, "a.txt")))} ${calls("fs/write_text_file", join(cwd, "a.txt"))}`;
    // It works on past the cancel for a while, then ends its turn, and goes on all the same.
    const agent = fakeAgent({ prompt: `note("up"); await wait(150); ${late}`, after: late });
    const s = agent.open({ access, cwd });
    const r = recorder(true);
    const stop = new AbortController();
    const going = s.turn("go", r.sink, stop.signal);
    while (!agent.read().some((m) => (m as { note?: string }).note === "up")) await tick();
    stop.abort();
    await going;
    const replies = () => agent.read().filter((m) => (m.id ?? 0) >= 1000 && !m.method) as unknown as Reply[];
    for (let i = 0; i < 100 && replies().length < 6; i++) await tick(20);
    await s.close();
    assert.deepEqual(replies().map((m) => m.result?.outcome?.outcome ?? m.error?.message), Array.from({ length: 2 }, () => ["cancelled", "cancelled", "This turn was stopped, so Liner Code writes nothing for it."]).flat(), access);
    assert.deepEqual([existsSync(join(cwd, "a.txt")), r.cards.length], [false, 0], access);
  }
});

test("An ask is answered again as before in the turn after a stopped one", async () => {
  const agent = fakeAgent({ prompt: `note("up"); if (turn === 1) await wait(100); else { ${asks(command("ls"))} }` });
  const s = agent.open({ access: "ask" });
  const stop = new AbortController();
  const going = s.turn("go", recorder().sink, stop.signal);
  while (!agent.read().some((m) => (m as { note?: string }).note === "up")) await tick();
  stop.abort();
  await going;
  await s.turn("again", recorder().sink, live());
  await s.close();
  assert.equal((agent.read().find((m) => m.id === 1000 && !m.method) as unknown as Reply).result?.outcome?.optionId, "yes");
});

test("An agent that asks with no turn open gets a no, not a cancel that would leave its step waiting", async () => {
  // It asks once the turn is over here too, not only for the agent.
  const over = join(folder("over"), "over");
  const agent = fakeAgent({ after: `while (!fs.existsSync(${JSON.stringify(over)})) await wait(10); ${asks(command("npm publish"))}` });
  const s = agent.open({ access: "ask" });
  await s.turn("go", recorder().sink, live());
  writeFileSync(over, "");
  const reply = () => agent.read().find((m) => m.id === 1000 && !m.method) as unknown as Reply | undefined;
  for (let i = 0; i < 100 && !reply(); i++) await tick(20);
  await s.close();
  assert.equal(reply()?.result?.outcome?.optionId, "no");
});

test("A card goes when the agent gives up on its ask: it takes the request back, or its step ends without the answer", async () => {
  /** Answers nothing, and says once it was let go. */
  const waits = (gone: () => void): Approve => (_r, signal) => new Promise((_, no) => signal.addEventListener("abort", () => (gone(), no(new Error("stopped"))), { once: true }));
  for (const [how, line, answer] of [
    ["taken back", `send({ method: "$/cancel_request", params: { requestId: 1000 } });`, -32800],
    ["ended", `up({ sessionUpdate: "tool_call_update", toolCallId: "c1", status: "failed" });`, "cancelled"],
  ] as const) {
    let gone = 0;
    const r = await turn(`const a = ${asks(command("npm publish")).replace("await ", "")} await wait(50); ${line} await Promise.race([a, wait(1500)]);`, { access: "ask" }, waits(() => gone++));
    assert.deepEqual([r.cards.length, gone, r.replies.map((m) => m.error?.code ?? m.result?.outcome?.outcome)], [1, 1, [answer]], how);
  }
  // Another request's end takes nothing away.
  const r = await turn(`send({ method: "$/cancel_request", params: { requestId: 5 } }); send({ method: "$/cancel_request" }); ${asks(command("npm publish"))}`, { access: "ask" }, true);
  assert.deepEqual(r.picked, ["yes"]);
});

test("A form the agent takes back is let go too", async () => {
  const form = `ask("elicitation/create", { mode: "form", message: "Which?", requestedSchema: { type: "object", properties: { q: { type: "string", enum: ["a", "b"] } } } })`;
  const agent = fakeAgent({ prompt: `const a = ${form}; await wait(50); send({ method: "$/cancel_request", params: { requestId: 1000 } }); await Promise.race([a, wait(1500)]);` });
  const s = agent.open({ access: "ask" });
  const r = recorder();
  let gone = 0;
  r.sink.ask = (_q, signal) => new Promise((_, no) => signal.addEventListener("abort", () => (gone++, no(new Error("stopped"))), { once: true }));
  await s.turn("go", r.sink, live());
  await s.close();
  assert.deepEqual([gone, (agent.read().find((m) => m.id === 1000 && !m.method) as unknown as Reply).error?.code], [1, -32800]);
});

test("What the person wrote with their no reaches the agent with the next message, as ACP's answer has no room for it, and the timeline says so", async () => {
  const agent = fakeAgent({ prompt: `if (turn === 1) { ${asks(command("npm publish"))} }` });
  const s = agent.open({ access: "ask" });
  const r = recorder();
  r.sink.approve = async () => ({ allow: false, reason: "Use pnpm instead" });
  await s.turn("go", r.sink, live());
  await s.turn("on", recorder().sink, live());
  await s.close();
  const said = agent.read().filter((m) => m.method === "session/prompt").map((m) => (m.params!.prompt as { text: string }[])[0].text);
  assert.match(said[1], /Last turn “npm publish” was answered with a no, and these words: Use pnpm instead/);
  assert.match(r.notices.join(), /can't be told why with a no, so it hears this with your next message: “Use pnpm instead”/);
  // A no with nothing said leaves nothing to pass on.
  const plain = await turn(asks(command("npm publish")), { access: "ask" });
  assert.deepEqual(plain.notices, []);
});

/** The words of each message an agent got. */
const messages = (agent: ReturnType<typeof fakeAgent>) => agent.read().filter((m) => m.method === "session/prompt").map((m) => (m.params!.prompt as { text: string }[])[0].text);

test("runtime: a step refused with nobody asked says on its row what refused it, a permission rule at Auto and Read only at Read only, and the model hears the same with the next message", async () => {
  const run = async (access: Access) => {
    const step = `up({ sessionUpdate: "tool_call", status: "pending", ...${JSON.stringify(command("npm publish"))} }); ${asks(command("npm publish"))} up({ sessionUpdate: "tool_call_update", toolCallId: "c1", status: "failed", rawOutput: "user denied permission" });`;
    const agent = fakeAgent({ prompt: `if (turn === 1) { ${step} } up({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Done." } });` });
    const store = new Store(folder("home"));
    store.putProject({ id: "p", name: "p", path: folder("project"), git: false, createdAt: 1 });
    store.putThread({ id: "t", access, projectId: "p", title: "T", agent: "@hermes:default", status: "idle", turns: 0, usage: emptyUsage(), createdAt: 1, updatedAt: 1 });
    store.setSettings({ permissionRules: [{ kind: "command", pattern: "npm publish*", action: "deny" }] } as never);
    const runtime = new Runtime(store, { ...process.env });
    runtime.providerInfo = [{ id: "hermes", label: "Hermes", available: true, adapter: true, login: "", models: [{ id: "default", label: "d", description: "" }], supports: { approvals: true, resume: true, effort: false, plan: true } }];
    const saved = providers.hermes;
    providers.hermes = acpProvider("hermes", { label: "Hermes", cmd: [agent.file], login: "" });
    try {
      await runtime.send("t", "go");
      await runtime.send("t", "on");
    } finally {
      providers.hermes = saved;
      await runtime.shutdown();
    }
    const all = store.timeline("t");
    return { row: all.flatMap((x) => (x.kind === "tool" ? [x.output] : [])), cards: all.filter((x) => x.kind === "approval").length, notices: all.flatMap((x) => (x.kind === "notice" ? [x.text] : [])), next: messages(agent)[1] };
  };
  const auto = await run("auto");
  assert.deepEqual([auto.row, auto.cards], [["Denied by permission rule (command: npm publish*)."], 0]);
  assert.deepEqual(auto.notices, ["Denied “npm publish” by permission rule (command: npm publish*)."], "said once, and not as words of the person's");
  assert.match(auto.next, /Last turn Liner Code refused a step: Denied by permission rule \(command: npm publish\*\)\./);
  const read = await run("read");
  assert.deepEqual(read.row, ["This session is Read only, so Liner Code refused this command without asking anyone."]);
  assert.match(read.next, /Last turn Liner Code refused a step: This session is Read only/);
});

test("A no that comes because the turn is over is told to the agent, and not to its model as a refusal of the turn before", async () => {
  // The prompt answers with its ask still open, and the runtime then answers that as it does once a turn is over.
  const agent = fakeAgent({ prompt: `if (turn === 1) { ask("session/request_permission", ${JSON.stringify({ toolCall: command("npm publish"), options: [YES, NO] })}); await wait(50); }` });
  const s = agent.open({ access: "ask" });
  const r = recorder();
  let end = (_: { allow: boolean; reason?: string; level?: boolean }) => {};
  r.sink.approve = () => new Promise((done) => (end = done));
  await s.turn("go", r.sink, live());
  end({ allow: false, level: true, reason: "The turn has ended." });
  await tick(50);
  await s.turn("on", recorder().sink, live());
  await s.close();
  assert.equal((agent.read().find((m) => m.id === 1000 && !m.method) as unknown as Reply).result?.outcome?.optionId, "no");
  assert.deepEqual([messages(agent)[1], r.notices], ["on", []]);
});

test("An agent's own file call for a .env file asks below Full access, as the same read asked for does, and once", async () => {
  const cwd = folder("env");
  writeFileSync(join(cwd, ".env"), "KEY=1");
  writeFileSync(join(cwd, ".env.example"), "KEY=");
  symlinkSync(join(cwd, ".env"), join(cwd, "config"));
  for (const name of [".env", "config"])
    await Promise.all(ACCESS.filter((a) => a !== "full").map(async (access) => {
      const r = await turn(calls("fs/read_text_file", join(cwd, name)), { access, cwd });
      assert.deepEqual([r.replies[0].result, r.cards.length], [undefined, 1], `${access}: ${name}`);
      assert.equal(r.cards[0].fields.find((f) => f.label === "File")?.value, ".env");
    }));
  const read = calls("fs/read_text_file", join(cwd, ".env"));
  assert.deepEqual(await turn(read + read, { access: "ask", cwd }, true).then((r) => [r.replies.map((m) => m.result?.content), r.cards.length]), [["KEY=1", "KEY=1"], 1]);
  // One that asked for the read by the ordinary way isn't asked about again.
  assert.deepEqual(await turn(asks(file("read", join(cwd, ".env"))) + read, { access: "ask", cwd }, true).then((r) => [r.replies[1].result?.content, r.cards.length]), ["KEY=1", 1]);
  assert.deepEqual(await turn(read, { access: "full", cwd }).then((r) => [r.replies[0].result?.content, r.cards.length]), ["KEY=1", 0]);
  assert.deepEqual(await turn(calls("fs/read_text_file", join(cwd, ".env.example")), { access: "read", cwd }).then((r) => [r.replies[0].result?.content, r.cards.length]), ["KEY=", 0]);
  // An agent whose Read only Liner Code holds is told no there, with no card.
  const held = await turn(read, { access: "read", cwd }, true, { modes: { read: "plan" } });
  assert.deepEqual([held.cards.length, held.replies[0].result], [0, undefined]);
  assert.match(held.replies[0].error?.message ?? "", /Read only/);
});

test("A yes to read a file is no yes to write it", async () => {
  const cwd = folder("grant");
  writeFileSync(join(cwd, ".env"), "KEY=1");
  const at = join(cwd, ".env");
  const r = await turn(asks(file("read", at)) + calls("fs/write_text_file", at), { access: "ask", cwd }, async (req) => ({ allow: req.tool === "read" }));
  assert.deepEqual([r.cards.map((c) => c.tool), readFileSync(at, "utf8")], [["read", "edit"], "KEY=1"]);
  // A yes to an edit of it is, and once.
  const edit = await turn(asks(file("edit", at)) + calls("fs/write_text_file", at), { access: "ask", cwd }, true);
  assert.deepEqual([edit.cards.length, readFileSync(at, "utf8")], [1, "x"]);
});

test("A file outside the project the person let the agent edit or read reaches its own file calls, for that and no more", async () => {
  const cwd = folder("in"), away = folder("out");
  const at = join(away, "notes.txt"), other = join(away, "other.txt");
  writeFileSync(at, "far");
  writeFileSync(other, "kept");
  const outside = /outside the project/;
  const edit = await turn(asks(file("edit", at)) + calls("fs/write_text_file", at) + calls("fs/write_text_file", other), { access: "edits", cwd }, true);
  assert.deepEqual([edit.replies[1].error, readFileSync(at, "utf8"), edit.cards.length], [undefined, "x", 1]);
  assert.match(edit.replies[2].error?.message ?? "", outside, "the one it named alone");
  const read = await turn(asks(file("read", at)) + calls("fs/read_text_file", at) + calls("fs/write_text_file", at), { access: "ask", cwd }, true);
  assert.equal(read.replies[1].result?.content, "x");
  assert.match(read.replies[2].error?.message ?? "", outside, "a yes to read it lets nothing write it");
  const refused = await turn(asks(file("edit", at)) + calls("fs/write_text_file", at), { access: "ask", cwd });
  assert.match(refused.replies[1].error?.message ?? "", outside, "nor does a no");
  assert.equal(readFileSync(other, "utf8"), "kept");
  // The place it really was as they said yes: a link put there since leads to another file.
  const swapped = await turn(`${asks(file("edit", at))} fs.renameSync(${JSON.stringify(at)}, ${JSON.stringify(join(away, "was.txt"))}); fs.symlinkSync(${JSON.stringify(other)}, ${JSON.stringify(at)}); ${calls("fs/write_text_file", at)}`, { access: "ask", cwd }, true);
  assert.match(swapped.replies[1].error?.message ?? "", outside);
  assert.equal(readFileSync(other, "utf8"), "kept");
  // It ends with the turn.
  renameSync(join(away, "was.txt"), join(away, "again.txt"));
  const again = join(away, "again.txt");
  const agent = fakeAgent({ prompt: `if (turn === 1) { ${asks(file("edit", again))} } else { ${calls("fs/write_text_file", again)} }` });
  const s = agent.open({ access: "ask", cwd });
  await s.turn("go", recorder(true).sink, live());
  await s.turn("on", recorder(true).sink, live());
  await s.close();
  assert.match((agent.read().find((m) => m.id === 1001 && !m.method) as unknown as Reply).error?.message ?? "", outside);
});

/** A project with a folder `docs` in it, a folder outside, and what puts a link to the second in the place of the first. */
function swap() {
  const cwd = folder("swap"), away = folder("away"), docs = join(cwd, "docs");
  mkdirSync(docs);
  return { cwd, away, docs, now: () => (renameSync(docs, join(folder("was"), "docs")), symlinkSync(away, docs)) };
}

test("A file the person said yes to is written or read only where the card said it is: a folder that became a link while the card stood takes nothing out of the project", async () => {
  const w = swap();
  const wrote = await turn(calls("fs/write_text_file", join(w.docs, "n.txt")), { access: "ask", cwd: w.cwd }, async () => (w.now(), { allow: true }));
  assert.deepEqual([wrote.cards[0].title, readdirSync(w.away)], ["Write docs/n.txt", []]);
  assert.match(wrote.replies[0].error?.message ?? "", /leads somewhere else/);
  // One that is there already keeps what it holds.
  const kept = swap();
  writeFileSync(join(kept.docs, "n.txt"), "mine");
  writeFileSync(join(kept.away, "n.txt"), "theirs");
  await turn(calls("fs/write_text_file", join(kept.docs, "n.txt")), { access: "ask", cwd: kept.cwd }, async () => (kept.now(), { allow: true }));
  assert.equal(readFileSync(join(kept.away, "n.txt"), "utf8"), "theirs");
  // A link at the end of the path, too.
  const end = swap();
  await turn(calls("fs/write_text_file", join(end.docs, "n.txt")), { access: "ask", cwd: end.cwd }, async () => (symlinkSync(join(end.away, "n.txt"), join(end.docs, "n.txt")), { allow: true }));
  assert.deepEqual(readdirSync(end.away), []);
  const r = swap();
  writeFileSync(join(r.docs, ".env"), "KEY=mine");
  writeFileSync(join(r.away, ".env"), "KEY=theirs");
  const read = await turn(calls("fs/read_text_file", join(r.docs, ".env")), { access: "ask", cwd: r.cwd }, async () => (r.now(), { allow: true }));
  assert.deepEqual([read.cards.length, read.replies[0].result], [1, undefined]);
  // Nothing in the way, a new file in new folders and one written over are as before.
  const plain = swap();
  const at = join(plain.docs, "new", "deep", "n.txt");
  await turn(calls("fs/write_text_file", at) + calls("fs/write_text_file", at).replace('"x"', '"y"'), { access: "ask", cwd: plain.cwd }, true);
  assert.equal(readFileSync(at, "utf8"), "y");
});

test("A yes to a step doesn't hold for it once a place it names leads elsewhere: it is a no, said with why, and asked about anew as what it is then", async () => {
  for (const [kind, access, asked] of [["edit", "ask", "docs/n.txt"], ["read", "ask", "docs/.env"]] as const) {
    const w = swap();
    writeFileSync(join(w.docs, ".env"), "KEY=mine");
    const at = join(w.cwd, asked);
    const step = asks(file(kind, at));
    const r = await turn(step + calls(kind === "edit" ? "fs/write_text_file" : "fs/read_text_file", at) + step, { access, cwd: w.cwd }, async () => (existsSync(join(w.away, "seen")) || (w.now(), writeFileSync(join(w.away, "seen"), ""), writeFileSync(join(w.away, ".env"), "KEY=theirs")), { allow: true }));
    assert.deepEqual([r.picked[0], r.picked[2], r.cards.length], ["no", "yes", 2], kind);
    assert.match(r.notices.join(), /reaches somewhere else than when it was asked about, so it didn't go ahead/, kind);
    assert.match(r.replies[1].error?.message ?? "", /outside the project/, "the first yes let nothing through");
    assert.deepEqual([r.cards[0].description, r.cards[1].description], [undefined, "This is outside the project."], kind);
  }
  // The same between two asks for one step: the first's yes was for a place in the project.
  const w = swap();
  const step = asks(file("edit", join(w.docs, "n.txt")));
  const between = await turn(`${step} fs.renameSync(${JSON.stringify(w.docs)}, ${JSON.stringify(join(w.cwd, "was"))}); fs.symlinkSync(${JSON.stringify(w.away)}, ${JSON.stringify(w.docs)}); ${step}`, { access: "ask", cwd: w.cwd }, true);
  assert.deepEqual(between.cards.map((c) => c.description), [undefined, "This is outside the project."]);
  // And a command whose card named the place outside that it reads.
  const c = swap(), other = folder("other");
  c.now();
  for (const d of [c.away, other]) writeFileSync(join(d, "n.txt"), "x");
  const cat = await turn(asks(command("cat docs/n.txt")), { access: "ask", cwd: c.cwd }, async () => (renameSync(c.docs, join(c.cwd, "was")), symlinkSync(other, c.docs), { allow: true }));
  assert.deepEqual([cat.cards.length, cat.picked], [1, ["no"]]);
});

test("A folder that comes while the card stands, in other letters its disk takes for the same, is the same place: the yes holds, and only on such a disk", async () => {
  const here = folder("letters"), folds = existsSync(join(dirname(here), basename(here).toUpperCase()));
  const away = swap();
  // The agent's own write, and the same as a step it asks about.
  for (const [asked, made] of [["deep/n.txt", "Deep"], ["caf\u00e9/n.txt", "cafe\u0301"]]) {
    const cwd = folder("case"), at = join(cwd, asked);
    const own = await turn(calls("fs/write_text_file", at), { access: "ask", cwd }, async () => (mkdirSync(join(cwd, made)), { allow: true }));
    assert.deepEqual([own.replies[0].error, readFileSync(at, "utf8"), own.cards.length], [undefined, "x", 1], asked);
    const other = folder("case");
    const step = await turn(asks(file("edit", join(other, asked))) + calls("fs/write_text_file", join(other, asked)), { access: "ask", cwd: other }, async () => (mkdirSync(join(other, made)), { allow: true }));
    assert.deepEqual([step.picked[0], step.replies[1].error, step.cards.length, step.notices], ["yes", undefined, 1, []], asked);
  }
  // A link in those letters leads elsewhere all the same, where the disk takes it for the folder that was asked about.
  const cwd = folder("case");
  const linked = await turn(calls("fs/write_text_file", join(cwd, "deep", "n.txt")), { access: "ask", cwd }, async () => (symlinkSync(away.away, join(cwd, "Deep")), { allow: true }));
  assert.deepEqual([Boolean(linked.replies[0].error), readdirSync(away.away)], [folds, []]);
  // A yes to a file outside is for that file, by the letters its disk tells: one not there yet, and one that is.
  const out = folder("out"), wrote = async (yes: string, then: string) => (await turn(asks(file("edit", join(out, yes))) + calls("fs/write_text_file", join(out, then)), { access: "ask", cwd: folder("case") }, true)).replies[1].error === undefined;
  assert.deepEqual([await wrote("new.txt", "NEW.txt"), await wrote("new.txt", "new2.txt")], [folds, false]);
  writeFileSync(join(out, "there.txt"), "");
  assert.equal(await wrote("there.txt", "There.txt"), folds);
  // Where the disk tells letters' case, a link to the folder in other letters leads to another folder.
  if (folds) return;
  const both = folder("case");
  mkdirSync(join(both, "Deep"));
  writeFileSync(join(both, "Deep", "n.txt"), "kept");
  const to = await turn(asks(file("edit", join(both, "deep", "n.txt"))), { access: "ask", cwd: both }, async () => (symlinkSync("Deep", join(both, "deep")), { allow: true }));
  assert.deepEqual(to.picked, ["no"]);
});

test("Two reads of one .env by the agent's own file call at the same moment are one card, whose answer both get; one after a no is asked about again", async () => {
  const cwd = folder("twice"), at = join(cwd, ".env");
  writeFileSync(at, "KEY=1");
  writeFileSync(join(cwd, ".env.local"), "KEY=2");
  const read = calls("fs/read_text_file", at);
  const both = `await Promise.all([1, 2].map(async () => { ${read} }));`;
  const slow = (allow: boolean) => () => tick(40).then(() => ({ allow }));
  const yes = await turn(both, { access: "ask", cwd }, slow(true));
  assert.deepEqual([yes.cards.length, yes.replies.map((m) => m.result?.content)], [1, ["KEY=1", "KEY=1"]]);
  const no = await turn(both + read, { access: "ask", cwd }, slow(false));
  assert.deepEqual([no.cards.length, no.replies.map((m) => m.result)], [2, [undefined, undefined, undefined]]);
  // Another file at the same moment is a card of its own.
  const two = await turn(`await Promise.all([(async () => { ${read} })(), (async () => { ${calls("fs/read_text_file", join(cwd, ".env.local"))} })()]);`, { access: "ask", cwd }, slow(true));
  assert.deepEqual([two.cards.length, two.replies.map((m) => m.result?.content).sort()], [2, ["KEY=1", "KEY=2"]]);
});

test("A yes doesn't hold over a change of level: the same step asked about again is judged by the level as it is then", async () => {
  const flag = join(folder("level"), "changed");
  const agent = fakeAgent({ prompt: `${asks(command("npm publish"))} note("asked"); while (!fs.existsSync(${JSON.stringify(flag)})) await wait(10); ${asks(command("npm publish"))}` });
  const s = agent.open({ access: "ask" });
  const r = recorder();
  // As the runtime does: Read only refuses it.
  let access: Access = "ask";
  r.sink.approve = async (req) => (r.cards.push(req), { allow: access === "ask" });
  const going = s.turn("go", r.sink, live());
  while (!agent.read().some((m) => (m as { note?: string }).note === "asked")) await tick();
  await s.setAccess!((access = "read"));
  writeFileSync(flag, "");
  await going;
  await s.close();
  const picked = agent.read().filter((m) => (m.id ?? 0) >= 1000 && !m.method).map((m) => (m as unknown as Reply).result?.outcome?.optionId);
  assert.deepEqual([picked, r.cards.length], [["yes", "no"], 2]);
});

test("A step an agent took below Full access without asking is said, once for its commands and once for its edits, where the level would have asked", async () => {
  const cwd = folder("unasked");
  const did = (x: object) => `up(${JSON.stringify({ sessionUpdate: "tool_call", status: "in_progress", ...x })}); up(${JSON.stringify({ sessionUpdate: "tool_call_update", toolCallId: (x as { toolCallId: string }).toolCallId, status: "completed" })});`;
  const ran = did(command("npm install left-pad")), edited = did(file("edit", join(cwd, "a.txt"))), looked = did(command("ls -la", { toolCallId: "c2" })), away = did(file("edit", join(folder("far"), "b.txt"), { toolCallId: "f2" }));
  const said = async (access: Access, prompt: string) => (await turn(prompt, { access, cwd })).notices.filter((n) => /without asking/.test(n));
  assert.match((await said("ask", ran)).join(), /^Fake ran “npm install left-pad” without asking Liner Code, so Manual can't hold it: it decides by itself which steps to ask about\.$/);
  assert.match((await said("read", ran)).join(), /so Read only can't hold it/);
  assert.match((await said("ask", edited)).join(), /^Fake changed a\.txt without asking Liner Code, so Manual can't hold it/);
  assert.equal((await said("ask", ran + did(command("npm test", { toolCallId: "c3" })) + edited)).length, 2, "one for each kind");
  // Nothing where the level lets it: a command that only reads, an edit in the project at Edits, and all of it at Full.
  await Promise.all(ACCESS.map(async (access) => assert.deepEqual(await said(access, looked), [], access)));
  await Promise.all((["edits", "auto", "review"] as Access[]).map(async (access) => assert.deepEqual(await said(access, edited), [], access)));
  assert.equal((await said("edits", away)).length, 1, "an edit outside the project asks there");
  assert.deepEqual(await said("full", ran + edited + away), []);
  // Nor for one it asked about, under its own id or another, and none for a step that failed: it may never have run.
  assert.deepEqual((await turn(asks(command("npm install left-pad")) + ran, { access: "ask", cwd }, true)).notices, []);
  assert.deepEqual((await turn(asks(command("npm install left-pad", { toolCallId: "perm-1" })) + ran, { access: "ask", cwd }, true)).notices, []);
  assert.deepEqual((await turn(asks(file("edit", join(cwd, "a.txt"), { toolCallId: "perm-2" })) + edited, { access: "ask", cwd }, true)).notices, []);
  assert.deepEqual(await said("ask", ran.replace("completed", "failed")), []);
});

test("At Read only an agent with no read-only mode is said to be held only by what it asks, before it does anything; one with such a mode, or at another level, isn't", async () => {
  const said = async (access: Access, modes?: string[]) => {
    const s = fakeAgent({ modes }).open({ access });
    const r = recorder();
    await s.turn("go", r.sink, live());
    await s.close();
    return r.notices;
  };
  const words = ["Fake has no read-only mode and decides by itself which steps to ask about, so Read only stops only what it asks for."];
  assert.deepEqual([await said("read"), await said("read", ["build", "yolo"])], [words, words]);
  assert.deepEqual([await said("read", ["build", "plan"]), await said("ask")], [[], []]);
});

test("A step an agent names only in its ask has that name on its row", async () => {
  const r = await turn(`${asks(command("npm publish"))} up({ sessionUpdate: "tool_call_update", toolCallId: "c1", status: "completed" });`, { access: "ask" }, true);
  assert.deepEqual([r.tools.at(-1)?.title, r.tools.at(-1)?.status, r.tools.at(-1)?.toolKind], ["npm publish", "done", "exec"]);
});

test("An agent you added is called by the name it has in the app, not by the runner that starts it", async () => {
  const r = await turn(asks(command("npm test"), []), { access: "ask" });
  assert.match(r.notices.join(), /^Fake asked for “npm test”/);
});

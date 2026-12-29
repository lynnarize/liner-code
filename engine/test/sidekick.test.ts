/*
  Lead + sidekick: the lead of a pair hands a brief to its sidekick through Liner Code's own
  `sidekick` tool, and the engine runs it as a turn of the sidekick's own session, on the lead's
  tool row, one brief at a time, with the files it changed measured. Fake tools stand in for both
  models; the Demo's scripted pair runs end to end through a real HTTP surface. Run with
  `npm test -w engine`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Item, PairShare, ProviderId, ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { emptyUsage, HAND_OVERS, handsEdits, waysOf, speedShown } from "../../contracts/src/index.ts";
import { AgentTools } from "../src/agent-tools.ts";
import { createApi, speedInsight } from "../src/api.ts";
import { PAIR_ENV, toolsFor } from "../src/liner-tools.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { ensureSampleProject } from "../src/providers/demo.ts";
import type { OpenOptions, Provider, TurnSink } from "../src/providers/types.ts";
import { BRIEF_MARGIN_MS, BRIEF_MIN_MS, briefCap, isSidekickTool, leadRules, SIDEKICK_MS, sidekickResult, sidekickRules } from "../src/sidekick.ts";
import { linerName, toolsNote } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { startServer } from "../src/server.ts";

const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
async function until(ok: () => boolean, what: string, ms = 3000) {
  for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await tick();
  assert.ok(ok(), what);
}
const info = (id: ProviderInfo["id"], models: string[]): ProviderInfo => ({ id, label: id, available: true, adapter: true, login: "", models: models.map((m) => ({ id: m, label: m, description: "" })), supports: { approvals: true, resume: true, effort: true, plan: true } });
const LEAD = "@claude:claude-opus-5-5";
const SIDE = "codex:gpt-6-luna";

/** Waits for `ms`, or until stopped. */
const nap = (ms: number, signal: AbortSignal) =>
  new Promise<void>((ok, no) => {
    if (signal.aborted) return no(new Error("stopped"));
    const t = setTimeout(ok, ms);
    signal.addEventListener("abort", () => (clearTimeout(t), no(new Error("stopped"))), { once: true });
  });

type Script = (o: OpenOptions, text: string, sink: TurnSink, signal: AbortSignal) => Promise<void>;
/** A fake tool in `id`'s place: each session it opens runs `script`, and what it was opened with is kept. */
function fake(id: ProviderId, script: Script) {
  const opened: OpenOptions[] = [];
  const seen = { now: 0, most: 0, stopped: 0 };
  const p: Provider = {
    id,
    detect: async () => info(id, []),
    open: (o) => {
      opened.push(o);
      return {
        close() {},
        turn: async (text, sink, signal) => {
          seen.most = Math.max(seen.most, ++seen.now);
          try {
            await script(o, text, sink, signal);
          } catch (e) {
            if (signal.aborted) seen.stopped++;
            throw e;
          } finally {
            seen.now--;
          }
        },
      };
    },
  };
  const saved = providers[id];
  providers[id] = p;
  return { opened, seen, restore: () => (providers[id] = saved) };
}

function pair(extra: Partial<Thread> = {}, home = mkdtempSync(join(tmpdir(), "lc-sk-")), dir?: string) {
  const store = new Store(home);
  if (!store.projects.length) {
    dir ??= mkdtempSync(join(tmpdir(), "lc-sk-dir-"));
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
    writeFileSync(join(dir, "a.txt"), "one\n");
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "add", "-A"], { cwd: dir });
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "a"], { cwd: dir });
    store.putProject({ id: "p", name: "p", path: dir, git: true, createdAt: Date.now() });
    store.putThread({ id: "t", projectId: "p", title: "Work", agent: LEAD, sidekick: SIDE, status: "idle", access: "full", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now(), ...extra });
  }
  const tools = new AgentTools(store, process.env);
  tools.url = "http://127.0.0.1:9";
  const runtime = new Runtime(store, process.env, tools);
  tools.host = runtime;
  runtime.providerInfo = [info("claude", ["claude-opus-5-5"]), info("codex", ["gpt-6-luna"])];
  const used: { agent: string; costUsd: number }[] = [];
  const log = store.logUsage.bind(store);
  store.logUsage = (r) => (used.push({ agent: r.agent, costUsd: r.costUsd }), log(r));
  return { store, runtime, tools, home, dir: store.project("p").path, used };
}

/** The lead's call of the tool, as a tool makes it: a row first, then the call through its MCP server's key. */
async function hand(tools: AgentTools, o: OpenOptions, sink: TurnSink, key: string, args: Record<string, unknown>) {
  sink.tool({ key, tool: "mcp__liner__sidekick", toolKind: "other", title: "Sidekick", input: JSON.stringify(args), status: "running" });
  const r = await tools.call(tools.threadOf(o.mcp!.key!)!, "sidekick", args);
  const text = r.content.map((c) => (c.type === "text" ? c.text : "")).join("");
  sink.tool({ key, tool: "mcp__liner__sidekick", toolKind: "other", title: "Sidekick", status: r.isError ? "failed" : "done", output: text });
  return { text, isError: Boolean(r.isError) };
}

const rows = (items: Item[]) => items.filter((x): x is Extract<Item, { kind: "tool" }> => x.kind === "tool" && x.toolKind === "task");

/** A sidekick that writes b.txt, says a step and a report, and reports its use. */
const writer: Script = async (o, _text, sink) => {
  sink.session("side-1");
  sink.tool({ key: "w", tool: "Write", toolKind: "write", title: "Write b.txt", path: "b.txt", status: "running" });
  writeFileSync(join(o.cwd, "b.txt"), "two\nthree\n");
  sink.tool({ key: "w", tool: "Write", toolKind: "write", title: "Write b.txt", path: "b.txt", status: "done" });
  sink.text("Wrote b.txt with two lines. Checks: none needed.");
  sink.usage({ inputTokens: 100, outputTokens: 20, cacheReadTokens: 0, costUsd: 0.01 });
};

test("sidekick: the lead hands a brief and reads back the report and the measured files, on its own row", async () => {
  const side = fake("codex", writer);
  let got = { text: "", isError: false };
  const lead = fake("claude", async (o, _t, sink) => {
    got = await hand(tools, o, sink, "k1", { brief: "Write b.txt with two lines.", done_when: "b.txt exists" });
    sink.text("Read its diff.");
  });
  const { store, runtime, tools, used } = pair();
  try {
    await runtime.send("t", "make b");
    assert.equal(got.isError, false, got.text);
    assert.match(got.text, /finished the brief/);
    assert.match(got.text, /Wrote b\.txt with two lines/);
    assert.match(got.text, /Files changed \(measured\):\n- b\.txt: added, \+2 -0/);
    assert.match(got.text, /its own claim/);
    assert.equal(side.opened[0].sidekick, true);
    assert.match(side.opened[0].soul, /You are the sidekick/);
    assert.match(lead.opened[0].soul, /You lead this session/);
    assert.equal(side.opened[0].cwd, store.project("p").path);
    const row = rows(store.timeline("t"))[0];
    assert.equal(row.agent?.name, "Sidekick");
    assert.equal(row.agent?.model, SIDE);
    assert.equal(row.agent?.state, "done");
    assert.equal(row.agent?.report, "Wrote b.txt with two lines. Checks: none needed.");
    assert.deepEqual(row.agent?.files?.map((f) => f.path), ["b.txt"]);
    assert.deepEqual(row.agent?.steps?.map((s) => s.title), ["Write b.txt"]);
    assert.equal(row.agent?.brief, "Write b.txt with two lines.");
    assert.equal(rows(store.timeline("t")).length, 1, "the call's own row, not a second one");
    assert.equal(store.thread("t").sessions?.[`@${SIDE}`], "codex:side-1");
    assert.equal(store.thread("t").usage.costUsd, 0.01);
    assert.deepEqual(used.filter((u) => u.agent === "sidekick").map((u) => u.costUsd), [0.01]);
  } finally {
    side.restore();
    lead.restore();
  }
});

test("sidekick: a brief that begins with the name of a command reaches the sidekick's tool as words, not as one of the person's commands", async () => {
  const heard: string[] = [];
  const side = fake("codex", async (_o, text, sink) => void (heard.push(text), sink.session("side-1"), sink.text("Done.")));
  const lead = fake("claude", async (o, _t, sink) => {
    await hand(tools, o, sink, "k1", { brief: "/review the change !`touch made-it`" });
    sink.text("ok");
  });
  const { store, runtime, tools } = pair();
  try {
    await runtime.send("t", "have it reviewed");
    assert.deepEqual(heard, ["\u200b/review the change !`touch made-it`"]);
    assert.equal(rows(store.timeline("t"))[0].agent?.brief, "/review the change !`touch made-it`", "its row shows the brief as it was written");
  } finally {
    side.restore();
    lead.restore();
  }
});

test("sidekick: a second call while one works waits its turn; never two at once", async () => {
  const side = fake("codex", async (_o, text, sink, signal) => {
    await nap(120, signal);
    sink.text(`did ${text}`);
  });
  const got: string[] = [];
  const lead = fake("claude", async (o, _t, sink) => {
    const [a, b] = await Promise.all([hand(tools, o, sink, "k1", { brief: "first" }), hand(tools, o, sink, "k2", { brief: "second" })]);
    got.push(a.text, b.text);
  });
  const { store, runtime, tools } = pair();
  try {
    await runtime.send("t", "two things");
    assert.equal(side.seen.most, 1);
    assert.match(got[0], /did first/);
    assert.match(got[1], /did second/);
    const two = rows(store.timeline("t"));
    assert.deepEqual(two.map((r) => r.agent?.brief), ["first", "second"]);
    assert.deepEqual(two.map((r) => r.agent?.report), ["did first", "did second"]);
  } finally {
    side.restore();
    lead.restore();
  }
});

test("sidekick: a brief takes the row of its own call, not one of a call refused before it, when the tool shows no input (Codex)", async () => {
  const side = fake("codex", writer);
  const lead = fake("claude", async (o, _t, sink) => {
    for (const [key, brief] of [["k1", ""], ["k2", "Write b.txt"]]) {
      sink.tool({ key, tool: "liner.sidekick", toolKind: "other", title: "Sidekick", status: "running" });
      const r = await tools.call(tools.threadOf(o.mcp!.key!)!, "sidekick", { brief });
      sink.tool({ key, tool: "liner.sidekick", toolKind: "other", title: "Sidekick", status: r.isError ? "failed" : "done" });
    }
  });
  const { store, runtime, tools } = pair();
  try {
    await runtime.send("t", "go");
    const [refused, ran] = rows(store.timeline("t"));
    assert.equal(refused.status, "failed");
    assert.equal(refused.agent?.brief, undefined);
    assert.equal(ran.agent?.brief, "Write b.txt");
    assert.equal(ran.agent?.state, "done");
  } finally {
    side.restore();
    lead.restore();
  }
});

test("sidekick: Stop on a waiting brief's row cancels it alone; it never starts, and says so", async () => {
  const side = fake("codex", async (_o, text, sink, signal) => {
    await nap(300, signal);
    sink.text(`did ${text}`);
  });
  const got: string[] = [];
  const lead = fake("claude", async (o, _t, sink) => {
    const [a, b] = await Promise.all([hand(tools, o, sink, "k1", { brief: "first" }), hand(tools, o, sink, "k2", { brief: "second" })]);
    got.push(a.text, b.text);
  });
  const { store, runtime, tools } = pair();
  try {
    const going = runtime.send("t", "two things");
    await until(() => rows(store.timeline("t"))[1]?.agent?.now === "Waiting for the brief before this one", "the second waits in line");
    assert.equal(await runtime.stopAgent("t", rows(store.timeline("t"))[1].id), true);
    await going;
    assert.match(got[0], /did first/);
    assert.equal(got[1], "The brief was stopped before the sidekick (gpt-6-luna) started on it: nothing was done, and no file changed.");
    assert.equal(side.opened.length, 1);
    assert.equal(side.seen.stopped, 0, "the one at work went on");
    const [first, second] = rows(store.timeline("t"));
    assert.equal(first.agent?.state, "done");
    assert.equal(second.agent?.state, "stopped");
    assert.equal(second.agent?.report, "Stopped before it started.");
  } finally {
    side.restore();
    lead.restore();
  }
});

test("sidekick: a call outside a running turn of the lead is refused, with a sentence that says why", async () => {
  const side = fake("codex", writer);
  const { runtime, tools } = pair();
  try {
    const r = await runtime.delegate("t", { brief: "anything" });
    assert.equal(r.isError, true);
    assert.match(r.text, /only takes a brief while you work a turn/);
    const key = tools.serverFor("t", { pair: true })!.key;
    const via = await tools.call(tools.threadOf(key)!, "sidekick", { brief: "anything" });
    assert.equal(via.isError, true);
    assert.equal(side.opened.length, 0);
  } finally {
    side.restore();
  }
});

test("sidekick: the session's Stop stops both; Stop on the row stops only the sidekick", async () => {
  const side = fake("codex", async (_o, _t, sink, signal) => {
    sink.tool({ key: "s", tool: "Bash", toolKind: "exec", title: "Run a long build", status: "running" });
    await nap(60_000, signal);
  });
  let said = "";
  let after = false;
  const lead = fake("claude", async (o, _t, sink, signal) => {
    said = (await hand(tools, o, sink, "k1", { brief: "build it" })).text;
    await nap(5, signal);
    after = true;
  });
  const { store, runtime, tools } = pair();
  try {
    // The row's Stop: the sidekick ends, the lead hears how far it got and goes on.
    const going = runtime.send("t", "go");
    await until(() => side.seen.now === 1 && rows(store.timeline("t"))[0]?.agent?.taskId !== undefined, "the sidekick works");
    const row = rows(store.timeline("t"))[0];
    assert.equal(await runtime.stopAgent("t", row.id), true);
    await going;
    assert.match(said, /^The person stopped the sidekick \(gpt-6-luna\) after/);
    assert.match(said, /This is what it did so far/);
    assert.equal(after, true, "the lead carried on");
    assert.equal(side.seen.stopped, 1);
    assert.equal(rows(store.timeline("t"))[0].agent?.state, "stopped");
    assert.equal(store.timeline("t").findLast((x) => x.kind === "turn")?.kind === "turn" && store.timeline("t").findLast((x) => x.kind === "turn")!.status, "done");

    // The session's Stop: both end.
    after = false;
    const again = runtime.send("t", "go again");
    await until(() => side.seen.now === 1, "the sidekick works again");
    runtime.stop("t");
    await again;
    assert.equal(side.seen.stopped, 2);
    assert.equal(after, false, "the lead stopped too");
    const turn = store.timeline("t").findLast((x) => x.kind === "turn");
    assert.equal(turn?.kind === "turn" && turn.status, "stopped");
    assert.equal(rows(store.timeline("t")).at(-1)?.agent?.state, "stopped");
  } finally {
    side.restore();
    lead.restore();
  }
});

test("sidekick: a brief that runs past the cap is stopped, and the lead is told what was done so far", async () => {
  const side = fake("codex", async (o, _t, sink, signal) => {
    writeFileSync(join(o.cwd, "half.txt"), "half\n");
    sink.text("Half way.");
    await nap(60_000, signal);
  });
  let said = "";
  const lead = fake("claude", async (o, _t, sink) => {
    said = (await hand(tools, o, sink, "k1", { brief: "a long one" })).text;
  });
  const { runtime, tools } = pair();
  // Long enough for the snapshot before it under a loaded full run: a cap that fires during it ends the brief unstarted.
  runtime.sidekickMs = 1500;
  try {
    await runtime.send("t", "go");
    assert.match(said, /cap for one brief/);
    assert.match(said, /Half way\./);
    assert.match(said, /- half\.txt: added/);
  } finally {
    side.restore();
    lead.restore();
  }
});

test("sidekick: a brief whose tool never ends after its cap is given up, and the lead is told", async () => {
  // A tool that hears nothing: its turn never settles, abort or not.
  const side = fake("codex", () => new Promise<void>(() => {}));
  let said = "";
  const lead = fake("claude", async (o, _t, sink) => {
    said = (await hand(tools, o, sink, "k1", { brief: "one that hangs" })).text;
  });
  const { runtime, tools } = pair();
  runtime.sidekickMs = 1500;
  runtime.stopGraceMs = 200;
  try {
    const hung = new Promise<never>((_, no) => setTimeout(() => no(new Error("the brief never ended")), 15_000).unref());
    await Promise.race([runtime.send("t", "go"), hung]);
    assert.match(said, /cap for one brief/);
  } finally {
    side.restore();
    lead.restore();
  }
});

test("sidekick: in a Read only session its sidekick works read only, and its edit is refused outright as the lead's would be", async () => {
  let asked: Promise<{ allow: boolean; level?: boolean }> | undefined;
  const side = fake("codex", async (_o, _t, sink, signal) => {
    asked = sink.approve({ key: "e", tool: "Edit", title: "Edit a.txt", risk: "low", fields: [], rule: "Edit" }, signal);
    await asked;
  });
  const lead = fake("claude", async (o, _t, sink) => void (await hand(tools, o, sink, "k1", { brief: "edit a.txt" })));
  const { store, runtime, tools } = pair({ access: "read" });
  try {
    const going = runtime.send("t", "edit");
    await until(() => asked !== undefined, "the sidekick asked");
    assert.equal(side.opened[0].access, "read");
    const answer = await asked!;
    assert.equal(answer.allow, false);
    assert.equal(answer.level, true, "Read only's no, with no card");
    assert.ok(!store.timeline("t").some((x) => x.kind === "approval"));
    await going;
  } finally {
    side.restore();
    lead.restore();
  }
});

test("sidekick: the tool is only a pair's lead's; a session with none gets it by its next turn, and the sidekick never does", async () => {
  const side = fake("codex", async (o, _t, sink) => {
    // The sidekick can't hand work on, even if it calls the tool anyway.
    const r = await tools.call(tools.threadOf(o.mcp!.key!)!, "sidekick", { brief: "more" });
    sink.text(r.content[0].type === "text" ? r.content[0].text : "");
  });
  const lead = fake("claude", async (o, _t, sink) => {
    if (o.mcp?.env[PAIR_ENV] === "1") await hand(tools, o, sink, "k1", { brief: "try" });
  });
  const { store, runtime, tools } = pair({ sidekick: undefined });
  try {
    await runtime.send("t", "one");
    assert.equal(lead.opened[0].mcp?.env[PAIR_ENV], undefined);
    assert.ok(!toolsFor(lead.opened[0].mcp!.env).some((x) => x.name === "sidekick"));
    assert.doesNotMatch(lead.opened[0].soul, /sidekick/i);
    const refused = await tools.call(tools.threadOf(lead.opened[0].mcp!.key!)!, "sidekick", { brief: "x" });
    assert.equal(refused.isError, true);

    store.patchThread("t", { sidekick: SIDE, providerSession: "claude:lead-1" });
    await runtime.send("t", "two");
    assert.equal(lead.opened.length, 2, "reopened for its new tools");
    assert.equal(lead.opened[1].resume, "lead-1", "resuming where it was");
    assert.equal(lead.opened[1].mcp?.env[PAIR_ENV], "1");
    assert.ok(toolsFor(lead.opened[1].mcp!.env).some((x) => x.name === "sidekick"));
    assert.equal(side.opened[0].mcp?.env[PAIR_ENV], undefined);
    assert.ok(!toolsFor(side.opened[0].mcp!.env).some((x) => x.name === "sidekick"));
    assert.match(rows(store.timeline("t"))[0].agent?.report ?? "", /You are the sidekick here/);

    // A side chat of a pair only reads: no tool.
    store.putThread({ ...store.thread("t"), id: "side", sideOf: "t", sideFrom: 2, turns: 2 });
    await runtime.send("side", "what happened?");
    assert.equal(lead.opened.at(-1)!.mcp?.env[PAIR_ENV], undefined);
  } finally {
    side.restore();
    lead.restore();
  }
});

test("sidekick: its use counts toward the spending cap, which stops the lead and it both", async () => {
  const side = fake("codex", async (_o, _t, sink, signal) => {
    sink.usage({ inputTokens: 10, outputTokens: 10, cacheReadTokens: 0, costUsd: 2 });
    await nap(60_000, signal);
  });
  const lead = fake("claude", async (o, _t, sink) => void (await hand(tools, o, sink, "k1", { brief: "spend" })));
  const { store, runtime, tools } = pair();
  store.setSettings({ capUsd: 1 });
  try {
    await runtime.send("t", "go");
    assert.equal(side.seen.stopped, 1);
    assert.equal(store.thread("t").usage.costUsd, 2);
    assert.ok(store.timeline("t").some((x) => x.kind === "notice" && /past its \$1\.00 cap/.test(x.text)));
    const turn = store.timeline("t").findLast((x) => x.kind === "turn");
    assert.equal(turn?.kind === "turn" && turn.status, "stopped");
  } finally {
    side.restore();
    lead.restore();
  }
});

test("sidekick: it keeps its own session from brief to brief and across a restart; fresh starts it over", async () => {
  const side = fake("codex", writer);
  const lead = fake("claude", async (o, text, sink) => void (await hand(tools2 ?? tools, o, sink, "k1", { brief: "again", fresh: text === "fresh" })));
  let tools2: AgentTools | undefined;
  const first = pair();
  const { tools } = first;
  try {
    await first.runtime.send("t", "one");
    assert.equal(side.opened[0].resume, undefined);
    assert.equal(first.store.thread("t").sessions?.[`@${SIDE}`], "codex:side-1");
    // Liner Code restarts: the next brief resumes the sidekick's session.
    // As main.ts quits: the runtime stops, then the store's last save is written at once, not 120 ms on (over the next start's).
    first.runtime.shutdown();
    first.store.flush();
    const second = pair({}, first.home);
    tools2 = second.tools;
    await second.runtime.send("t", "two");
    assert.equal(side.opened.at(-1)!.resume, "side-1");
    await second.runtime.send("t", "fresh");
    assert.equal(side.opened.at(-1)!.resume, undefined);
    second.runtime.shutdown();
  } finally {
    side.restore();
    lead.restore();
  }
});

test("sidekick: the Demo leads a pair end to end: it hands the change over, its sidekick works it in steps, and it reads the measured diff", async () => {
  const home = mkdtempSync(join(tmpdir(), "lc-sk-demo-"));
  const dir = await ensureSampleProject(home);
  const store = new Store(home);
  store.putProject({ id: "p", name: "Sample", path: dir, git: true, createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "Demo", agent: "@demo:demo", sidekick: "demo:demo", status: "idle", access: "full", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() });
  const tools = new AgentTools(store, process.env);
  const runtime = new Runtime(store, process.env, tools);
  tools.host = runtime;
  // The engine's /surface, as main.ts serves it.
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", async () => {
      let call: { tool: string; args: Record<string, unknown> };
      try {
        call = JSON.parse(body);
      } catch {
        console.log("ODD", req.method, req.url, JSON.stringify(req.headers), body);
        return void res.end("{}");
      }
      const { tool, args } = call;
      const threadId = tools.threadOf(String(req.headers["x-liner-surface"]));
      res.end(JSON.stringify(threadId ? { ok: true, result: await tools.call(threadId, tool, args) } : { ok: false, error: "no key" }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  tools.url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    await runtime.send("t", "Fix the tide time after midnight");
    const row = rows(store.timeline("t"))[0];
    assert.equal(row.tool, "mcp__liner__sidekick");
    assert.equal(row.agent?.state, "done", JSON.stringify(row));
    assert.deepEqual(row.agent?.steps?.map((s) => s.title), ["Read src/tides.js", "Search for nextHigh(", "Edit src/tides.js", "Run npm test"]);
    assert.deepEqual(row.agent?.files?.map((f) => f.path), ["src/tides.js"]);
    assert.match(row.output ?? "", /Files changed \(measured\):\n- src\/tides\.js: modified/);
    assert.match(readFileSync(join(dir, "src/tides.js"), "utf8"), /tomorrow: true/);
    const said = store.timeline("t").filter((x) => x.kind === "text").map((x) => (x.kind === "text" ? x.text : "")).join("");
    assert.match(said, /I read its diff/);
    assert.equal(store.thread("t").status, "done");
  } finally {
    server.close();
    runtime.shutdown();
  }
});

test("sidekick: the words: a quicker sidekick gets prescriptive briefs, a frontier one lighter ones; the result is short and says it's a claim", () => {
  const small = waysOf(LEAD, SIDE, {});
  const frontier = waysOf(LEAD, "codex:gpt-6-astra", {});
  assert.match(leadRules("Luna", small), /be prescriptive/);
  assert.match(leadRules("Astra", frontier), /listen when it pushes back/);
  for (const rules of [leadRules("Luna", small), leadRules("Astra", frontier)]) {
    assert.match(rules, /By default, hand it any test, build or install run/, "handing over is the default, not a permission");
    assert.match(rules, /When the judgment is the deliverable .* do it yourself/);
    assert.match(rules, /Every brief says in done_when how it can tell it's done: the command to run and what it should show/);
    assert.match(rules, /A check it ran and reported needn't be run again unless/);
  }
  assert.match(sidekickRules("Opus 5.5"), /Opus 5\.5 leads it/);
  const r = sidekickResult({ how: "done", who: "Luna", seconds: 75, report: "Did it.", files: [] });
  assert.match(r, /^The sidekick \(Luna\) finished the brief in 1 min 15 s/);
  assert.match(r, /Files changed \(measured\): none\./);
  assert.match(sidekickResult({ how: "done", who: "x", seconds: 1, report: "", files: null }), /not measured/);
  assert.match(sidekickResult({ how: "agent", who: "x", seconds: 1, report: "", files: [], agent: "Run the tests" }), /^Liner Code stopped the sidekick \(x\) after 1 s: it tried to send an agent of its own \("Run the tests"\), and a sidekick may not\./);
});

test("sidekick: a lead whose tool waits less on a call than the cap gets a brief cut to fit, and is told the cap that held", async () => {
  const side = fake("codex", async (o, _t, sink, signal) => {
    writeFileSync(join(o.cwd, "half.txt"), "half\n");
    sink.text("Half way.");
    await nap(60_000, signal);
  });
  let said = "";
  const lead = fake("claude", async (o, _t, sink) => {
    said = (await hand(tools, o, sink, "k1", { brief: "a long one" })).text;
  });
  // As Hermes says from its config: it gives up on a call 1.5 s after it's made, so the brief gets half a second.
  let asked: NodeJS.ProcessEnv | undefined;
  providers.claude.toolWait = (env) => ((asked = env), BRIEF_MARGIN_MS + 500);
  const { runtime, tools } = pair();
  runtime.briefMinMs = 0;
  try {
    const t0 = Date.now();
    await runtime.send("t", "go");
    assert.ok(Date.now() - t0 < 20_000, "stopped at the tool's cap, not the 10 minutes");
    assert.ok(asked, "asked with the lead's environment");
    assert.match(said, /stopped the sidekick \(.*\) at 1 s, the cap for one brief here: your tool gives up on a call/);
    assert.match(said, /- half\.txt: added/);
  } finally {
    side.restore();
    lead.restore();
  }
});

test("sidekick: when the lead's tool won't wait long enough for any brief, none starts and the lead is told so", async () => {
  const side = fake("codex", async () => {});
  let r = { text: "", isError: false };
  const lead = fake("claude", async (o, _t, sink) => {
    r = await hand(tools, o, sink, "k1", { brief: "anything" });
  });
  providers.claude.toolWait = () => BRIEF_MARGIN_MS - 1;
  const { store, runtime, tools } = pair();
  try {
    await runtime.send("t", "go");
    assert.equal(r.isError, true);
    assert.match(r.text, /didn't start on it: nothing was done/);
    assert.equal(side.opened.length, 0, "the sidekick never opened");
    assert.equal(rows(store.timeline("t"))[0]?.agent?.state, "stopped");
  } finally {
    side.restore();
    lead.restore();
  }
});

test("sidekick: the cap for one brief from the lead's tool's wait", () => {
  assert.equal(briefCap(undefined), SIDEKICK_MS);
  assert.equal(briefCap(null), SIDEKICK_MS);
  assert.equal(briefCap(30 * 60_000), SIDEKICK_MS, "never more than the 10 minutes");
  assert.equal(briefCap(300_000), 300_000 - BRIEF_MARGIN_MS, "Hermes unset: its MCP call's 300 s, less the margin");
  assert.ok(briefCap(BRIEF_MARGIN_MS) <= 0, "no time for one");
  assert.match(sidekickResult({ how: "capped", who: "Luna", seconds: 600, report: "", files: [] }), /at the 10-minute cap for one brief/);
  assert.match(sidekickResult({ how: "capped", who: "Luna", seconds: 240, report: "", files: [], capMs: 240_000 }), /at 4 min, the cap for one brief here/);
  assert.match(sidekickResult({ how: "capped", who: "Luna", seconds: 90, report: "", files: [], capMs: 90_000 }), /at 1 min 30 s, the cap/);
});

test("sidekick: its tool is known by Hermes's name, and a Hermes lead is told that name and how to find it", () => {
  for (const name of ["mcp__liner__sidekick", "liner.sidekick", "liner_sidekick", "mcp__editor_liner_8c735fbc__sidekick"]) assert.ok(isSidekickTool(name), name);
  for (const name of ["mcp__editor_liner_zz__sidekick", "mcp__editor_github_8c735fbc__sidekick", "sidekick_x"]) assert.ok(!isSidekickTool(name), name);
  const rules = leadRules("Luna", waysOf(LEAD, SIDE, {}), linerName("hermes"));
  assert.match(rules, /mcp__editor_liner_<tag>__sidekick hands it/);
  assert.match(rules, /tool_search \("sidekick"\).*tool_call/);
  assert.doesNotMatch(leadRules("Luna", waysOf(LEAD, SIDE, {}), linerName("claude")), /tool_search|<tag>/, "only where the name has a tag");
  assert.match(toolsNote(linerName("hermes")), /^- mcp__editor_liner_<tag>__design_show shows/m);
  assert.match(toolsNote(linerName("hermes")), /find it with tool_search and call it through tool_call/);
  assert.doesNotMatch(toolsNote(linerName("codex")), /<tag>/);
});

test("sidekick: a turn that ends with its brief still at work waits for it to wind down: its last edits are in the turn's change, its use counted while the turn is held", async () => {
  let winding = false;
  const side = fake("codex", async (o, _t, sink, signal) => {
    sink.tool({ key: "s", tool: "Bash", toolKind: "exec", title: "Run a long build", status: "running" });
    await nap(60_000, signal).catch(() => {});
    // Told to stop, it takes a moment: one last write, its tokens, then it ends.
    winding = true;
    await tick(150);
    writeFileSync(join(o.cwd, "late.txt"), "late\n");
    sink.usage({ inputTokens: 10, outputTokens: 10, cacheReadTokens: 0, costUsd: 0.5 });
    throw new Error("stopped");
  });
  const lead = fake("claude", async (o, _t, sink) => {
    // The lead's tool gives up on the call and its turn ends while the sidekick works.
    void hand(tools, o, sink, "k1", { brief: "build it" });
    await until(() => side.seen.now === 1, "the sidekick works");
  });
  const { store, runtime, tools, used } = pair();
  try {
    await runtime.send("t", "go");
    assert.equal(winding, true);
    const cp = store.timeline("t").findLast((x) => x.kind === "checkpoint");
    assert.ok(cp?.kind === "checkpoint" && cp.files.some((f) => f.path === "late.txt"), "the turn's change has the sidekick's last edit");
    assert.deepEqual(used.map((u) => u.agent), ["sidekick", LEAD], "its use is logged before the lead's turn lets go");
    assert.equal(store.thread("t").usage.costUsd, 0.5);
    assert.equal(rows(store.timeline("t"))[0].agent?.state, "stopped");
  } finally {
    side.restore();
    lead.restore();
  }
});

test("sidekick: a stopped brief that never answers can't hold the lead's turn past the bound", async () => {
  let release = () => {};
  const side = fake("codex", async () => {
    // Deaf to Stop until the test lets it go.
    await new Promise<void>((r) => (release = r));
  });
  const lead = fake("claude", async (o, _t, sink) => {
    void hand(tools, o, sink, "k1", { brief: "build it" });
    await until(() => side.seen.now === 1, "the sidekick works");
  });
  const { store, runtime, tools } = pair();
  runtime.briefWindMs = 100;
  try {
    const t0 = Date.now();
    await runtime.send("t", "go");
    assert.ok(Date.now() - t0 < 3000, "the turn ended at the bound");
    assert.equal(store.thread("t").status, "done");
  } finally {
    release();
    await until(() => side.seen.now === 0, "the sidekick ended");
    side.restore();
    lead.restore();
  }
});

test("sidekick: the first agent it tries to send of its own (Hermes's delegate_task) stops the brief; the row and the lead are told why, and a later brief still works", async () => {
  let tries = 0;
  let after = false;
  const side = fake("codex", async (o, text, sink, signal) => {
    if (text !== "look around") return void sink.text("Did it myself.");
    tries++;
    writeFileSync(join(o.cwd, "half.txt"), "half\n");
    sink.usage({ inputTokens: 10, outputTokens: 10, cacheReadTokens: 0, costUsd: 0.25 });
    const agent = { name: "Subagent", task: "Find the callers", brief: "Find the callers", steps: [] };
    sink.tool({ key: "d#0", tool: "delegate_task", toolKind: "task", title: "Subagent: Find the callers", input: "Find the callers", status: "running", agent });
    // Its turn is stopped there: nothing after it runs.
    await nap(60_000, signal);
    after = true;
  });
  const said: string[] = [];
  const lead = fake("claude", async (o, text, sink) => void said.push((await hand(tools, o, sink, "k1", { brief: text === "again" ? "do it yourself" : "look around" })).text));
  const { store, runtime, tools, used } = pair();
  try {
    await runtime.send("t", "go");
    assert.equal(tries, 1);
    assert.equal(after, false, "stopped at the first agent");
    assert.equal(side.seen.stopped, 1);
    assert.match(said[0], /^Liner Code stopped the sidekick \(gpt-6-luna\) after .*: it tried to send an agent of its own \("Find the callers"\), and a sidekick may not\. This is what it had done\. If the brief is still needed, send it again and say to do the work itself\./);
    assert.doesNotMatch(said[0], /The person stopped/);
    assert.match(said[0], /- half\.txt: added/, "what it did so far is measured");
    const row = rows(store.timeline("t"))[0];
    assert.equal(row.agent?.state, "stopped");
    assert.deepEqual(row.agent?.steps?.map((s) => [s.title, s.status]), [["Stopped: it tried to send an agent of its own (Find the callers)", "failed"]]);
    assert.equal(row.agent?.report, "Stopped: a sidekick may not send agents of its own.");
    assert.equal(rows(store.timeline("t")).length, 1, "no row of its own for the agent it tried to send");
    assert.deepEqual(used.filter((u) => u.agent === "sidekick").map((u) => u.costUsd), [0.25], "its use is still logged");
    assert.match(side.opened[0].soul, /Don't send agents of your own/);
    // The next brief to the same sidekick works as usual.
    await runtime.send("t", "again");
    assert.match(said[1], /finished the brief/);
    assert.equal(rows(store.timeline("t"))[1].agent?.state, "done");
  } finally {
    side.restore();
    lead.restore();
  }
});

test("sidekick: a brief that waited in line gets only what's left of the lead's wait on its call, so none outlives it (Claude Code: no toolWait)", async () => {
  const side = fake("codex", async (_o, _t, sink, signal) => {
    sink.text("Working.");
    await nap(60_000, signal);
  });
  const done: { text: string; at: number }[] = [];
  let t0 = 0;
  const lead = fake("claude", async (o, _t, sink) => {
    t0 = Date.now();
    const call = (k: string) => hand(tools, o, sink, k, { brief: `brief ${k}` }).then((r) => (done.push({ text: r.text, at: Date.now() - t0 }), r));
    await Promise.all([call("k1"), call("k2"), call("k3")]);
  });
  const { runtime, tools } = pair();
  // Three briefs of up to 3 s each, in line behind one another, on a call the tool waits 4 s on (past the margin) at most.
  runtime.sidekickMs = 3000;
  runtime.linerWaitMs = BRIEF_MARGIN_MS + 4000;
  runtime.briefMinMs = 0;
  assert.equal(providers.claude.toolWait, undefined, "as Claude Code, Codex and OpenCode: Liner Code sets their wait");
  try {
    await runtime.send("t", "three things");
    assert.equal(done.length, 3);
    const [first, ...later] = done.sort((a, b) => a.at - b.at);
    assert.match(first.text, /cap for one brief/);
    // The ones that waited are cut to what's left, or don't start: before, each got its own full cap after its wait.
    for (const r of later) assert.match(r.text, /the cap for one brief here: your tool gives up on a call|didn't start on it: nothing was done/, r.text);
    assert.ok(done.at(-1)!.at < 4000 + 2500, `every answer came within the call's wait (the last at ${done.at(-1)!.at} ms), not 9 s on`);
    assert.equal(side.seen.most, 1, "still one at a time");
  } finally {
    side.restore();
    lead.restore();
  }
});

test("sidekick: a brief whose session lost its sidekick while it waited in line is refused in plain words, and the one at work finishes", async () => {
  let go = () => {};
  const going = new Promise<void>((r) => (go = r));
  const side = fake("codex", async (_o, text, sink) => {
    await going;
    sink.text(`did ${text}`);
  });
  const got: { text: string; isError: boolean }[] = [];
  const lead = fake("claude", async (o, _t, sink) => {
    got.push(...(await Promise.all([hand(tools, o, sink, "k1", { brief: "first" }), hand(tools, o, sink, "k2", { brief: "second" })])));
  });
  const { store, runtime, tools } = pair();
  try {
    const turn = runtime.send("t", "two things");
    await until(() => rows(store.timeline("t"))[1]?.agent?.now === "Waiting for the brief before this one", "the second waits in line");
    store.patchThread("t", { sidekick: undefined });
    go();
    await turn;
    assert.match(got[0].text, /did first/);
    assert.equal(got[1].isError, true);
    assert.match(got[1].text, /^This session has no sidekick now/);
    assert.doesNotMatch(got[1].text, /TypeError|undefined/);
    assert.equal(side.opened.length, 1, "the second never opened a session");
    const second = rows(store.timeline("t"))[1];
    assert.equal(second.agent?.state, "stopped");
    assert.equal(second.agent?.report, "This session has no sidekick now.");
  } finally {
    side.restore();
    lead.restore();
  }
});

test("sidekick: when the lead's tool cancels its call (it gave up waiting), the brief at work is stopped through Liner Code's MCP server", async () => {
  let started = false;
  const side = fake("codex", async (_o, _t, sink, signal) => {
    started = true;
    sink.text("Working.");
    await nap(60_000, signal);
  });
  let replies: { id?: number; result?: unknown }[] = [];
  const lead = fake("claude", async (o, _t, sink) => {
    sink.tool({ key: "k1", tool: "mcp__liner__sidekick", toolKind: "other", title: "Sidekick", input: JSON.stringify({ brief: "long" }), status: "running" });
    // The tool's own MCP client, as Claude Code runs it: a call, then notifications/cancelled for it once it gives up.
    const child = spawn(o.mcp!.command, o.mcp!.args, { env: { ...process.env, ...o.mcp!.env }, stdio: ["pipe", "pipe", "inherit"] });
    try {
      let out = "";
      child.stdout.on("data", (d: Buffer) => void (out += d));
      const lines = () => out.split("\n").filter(Boolean).map((l) => JSON.parse(l) as { id?: number; result?: unknown });
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "sidekick", arguments: { brief: "long" } } })}\n`);
      await until(() => started, "the brief is at work", 10_000);
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 7, reason: "timed out" } })}\n`);
      await until(() => side.seen.stopped === 1, "the brief is stopped", 10_000);
      // A ping after: its answer comes, and nothing ever came for the call it cancelled.
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 8, method: "ping" })}\n`);
      await until(() => lines().some((m) => m.id === 8), "the ping is answered", 10_000);
      await tick(100);
      replies = lines().filter((m) => m.id !== undefined);
    } finally {
      child.kill();
    }
    sink.tool({ key: "k1", tool: "mcp__liner__sidekick", toolKind: "other", title: "Sidekick", status: "failed" });
  });
  const { store, runtime, tools } = pair();
  // The engine's /surface, as main.ts serves it.
  const server = await startServer({ store, api: { call: async () => null, ready: Promise.resolve() }, snapshot: async () => ({}) as never, token: "t", port: 0, surface: (key, tool, args, gone) => {
    const id = tools.threadOf(key);
    return id ? tools.call(id, tool, args, gone) : null;
  } });
  tools.url = `http://127.0.0.1:${server.port}`;
  try {
    const t0 = Date.now();
    await runtime.send("t", "go");
    assert.ok(Date.now() - t0 < 20_000, "not the 10 minutes");
    assert.equal(side.seen.stopped, 1, "the brief was stopped");
    assert.deepEqual(replies.map((m) => m.id), [8], "no answer to a cancelled call, as MCP has it");
    assert.equal(rows(store.timeline("t"))[0].agent?.state, "stopped");
  } finally {
    server.close();
    side.restore();
    lead.restore();
  }
});

test("sidekick: a brief whose call has less than the least time left once it's out of line (BRIEF_MIN_MS) isn't started, and is refused before then", async () => {
  const bare = mkdtempSync(join(tmpdir(), "lc-sk-"));
  assert.equal(new Runtime(new Store(bare), process.env).briefMinMs, BRIEF_MIN_MS);
  rmSync(bare, { recursive: true, force: true });
  assert.equal(BRIEF_MIN_MS, 15_000);
  let ran = 0;
  const side = fake("codex", async (_o, text, sink, signal) => {
    ran++;
    await nap(2000, signal);
    sink.text(`did ${text}`);
  });
  const got: { text: string; isError: boolean; at: number }[] = [];
  let t0 = 0;
  const lead = fake("claude", async (o, _t, sink) => {
    t0 = Date.now();
    const call = (k: string, brief: string) => hand(tools, o, sink, k, { brief }).then((r) => (got.push({ ...r, at: Date.now() - t0 }), r));
    await Promise.all([call("k1", "first"), call("k2", "second")]);
  });
  const { store, runtime, tools, home, dir } = pair();
  // Each call has 3 s, and a brief needs 1.5 s of it: the first takes 2 s, so the second, in line, would start with 1 s.
  runtime.linerWaitMs = BRIEF_MARGIN_MS + 3000;
  runtime.briefMinMs = 1500;
  try {
    await runtime.send("t", "two things");
    const [refused, done] = got.sort((a, b) => a.at - b.at);
    assert.equal(done.isError, false, done.text);
    assert.match(done.text, /did first/);
    assert.equal(refused.isError, true);
    assert.match(refused.text, /didn't start on it: nothing was done/);
    assert.ok(refused.at < 1900, `refused once too little was left (at ${refused.at} ms), not after the first brief`);
    assert.equal(ran, 1, "the second never ran");
    const row = rows(store.timeline("t"))[1];
    assert.deepEqual([row.agent?.state, row.agent?.report], ["stopped", "No time was left for it."]);
  } finally {
    side.restore();
    lead.restore();
    store.flush();
    rmSync(home, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sidekick: a brief whose wait in line ran out isn't started, even when the clock reads a little earlier than the timer that ended the wait", async (t) => {
  let ran = 0;
  const side = fake("codex", async (_o, text, sink, signal) => {
    ran++;
    await nap(2000, signal);
    sink.text(`did ${text}`);
  });
  // Node's timers can fire a millisecond or so before Date.now says they should: here the clock reads 50 ms behind
  // once both calls are in line, so the second's wait ends with the clock still saying a little over BRIEF_MIN_MS is left.
  const real = Date.now.bind(Date);
  let behindFrom = Infinity;
  t.mock.method(Date, "now", () => {
    const n = real();
    return n >= behindFrom ? n - 50 : n;
  });
  const got: { text: string; isError: boolean }[] = [];
  const lead = fake("claude", async (o, _t, sink) => {
    behindFrom = real() + 500;
    const call = (k: string, brief: string) => hand(tools, o, sink, k, { brief }).then((r) => (got.push(r), r));
    await Promise.all([call("k1", "first"), call("k2", "second")]);
  });
  const { store, runtime, tools, home, dir } = pair();
  runtime.linerWaitMs = BRIEF_MARGIN_MS + 3000;
  runtime.briefMinMs = 1500;
  try {
    await runtime.send("t", "two things");
    const done = got.find((r) => !r.isError);
    const refused = got.find((r) => r.isError);
    assert.match(done?.text ?? "", /did first/);
    assert.match(refused?.text ?? "", /didn't start on it: nothing was done/);
    assert.equal(ran, 1, "the second never ran beside the first");
  } finally {
    side.restore();
    lead.restore();
    // What the store has yet to write goes now, so nothing is written into its folder once that is gone.
    store.flush();
    rmSync(home, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A sidekick that writes the file its brief names ("write b.txt"), new words each time, and says so. */
let written = 0;
const writes: Script = async (o, text, sink) => {
  const file = /write (\S+)/.exec(text)?.[1] ?? "b.txt";
  writeFileSync(join(o.cwd, file), `${text} ${++written}\n`);
  sink.text(`Wrote ${file}.`);
};

test("sidekick: taken back, measured: the lead changing a brief's file after it is; another file, or a later brief changing it, isn't", async () => {
  const side = fake("codex", writes);
  let after: (cwd: string, o: OpenOptions, sink: TurnSink) => Promise<void> = async () => {};
  const lead = fake("claude", async (o, _t, sink) => {
    await hand(tools, o, sink, "k1", { brief: "write b.txt" });
    await after(o.cwd, o, sink);
  });
  const { store, runtime, tools } = pair();
  const took = () => rows(store.timeline("t")).map((r) => r.agent?.tookBack);
  try {
    // The lead rewrites the file its sidekick just wrote: taken back.
    after = async (cwd) => writeFileSync(join(cwd, "b.txt"), "mine\n");
    await runtime.send("t", "one");
    assert.deepEqual(took(), [true]);
    // The lead edits a file of its own: the brief stays its sidekick's.
    after = async (cwd) => writeFileSync(join(cwd, "c.txt"), "mine\n");
    await runtime.send("t", "two");
    assert.deepEqual(took(), [true, false]);
    // A later brief changes the first one's file and the lead nothing: neither was taken back.
    after = async (_cwd, o, sink) => void (await hand(tools, o, sink, "k2", { brief: "write b.txt again" }));
    await runtime.send("t", "three");
    assert.deepEqual(took(), [true, false, false, false]);
  } finally {
    side.restore();
    lead.restore();
  }
});

test("sidekick: a session's own ways reach the lead's next turn, its session opened again resuming, and the sidekick hears how far it may look", async () => {
  const side = fake("codex", writer);
  const lead = fake("claude", async (o, _t, sink) => void (o.mcp?.env[PAIR_ENV] === "1" && (await hand(tools, o, sink, "k1", { brief: "Write b.txt." }))));
  const { store, runtime, tools } = pair({ providerSession: "claude:lead-1" });
  try {
    await runtime.send("t", "one");
    assert.match(lead.opened[0].soul, /be prescriptive/, "Luna is a small sidekick");
    assert.match(side.opened[0].soul, /Don't go looking beyond the files the brief names/);
    await runtime.send("t", "two");
    assert.equal(lead.opened.length, 1, "nothing changed: the same session");
    store.patchThread("t", { tuning: { brief: "open", explore: "bounded", handOver: "asked" } });
    await runtime.send("t", "three");
    assert.equal(lead.opened.length, 2, "opened again for its new words");
    assert.equal(lead.opened[1].resume, "lead-1", "resuming where it was");
    assert.match(lead.opened[1].soul, /listen when it pushes back/);
    assert.match(lead.opened[1].soul, /Keep the work yourself unless the person asks/);
    // Its sidekick's session opened again by its next brief, with its new line.
    assert.equal(side.opened.length, 2);
    assert.match(side.opened[1].soul, /A few searches inside the folders the brief names are fine/);
    // A class moved in Settings reaches it too.
    store.setSettings({ classes: { [SIDE]: "frontier" } });
    store.patchThread("t", { tuning: undefined });
    await runtime.send("t", "five");
    assert.match(lead.opened.at(-1)!.soul, /listen when it pushes back/);
  } finally {
    side.restore();
    lead.restore();
  }
});

test("sidekick: each new hand-over reaches the lead's next turn, its session opened again resuming", async () => {
  const side = fake("codex", writer);
  const lead = fake("claude", async () => {});
  const { store, runtime } = pair({ providerSession: "claude:lead-1" });
  const said: string[] = [];
  try {
    await runtime.send("t", "start");
    for (const handOver of HAND_OVERS) {
      const before = lead.opened.length;
      store.patchThread("t", { tuning: { handOver } });
      await runtime.send("t", `now ${handOver}`);
      assert.equal(lead.opened.length, before + 1, `${handOver} left the lead on its last words`);
      assert.equal(lead.opened.at(-1)!.resume, "lead-1");
      said.push(lead.opened.at(-1)!.soul);
      await runtime.send("t", "and on");
      assert.equal(lead.opened.length, before + 1, "nothing changed: the same session");
    }
    assert.equal(new Set(said).size, HAND_OVERS.length, "two hand-overs are told in the same words");
    assert.match(said[HAND_OVERS.indexOf("all")], /writes every change in this pair, a one-line one too/);
    // Settings' word reaches it too.
    store.patchThread("t", { tuning: undefined });
    store.setSettings({ handOver: "all" });
    await runtime.send("t", "last");
    assert.match(lead.opened.at(-1)!.soul, /writes every change in this pair/);
  } finally {
    side.restore();
    lead.restore();
  }
});

test("sidekick: where it writes every change, nothing else its lead is told offers the lead an edit, and any other hand-over keeps its words", async () => {
  assert.deepEqual(HAND_OVERS.filter(handsEdits), ["all", "edits"]);
  const side = fake("codex", writer);
  // A lead with Liner Code's subagents, which may write, and one with a team, which it may spare for a one-line fix.
  for (const [tool, extra, offer] of [["cursor", {}, /Use mode: "write" for bounded implementation tasks/], ["grok", {}, /Use mode: "write" for bounded implementation tasks/], ["claude", { swarm: { enabled: true, mode: "teamwork" } }, /\(a short question, a follow-up, a one-line fix\)/], ["claude", { swarm: { enabled: true, mode: "swarm" } }, /\(a short question, a follow-up, a one-line fix\)/]] as [ProviderId, Partial<Thread>, RegExp][]) {
    const heard: string[] = [];
    const lead = fake(tool, async (_o, text) => void heard.push(text));
    const { store, runtime } = pair({ agent: `@${tool}:x`, ...extra });
    runtime.providerInfo = [info(tool, ["x"]), info("codex", ["gpt-6-luna"])];
    try {
      for (const handOver of [undefined, ...HAND_OVERS]) {
        store.patchThread("t", { tuning: handOver && { handOver } });
        await runtime.send("t", "go on");
        const whole = Boolean(handOver && handsEdits(handOver));
        const soul = lead.opened.at(-1)!.soul;
        assert.equal(offer.test(soul), !whole, `${tool} ${JSON.stringify(extra)} ${handOver}`);
        assert.equal(/writes every change in this pair/.test(soul), whole);
        // The rest of each note stays: read-only subagents, and a question answered without a team.
        assert.match(soul, extra.swarm ? /Answer a message that needs no team \(a short question, a follow-up/ : /Use mode: "read" \(the default\)/);
        // A team's note on the turn itself says the same.
        if (extra.swarm) assert.equal(/needs no team \(a short question, a follow-up, a one-line fix\)/.test(heard.at(-1)!), !whole, `the turn's note, ${handOver}`);
      }
    } finally {
      lead.restore();
      await runtime.shutdown();
    }
  }
  side.restore();
});

test("sidekick: the level picked for it is sent to it alone, as near as its model has one, and none picked is none sent", async () => {
  const side = fake("codex", writer);
  const lead = fake("claude", async (o, _t, sink) => void (o.mcp?.env[PAIR_ENV] === "1" && (await hand(tools, o, sink, "k1", { brief: "Write b.txt." }))));
  const { store, runtime, tools } = pair({ effort: "max" });
  const levels = (ids: string[]) => ids.map((id) => ({ id, label: id }));
  runtime.providerInfo[0].models[0].efforts = levels(["high", "max"]);
  runtime.providerInfo[1].models[0].efforts = levels(["low", "high", "xhigh"]);
  const last = () => [lead.opened.at(-1)!.effort, side.opened.at(-1)!.effort];
  try {
    await runtime.send("t", "one");
    assert.deepEqual(last(), ["max", ""], "with none picked its tool runs it at its own");
    store.patchThread("t", { sidekickEffort: "low" });
    await runtime.send("t", "two");
    assert.deepEqual(last(), ["max", "low"]);
    assert.deepEqual([lead.opened.length, side.opened.length], [1, 2], "the sidekick's session opened again, the lead's didn't");
    // A level its model has none of runs as the nearest it has.
    store.patchThread("t", { sidekickEffort: "max" });
    await runtime.send("t", "three");
    assert.deepEqual(last(), ["max", "xhigh"]);
    // Ultracode lets a model send agents of its own, which a sidekick may not.
    runtime.providerInfo[1].models[0].efforts = levels(["high", "xhigh", "ultracode"]);
    store.patchThread("t", { sidekickEffort: "ultracode" });
    await runtime.send("t", "four");
    assert.deepEqual(last(), ["max", "xhigh"]);
    // Nobody else reads it: the lead alone again, and the same model leading, run as if it was never picked.
    store.patchThread("t", { sidekickEffort: "low" });
    assert.equal(runtime.resolve(store.thread("t")).effort, "max");
    assert.equal(runtime.resolve({ ...store.thread("t"), agent: `@${SIDE}`, effort: undefined }).effort, "");
    assert.equal(runtime.resolve(store.thread("t"), `@${SIDE}`).effort, "", "a Reviewer or a worker on the sidekick's model gets its level");
  } finally {
    side.restore();
    lead.restore();
  }
});

test("sidekick: thread.shares mid-turn, after a brief ended and before the lead's turn did, is what it was before the turn began", async () => {
  const side = fake("codex", writer);
  let mid: unknown;
  const lead = fake("claude", async (o, text, sink) => {
    await hand(tools, o, sink, `k-${text}`, { brief: "Write b.txt." });
    if (text === "two") mid = await api.call("thread.shares", { id: "t" });
    sink.usage({ inputTokens: 300, outputTokens: 100, cacheReadTokens: 0, costUsd: 0.04 });
  });
  const { store, runtime, tools, home } = pair();
  const env = { PATH: "/usr/bin:/bin", HOME: home };
  const api = createApi(store, runtime, env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {} } as never);
  try {
    await runtime.send("t", "one");
    const before = (await api.call("thread.shares", { id: "t" })) as PairShare;
    assert.deepEqual(before.models.map((m) => m.role), ["lead", "sidekick"]);
    assert.equal(before.briefs.sent, 1);
    await runtime.send("t", "two");
    assert.deepEqual(mid, before, "the turn at work isn't counted, its ended brief neither");
    const after = (await api.call("thread.shares", { id: "t" })) as PairShare;
    assert.equal(after.briefs.sent, 2);
    assert.equal(after.models.find((m) => m.role === "lead")?.tokens, 800);
  } finally {
    side.restore();
    lead.restore();
    runtime.shutdown();
  }
});

test("sidekick: a first brief stopped before it's prompted, its tool already started, leaves no session of the sidekick's open; the next brief opens its own", async () => {
  // The sidekick's tool, started as its session opens (openForTurn), as Codex's app server is: the Stop comes while the brief's
  // snapshot is taken, from the session's Stop, which the lead's turn ending would do as well.
  const made: { closed: boolean; texts: string[] }[] = [];
  let stopOnWarm = true;
  const saved = providers.codex;
  providers.codex = {
    id: "codex",
    detect: async () => info("codex", []),
    warms: () => true,
    open: () => {
      const m = { closed: false, texts: [] as string[] };
      made.push(m);
      return {
        turn: async (text, sink) => {
          m.texts.push(text);
          sink.session("side-2");
          sink.text("Done.");
        },
        warm: async () => {
          if (stopOnWarm) runtime.stop("t");
        },
        settled: () => true,
        close: () => void (m.closed = true),
      };
    },
  };
  let said = "";
  const lead = fake("claude", async (o, _t, sink) => void (said = (await hand(tools, o, sink, "k1", { brief: "look" })).text));
  const { store, runtime, tools } = pair();
  const live = () => [...(runtime as unknown as { live: Map<string, unknown> }).live.keys()].filter((k) => k.endsWith("#sidekick"));
  try {
    await runtime.send("t", "go");
    await until(() => made[0]?.closed === true, "the session opened for it is closed");
    assert.deepEqual(made[0].texts, [], "it was never prompted");
    assert.deepEqual(live(), [], "nothing of the sidekick's is left live, where the idle close could never end it");
    assert.equal(store.thread("t").sessions?.[`@${SIDE}`], undefined, "and it has no saved session");
    // The next brief opens a session of its own, fresh, and runs.
    stopOnWarm = false;
    await runtime.send("t", "again");
    assert.equal(made.length, 2);
    assert.equal(made[1].texts.length, 1);
    assert.match(said, /Done\./);
    assert.equal(store.thread("t").sessions?.[`@${SIDE}`], "codex:side-2");
    runtime.shutdown();
  } finally {
    providers.codex = saved;
    lead.restore();
  }
});

test("sidekick: changing the sidekick while a brief is still opening stops the brief and closes its session instead of running on a closed tool", async () => {
  const made: { closed: boolean; texts: string[] }[] = [];
  const saved = providers.codex;
  let retoolOnWarm = true;
  const { store, runtime, tools } = pair();
  providers.codex = {
    id: "codex",
    detect: async () => info("codex", []),
    warms: () => true,
    open: () => {
      const m = { closed: false, texts: [] as string[] };
      made.push(m);
      return {
        turn: async (text, sink) => {
          m.texts.push(text);
          sink.text("Done.");
        },
        warm: async () => {
          if (retoolOnWarm) {
            retoolOnWarm = false;
            store.patchThread("t", { sidekick: "claude:claude-haiku-5-5" });
            void runtime.retool("t");
          }
        },
        settled: () => true,
        close: () => void (m.closed = true),
      };
    },
  };
  let said = "";
  const lead = fake("claude", async (o, _t, sink) => void (said = (await hand(tools, o, sink, "k1", { brief: "look" })).text));
  const live = () => [...(runtime as unknown as { live: Map<string, unknown> }).live.keys()].filter((k) => k.endsWith("#sidekick"));
  try {
    await runtime.send("t", "go");
    await until(() => made[0]?.closed === true, "the sidekick session opened for it is closed");
    assert.deepEqual(made[0].texts, [], "the replaced sidekick was never prompted");
    assert.deepEqual(live(), [], "no stale sidekick session remains live");
    assert.ok(store.timeline("t").some((x) => x.kind === "notice" && /The sidekick changed while/.test(x.text)), "notice posted");
    assert.match(said, /before the sidekick .* started on it/);
    assert.equal(rows(store.timeline("t")).at(-1)?.agent?.state, "stopped");
    runtime.shutdown();
  } finally {
    providers.codex = saved;
    lead.restore();
  }
});

test("retool: switching only the thread's model while a turn is still taking its snapshot stops the turn instead of closing its session underneath it", async () => {
  const made: { closed: boolean; texts: string[] }[] = [];
  const savedClaude = providers.claude;
  const savedCodex = providers.codex;
  const { store, runtime } = pair({ agent: "forge", model: "claude:claude-opus-5-5", sidekick: undefined });
  let retoolOnWarm = true;
  providers.claude = {
    id: "claude",
    detect: async () => info("claude", ["claude-opus-5-5"]),
    warms: () => true,
    open: () => {
      const m = { closed: false, texts: [] as string[] };
      made.push(m);
      return {
        turn: async (text, sink) => {
          m.texts.push(text);
          sink.text("Old turn.");
        },
        warm: async () => {
          if (retoolOnWarm) {
            retoolOnWarm = false;
            store.patchThread("t", { model: "codex:gpt-6.1-sol" });
            void runtime.retool("t");
          }
        },
        settled: () => true,
        close: () => void (m.closed = true),
      };
    },
  };
  providers.codex = {
    id: "codex",
    detect: async () => info("codex", ["gpt-6.1-sol"]),
    open: () => ({ close: () => {}, turn: async () => {} }),
  };
  try {
    await runtime.send("t", "go");
    await until(() => made[0]?.closed === true, "the old provider session is closed");
    assert.deepEqual(made[0].texts, [], "the old session was never prompted after the model switched");
    assert.ok(store.timeline("t").some((x) => x.kind === "notice" && /This session moved to/.test(x.text)), "switch notice posted");
    assert.notEqual(store.thread("t").status, "error", "turn stopped cleanly rather than crashing on a closed session");
    runtime.shutdown();
  } finally {
    providers.claude = savedClaude;
    providers.codex = savedCodex;
  }
});

test("sidekick: how fast it writes is said beside the lead's own while it does, and both stay on the session and its records after the turn", async () => {
  const stream = async (sink: TurnSink, words: string, n: number) => {
    for (let i = 0; i < n; i++) (sink.text(words), await tick(100));
  };
  const side = fake("codex", async (_o, _t, sink) => {
    sink.session("side-1");
    await stream(sink, "x".repeat(400), 14);
    sink.usage({ inputTokens: 10, outputTokens: 1500 });
  });
  const lead = fake("claude", async (o, _t, sink) => {
    await stream(sink, "y".repeat(40), 14);
    await hand(tools, o, sink, "k1", { brief: "Write a lot." });
    sink.text("Read it.");
    sink.usage({ inputTokens: 10, outputTokens: 300 });
  });
  const { store, runtime, tools } = pair();
  const seen: NonNullable<Thread["speed"]>[] = [];
  const off = store.on((e) => void (e.type === "thread" && e.thread.id === "t" && e.thread.status === "running" && e.thread.speed && seen.push(e.thread.speed)));
  try {
    await runtime.send("t", "go");
    const going = seen.find((x) => x.sidekick?.live)!;
    assert.ok(going, "the sidekick's figure is never said while it writes");
    assert.equal(going.live, undefined, "the lead is said to write while its sidekick does");
    assert.ok(going.tps > 0 && going.sidekick!.tps > going.tps * 4, `the two are one figure (${going.tps}, ${going.sidekick!.tps})`);
    assert.equal(speedShown(going), going.sidekick, "the line says whoever is writing");
    const now = store.thread("t").speed!;
    assert.ok(now.tps > 0 && now.sidekick!.tps > now.tps * 4 && !now.live && !now.sidekick!.live, JSON.stringify(now));
    assert.equal(speedShown(now), now, "after the turn the line says the lead's");
    const rec = store.usage(0).find((r) => r.agent === "sidekick")!;
    assert.equal(rec.during, 1);
    assert.equal(rec.turn, undefined, "a brief is no turn of the session's");
    assert.ok(rec.writing! > 1 && rec.wrote! > 1000 && rec.first !== undefined);
  } finally {
    off();
    lead.restore();
    side.restore();
  }
});

test("sidekick: a turn's speed begins without the lead's figure of the turn before, and the line keeps that one until something new is timed", async () => {
  const stream = async (sink: TurnSink, words: string, n: number) => {
    for (let i = 0; i < n; i++) (sink.text(words), await tick(100));
  };
  const side = fake("codex", async (_o, _t, sink) => {
    sink.session("side-1");
    await stream(sink, "x".repeat(400), 14);
    sink.usage({ inputTokens: 10, outputTokens: 1500 });
  });
  let n = 0;
  let mid: Thread["speed"];
  const lead = fake("claude", async (o, _t, sink) => {
    if (++n === 1) {
      await stream(sink, "y".repeat(40), 14);
      return void sink.usage({ inputTokens: 10, outputTokens: 140 });
    }
    sink.text("Go.");
    await hand(tools, o, sink, "k1", { brief: "Write a lot." });
    mid = store.thread("t").speed;
    sink.text("Done.");
    sink.usage({ inputTokens: 10, outputTokens: 300 });
  });
  const { store, runtime, tools } = pair();
  const seen: Thread["speed"][] = [];
  try {
    await runtime.send("t", "go");
    const first = store.thread("t").speed!;
    assert.ok(first.tps > 0 && first.turn === 1);
    store.on((e) => void (e.type === "thread" && e.thread.id === "t" && e.thread.status === "running" && seen.push(e.thread.speed)));
    await runtime.send("t", "again");
    assert.ok(seen.every(Boolean), "the line went blank as the turn began");
    assert.deepEqual(seen[0], first);
    const live = seen.find((x) => x?.sidekick?.live)!;
    assert.deepEqual([live.tps, live.turn], [0, 2], "the lead's figure of the turn before is said as this one's");
    assert.deepEqual([mid?.tps, mid?.turn, mid?.sidekick?.live], [0, 2, undefined]);
    assert.ok(mid!.sidekick!.tps > 0);
  } finally {
    lead.restore();
    side.restore();
  }
});

test("sidekick: one picked anew in the middle of a turn has its own speed, not that of the one before it", async () => {
  const stream = async (sink: TurnSink, words: string, n: number) => {
    for (let i = 0; i < n; i++) (sink.text(words), await tick(100));
  };
  const quick = fake("codex", async (_o, _t, sink) => {
    sink.session("s1");
    await stream(sink, "x".repeat(400), 14);
    sink.usage({ inputTokens: 10, outputTokens: 1500 });
  });
  const lead = fake("claude", async (o, _t, sink) => {
    if (o.model.includes("haiku")) {
      sink.session("h1");
      await stream(sink, "z".repeat(20), 14);
      return void sink.usage({ inputTokens: 10, outputTokens: 70 });
    }
    await hand(tools, o, sink, "k1", { brief: "One." });
    store.patchThread("t", { sidekick: "claude:claude-haiku-5" });
    await hand(tools, o, sink, "k2", { brief: "Two." });
    sink.usage({ inputTokens: 1, outputTokens: 300 });
  });
  const { store, runtime, tools } = pair();
  runtime.providerInfo = [info("claude", ["claude-opus-5-5", "claude-haiku-5"]), info("codex", ["gpt-6-luna"])];
  try {
    await runtime.send("t", "go");
    const s = store.thread("t").speed!.sidekick!;
    assert.equal(s.ref, "claude:claude-haiku-5");
    assert.ok(s.tps > 20 && s.tps < 100, `${s.tps}, of both together`);
    const its = speedInsight(store, "t").sidekick!;
    assert.deepEqual([its.model, Math.round(its.tps!), its.briefs], ["claude-haiku-5", s.tps, 1], "the pop-up and the line say two things");
  } finally {
    lead.restore();
    quick.restore();
  }
});

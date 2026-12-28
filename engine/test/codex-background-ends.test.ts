/*
  What a Codex session leaves in the background: a program it sent off with nohup or setsid carries the app server's own marker,
  and ends when the session closes, as an ACP agent's and OpenCode's server's do. Until then it's kept: the session isn't closed
  for idleness while it runs, nor reopened for a higher effort, as Claude Code keeps its effort while a task of its runs. Codex is
  a small Node script speaking its app server. Run with `npm test -w engine`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";

import { codexLooks, CodexServerSession } from "../src/providers/codex-server.ts";
import type { OpenOptions, TurnSink } from "../src/providers/types.ts";
import { noLeaks } from "./leaks.ts";

// Every test ends with no process of its own still running (leaks.ts); what left the tree is checked by its pid below.
noLeaks();

const sink = () =>
  ({
    text: () => {},
    reasoning: () => {},
    tool: () => {},
    plan: () => {},
    approve: async () => ({ allow: true }),
    ask: async () => null,
    propose: async () => ({ approve: true }),
    usage: () => {},
    session: () => {},
    notice: () => {},
    error: () => {},
    limited: () => {},
    withdraw: () => {},
  }) as unknown as TurnSink;

/**
  A Codex app server whose turn starts, as `start` says, a program that outlives the command: `nohup` (a shell sends it off and
  exits, so it's pid 1's), `setsid` (a session of its own, still the app server's child) or none. Each writes its pid to a file.
  `command` is a setsid inside a command Codex says it runs (item/started), whose shell stays a moment, then exits as the command
  completes, leaving it pid 1's. `terminals`: what it lists as running in the background.
*/
function codex(o: { start: ("nohup" | "setsid" | "command")[]; terminals?: unknown[] }) {
  const dir = mkdtempSync(join(tmpdir(), "lc-codex-bg-"));
  const file = join(dir, "codex");
  const idle = `${JSON.stringify(process.execPath)} -e "setTimeout(() => {}, 120000)"`;
  writeFileSync(file, `#!/usr/bin/env node
const { spawn } = require("child_process");
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
const note = (method, params) => send({ method, params: { threadId: "root", ...params } });
const dir = ${JSON.stringify(dir)};
const start = ${JSON.stringify(o.start)};
let buf = "";
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    if (m.method === "initialize") send({ id: m.id, result: {} });
    else if (m.method === "thread/start" || m.method === "thread/resume") send({ id: m.id, result: { thread: { id: "root" } } });
    else if (m.method === "thread/backgroundTerminals/list") send({ id: m.id, result: { data: ${JSON.stringify(o.terminals ?? [])} } });
    else if (m.method === "turn/start") {
      send({ id: m.id, result: { turn: { id: "t1" } } });
      note("turn/started", { turn: { id: "t1" } });
      if (start.includes("nohup")) spawn("/bin/sh", ["-c", ${JSON.stringify(`nohup ${idle} >/dev/null 2>&1 & echo $! > `)} + JSON.stringify(dir + "/nohup.pid")], { stdio: "ignore" });
      if (start.includes("setsid")) {
        const c = spawn(process.execPath, ["-e", "setTimeout(() => {}, 120000)"], { detached: true, stdio: "ignore" });
        c.unref();
        require("fs").writeFileSync(dir + "/setsid.pid", String(c.pid));
      }
      if (start.includes("command")) {
        note("item/started", { turnId: "t1", item: { id: "c1", type: "commandExecution", command: "setsid sleep 307 &", status: "inProgress" } });
        const shell = spawn(process.execPath, ["-e", ${JSON.stringify(`const c = require("child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 120000)"], { detached: true, stdio: "ignore" }); c.unref(); require("fs").writeFileSync(process.argv[1], String(c.pid)); setTimeout(() => {}, 1500);`)}, dir + "/command.pid"], { stdio: "ignore" });
        shell.on("exit", () => {
          note("item/completed", { turnId: "t1", item: { id: "c1", type: "commandExecution", command: "setsid sleep 307 &", status: "completed", exitCode: 0 } });
          note("turn/completed", { turn: { id: "t1", status: "completed", items: [] } });
        });
      } else note("turn/completed", { turn: { id: "t1", status: "completed", items: [] } });
    }
    else if (m.id !== undefined && m.method) send({ id: m.id, result: {} });
  }
});
`, { mode: 0o755 });
  // Its own CODEX_HOME, so the person's config.toml isn't read.
  const env = { ...process.env, LINER_BIN_CODEX: file, CODEX_HOME: mkdtempSync(join(tmpdir(), "lc-codex-bg-home-")) };
  const open = (effort = "medium") => {
    const s = new CodexServerSession({ cwd: mkdtempSync(join(tmpdir(), "lc-codex-bg-cwd-")), model: "default", effort, access: "edits", soul: "", guard: true, env } as OpenOptions);
    s.listWait = 2000;
    return s;
  };
  /** The pid a program wrote, once it has. */
  const pid = async (kind: "nohup" | "setsid" | "command") => {
    const f = join(dir, `${kind}.pid`);
    for (const end = Date.now() + 5000; Date.now() < end; await new Promise((r) => setTimeout(r, 25))) if (existsSync(f) && readFileSync(f, "utf8").trim()) return Number(readFileSync(f, "utf8").trim());
    throw new Error(`the ${kind} program never started`);
  };
  return { open, pid };
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};
const kill = (pid: number) => {
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // gone
  }
};

test("A program a Codex session sent to the background with nohup or setsid ends when the session closes", { skip: process.platform === "win32" }, async () => {
  const { open, pid } = codex({ start: ["nohup", "setsid"] });
  const s = open();
  await s.turn("Start the dev server and leave it running", sink(), new AbortController().signal);
  const nohup = await pid("nohup");
  const setsid = await pid("setsid");
  try {
    assert.ok(alive(nohup) && alive(setsid), "both outlive the command that started them");
    await s.close();
    assert.equal(alive(nohup), false, "the one sent off with nohup, pid 1's by now, ended with the session");
    assert.equal(alive(setsid), false, "the one in a session of its own ended with the session");
  } finally {
    kill(nohup);
    kill(setsid);
  }
});

test("A Codex session isn't closed for idleness or reopened for a higher effort while a program it sent off with nohup still runs", { skip: process.platform === "win32" }, async () => {
  const { open, pid } = codex({ start: ["nohup"] });
  const s = open("medium");
  await s.turn("Start the dev server and leave it running", sink(), new AbortController().signal);
  const nohup = await pid("nohup");
  try {
    assert.equal(await s.settled(), false, "an idle close would end it, so the session stays");
    assert.equal(await s.update({ model: "default", effort: "xhigh", access: "edits" }), true, "the higher effort is held rather than reopened");
    assert.equal(s.owes(), true, "and owed for once nothing runs");
    assert.ok(alive(nohup), "it still runs");
    kill(nohup);
    for (const end = Date.now() + 3000; alive(nohup) && Date.now() < end; ) await new Promise((r) => setTimeout(r, 25));
    assert.equal(await s.settled(), true, "with it gone, the session may close for idleness");
    assert.equal(await s.update({ model: "default", effort: "xhigh", access: "edits" }), false, "and the owed effort reopens it");
  } finally {
    kill(nohup);
    await s.close();
  }
});

test("A Codex session isn't reopened for a higher effort while Codex lists a command of its running in the background", async () => {
  const { open } = codex({ start: [], terminals: [{ id: "bg1", command: "npm run dev" }] });
  const s = open("medium");
  await s.turn("Start the dev server", sink(), new AbortController().signal);
  try {
    assert.equal(await s.update({ model: "default", effort: "xhigh", access: "edits" }), true, "held, as Claude Code keeps its effort while a task runs");
    assert.equal(s.owes(), true);
  } finally {
    await s.close();
  }
});

test("A program a Codex command sent off with setsid ends with the session, and keeps it open meanwhile, though its environment can't be read", { skip: process.platform === "win32" }, async () => {
  // As Apple's own programs are on macOS: `ps -E` shows no environment for them, and Codex hands its commands no marker file.
  const { marked, every } = codexLooks;
  codexLooks.marked = async () => new Set<number>();
  codexLooks.every = 200;
  const { open, pid } = codex({ start: ["command"] });
  const s = open();
  let stray = 0;
  try {
    await s.turn("Start the dev server and leave it running", sink(), new AbortController().signal);
    stray = await pid("command");
    assert.ok(alive(stray), "it outlives the command that started it");
    assert.equal(await s.settled(), false, "seen below the app server while the command ran, it keeps the session open");
    await s.close();
    assert.equal(alive(stray), false, "and ends with the session");
  } finally {
    codexLooks.marked = marked;
    codexLooks.every = every;
    if (stray) kill(stray);
    await s.close();
  }
});

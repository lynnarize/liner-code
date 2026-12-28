/*
  What Claude Code sends off from its tree (`nohup … &`, setsid) ends when the session closes, as a Codex, ACP or OpenCode
  session's does: left running, nothing would end it, and an orderly quit drops the marker folder the next engine's sweep would
  find it by. Until then it's kept: the session isn't closed for idleness while it runs. Claude Code here is a small Node script,
  started through the driver's own marked spawn, for the SDK stand-in. Run with `npm test -w engine`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { SpawnOptions } from "@anthropic-ai/claude-agent-sdk";
import { claude, claudeLooks } from "../src/providers/claude.ts";
import { opts, recorder, result, standIn, until, type Stand } from "./claude-sdk-stand-in.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();

const skip = process.platform === "win32";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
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
async function gone(pid: number, ms = 6000) {
  for (const end = Date.now() + ms; alive(pid) && Date.now() < end; ) await wait(25);
  return !alive(pid);
}
async function pidIn(file: string) {
  for (const end = Date.now() + 10_000; Date.now() < end; await wait(25)) if (existsSync(file) && /^\d+\s*$/.test(readFileSync(file, "utf8"))) return Number(readFileSync(file, "utf8"));
  throw new Error(`no pid in ${file}`);
}

/**
  Starts "Claude Code" for the stand-in query `q` as the SDK would, through the driver's spawnClaudeCodeProcess: it runs `shell`
  (with $OUT, a file for a pid) and stays up until it's ended. Its environment is the query's, the run's marker among it.
*/
function claudeCode(q: Stand, shell: string) {
  const dir = mkdtempSync(join(tmpdir(), "lc-claude-left-"));
  const out = join(dir, "pid");
  const script = `require("child_process").spawn("/bin/sh", ["-c", ${JSON.stringify(shell)}], { stdio: "ignore", env: { ...process.env, OUT: ${JSON.stringify(out)} } }); setInterval(() => {}, 1000);`;
  const spawn = q.options.spawnClaudeCodeProcess as (s: SpawnOptions) => { pid?: number };
  const env = { ...process.env, ...(q.options.env as Record<string, string>) };
  const child = spawn({ command: process.execPath, args: ["-e", script], cwd: dir, env, signal: new AbortController().signal } as SpawnOptions);
  return { out, pid: child.pid! };
}

/** A program sent off with nohup: the shell that started it exits at once, so it's pid 1's. */
const NOHUP = `/usr/bin/nohup ${JSON.stringify(process.execPath)} -e "setInterval(() => {}, 1000)" >/dev/null 2>&1 & echo $! > "$OUT"`;

const bash = (id: string) => ({ type: "assistant", parent_tool_use_id: null, uuid: `a-${id}`, session_id: "s", message: { id: `m-${id}`, model: "claude-opus-5-5", content: [{ type: "tool_use", id, name: "Bash", input: { command: "npm run dev &" } }] } });
const done = (id: string) => ({ type: "user", parent_tool_use_id: null, uuid: `u-${id}`, session_id: "s", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "started" }] } });
const init = { type: "system", subtype: "init", permissionMode: "acceptEdits", uuid: "i", session_id: "s" };

test("A program Claude Code sent off with nohup ends when the session closes", { skip }, async () => {
  const { made, restore } = standIn();
  let stray = 0;
  let code = 0;
  try {
    const s = claude.open(opts());
    const turn = s.turn("Start the dev server and leave it running", recorder().sink, new AbortController().signal);
    await until(() => made[0]?.sent.length === 1, "your message went");
    const q = made[0];
    const cc = claudeCode(q, NOHUP);
    code = cc.pid;
    stray = await pidIn(cc.out);
    q.emit(init);
    q.emit(result({ user_message_uuids: [q.sent[0].uuid] }));
    await turn;
    assert.ok(alive(stray), "it outlives the command that started it");
    await s.close();
    assert.equal(await gone(stray), true, "pid 1's by now, it ended with the session");
  } finally {
    restore();
    if (stray) kill(stray);
    if (code) kill(code);
  }
});

test("A Claude session isn't closed for idleness while a program it sent off with nohup still runs, and may be once it has ended", { skip }, async () => {
  const { made, restore } = standIn();
  let stray = 0;
  let code = 0;
  const s = claude.open(opts());
  try {
    const turn = s.turn("Start the dev server and leave it running", recorder().sink, new AbortController().signal);
    await until(() => made[0]?.sent.length === 1, "your message went");
    const q = made[0];
    const cc = claudeCode(q, NOHUP);
    code = cc.pid;
    stray = await pidIn(cc.out);
    q.emit(init);
    q.emit(result({ user_message_uuids: [q.sent[0].uuid] }));
    await turn;
    assert.equal(await s.settled!(), false, "an idle close would end it, so the session stays");
    assert.ok(alive(stray), "it still runs");
    kill(stray);
    assert.equal(await gone(stray, 3000), true);
    assert.equal(await s.settled!(), true, "with it gone, the session may close for idleness");
  } finally {
    restore();
    await s.close();
    if (stray) kill(stray);
    if (code) kill(code);
  }
});

test("A program a Claude Code command sent off ends with the session, and keeps it open meanwhile, though its environment can't be read", { skip }, async () => {
  // As Apple's own programs are on macOS: `ps -E` shows no environment for them, and one that closed the marker file isn't found by it.
  const { marked, every } = claudeLooks;
  claudeLooks.marked = async () => new Set<number>();
  claudeLooks.every = 100;
  const { made, restore } = standIn();
  let stray = 0;
  let code = 0;
  const s = claude.open(opts());
  try {
    const turn = s.turn("Start the dev server and leave it running", recorder().sink, new AbortController().signal);
    await until(() => made[0]?.sent.length === 1, "your message went");
    const q = made[0];
    q.emit(init);
    q.emit(bash("dev"));
    // The command's shell stays a moment with the program below it, then exits as the command completes, leaving it pid 1's.
    const cc = claudeCode(q, `${JSON.stringify(process.execPath)} -e "setInterval(() => {}, 1000)" >/dev/null 2>&1 & echo $! > "$OUT"; /bin/sleep 1`);
    code = cc.pid;
    stray = await pidIn(cc.out);
    const left = Date.now() + 1500;
    while (Date.now() < left) await wait(50);
    q.emit(done("dev"));
    q.emit(result({ user_message_uuids: [q.sent[0].uuid] }));
    await turn;
    assert.ok(alive(stray), "it outlives the command that started it");
    assert.equal(await s.settled!(), false, "seen below Claude Code while the command ran, it keeps the session open");
    await s.close();
    assert.equal(await gone(stray), true, "and ends with the session");
  } finally {
    claudeLooks.marked = marked;
    claudeLooks.every = every;
    restore();
    await s.close();
    if (stray) kill(stray);
    if (code) kill(code);
  }
});

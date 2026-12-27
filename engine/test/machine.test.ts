/*
  The Mac's load and what Liner Code runs on it (engine/src/machine.ts): when memory, disk or the processors are short enough
  to warn about, how `ps` is read, and which of the engine's children are listed as agent tools under What's running.
  Run with `node --test engine/test/machine.test.ts`.
*/
import assert from "node:assert/strict";
import { test } from "node:test";
import { agentProcesses, agentRows, cpuBetween, cpuTimes, cpuWatch, loadWarn, machineLoad, machineLoadNow, macFree, marksIn, parsePs, toolOfCommand } from "../src/machine.ts";

const GB = 1024 ** 3;
const calm = { memFreeBytes: 6 * GB, memTotalBytes: 16 * GB, diskFreeBytes: 100 * GB, diskTotalBytes: 500 * GB, load1: 2, cpus: 10 };

test("A Mac with room to spare is warned about nothing", () => {
  assert.equal(loadWarn(calm), undefined);
});

test("Memory is short under 1 GB free, and under 8% of it free", () => {
  assert.equal(loadWarn({ ...calm, memFreeBytes: 0.9 * GB }), "memory");
  // 1.2 GB of 16 is 7.5%: over a gigabyte, still short.
  assert.equal(loadWarn({ ...calm, memFreeBytes: 1.2 * GB }), "memory");
  assert.equal(loadWarn({ ...calm, memFreeBytes: 1.4 * GB }), undefined);
});

test("The disk is short under 5 GB free, and under 5% of it free", () => {
  assert.equal(loadWarn({ ...calm, diskFreeBytes: 4 * GB }), "disk");
  assert.equal(loadWarn({ ...calm, diskFreeBytes: 24 * GB }), "disk");
  assert.equal(loadWarn({ ...calm, diskFreeBytes: 26 * GB }), undefined);
});

test("The processors are short when the last minute's load is more than half again their number", () => {
  assert.equal(loadWarn({ ...calm, load1: 15 }), undefined);
  assert.equal(loadWarn({ ...calm, load1: 15.1 }), "cpu");
});

test("Memory is warned about first, then disk, then the processors", () => {
  assert.equal(loadWarn({ ...calm, memFreeBytes: 0.5 * GB, diskFreeBytes: 1 * GB, load1: 40 }), "memory");
  assert.equal(loadWarn({ ...calm, diskFreeBytes: 1 * GB, load1: 40 }), "disk");
});

test("A disk that couldn't be read (no total) is never warned about", () => {
  assert.equal(loadWarn({ ...calm, diskFreeBytes: 0, diskTotalBytes: 0 }), undefined);
});

test("A Mac's free memory is the share macOS itself counts as free, not its free pages alone", () => {
  assert.equal(macFree("37\n", 16 * GB), Math.round(16 * GB * 0.37));
  assert.equal(macFree("", 16 * GB), undefined);
  assert.equal(macFree("sysctl: unknown oid", 16 * GB), undefined);
  assert.equal(macFree("140", 16 * GB), undefined);
});

test("The load read on this machine has every figure and warns only by the rules", async () => {
  const l = await machineLoad();
  assert.ok(l.memTotalBytes > 0 && l.memFreeBytes >= 0 && l.memFreeBytes <= l.memTotalBytes);
  assert.ok(l.cpus >= 1);
  assert.equal(l.warn, loadWarn(l));
});

test("How much of the processors is in use is what they worked between two looks, over all of them, in whole percent", () => {
  const core = (user: number, sys: number, idle: number) => ({ times: { user, nice: 0, sys, idle, irq: 0 } });
  const before = cpuTimes([core(100, 50, 850), core(0, 0, 1000)]);
  assert.deepEqual(before, { busy: 150, all: 2000 });
  assert.equal(cpuBetween(before, cpuTimes([core(180, 70, 850), core(20, 0, 1080)])), 60);
  assert.equal(cpuBetween(before, cpuTimes([core(100, 50, 950), core(0, 0, 1100)])), 0);
  assert.equal(cpuBetween(before, before), undefined, "clocks that didn't move say it is idle");
  // A processor taken away between the two looks leaves less time than there was: nothing can be said of it.
  assert.equal(cpuBetween(before, cpuTimes([core(200, 50, 950)])), undefined);
});

/** The processors' watch over a made-up clock and count: `use` is how busy they are from now on, in percent. */
function processors(use = 50) {
  const at = { ms: 0, busy: 0, all: 0, use, waits: 0, reads: 0 };
  const go = (ms: number) => ((at.ms += ms), (at.all += ms), (at.busy += (ms * at.use) / 100));
  const look = cpuWatch(() => (at.reads++, { busy: at.busy, all: at.all }), () => at.ms, async (ms) => void (at.waits++, go(ms)));
  return { at, go, look };
}

test("The first look at the processors counts over a short moment, and the next ones since the last, without waiting", async () => {
  const { at, go, look } = processors(40);
  go(60_000);
  at.use = 80;
  assert.equal(await look(), 80, "the first look says how busy they were since the computer started");
  assert.equal(at.waits, 1);
  at.use = 25;
  go(4000);
  assert.equal(await look(), 25);
  assert.equal(at.waits, 1, "a look a few seconds after the last waits all the same");
});

test("A look long after the last counts anew, so it says how it is now and not how the last hour was", async () => {
  const { at, go, look } = processors(10);
  await look();
  go(3_600_000);
  at.use = 90;
  assert.equal(await look(), 90);
  assert.equal(at.waits, 2);
});

test("Two windows that ask at once get one look, and one that asks right after it the same answer", async () => {
  const { at, go, look } = processors(30);
  assert.deepEqual(await Promise.all([look(), look()]), [30, 30]);
  assert.equal(at.waits, 1);
  const reads = at.reads;
  go(100);
  assert.equal(await look(), 30, "a tenth of a second is counted as if it said something");
  assert.equal(at.reads, reads);
});

test("The load the app asks for has the processors' use in percent, and the load a team or an agent asks for never waits for it", async () => {
  const l = await machineLoadNow();
  assert.ok(Number.isInteger(l.cpuUse) && l.cpuUse! >= 0 && l.cpuUse! <= 100, `${l.cpuUse}`);
  assert.equal("cpuUse" in (await machineLoad()), false);
});

test("ps lines are read with rss in KB, a comma for a decimal point, and ended processes left out", () => {
  const out = [
    "  101     1   0.0  20480   501 Ss   /Applications/Liner Code.app/Contents/MacOS/Liner Code",
    "  202   101  12,5 409600   501 S    /usr/local/bin/node /Users/me/.npm/claude-code/cli.js --output-format stream-json",
    "  303   202   0.0      0   501 Z    (git)",
    "garbage",
    "",
  ].join("\n");
  assert.deepEqual(parsePs(out), [
    { pid: 101, ppid: 1, cpu: 0, memBytes: 20480 * 1024, uid: 501, command: "/Applications/Liner Code.app/Contents/MacOS/Liner Code" },
    { pid: 202, ppid: 101, cpu: 12.5, memBytes: 409600 * 1024, uid: 501, command: "/usr/local/bin/node /Users/me/.npm/claude-code/cli.js --output-format stream-json" },
  ]);
});

test("Each agent tool is known by its command line, and OpenCode's shared server apart from its agent", () => {
  assert.equal(toolOfCommand("/Users/me/.local/bin/claude --output-format stream-json --verbose"), "Claude Code");
  assert.equal(toolOfCommand("node /opt/homebrew/lib/node_modules/@anthropic-ai/claude-code/cli.js"), "Claude Code");
  assert.equal(toolOfCommand("/opt/homebrew/bin/codex app-server -c model=\"gpt-5\""), "Codex");
  assert.equal(toolOfCommand("/opt/homebrew/bin/opencode serve --stdio --port 0 --hostname 127.0.0.1"), "OpenCode server");
  assert.equal(toolOfCommand("/opt/homebrew/bin/opencode acp"), "OpenCode");
  assert.equal(toolOfCommand("/usr/bin/python3 /Users/me/.local/bin/hermes acp"), "Hermes");
  assert.equal(toolOfCommand("/Users/me/.local/bin/agy acp"), "Antigravity CLI");
  assert.equal(toolOfCommand("cursor-agent acp"), "Cursor");
  assert.equal(toolOfCommand("grok agent stdio"), "Grok Build");
  assert.equal(toolOfCommand("/usr/bin/git status --porcelain"), undefined);
  assert.equal(toolOfCommand("/bin/zsh -l"), undefined);
  // A name inside another word isn't the tool.
  assert.equal(toolOfCommand("/usr/bin/claudette run"), undefined);
});

test("Markers are read from ps -E's words and from /proc's environ alike", () => {
  assert.deepEqual(marksIn("/opt/homebrew/bin/codex app-server PATH=/usr/bin LINER_THREAD_ID=t_42 HOME=/Users/me"), { thread: "t_42" });
  assert.deepEqual(marksIn("PATH=/usr/bin\0LINER_RUN_ID=abc123\0LINER_THREAD_ID=t_7\0"), { thread: "t_7", run: "abc123" });
  assert.deepEqual(marksIn("/bin/zsh -l"), {});
});

test("What's running lists the engine's agent tools with what they started counted in, and the engine last, not stoppable", () => {
  const rows = parsePs(
    [
      "  100     1   1.0  100000   501 S    node engine/src/main.ts",
      "  200   100  10.0  300000   501 S    /Users/me/.local/bin/claude --output-format stream-json",
      "  210   200   5.0  200000   501 S    node /Users/me/p/node_modules/.bin/vite",
      "  211   210   2.5   50000   501 S    esbuild --service",
      "  300   100   0.4   90000   501 S    /opt/homebrew/bin/opencode serve --stdio --port 0",
      "  400   100   0.0   10000   501 S    /usr/bin/git status",
      "  500   100   0.0   10000   501 S    /bin/zsh -l",
      "  600   100   3.0  120000   501 S    /opt/homebrew/bin/gemini --experimental-acp",
      "  700     1  50.0  900000   501 S    /Users/me/.local/bin/claude",
    ].join("\n"),
  );
  const marks = new Map([
    [200, { thread: "t1", run: "r1" }],
    [500, { thread: "t1" }],
    [600, { thread: "t2", run: "r2" }],
  ]);
  const got = agentRows(rows, 100, marks, { titleOf: (id) => (id === "t1" ? "Fix the tide time after midnight" : undefined), toolOf: (id) => (id === "t2" ? "Gemini CLI" : undefined), sessionsOn: () => 2 });
  assert.deepEqual(got, [
    { pid: 200, tool: "Claude Code", label: "Fix the tide time after midnight", threadId: "t1", cpu: 17.5, memBytes: 550000 * 1024, stoppable: true },
    { pid: 300, tool: "OpenCode server", label: "2 sessions", cpu: 0.4, memBytes: 90000 * 1024, stoppable: true },
    { pid: 600, tool: "Gemini CLI", label: "A session", threadId: "t2", cpu: 3, memBytes: 120000 * 1024, stoppable: true },
    { pid: 100, tool: "Liner engine", label: "this Mac", cpu: 1, memBytes: 100000 * 1024, stoppable: false },
  ]);
});

test("An agent you added is named for its program when the runtime doesn't say", () => {
  const rows = parsePs(["  100     1   0.0  1000   501 S    node main.ts", "  600   100   0.0  1000   501 S    /usr/local/bin/node /Users/me/.npm/_npx/kimi-acp/dist/index.js --acp"].join("\n"));
  const got = agentRows(rows, 100, new Map([[600, { run: "r" }]]));
  assert.equal(got[0].tool, "kimi-acp");
  assert.equal(got[0].label, "Started by Liner Code");
});

test("What's running read on this machine always ends with the engine itself", async () => {
  const got = await agentProcesses();
  const me = got.at(-1)!;
  assert.equal(me.pid, process.pid);
  assert.equal(me.stoppable, false);
  assert.ok(me.memBytes > 0);
});

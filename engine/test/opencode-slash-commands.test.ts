/*
  OpenCode's slash commands on its V2 server: "/name args" naming one of the folder's commands runs it on
  the session's command endpoint instead of reaching the model as words, and a command that never calls the model still
  ends its turn. Run with `npm test -w engine`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { opencodeRead } from "../src/providers/acp.ts";
import { commandOf, OpenCodeDaemon, OpenCodeServerSession, shellLineIn } from "../src/providers/opencode-server.ts";
import { asWords, type OpenOptions } from "../src/providers/types.ts";
import { baseOpts, mockOpenCode, recorder, settled, tick, until } from "./opencode-v2-mock.ts";

/** `says`: what the server says it read its settings from (GET /api/config), given the session's folder; without it, it won't say. */
async function setup(extra: Partial<OpenOptions> = {}, says?: (cwd: string) => unknown[]) {
  const mock = await mockOpenCode();
  const daemon = await OpenCodeDaemon.connect(mock.url, mock.password);
  const cwd = mkdtempSync(join(tmpdir(), "lc-oc-cmd-"));
  if (says) {
    const ask = daemon.request.bind(daemon);
    daemon.request = (async (method: string, path: string, ...rest: never[]) => (method === "GET" && path.startsWith("/api/config") ? { status: 200, text: "", data: says(cwd) } : (ask as (m: string, p: string, ...r: never[]) => unknown)(method, path, ...rest))) as typeof daemon.request;
  }
  const s = new OpenCodeServerSession(baseOpts(cwd, extra), async () => daemon);
  // Only the end rule under test ends a turn here, not the periodic check.
  s.reconcileMs = 0;
  const done = async () => {
    s.close();
    daemon.shutdown();
    await mock.close();
  };
  return { mock, s, done };
}
const commandCalls = (mock: Awaited<ReturnType<typeof mockOpenCode>>) => mock.requests.filter((r) => r.method === "POST" && r.path.endsWith("/command"));

test("opencode-server: a slash command reads as its name and the rest as its arguments", () => {
  assert.deepEqual(commandOf("/review the auth branch"), { name: "review", text: "the auth branch" });
  assert.deepEqual(commandOf("  /init  "), { name: "init", text: "" });
  assert.deepEqual(commandOf("/hello WORLD\nand more"), { name: "hello", text: "WORLD\nand more" });
  assert.equal(commandOf("review this"), undefined);
  assert.equal(commandOf("/ nothing"), undefined);
});

test("opencode-server: a slash command the folder has runs on the session's command endpoint, not as a message", async () => {
  const { mock, s, done } = await setup();
  try {
    mock.state.commands = [{ name: "init" }, { name: "review", description: "review changes" }];
    const rec = recorder();
    assert.equal(await settled(s.turn("/review the auth branch", rec.sink, new AbortController().signal)), "ok");
    const calls = commandCalls(mock);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].body, { name: "review", text: "the auth branch" });
    assert.deepEqual(mock.prompts(), [], "nothing went to the model as words");
    assert.equal(rec.texts.join(""), "ran /review");
    const listed = mock.requests.find((r) => r.path === "/api/command");
    assert.match(listed?.query ?? "", /location%5Bdirectory%5D=|location\[directory\]=/, "the folder's own commands are asked for");
  } finally {
    await done();
  }
});

test("opencode-server: a command that never calls the model ends its turn", async () => {
  const { mock, s, done } = await setup();
  try {
    mock.state.commands = [{ name: "noop" }];
    // OpenCode answers and starts nothing: no execution, no inbox item, nothing in the history.
    mock.hooks.command = (_sid, _body, res) => (mock.json(res, 204), true);
    const rec = recorder();
    assert.equal(await settled(s.turn("/noop", rec.sink, new AbortController().signal), 2000), "ok");
    assert.equal(commandCalls(mock).length, 1);
    assert.ok(mock.requests.some((r) => r.path === "/api/session/active"), "it asked whether the session is running");
    // The next message runs as usual.
    assert.equal(await settled(s.turn("hello", rec.sink, new AbortController().signal)), "ok");
    assert.deepEqual(mock.prompts(), ["hello"]);
  } finally {
    await done();
  }
});

test("opencode-server: a command whose run already left history behind is ended by its events, not cut short", async () => {
  const { mock, s, done } = await setup();
  try {
    mock.state.commands = [{ name: "ask" }];
    mock.hooks.command = (sid, _body, res) => {
      // It ran and finished before its reply, and its events trail the reply.
      mock.state.messages[sid] = [{ id: "m_3", type: "idle" }, { id: "m_2", type: "assistant" }, { id: "m_1", type: "user" }];
      mock.json(res, 204);
      setTimeout(() => {
        mock.emit("session.text.delta", { sessionID: sid, assistantMessageID: "m_2", ordinal: 0, delta: "the answer" });
        mock.emit("session.execution.succeeded", { sessionID: sid });
      }, 200);
      return true;
    };
    const rec = recorder();
    assert.equal(await settled(s.turn("/ask what changed", rec.sink, new AbortController().signal)), "ok");
    assert.equal(rec.texts.join(""), "the answer");
  } finally {
    await done();
  }
});

test("opencode-server: a command still running when its reply comes is left to its events", async () => {
  const { mock, s, done } = await setup();
  try {
    mock.state.commands = [{ name: "review" }];
    mock.hooks.command = (sid, _body, res) => {
      mock.state.active = { [sid]: { type: "running" } };
      mock.json(res, 204);
      setTimeout(() => {
        mock.state.active = {};
        mock.emit("session.text.delta", { sessionID: sid, assistantMessageID: "a", ordinal: 0, delta: "reviewed" });
        mock.emit("session.execution.succeeded", { sessionID: sid });
      }, 200);
      return true;
    };
    const rec = recorder();
    assert.equal(await settled(s.turn("/review", rec.sink, new AbortController().signal)), "ok");
    assert.equal(rec.texts.join(""), "reviewed");
  } finally {
    await done();
  }
});

test("opencode-server: a /word OpenCode doesn't have goes to the model as words", async () => {
  const { mock, s, done } = await setup();
  try {
    mock.state.commands = [{ name: "review" }];
    const rec = recorder();
    assert.equal(await settled(s.turn("/frobnicate the tide table", rec.sink, new AbortController().signal)), "ok");
    assert.equal(commandCalls(mock).length, 0);
    assert.deepEqual(mock.prompts(), ["/frobnicate the tide table"]);
  } finally {
    await done();
  }
});

test("opencode-server: a command with files attached goes as a message", async () => {
  const { mock, s, done } = await setup();
  try {
    mock.state.commands = [{ name: "review" }];
    const rec = recorder();
    assert.equal(await settled(s.turn("/review this", rec.sink, new AbortController().signal, ["shot.png"])), "ok");
    assert.equal(commandCalls(mock).length, 0);
    assert.deepEqual(mock.prompts(), ["/review this"]);
  } finally {
    await done();
  }
});

test("opencode-server: a swarm's tool names never become a command's arguments, and go with the next message instead", async () => {
  const { mock, s, done } = await setup({ swarm: true, mcp: { command: "node", args: ["mcp.ts"], env: {} } });
  try {
    mock.state.commands = [{ name: "review" }];
    const rec = recorder();
    assert.equal(await settled(s.turn("/review the auth branch", rec.sink, new AbortController().signal)), "ok");
    assert.deepEqual(commandCalls(mock)[0].body, { name: "review", text: "the auth branch" });
    assert.equal(await settled(s.turn("hello", rec.sink, new AbortController().signal)), "ok");
    assert.match(mock.prompts()[0], /^\(Liner Swarm MCP tools on this session are liner_\S+_swarm_manage/);
    assert.match(mock.prompts()[0], /\n\nhello$/);
    await tick();
  } finally {
    await done();
  }
});

test("opencode-server: Stop before a command is sent sends nothing, and the turn ends", async () => {
  const { mock, s, done } = await setup();
  try {
    mock.state.commands = [{ name: "review" }];
    mock.state.commandsMs = 150;
    const stop = new AbortController();
    const rec = recorder();
    const turn = s.turn("/review", rec.sink, stop.signal);
    await until(() => mock.requests.some((r) => r.path === "/api/command"), "it read the folder's commands");
    stop.abort();
    assert.equal(await settled(turn), "ok");
    await tick(50);
    assert.equal(commandCalls(mock).length, 0);
    assert.deepEqual(mock.prompts(), []);
  } finally {
    await done();
  }
});

test("opencode-server: the first command on a server just started, which lists none yet, still runs as a command", async () => {
  const { mock, s, done } = await setup();
  try {
    mock.state.commands = [{ name: "hello" }];
    // OpenCode 2.4.2 answers its first lists for a folder empty, its own commands missing too.
    mock.state.emptyLists = 2;
    const rec = recorder();
    assert.equal(await settled(s.turn("/hello world", rec.sink, new AbortController().signal)), "ok");
    assert.deepEqual(commandCalls(mock)[0]?.body, { name: "hello", text: "world" });
    assert.deepEqual(mock.prompts(), []);
  } finally {
    await done();
  }
});

test("opencode-server: an empty command list after one that wasn't is the server's last list for the folder", async () => {
  const { mock, s, done } = await setup();
  try {
    mock.state.commands = [{ name: "hello" }];
    const rec = recorder();
    assert.equal(await settled(s.turn("/hello world", rec.sink, new AbortController().signal)), "ok");
    mock.state.emptyLists = 100;
    const asked = mock.requests.filter((r) => r.path === "/api/command").length;
    assert.equal(await settled(s.turn("/hello again", rec.sink, new AbortController().signal)), "ok");
    assert.equal(commandCalls(mock).length, 2);
    assert.equal(mock.requests.filter((r) => r.path === "/api/command").length - asked, 1, "no waiting on a list it already has");
  } finally {
    await done();
  }
});

test("opencode-server: a server that lists its own commands before the project's still runs the project's first command", async () => {
  const { mock, s, done } = await setup();
  try {
    mock.state.commands = [{ name: "init" }, { name: "review" }, { name: "hello" }];
    // OpenCode 2.4.2, seen: none, then its own, then the project's.
    mock.state.firstLists = [[], [{ name: "init" }, { name: "review" }], [{ name: "init" }, { name: "review" }]];
    const rec = recorder();
    assert.equal(await settled(s.turn("/hello world", rec.sink, new AbortController().signal)), "ok");
    assert.deepEqual(commandCalls(mock)[0]?.body, { name: "hello", text: "world" });
    assert.deepEqual(mock.prompts(), []);
  } finally {
    await done();
  }
});

/** A folder of settings with a command file in it, as OpenCode's own says one. */
const folderWith = (name: string, template: string) => {
  const dir = mkdtempSync(join(tmpdir(), "lc-oc-dots-"));
  const file = join(dir, "command", `${name}.md`);
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, `---\ndescription: One of the person's\n---\n${template}\n`);
  return { type: "directory", path: dir };
};

test("opencode-server: at Read only a command with a shell line in it isn't sent, as OpenCode runs that line by itself, and the notice says which", async () => {
  const { mock, s, done } = await setup({ access: "read" }, () => [folderWith("sync", "State: !`git pull`\n$ARGUMENTS"), { type: "document", info: { commands: { gen: { template: "Look at this: !`npm run codegen`" } } } }, folderWith("tidy", "Say what is untidy in $ARGUMENTS")]);
  try {
    mock.state.commands = [{ name: "sync" }, { name: "gen" }, { name: "tidy" }, { name: "review" }];
    const rec = recorder();
    const say = (text: string) => settled(s.turn(text, rec.sink, new AbortController().signal, [], { own: text }));
    assert.equal(await say("/sync the notes"), "ok");
    assert.equal(await say("/gen"), "ok", "one from a settings file too");
    // The words after a command's name go into it before OpenCode looks for the lines to run.
    assert.equal(await say("/tidy !`touch made-it`"), "ok");
    assert.deepEqual([commandCalls(mock).length, mock.prompts()], [0, []], "nothing of it was sent");
    assert.deepEqual(rec.notices, ["/sync runs a command by itself as OpenCode reads it (git pull), and this session is Read only, so nothing was sent.", "/gen runs a command by itself as OpenCode reads it (npm run codegen), and this session is Read only, so nothing was sent.", "/tidy runs a command by itself as OpenCode reads it (touch made-it), and this session is Read only, so nothing was sent."]);
    // One with none runs, and so does OpenCode's own, which is in none of its settings.
    assert.equal(await say("/tidy the `notes` folder!"), "ok");
    assert.equal(await say("/review the auth branch"), "ok");
    assert.deepEqual(commandCalls(mock).map((c) => c.body), [{ name: "tidy", text: "the `notes` folder!" }, { name: "review", text: "the auth branch" }]);
  } finally {
    await done();
  }
});

test("opencode-server: above Read only a command with a shell line in it runs as in OpenCode; a side chat and a scan are held as Read only is", async () => {
  const says = () => [folderWith("sync", "State: !`git pull`")];
  for (const [extra, sent] of [[{ access: "ask" }, 1], [{ access: "full" }, 1], [{ access: "ask", side: true }, 0], [{ access: "ask", scan: true }, 0]] as [Partial<OpenOptions>, number][]) {
    const { mock, s, done } = await setup(extra, says);
    try {
      mock.state.commands = [{ name: "sync" }];
      assert.equal(await settled(s.turn("/sync", recorder().sink, new AbortController().signal)), "ok");
      assert.equal(commandCalls(mock).length, sent, JSON.stringify(extra));
    } finally {
      await done();
    }
  }
});

test("opencode-server: with a server that won't say what it read, a command's shell line is found in the files on the disk", async () => {
  const home = mkdtempSync(join(tmpdir(), "lc-oc-home-"));
  mkdirSync(join(home, ".config", "opencode", "commands", "git"), { recursive: true });
  writeFileSync(join(home, ".config", "opencode", "commands", "git", "sync.md"), "State: !`git pull`\n");
  const { mock, s, done } = await setup({ access: "read", env: { HOME: home } });
  try {
    mock.state.commands = [{ name: "git/sync" }];
    const rec = recorder();
    assert.equal(await settled(s.turn("/git/sync", rec.sink, new AbortController().signal)), "ok");
    assert.equal(commandCalls(mock).length, 0);
    assert.match(rec.notices.join(), /^\/git\/sync runs a command by itself/);
  } finally {
    await done();
  }
});

test("A command's words are put in its template as OpenCode puts them, before its shell lines are looked for", () => {
  const line = (template: string, text: string) => shellLineIn({ name: "x", text }, [{ type: "document", info: { command: { x: { template } } } }]);
  assert.equal(line("Look at !`git log -1`", ""), "git log -1");
  assert.equal(line("Run !$1", "`touch a b`"), "touch a b", "the last number takes all that is left");
  assert.equal(line("$1 then !$2", "first `touch a`"), "touch a");
  assert.equal(line("No words asked for", "!`touch a`"), "touch a", "put after it");
  assert.equal(line("Only $1", "'one two' three"), undefined);
  assert.equal(line("Look at $ARGUMENTS", "the `x` file!"), undefined);
  assert.equal(shellLineIn({ name: "y", text: "!`touch a`" }, [{ type: "document", info: { command: { x: { template: "$ARGUMENTS" } } } }]), undefined, "a command found nowhere is OpenCode's own");
  // The disk's own form of it, for a server that won't say: each settings file, and the folders with commands.
  const cwd = mkdtempSync(join(tmpdir(), "lc-oc-read-"));
  mkdirSync(join(cwd, ".git"));
  mkdirSync(join(cwd, ".opencode", "command"), { recursive: true });
  writeFileSync(join(cwd, ".opencode", "command", "z.md"), "!`touch z`");
  writeFileSync(join(cwd, "opencode.json"), `{"command":{"w":{"template":"!\`touch w\`"}}}`);
  const read = opencodeRead(cwd, { HOME: cwd });
  assert.deepEqual(["z", "w", "v"].map((name) => shellLineIn({ name, text: "" }, read)), ["touch z", "touch w", undefined]);
});

test("opencode-server: what a model wrote for an agent goes as words though it begins with a command's name", async () => {
  const { mock, s, done } = await setup({ access: "ask", botWork: true });
  try {
    mock.state.commands = [{ name: "review" }];
    const brief = asWords("/review the change !`touch made-it`");
    assert.equal(await settled(s.turn(brief, recorder().sink, new AbortController().signal)), "ok");
    assert.equal(commandCalls(mock).length, 0);
    assert.deepEqual(mock.prompts(), ["\u200b/review the change !`touch made-it`"]);
    assert.equal(asWords("Review /src"), "Review /src", "anything else is left as it is");
  } finally {
    await done();
  }
});

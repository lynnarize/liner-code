/*
  The wall round an agent's shell at Read only (wall.ts): the system refuses what a command writes, whatever its words say, for the
  commands of a session that only looks now, and no other. The script is run here for real, as Claude Code runs it, on a Mac.
  Run with `npm test -w engine`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { HookInput } from "@anthropic-ai/claude-agent-sdk";
import { run } from "../src/exec.ts";
import { claude, sdk } from "../src/providers/claude.ts";
import type { OpenOptions } from "../src/providers/types.ts";
import { makeWall, managedShell, NO_WALL, OTHER_SHELL, ownSandbox, script, wallKind } from "../src/wall.ts";
import { opts, recorder, result, standIn, until } from "./claude-sdk-stand-in.ts";

/** The engine's data folder these walls stand in, with a space in its name. */
const home = mkdtempSync(join(tmpdir(), "lc wall home "));
const mac = process.platform === "darwin";
const shells = ["/bin/zsh", "/bin/bash"].filter((s) => existsSync(s));
const envOf = (shell = "/bin/zsh") => ({ PATH: process.env.PATH, HOME: mkdtempSync(join(tmpdir(), "lc-wall-h-")), SHELL: shell });

/** A command as Claude Code hands it to its shell: its own text round it, with the file its folder is noted in at the end. */
const note = "/tmp/claude-0a1b-cwd";
/** Every shell a person has knows its home, and a program may refuse without one in words that would read as the command's own (Homebrew's, on GitHub's Macs). */
const shellHome = mkdtempSync(join(tmpdir(), "lc-wall-home-"));
function told(shell: string, command: string, cwd: string) {
  const r = spawnSync(shell, ["-c", `eval '${command.replaceAll("'", "'\\''")}' < /dev/null && pwd -P >| ${note}`], { cwd, encoding: "utf8", env: { PATH: process.env.PATH, HOME: shellHome } });
  return { code: r.status, out: `${r.stdout}${r.stderr}`.trim() };
}
async function repo() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "lc-wall-")));
  writeFileSync(join(dir, "a.txt"), "hello\nb\n");
  for (const a of [["init", "-q"], ["add", "."], ["-c", "user.name=x", "-c", "user.email=x@x", "commit", "-qm", "one"]]) await run("git", a, { cwd: dir });
  writeFileSync(join(dir, "a.txt"), "hello\nc\n");
  return dir;
}
/** Every file with its text, .git too. */
const disk = (dir: string): string => JSON.stringify((readdirSync(dir, { recursive: true, withFileTypes: true }) as unknown as { name: string; parentPath: string; isFile(): boolean }[]).map((e) => [join(e.parentPath, e.name), e.isFile() ? readFileSync(join(e.parentPath, e.name), "latin1") : ""]).sort());

test("Behind the wall no command writes, starts a program that does or reaches the network, whatever its words look like, and reading works as before", { skip: !mac }, async () => {
  const dir = await repo();
  const away = join(tmpdir(), `lc-wall-away-${process.pid}`);
  for (const shell of shells) {
    const w = makeWall(envOf(shell), dir, home)!;
    assert.equal(w.still(true), true);
    const before = disk(dir);
    // The first ones each got past the check of a command's shape once.
    for (const c of ["cat a.txt >&2\u00a0", "git diff -M --output=pwned", "xxd -ps a.txt pwned", "awk 'BEGIN{x=1system(\"touch pwned\")}'", "sed -n 's/[/]/p/w pwned\ns/p/p/' a.txt", "uniq a.txt -k", "touch pwned", `echo x > ${away}`, "rm a.txt", "chmod 600 a.txt", "git commit -qam x", "git config a.b c", "ln -s a.txt pwned", "mkdir pwned", "sh -c 'touch pwned'", "kill -0 1"]) {
      told(w.shell, c, dir);
      assert.equal(disk(dir), before, `${shell}: ${c}`);
    }
    assert.equal(existsSync(away), false);
    assert.notEqual(told(w.shell, "kill -0 1", dir).code, 0, "no signal to a process outside");
    assert.equal(told(w.shell, "curl -s -m 2 http://127.0.0.1:9; echo $?", dir).out, "7");
    for (const [c, out] of [["cat a.txt", /^hello\nc$/], ["git status --short", /^M a\.txt$/], ["git diff --stat", /1 file changed/], ["git log --oneline", /one$/], ["grep -rn hello . | sort | uniq -c", /1 .*a\.txt:1:hello/], ["ps -p $$ | head -1", /PID/], ["ls 2>/dev/null", /a\.txt/], ["echo $SHELL", new RegExp(`^${shell}$`)]] as const) {
      const r = told(w.shell, c, dir);
      assert.equal(r.code, 0, `${shell}: ${c}: ${r.out}`);
      assert.match(r.out, out);
    }
    assert.equal(readFileSync(note, "utf8").trim(), dir, "Claude Code still learns the folder it ended in");
    w.close();
    assert.equal(existsSync(w.shell), false);
  }
  rmSync(note, { force: true });
});

test("The wall comes and goes with the level, stands again if someone was at it, and lets by once what the person said yes to", { skip: !mac }, async () => {
  const dir = await repo();
  const w = makeWall(envOf(), dir, home)!;
  assert.equal(told(w.shell, "touch one && echo done", dir).out, "done", "down until the session only looks");
  w.still(true);
  assert.notEqual(told(w.shell, "touch two", dir).code, 0);
  const yes = w.yes("touch three && echo done");
  assert.notEqual(told(w.shell, "echo liner-yes-0123 && touch four", dir).code, 0, "words that look like one are none");
  assert.equal(told(w.shell, yes, dir).out, "done");
  assert.notEqual(told(w.shell, yes, dir).code, 0, "and only once");
  rmSync(w.shell);
  writeFileSync(w.shell, "#!/bin/sh\nexec /bin/zsh \"$@\"\n", { mode: 0o755 });
  assert.equal(w.still(true), true);
  assert.notEqual(told(w.shell, "touch five", dir).code, 0);
  // The one text of Claude Code's own that must write, by its start; the same words in an agent's command stand elsewhere.
  const start = "\n      \\builtin echo '--- claude-code-snapshot-started ---'\n";
  assert.equal(spawnSync(w.shell, ["-c", "-l", `${start}touch six`], { cwd: dir }).status, 0);
  told(w.shell, `${start}touch seven`, dir);
  w.still(false);
  assert.equal(told(w.shell, "touch eight && echo done", dir).out, "done");
  assert.deepEqual(readdirSync(dir).filter((f) => !f.startsWith(".")), ["a.txt", "eight", "one", "six", "three"]);
  w.close();
  rmSync(note, { force: true });
});

test("Behind the wall git runs no hook, watcher or signature check a repository names, beside the settings the environment gives it, and outside it all as ever", { skip: !mac }, async () => {
  const dir = await repo();
  const ran = join(tmpdir(), `lc-wall-ran-${process.pid}`);
  writeFileSync(join(dir, "..", `w-${process.pid}.sh`), `#!/bin/sh\necho x >> ${ran}\n`, { mode: 0o755 });
  await run("git", ["config", "core.fsmonitor", join(dir, "..", `w-${process.pid}.sh`)], { cwd: dir });
  const w = makeWall(envOf(), dir, home)!;
  w.still(true);
  const r = spawnSync(w.shell, ["-c", "git status --short; git config --get a.b; echo $GIT_CONFIG_COUNT"], { cwd: dir, encoding: "utf8", env: { PATH: process.env.PATH, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "a.b", GIT_CONFIG_VALUE_0: "mine" } });
  assert.match(r.stdout, /M a\.txt\nmine\n(\d+)\n/);
  assert.ok(Number(/\n(\d+)\n$/.exec(r.stdout)![1]) > 1);
  assert.equal(r.stderr, "", "it isn't even tried");
  w.still(false);
  spawnSync(w.shell, ["-c", "git status --short"], { cwd: dir });
  assert.equal(existsSync(ran), true);
  rmSync(ran);
  // A commit of the person's own, once the level is raised, or by their yes in a side chat, has its hooks; behind the wall it isn't made.
  writeFileSync(join(dir, ".git", "hooks", "pre-commit"), `#!/bin/sh\necho hook >> ${ran}\n`, { mode: 0o755 });
  const commit = "git -c core.fsmonitor=false -c user.name=x -c user.email=x@x commit -qam two";
  assert.equal(spawnSync(w.shell, ["-c", commit], { cwd: dir }).status, 0);
  assert.equal(readFileSync(ran, "utf8"), "hook\n");
  w.still(true);
  writeFileSync(join(dir, "a.txt"), "d\n");
  assert.notEqual(spawnSync(w.shell, ["-c", commit], { cwd: dir }).status, 0);
  assert.equal(readFileSync(ran, "utf8"), "hook\n");
  assert.equal(spawnSync(w.shell, ["-c", w.yes(commit)], { cwd: dir }).status, 0);
  assert.equal(readFileSync(ran, "utf8"), "hook\nhook\n");
  rmSync(ran);
  w.close();
});

test("On Linux the script puts bwrap round the shell with everything read-only, and with neither wall it only tells git to keep still", () => {
  const bwrap = script("/bin/bash", "/w", "bwrap");
  assert.match(bwrap, /--ro-bind \/ \/ .*--tmpfs|\$run/);
  assert.match(bwrap, /--unshare-net/);
  assert.match(bwrap, /\|\| no_wall/);
  const none = script("/bin/bash", "/w", "none");
  assert.doesNotMatch(none, /sandbox-exec|bwrap/);
  assert.match(none, /core\.fsmonitor/);
});

test("Your own Claude sandbox is found on, with what it keeps from being read as the wall's to keep", { skip: !mac }, async () => {
  const dir = await repo();
  writeFileSync(join(dir, "key.pem"), "secret");
  const home = mkdtempSync(join(tmpdir(), "lc-wall-box-"));
  writeFileSync(join(home, "settings.json"), JSON.stringify({ sandbox: { enabled: true, filesystem: { denyRead: [join(dir, "*.pem"), "~/none"] } } }));
  const env = { ...envOf(), CLAUDE_CONFIG_DIR: home };
  assert.equal(ownSandbox(env).on, true);
  assert.equal(ownSandbox(envOf()).on, false);
  const w = makeWall(env, dir, home)!;
  w.still(true);
  assert.doesNotMatch(told(w.shell, "cat key.pem", dir).out, /secret/);
  assert.match(told(w.shell, "cat a.txt", dir).out, /hello/);
  w.close();
  rmSync(note, { force: true });
});

type Opened = { env: Record<string, string>; settings: { env?: Record<string, string>; sandbox?: unknown }; hooks: { PreToolUse: { hooks: ((i: HookInput, id: string, o: unknown) => Promise<{ hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string } }>)[] }[] }; canUseTool: (n: string, i: Record<string, unknown>, o: Record<string, unknown>) => Promise<{ behavior: string; updatedInput?: { command: string } }> };
/** A session with a turn under way, and what is done with it. */
async function during(extra: Partial<OpenOptions>, work: (o: Opened, s: ReturnType<typeof claude.open>, asked: { cwd?: string }[]) => Promise<void>, answer = false) {
  const { made, restore } = standIn();
  const query = sdk.query;
  sdk.query = ((a: Parameters<typeof query>[0]) => Object.assign(query(a), { applyFlagSettings: async () => {} })) as typeof sdk.query;
  const s = claude.open(opts({ home, cwd: realpathSync(mkdtempSync(join(tmpdir(), "lc-wall-s-"))), env: envOf(), ...extra }));
  try {
    const asked: { cwd?: string }[] = [];
    const over = s.turn("go", { ...recorder().sink, approve: async (r) => (asked.push(r), { allow: answer }) }, new AbortController().signal);
    await until(() => made[0]?.sent.length === 1, "the turn");
    await work(made[0].options as unknown as Opened, s, asked);
    made[0].emit(result());
    await over;
  } finally {
    await s.close();
    restore();
  }
}
const up = (o: Opened) => existsSync(join(o.env.CLAUDE_CODE_SHELL, "..", "still"));
const step = async (o: Opened, command: string, id = "t", cwd?: string) => (await o.hooks.PreToolUse[0].hooks[0]({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command }, tool_use_id: id, cwd } as unknown as HookInput, id, {})).hookSpecificOutput;

test("Claude Code is given the wall's shell at every level, over one your settings name, and the wall stands wherever the session only looks, from the moment it is lowered", { skip: process.platform === "win32" }, async () => {
  for (const extra of [{ access: "read" }, { access: "read", botWork: true }, { access: "read", scan: true }, { access: "read", sidekick: true }, { access: "read", ephemeral: true }, { access: "auto", side: true }] as Partial<OpenOptions>[])
    await during(extra, async (o) => {
      assert.equal(o.settings.env?.CLAUDE_CODE_SHELL, o.env.CLAUDE_CODE_SHELL);
      assert.equal(up(o), true, JSON.stringify(extra));
    });
  let shell = "";
  await during({ access: "edits" }, async (o, s) => {
    shell = o.env.CLAUDE_CODE_SHELL;
    assert.equal(up(o), false);
    void s.setAccess!("read");
    assert.equal(up(o), true, "before Claude Code has taken the new level");
    await until(() => (s as unknown as { access: string }).access === "read", "lowered");
    assert.equal(up(o), true);
    assert.equal(await s.setAccess!("auto"), true);
    assert.equal(up(o), false);
  });
  await until(() => !existsSync(shell), "its folder went with the process");
  // At Full it read the project's own files as it started, which a lower level in a folder you haven't trusted has none of.
  await during({ access: "full" }, async (o, s) => {
    assert.equal(await s.setAccess!("read"), false, "it is opened again");
    assert.equal(up(o), true, "and held until it is closed");
  });
});

test("Where the wall can't be put up no command runs at Read only, and at other levels all do", { skip: !mac }, async () => {
  const file = join(mkdtempSync(join(tmpdir(), "lc-wall-no-")), "home");
  writeFileSync(file, "");
  await during({ access: "read", home: file }, async (o) => {
    assert.deepEqual(await step(o, "ls"), { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: NO_WALL });
  });
  await during({ access: "ask", home: file }, async (o) => assert.equal(await step(o, "ls"), undefined));
});

test("In a side chat a command that may write runs past the wall only on the person's yes to its card, and a reading one stays behind it", { skip: wallKind() === "none" }, async () => {
  const ask = async (o: Opened, command: string) => (await step(o, command), (await o.canUseTool("Bash", { command }, { signal: new AbortController().signal, toolUseID: "t" })).updatedInput?.command);
  await during({ access: "read", side: true }, async (o) => {
    assert.match((await ask(o, "touch a"))!, /^: liner-yes-[0-9a-f]{32}\ntouch a$/);
    assert.equal(await ask(o, "ls"), "ls");
  }, true);
});

test("Your own sandbox is off at Read only, where the wall stands in its place, and a session is opened again to change between them", { skip: wallKind() === "none" }, async () => {
  const home = mkdtempSync(join(tmpdir(), "lc-wall-own-"));
  writeFileSync(join(home, "settings.json"), JSON.stringify({ sandbox: { enabled: true } }));
  const env = { ...envOf(), CLAUDE_CONFIG_DIR: home };
  await during({ access: "read", env }, async (o, s) => {
    assert.deepEqual(o.settings.sandbox, { enabled: false });
    assert.equal(await s.setAccess!("auto"), true, "a higher level stops no turn");
    assert.equal(up(o), true, "and this one goes on as it was");
  });
  await during({ access: "ask", env }, async (o, s) => {
    assert.equal(o.settings.sandbox, undefined);
    assert.equal(await s.setAccess!("read"), false);
    assert.equal(up(o), true, "held until it is closed");
  });
});

test("A command is judged from the folder the agent's shell stands in, by its hook and on its card alike", async () => {
  await during({ access: "read" }, async (o, _s, asked) => {
    const cwd = realpathSync(mkdtempSync(join(tmpdir(), "lc-wall-cd-")));
    mkdirSync(join(cwd, "src"));
    await run("git", ["init", "-q"], { cwd });
    assert.equal(await step(o, "git -C src log", "a", cwd), undefined, "a folder that is there");
    assert.equal((await step(o, "git -C src log", "b"))?.permissionDecision, "ask", "and not in the session's own");
    for (const id of ["a", "b"]) await o.canUseTool("Bash", { command: "git -C src log" }, { signal: new AbortController().signal, toolUseID: id });
    assert.deepEqual(asked.map((r) => [r.cwd, "changes" in r]), [[cwd, false], [undefined, true]]);
  });
});

test("The wall stands in the data folder the engine was given and nowhere else: with none given it fails, and never looks for the person's own", { skip: process.platform === "win32" }, async () => {
  const mine = mkdtempSync(join(tmpdir(), "lc-wall-mine-"));
  assert.throws(() => makeWall({ PATH: "", HOME: mine, LINER_HOME: join(mine, ".liner-code") }, "/", ""), /No data folder was given/);
  const w = makeWall({ PATH: "", HOME: mine }, "/", home)!;
  assert.ok(w.shell.startsWith(join(home, "wall")));
  w.close();
  assert.deepEqual(readdirSync(mine), []);
  const { restore } = standIn();
  try {
    await assert.rejects(claude.open(opts({ home: undefined })).turn("go", recorder().sink, new AbortController().signal), /No data folder was given/);
  } finally {
    restore();
  }
});

test("Behind the wall launchctl doesn't start, and no process outside is made slower, while nice still runs its command", { skip: !mac }, async () => {
  const dir = await repo();
  const outside = spawn("/bin/sleep", ["30"], { stdio: "ignore" });
  const nice = () => spawnSync("/bin/ps", ["-o", "nice=", "-p", String(outside.pid)], { encoding: "utf8" }).stdout.trim();
  const w = makeWall(envOf(), dir, home)!;
  try {
    assert.equal(w.still(true), true);
    const was = nice();
    for (const c of ["launchctl list", "/bin/launchctl kickstart gui/501/lc.not.there", "command launchctl print system"]) {
      const r = told(w.shell, c, dir);
      assert.notEqual(r.code, 0, c);
      assert.match(r.out, /operation not permitted/i, c);
    }
    told(w.shell, `renice +7 -p ${outside.pid}`, dir);
    assert.equal(nice(), was);
    assert.notEqual(told(w.shell, `taskpolicy -b -p ${outside.pid}`, dir).code, 0);
    assert.match(told(w.shell, "nice cat a.txt", dir).out, /hello/);
  } finally {
    outside.kill("SIGKILL");
    w.close();
  }
});

test("A shell that settings managed on this computer name is found in their file and in each file beside it, by itself", () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-managed-"));
  assert.equal(managedShell(dir), false);
  mkdirSync(join(dir, "managed-settings.d"));
  writeFileSync(join(dir, "managed-settings.json"), JSON.stringify({ env: { OTHER: "1" } }));
  writeFileSync(join(dir, "managed-settings.d", "10-a.json"), "{}");
  assert.equal(managedShell(dir), false);
  writeFileSync(join(dir, "managed-settings.d", "20-b.json"), JSON.stringify({ env: { CLAUDE_CODE_SHELL: "/bin/bash" } }));
  assert.equal(managedShell(dir), true);
});

test("No command runs at Read only once Claude Code says it goes by another shell than the wall's, or one has run that the wall's script never saw", { skip: wallKind() === "none" }, async () => {
  const cwd = mkdtempSync(join(tmpdir(), "lc-wall-other-"));
  const { made, restore } = standIn();
  const plain = sdk.query;
  let shell = "";
  sdk.query = ((a: Parameters<typeof plain>[0]) => Object.assign(plain(a), { getSettings: async () => ({ effective: { env: { CLAUDE_CODE_SHELL: shell } }, sources: [] }) })) as typeof sdk.query;
  try {
    const s = claude.open(opts({ home, cwd, access: "read", env: { PATH: process.env.PATH, SHELL: "/bin/zsh" } }));
    const turn = s.turn("hello", recorder().sink, new AbortController().signal);
    await until(() => made[0]?.sent.length === 1, "your message went");
    type Hooks = Record<string, { hooks: ((i: HookInput, id: string | undefined, o: { signal: AbortSignal }) => Promise<{ hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string } }>)[] }[]>;
    const hooks = made[0].options.hooks as Hooks;
    const call = (event: string) => hooks[event][0].hooks[0]({ hook_event_name: event, tool_name: "Bash", tool_input: { command: "ls" }, tool_use_id: "x", cwd, session_id: "s", transcript_path: "" } as unknown as HookInput, "x", { signal: new AbortController().signal });
    const ours = (made[0].options.env as Record<string, string>).CLAUDE_CODE_SHELL;
    shell = ours;
    assert.equal((await call("PreToolUse")).hookSpecificOutput, undefined, "a reading command in the wall's shell");
    shell = "/bin/bash";
    assert.equal((await call("PreToolUse")).hookSpecificOutput?.permissionDecisionReason, OTHER_SHELL);
    shell = ours;
    assert.equal((await call("PreToolUse")).hookSpecificOutput, undefined);
    // It said the wall's, and the command never came to its script.
    await call("PostToolUse");
    assert.equal((await call("PreToolUse")).hookSpecificOutput?.permissionDecisionReason, OTHER_SHELL);
    made[0].emit(result({ user_message_uuids: [made[0].sent[0].uuid] }));
    await turn;
    await s.close();
  } finally {
    sdk.query = plain;
    restore();
  }
});

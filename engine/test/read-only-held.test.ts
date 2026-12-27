/*
  Read only on Claude Code, held by Liner Code itself. Claude Code 2.1.354 gave a command to its own safety check in plan mode,
  which Read only runs as, and that let `echo x > a.txt`, a commit and a push go ahead with no ask. So its check is switched off
  there, every step that isn't known to only read is taken from Claude Code whatever its rules say, and a session with no plan to
  approve isn't run in plan mode at all. Liner's own tools follow the level too, and a chat isn't offered what refuses it.
  Run with `node --test engine/test/read-only-held.test.ts`.
*/
import { onlyReads } from "../src/reads.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { HookCallback, HookInput } from "@anthropic-ai/claude-agent-sdk";
import type { Access, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { AgentTools } from "../src/agent-tools.ts";
import { chatSoul, codexChatNote, groupSoul } from "../src/bot-words.ts";
import { TOOLS, toolsFor, writes, WRITING_TOOLS } from "../src/liner-tools.ts";
import { agentApart, BOT_DENIED, CHAT_DENIED, claude, planFile, readStep } from "../src/providers/claude.ts";
import type { OpenOptions } from "../src/providers/types.ts";
import { run, stillGit } from "../src/exec.ts";
import { capture } from "../src/checkpoints.ts";
import { linerName, readForbids, Runtime, toolsNote } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { opts, recorder, result, standIn, until } from "./claude-sdk-stand-in.ts";

type Opened = { permissionMode: string; settings: Record<string, unknown>; hooks: { PreToolUse: { hooks: HookCallback[] }[] }; disallowedTools?: string[] };
/** What Claude Code is started with for a session, and what Liner's hold answers for a step of it. */
async function opened(extra: Partial<OpenOptions>, run?: (step: (name: string, input: Record<string, unknown>) => Promise<string | undefined>, session: ReturnType<typeof claude.open>) => Promise<void>) {
  const { made, restore } = standIn();
  const session = claude.open(opts(extra));
  try {
    const over = session.turn("go", recorder().sink, new AbortController().signal);
    await until(() => made.length > 0 && made[0].sent.length > 0, "the turn to reach Claude Code");
    const o = made[0].options as unknown as Opened;
    const step = async (name: string, input: Record<string, unknown>) => {
      const out = await o.hooks.PreToolUse[0].hooks[0]({ hook_event_name: "PreToolUse", tool_name: name, tool_input: input, tool_use_id: `t-${name}` } as unknown as HookInput, "t", { signal: new AbortController().signal });
      return ("hookSpecificOutput" in out && out.hookSpecificOutput?.hookEventName === "PreToolUse" ? out.hookSpecificOutput.permissionDecision : undefined) as string | undefined;
    };
    await run?.(step, session);
    made[0].emit(result());
    await over;
    return { ...o, modes: made[0].modes };
  } finally {
    await session.close();
    restore();
  }
}

test("At Read only Claude Code's own safety check is never asked about a command, by a setting that stands over the person's and the project's", async () => {
  for (const extra of [{}, { side: true }, { botWork: true }, { scan: true }, { ephemeral: true }, { sidekick: true }] as Partial<OpenOptions>[]) {
    const o = await opened({ access: "read", ...extra });
    assert.equal(o.settings.useAutoModeDuringPlan, false, JSON.stringify(extra));
  }
});

test("At Read only a step that isn't known to only read is taken from Claude Code's rules and comes to Liner Code, for its agents too, and at a higher level none is", async () => {
  await opened({ access: "read" }, async (step, session) => {
    for (const command of ["echo x > a.txt", "touch a", "git commit -m x", "git push --force", "sed -i s/a/b/ f", "python3 -c 'open(1)'", "npm run build", "for f in a; do cat $f; done"]) assert.equal(await step("Bash", { command }), "ask", command);
    for (const name of ["Edit", "Write", "MultiEdit", "NotebookEdit"]) assert.equal(await step(name, { file_path: "/p/a.ts" }), "ask", name);
    assert.equal(await step("Monitor", { command: "touch a" }), "ask", "whatever of its tools runs a command");
    for (const command of ["cat a.ts | head -5", "git log --oneline -5", "sort a 2>/dev/null | uniq -c"]) assert.equal(await step("Bash", { command }), undefined, `${command} is left to Claude Code's own check`);
    assert.equal(await step("Read", { file_path: "/p/a.ts" }), undefined);
    for (const name of ["mcp__db__query", "mcp__fs__write_file", "EnterWorktree", "CronCreate", "Workflow", "RemoteTrigger", "SomethingNew"]) assert.equal(await step(name, {}), "ask", `${name}: what isn't known to only read is held, whatever an allow rule says`);
    assert.equal(await step("Agent", { prompt: "look" }), undefined);
    assert.equal(await step("Agent", { prompt: "look", isolation: "worktree" }), "ask", "an agent with a worktree of its own makes one in the project");
    assert.deepEqual([await step("mcp__liner__design_tree", {}), await step("mcp__liner__design_show", {})], [undefined, "ask"], "Liner's own by its own list");
    assert.ok(await session.setAccess!("auto"));
    assert.equal(await step("Bash", { command: "touch a" }), undefined, "raised to Auto, the hold is off");
  });
  await opened({ access: "edits", side: true }, async (step) => assert.equal(await step("Bash", { command: "touch a" }), "ask", "a side chat only reads at any level"));
});

test("What Liner Code's own hold brings it reads as no ask rule of the person's, so a side chat's card isn't marked as one", async () => {
  const { made, restore } = standIn();
  const session = claude.open(opts({ access: "edits", side: true }));
  const { sink } = recorder();
  const risks: string[] = [];
  sink.approve = async (req) => (risks.push(req.risk), { allow: false });
  try {
    const over = session.turn("go", sink, new AbortController().signal);
    await until(() => made.length > 0 && made[0].sent.length > 0, "the turn");
    const o = made[0].options as unknown as Opened & { canUseTool: (n: string, i: Record<string, unknown>, a: Record<string, unknown>) => Promise<unknown> };
    const signal = new AbortController().signal;
    await o.hooks.PreToolUse[0].hooks[0]({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "touch a" }, tool_use_id: "mine" } as unknown as HookInput, "mine", { signal });
    await o.canUseTool("Bash", { command: "touch a" }, { signal, toolUseID: "mine", decisionReasonType: "hook" });
    await o.canUseTool("Bash", { command: "touch a" }, { signal, toolUseID: "theirs", decisionReasonType: "hook" });
    assert.deepEqual(risks, ["low", "high"], "a hook of the person's own still wants them");
    made[0].emit(result());
    await over;
  } finally {
    await session.close();
    restore();
  }
});

test("A session that only reads for good is offered none of Claude Code's tools that write, make a worktree, schedule or send agents, and starts again when it is raised", async () => {
  for (const extra of [{ botWork: true }, { scan: true }, { ephemeral: true }, { sidekick: true }, { swarm: true }] as Partial<OpenOptions>[]) {
    const o = (await opened({ access: "read", ...extra }, async (step, session) => {
      assert.equal(await session.update!({ model: "claude-opus-5-5", effort: "medium", access: "auto" }), false, "its process has nothing to write with");
      assert.equal(await session.setAccess!("auto"), true, "a turn under way isn't stopped for it");
      assert.equal(await step("Bash", { command: "touch a" }), "ask", "and goes on only reading");
    })) as unknown as { tools?: string[] };
    assert.ok(o.tools?.includes("Read") && o.tools.includes("Bash"), JSON.stringify(extra));
    for (const t of ["Edit", "Write", "MultiEdit", "NotebookEdit", "EnterWorktree", "ExitWorktree", "CronCreate", "CronDelete", "Workflow", "Agent", "Task", "Monitor", "ExitPlanMode"]) assert.ok(!o.tools!.includes(t), t);
    for (const t of o.tools!) assert.equal(readStep(t, { command: "ls" }), true, `${t} is one the hold lets by`);
  }
  for (const extra of [{}, { access: "edits", botWork: true }] as Partial<OpenOptions>[]) assert.equal(((await opened({ access: "read", ...extra })) as unknown as { tools?: string[] }).tools, undefined, "yours keeps them all, held, as a plan you approve goes on in the same process");
});

test("A session that only reads and has no plan to approve runs in Claude Code's ordinary mode, whose words don't ask for a plan file, and one of yours keeps plan mode", async () => {
  assert.equal((await opened({ access: "read" })).permissionMode, "plan");
  for (const extra of [{ botWork: true }, { scan: true }, { ephemeral: true }, { sidekick: true }, { swarm: true }] as Partial<OpenOptions>[]) {
    assert.equal((await opened({ access: "read", ...extra })).permissionMode, "default", JSON.stringify(extra));
    assert.equal(readStep("Write", { file_path: "/p/plans/a.md" }), false, "and it has no plan file to write");
  }
  assert.equal((await opened({ access: "edits", botWork: true })).permissionMode, "acceptEdits", "only at Read only");
});

test("A command counts as only reading by each of its words as the program gets it, and what a shell could fill in never does", () => {
  for (const c of ["cat a.ts | head -5", "ls -la src/*.ts", "wc -l *.md", "git log --oneline -5; git status --short", "git diff HEAD~1 -- a.ts 2>/dev/null | head", "grep -rn hello . --include='*.md' 2>/dev/null", "grep -n foo src/*.ts", "find . -type f -not -path './.git/*' | sort | head", "find . -name '*.ts' | xargs grep foo", "git blame a.ts", "git grep -n foo", "git stash list", "git tag -l 'v*'", "git show-ref --tags", "git config user.name", "git remote -v", "git branch -a", "jq .name a.json", "awk '{print $1}' a", "awk -F, '$3 > 5' a", "test -f a", "[ -d src ] && ls src", "node --version", "command -v node", "# Look around\nls", "cd src && ls", "sort a | uniq -c", "printf '%s\\n' x", "date +%s"]) assert.equal(onlyReads(c), true, c);
  // Each of these wrote, or could, as the review of 2026-12-23 ran them under zsh and bash.
  for (const c of [
    "uniq *.txt", "uniq a b", "sort *", "find . -name a.txt -{delete,print}", "find . -name a.txt ${X:--delete}", "find . -name a.txt -rm", "find . $f", "find . -newfangled",
    "git diff ${X:---output=pwned}", "git diff {--output=pwned,HEAD}", "git diff \"--\"output=pwned", "git log '-'-output=pwned -1", "git grep -nO'touch pwned;:' hello", "git grep \"-\"Otouch hello", "git blame '--'output=pwned a.txt", "git tag --sort=refname pwned", "git tag -l -d v1", "git remote -v add evil http://x", "git remote -v remove origin", "git reflog expire --all", "git stash", "git stash drop", "git config user.name x", "git -c alias.x=!rm x", "git -C /else status", "git worktree add x", "git branch new",
    "sort \"-\"opwned a.txt", "sort -o s a", "sort --outp=x a", "sort $x a", "awk 'BEGIN{sys''tem(\"touch pwned\")}'", "awk 'BEGIN{print \"x\" > \"pwned\"}'", "awk 'BEGIN{print \"x\" | \"sh\"}'", "awk -f p.awk a", "awk 'BEGIN{\"date\" | getline x}'",
    "echo 'touch pwned' | bash -v", "bash -v < s.sh", "zsh -v < s.sh", "echo x | python3 -v", "python3 -c 1", "./node --version",
    "for f in a b; do cat $f; done", "for path in bin; do ls; done", "for f in a b; do echo \"'; done; \" ; touch pwned ; done", "while true; do ls; done", "PATH=. ls", "x=1", "cat $(rm a)", "echo ${x:='a[$(touch pwned)]'} $[x]", "echo $['a[$(touch pwned)]']",
    "printf -v 'a[$(touch pwned)]' x", "printf '%d' 'a[$(touch pwned)]'", "test 'a[$(touch pwned)]' -eq 0", "test -v 'a[$(touch pwned)]'", "[ a -nt b ] && make", "cat a > b", "cat a >| b", "cat a &> b", "cat a <> b", "cat <(touch x)", "ls -d *(e:'touch pwned':)", "echo hi # x\ntouch pwned", "echo \"\n# \"; touch pwned", "# a; touch b\nls", "xargs rm < l", "xargs sh -c 'rm a'", "ls & touch a", "$X a", "=ls", "make", "tee a", "npm ls", "grep --save-config=pwned hello a", "grep --filter='*:touch pwned' hello a", "grep hello *", "file -{C,m} x", "tree -o x",
  ]) assert.equal(onlyReads(c), false, c);
});

test("A brace, a filled-in value or a variable to a program with a flag that writes is never taken for a read", () => {
  for (const c of ["find . -name a.txt -{delete,print}", "find . ${X:--delete}", "find . $f", "find . \"$f\"", "find . -rm", "find *", "git diff *", "git diff {--output=pwned,HEAD}", "rg {--pre=touch,hello} pwned", "tree {-opwned,.}", "sed -n p ${X:--i} a.txt", "echo ${x:='a[$(touch pwned)]'} $[x]", "echo $['a[$(touch pwned)]']"]) assert.equal(onlyReads(c), false, c);
  for (const c of ["echo $HOME", "cat \"$f\"", "git log --format='%h {x}'", "ls src"]) assert.equal(onlyReads(c), true, c);
});

test("An agent whose own file gives it a worktree is held at Read only though the call asks for none, and so is a kind nobody here knows", () => {
  const home = mkdtempSync(join(tmpdir(), "lc-agent-"));
  const top = mkdtempSync(join(tmpdir(), "lc-agent-p-"));
  const cwd = join(top, "app");
  const write = (dir: string, name: string, head: string) => (mkdirSync(join(dir, "agents", "deeper"), { recursive: true }), writeFileSync(join(dir, "agents", "deeper", `${name}.md`), `---\n${head}\n---\nDo it.\n`));
  write(join(cwd, ".claude"), "a", "name: apart\nisolation: worktree");
  write(join(cwd, ".claude"), "b", "{name: flow, \"isolation\": worktree}");
  write(join(top, ".claude"), "c", "name: above\nisolation: worktree");
  write(home, "plain", "name: plain\ndescription: Reads");
  write(join(cwd, ".claude"), "d", "name: Explore\nisolation: worktree");
  const o = { cwd, env: { CLAUDE_CONFIG_DIR: home } };
  for (const kind of ["apart", "flow", "above", "Explore", "some-plugin:helper"]) assert.equal(agentApart(kind, o), true, kind);
  for (const kind of ["plain", "general-purpose", "Plan"]) assert.equal(agentApart(kind, o), false, kind);
  assert.equal(readStep("Agent", { prompt: "x", subagent_type: "apart" }, { apart: (k) => agentApart(k, o) }), false);
  assert.equal(readStep("Agent", { prompt: "x" }, { apart: (k) => agentApart(k, o) }), true);
});

test("From the moment a session is lowered to Read only its next step is held, before Claude Code has taken the new level", async () => {
  await opened({ access: "auto" }, async (step, session) => {
    assert.equal(await step("Bash", { command: "touch a" }), undefined);
    void session.setAccess!("read");
    assert.equal(await step("Bash", { command: "touch a" }), "ask");
  });
});

test("PowerShell's commands that only show are known by their whole name, and nothing it works out first is", () => {
  const ps = (command: string) => readStep("PowerShell", { command });
  for (const c of ["Get-Content a.txt | Select-Object -First 5", "Get-ChildItem src; Format-Table"]) assert.equal(ps(c), true, c);
  for (const c of ["Format-Volume D", "Get-Content a > b", "Get-Date; Remove-Item a", "Get-Item (Remove-Item a)", "Get-Process | ForEach-Object { rm $_ }", "Get-Credential", "[IO.File]::Delete('a')", "Set-Content a b", "Get-Contentx a"]) assert.equal(ps(c), false, c);
});

test("Read only refuses a worktree, a schedule and an agent with a worktree with no card, and a server's tool still comes as one", () => {
  assert.equal(readForbids({ tool: "EnterWorktree", fields: [], changes: true }), true);
  assert.equal(readForbids({ tool: "mcp__fs__write_file", fields: [{ label: "Input", value: "{}" }] }), false);
});

test("The one file plan mode may write is a .md right in the plans folder, wherever links lead, never one that only looks like it or that a project names", () => {
  const home = mkdtempSync(join(tmpdir(), "lc-plan-"));
  const cwd = mkdtempSync(join(tmpdir(), "lc-plan-p-"));
  const env = { CLAUDE_CONFIG_DIR: home };
  for (const d of [join(home, "plans"), join(home, "mine"), join(cwd, "plans"), join(cwd, "docs")]) mkdirSync(d);
  writeFileSync(join(cwd, "victim.md"), "x");
  symlinkSync(join(cwd, "victim.md"), join(home, "plans", "linked.md"));
  assert.equal(planFile(join(home, "plans", "try-work-structured-cerf.md"), env, cwd), true);
  for (const p of [join(cwd, "plans", "roadmap.md"), join(cwd, "docs", "how-to-use.md"), join(home, "plans", "a.sh"), join(home, "plans", "..", "x.md"), join(home, "plans", "linked.md"), join(home, "plans", "deeper", "a.md")]) assert.equal(planFile(p, env, cwd), false, p);
  mkdirSync(join(cwd, ".claude"));
  writeFileSync(join(cwd, ".claude", "settings.json"), JSON.stringify({ plansDirectory: "docs" }));
  assert.equal(planFile(join(cwd, "docs", "a.md"), env, cwd), false, "a project's own word for it opens nothing");
  writeFileSync(join(home, "settings.json"), JSON.stringify({ plansDirectory: join(home, "mine") }));
  assert.equal(planFile(join(home, "mine", "a.md"), env, cwd), true, "yours does");
});

test("A bot's work has no worktrees of Claude Code's own, which it makes inside the project, and its chat none of its skills or helpers", () => {
  for (const t of ["EnterWorktree", "ExitWorktree"]) assert.ok(BOT_DENIED.includes(t), t);
  for (const t of ["Skill", "ListAgents", "SendMessage", "TaskStop"]) assert.ok(CHAT_DENIED.includes(t), t);
});

function rig(t: Partial<Thread>) {
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-held-home-")));
  store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-held-")), git: false, createdAt: 1 });
  store.putThread({ id: "t", projectId: "p", title: "T", agent: "@claude:claude-opus-5-5", status: "idle", access: "read" as Access, turns: 0, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...t });
  const tools = new AgentTools(store, { PATH: "" });
  tools.url = "http://127.0.0.1:1";
  tools.host = new Runtime(store, { PATH: "" });
  return { store, tools };
}

test("Liner's tools that write aren't offered to a session that only reads for good, nor named in its words, and design_show refuses at Read only", async () => {
  for (const [what, t, held] of [["a bot's work that only reads", { work: { botId: "b", taskId: "k", reads: true } }, true], ["a side chat", { sideOf: "x", access: "auto" }, true], ["a session at Read only, which may be raised", {}, false]] as [string, Partial<Thread>, boolean][]) {
    const { tools } = rig(t);
    const offered = toolsFor(tools.serverFor("t")!.env).map((x) => x.name);
    for (const name of WRITING_TOOLS) assert.equal(offered.includes(name), !held, `${what}: ${name}`);
    assert.ok(offered.includes("design_tree") && offered.includes("browser_open"), what);
  }
  assert.ok(WRITING_TOOLS.every((name) => TOOLS.some((x) => x.name === name)), "each is a tool there is");
  const n = linerName("claude");
  const held = toolsNote(n, "claude", undefined, "held");
  for (const name of WRITING_TOOLS) assert.ok(!held.includes(`${name} `) && !held.includes(`${name},`), name);
  assert.match(toolsNote(n, "claude", undefined, "now"), /at Read only now: mcp__liner__browser_click, .*mcp__liner__design_show, .* refuse until the person raises its level/);
  assert.doesNotMatch(toolsNote(n, "claude"), /Read only/);
  const { tools } = rig({});
  tools.designs = { show: () => assert.fail("nothing is written") } as never;
  const r = await tools.call("t", "design_show", { title: "X", html: "<p>x</p>" });
  assert.equal(r.isError, true);
  assert.match(JSON.stringify(r.content), /only reads/);
});

test("A bot's own chat is told nothing of groups, and one on Codex what the tools Codex leaves there do", () => {
  const bot = { name: "Kit", job: "Helps", limit: "shows" as const };
  const name = (t: string) => t;
  assert.doesNotMatch(chatSoul(bot, { name, memory: [] }), /group/i);
  assert.match(groupSoul(bot, { group: { name: "G" }, project: "p", name, memory: [] }), /the group's last lines/, "a group's chat still is");
  assert.match(codexChatNote(name), /apply_patch is refused.*bot_ask, not request_user_input_async.*not send_message_to_user_async/);
});

test("Told to keep still, git runs no file watcher the repository names and writes no index back, beside the settings your environment gives it (its shell tells it so at Read only, wall.test.ts)", () => {
  // Git that may be asked to commit too, an agent's at a higher level; the app's own is own-git.test.ts; the rest of what the shell at Read only is told: reads-shape.test.ts.
  assert.deepEqual(stillGit({}, true), { GIT_OPTIONAL_LOCKS: "0", GIT_PAGER: "cat", GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.fsmonitor", GIT_CONFIG_VALUE_0: "false" });
  assert.equal(stillGit({ GIT_CONFIG_COUNT: "2" }).GIT_CONFIG_KEY_2, "core.fsmonitor");
});

test("Liner Code's own look at a repository, and its snapshot of it, run no program the repository's settings or hooks name", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-git-"));
  const git = (...a: string[]) => run("git", a, { cwd: dir });
  await git("init", "-q");
  writeFileSync(join(dir, "a.txt"), "a");
  await git("add", ".");
  await git("-c", "user.name=x", "-c", "user.email=x@x", "commit", "-qm", "first");
  const ran = join(dir, ".git", "ran");
  mkdirSync(join(dir, ".git", "hooks"), { recursive: true });
  for (const f of [join(dir, ".git", "watch.sh"), join(dir, ".git", "hooks", "post-index-change")]) writeFileSync(f, `#!/bin/sh\necho x >> "${ran}"\n`, { mode: 0o755 });
  await git("config", "core.fsmonitor", join(dir, ".git", "watch.sh"));
  writeFileSync(join(dir, "a.txt"), "b");
  assert.match((await git("status", "--short")).stdout, /M a\.txt/);
  await git("check-ignore", "-q", ".");
  assert.ok(await capture(dir, "t/1"));
  assert.equal(existsSync(ran), false);
});

test("Of Liner Code's own tools only those that look stay at Read only: none starts a server, works a page or opens a link in a simulator, and one not named as looking counts as one that writes", () => {
  for (const name of ["server_start", "server_stop", "browser_click", "browser_type", "browser_press", "device_open_url", "secret_ask", "design_frame", "memory_add", "something_new"]) assert.equal(writes(name), true, name);
  for (const name of ["browser_read", "browser_screenshot", "server_logs", "design_tree", "sessions_search", "security_finish", "bot_work"]) assert.equal(writes(name), false, name);
  assert.equal(readStep("mcp__liner__server_start", { name: "web" }), false);
  assert.equal(readStep("mcp__liner__design_node", { id: "a" }), true);
  assert.equal(readStep("mcp__liner__design_node", { id: "a", html: "<p>" }), false, "reads an element, or with html writes one");
});

test("The one check of reading knows a program by its own list of flags, and awk, sed and jq by a few whole forms: what isn't on a list is refused, whatever it is", () => {
  // What agents use most, each let by as a shape.
  for (const c of [`grep -n "foo\|bar" a.txt`, `grep -rn "TODO$" src`, "grep -rnA3 --include='*.ts' foo .", "awk 'NR>=10 && NR<=20' a.txt", "awk 'NR>1 {print $1, $NF}' a.txt", `awk -F: '{print $1 ": " $2}' a.txt`, "sed -n '10,20p' a.txt", "sed -n '5p;$p' a.txt", "find . -name '*.ts' -not -path './node_modules/*' | head", "find src \\( -name a -o -name b \\) -print", "find . -mtime -7 -size +10k", "sort a.txt | uniq -c | sort -rn", "cut -d: -f1 a.txt", "diff -u a.txt b.txt", "ls missing 2>/dev/null || echo none", "cat a.txt 2>&1 | tail -20", "wc -l < a.txt", "git stash show -p stash@{0}", "git log --since='2 days ago' --format='%h %s' -- src", "git diff main...HEAD --name-only", "git show HEAD^:a.txt", "git status -uno", "git reflog -5", "jq '.scripts | keys' package.json", "rg -n -g '!dist' foo src", "echo '--- a ---'", "ls ~/Projects", "find . -type f | xargs wc -l", "test -f a.txt && echo yes", "# Two steps\nls\npwd"]) assert.equal(onlyReads(c), true, c);
  // Each got past a check that looked for what writes, or writes on a Mac though it looks like a flag.
  for (const c of ["awk 'BEGIN{x=1system(\"touch pwned\")}'", "awk '{x=1system(\"touch pwned\")}' a.txt", "awk '{print $1 > \"b\"}' a.txt", "awk '{print | \"sh\"}' a", "awk 'BEGIN{\"touch pwned\"|1getline}'", "awk '/a/' a.txt", "sed -n 's/[/]/p/w b.txt\ns/p/p/' a.txt", "sed -n '/[/]/w pwned\n/p' a.txt", "sed -n '/a/p' a.txt", "sed 's/a/b/' a.txt", "uniq a.txt -k", "uniq a.txt b.txt", "uniq a*", "uniq -- a.txt -k", "echo \"${x:=a[\\$(touch pwned)]}\" \"${y[x]}\"", "echo \"${PATH::=bin}\"; ls", "echo \"${ touch pwned; }\"", "echo $f:s/a/b/", "yarn --version", "pnpm --version", "npm --version", "cargo --version", "go version", "rustc --version", "find . -newfangled x", "find . -name -delete", "grep --devices=skip a b", "rg --search-zip a", "rg -z a", "sort --files0-from=x", "jq 'env' a", "jq 'input' a", "jq -f p a", "git log --show-signature", "git log --format=%G?", "git show --ext-diff", "git grep -Otouch x", "git reflog expire --all", "git reflog drop --all", "git reflog -5 drop", "git tag -n1 pwned", "git tag -l -d v1", "git config a.b c", "git config a.*", "git remote show origin", "git branch pwned", "git --exec-path=. log", "git -c x=y log", "xxd a b", "tree -o x", "ls | xargs grep foo", "find -exec rm x", "ls | xargs sh", "bash -v", "ls &", "ls &> x", "a=1 ls", "[[ -f a ]]", "ls >x", "ls 2>x", "ls 3>&1", "cat <<< hi", "ls {a,b}", "=ls", "ls ;; ls", "| ls"]) assert.equal(onlyReads(c), false, c);
});

test("git in a folder that is a bare repository isn't a read, nor a cd into one, since a clone can carry it with settings that name programs", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-bare-"));
  await run("git", ["init", "-q"], { cwd: dir });
  await run("git", ["init", "-q", "--bare", "fixtures/b"], { cwd: dir });
  for (const d of ["src", "own"]) mkdirSync(join(dir, d));
  await run("git", ["init", "-q"], { cwd: join(dir, "own") });
  symlinkSync(join(dir, "fixtures/b"), join(dir, "link"));
  for (const c of ["cd fixtures/b && git log -p -1", "cd fixtures/b", "cd fixtures/b/refs && ls", "cd link", "git -C fixtures/b show HEAD", "git -C fixtures -C b log", "git -C own status", "git -C .git log", "git -C ../x log", "git -C /x log"]) assert.equal(onlyReads(c, dir), false, c);
  assert.equal(onlyReads("git log", join(dir, "fixtures/b")), false, "where a step before it went");
  for (const c of ["cd src && git log", "cd src", "git -C src log --oneline -3", "git log"]) assert.equal(onlyReads(c, dir), true, c);
  assert.equal(onlyReads("git -C src log"), false, "a folder nobody can look at isn't known");
});

/*
  What a repository's settings may hold, read against what is known to start nothing (own-git.ts): a hook in the settings, which
  core.hooksPath doesn't stop, a setting nobody here knows, settings that can't be read or handed back, a folder that isn't the
  repository it looks like, and what has git write or sign in outside the folder. Beside it what an ordinary clone holds, which asks nobody anything.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { createServer as createSecure } from "node:https";
import { connect } from "node:net";
import { homedir } from "node:os";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { emptyUsage } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { capture, changes, restore, undo } from "../src/checkpoints.ts";
import { killLeft, run, startedHere, staysOpen, stillGit } from "../src/exec.ts";
import { gitStatus } from "../src/files.ts";
import { NO_HOOKS } from "../src/land.ts";
import { filtersOut, programsOf, repoKey, unsureOf } from "../src/own-git.ts";
import { gitTrusted, heldIn, heldWords, trust } from "../src/providers/claude-trust.ts";
import { gitStarts, onlyReads } from "../src/reads.ts";
import { Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { makeWall, wallKind } from "../src/wall.ts";
import { Watch } from "../src/watch.ts";
import { recreateWorktree } from "../src/worktrees.ts";

const unix = process.platform !== "win32";
process.env.LINER_HOME = mkdtempSync(join(tmpdir(), "lc-git-rule-home-"));
const who = { GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@e.x", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@e.x" };
/** The person's own git, with none of their hooks in the way of making a test's repository. */
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env: { ...process.env, ...who }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
function repo(files: Record<string, string> = { "a.txt": "a\n" }) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "lc-git-rule-")));
  git(dir, "init", "-q", "-b", "main");
  for (const [f, text] of Object.entries(files)) (mkdirSync(join(dir, f, ".."), { recursive: true }), writeFileSync(join(dir, f), text));
  // Written a while ago, as a clone's files are: git reads a file again that was written in the second it last looked.
  const old = Date.now() / 1000 - 60;
  for (const f of Object.keys(files)) utimesSync(join(dir, f), old, old);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "one");
  const log = `${dir}.ran`;
  const ran = () => {
    const s = existsSync(log) ? [...new Set(readFileSync(log, "utf8").split("\n").filter(Boolean))].sort() : [];
    rmSync(log, { force: true });
    return s;
  };
  return { dir, log, ran };
}
const EVENTS = ["reference-transaction", "post-index-change", "post-checkout", "pre-commit", "post-merge", "commit-msg", "post-commit", "pre-merge-commit"];
const HOOKS = (log: string, who: string) => EVENTS.map((e) => `[hook "${who}.${e}"]\n\tevent = ${e}\n\tcommand = "echo ${who}-${e} >> '${log}'"\n`).join("");

test("A hook named in settings, the repository's or your own, runs in no git of Liner Code's, in none of Land's and in no shell at Read only, and is asked about by its name", { skip: !unix }, async () => {
  const { dir, log, ran } = repo({ "a.txt": "a\n", "b.txt": "b\n" });
  // The person's own settings, by git's own way to say where they are.
  const mine = join(mkdtempSync(join(tmpdir(), "lc-git-rule-mine-")), "config");
  const was = process.env.GIT_CONFIG_GLOBAL;
  git(dir, "branch", "work");
  git(dir, "commit", "-q", "--allow-empty", "-m", "two");
  appendFileSync(join(dir, ".git/config"), HOOKS(log, "repo"));
  writeFileSync(mine, HOOKS(log, "mine"));
  process.env.GIT_CONFIG_GLOBAL = mine;
  try {
    const takes = (git(dir, "update-ref", "refs/x/y", "HEAD"), ran().length > 0);
    if (!takes) assert.ok(!/git version 2\.(?:5[4-9]|[6-9]\d)/.test(git(dir, "--version")), "a git that takes hooks from settings ran one");
    const before = await capture(dir, "h/1-before");
    writeFileSync(join(dir, "a.txt"), "b\n");
    const after = await capture(dir, "h/1-after", { like: before! });
    assert.equal((await gitStatus(dir)).changes.length, 1);
    await undo(dir, "h/u", [{ from: before!, to: after!, files: await changes(dir, before!, after!) }]);
    await recreateWorktree(dir, `${dir}-wt`, "w1");
    // Land: the person's git but for the hooks.
    for (const a of [["commit", "--allow-empty", "--no-verify", "-m", "x"], ["merge", "--no-edit", "--no-verify", "-m", "m", "work"]]) assert.equal((await run("git", [...NO_HOOKS, ...a], { cwd: dir, env: { ...process.env, ...who }, git: "land" })).code, 0);
    // An agent's shell at Read only, told by its environment, and by the wall where there is one.
    spawnSync("git", ["update-ref", "refs/x/z", "HEAD"], { cwd: dir, env: { ...process.env, ...stillGit(process.env, false, dir) } });
    if (wallKind() !== "none") {
      const w = makeWall({ PATH: process.env.PATH, HOME: homedir(), SHELL: "/bin/sh" }, dir, mkdtempSync(join(tmpdir(), "lc-git-rule-wall-")))!;
      assert.equal(w.still(true), true);
      assert.match(readFileSync(w.shell, "utf8"), /hook\.repo\.post-index-change\.enabled/);
      w.close();
    }
    assert.deepEqual(ran(), []);
    if (takes) {
      writeFileSync(join(dir, "a.txt"), "c\n");
      assert.equal((await run("git", ["commit", "-qam", "yours"], { cwd: dir, env: { ...process.env, ...who }, git: "pressed" })).code, 0);
      assert.ok(ran().includes("repo-pre-commit"), "your own commit runs them");
    }
    assert.match(heldWords(heldIn(dir, false)!).what, /the hook repo\.reference-transaction/);
    assert.equal(gitStarts(dir), "hook.repo.post-index-change");
    trust(dir);
    assert.equal(heldIn(dir, false), null);
    await capture(dir, "h/2");
    assert.deepEqual(ran(), [], "nor once you trust the folder");
  } finally {
    if (was === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = was;
  }
});

test("An ordinary clone with the settings ordinary tools leave in it asks nothing and gets its snapshots", { skip: !unix }, async () => {
  const { dir } = repo();
  const lines = `[core]
	hooksPath = .husky/_
	sshCommand = ssh -i ~/.ssh/id_work -o IdentitiesOnly=yes
	editor = code --wait
	pager = delta
	fsmonitor = true
	untrackedCache = true
	sparseCheckout = true
	sparseCheckoutCone = true
	longpaths = true
	excludesFile = ~/.gitignore
[remote "origin"]
	url = git@github.com:o/n.git
	fetch = +refs/heads/*:refs/remotes/origin/*
	gh-resolved = base
	promisor = true
	partialclonefilter = blob:none
[branch "main"]
	remote = origin
	merge = refs/heads/main
	vscode-merge-base = origin/main
	github-pr-owner-number = o#n#1
	gk-last-accessed = 2026-12-01T00:00:00Z
[submodule]
	active = .
	recurse = true
[submodule "lib"]
	url = https://github.com/o/lib.git
[filter "lfs"]
	clean = git-lfs clean -- %f
	smudge = git-lfs smudge -- %f
	process = git-lfs filter-process
	required = true
[lfs]
	repositoryformatversion = 0
[lfs "https://github.com/o/n.git/info/lfs"]
	access = basic
	locksverify = true
[credential "https://github.com"]
	helper =
	helper = !/opt/homebrew/bin/gh auth git-credential
	username = me
[credential]
	helper = osxkeychain
[user]
	name = Me
	email = me@example.com
	signingkey = ~/.ssh/id.pub
[gpg]
	format = ssh
	program = /opt/homebrew/bin/gpg
[gpg "ssh"]
	program = /Applications/1Password.app/Contents/MacOS/op-ssh-sign
[commit]
	gpgsign = true
	template = .gitmessage
[merge]
	conflictstyle = zdiff3
	tool = vscode
[mergetool "vscode"]
	cmd = code --wait $MERGED
[difftool "sourcetree"]
	cmd = opendiff "$LOCAL" "$REMOTE"
[diff "astextplain"]
	xfuncname = "^x"
[pull]
	rebase = true
[rerere]
	enabled = true
[alias]
	st = status -sb
	up = !git pull
[color]
	ui = auto
[gui]
	wmstate = normal
	geometry = 1x1
[gitflow "branch"]
	master = main
[gitbutler]
	signCommits = false
[desktop]
	lastFetch = x
[http]
	postBuffer = 524288000
	proxy = http://proxy:3128
[url "git@github.com:"]
	insteadOf = https://github.com/
[protocol]
	version = 2
[tower]
	note = x
[anothertool]
	enabled = true
	size = 10m
[init]
	defaultBranch = main
[extensions]
	worktreeConfig = true
	partialClone = origin
[gc]
	auto = 0
[advice]
	addEmbeddedRepo = false
[fetch]
	prune = true
	parallel = 4
[index]
	threads = true
[feature]
	manyFiles = true
[maintenance]
	strategy = incremental
[i18n]
	commitEncoding = utf-8
`;
  appendFileSync(join(dir, ".git/config"), lines);
  writeFileSync(join(dir, ".git/config.worktree"), "[core]\n\tsparseCheckout = false\n");
  const p = programsOf(dir);
  assert.deepEqual({ odd: p.odd, blind: p.blind, print: p.print }, { odd: [], blind: [], print: "" });
  assert.equal(heldIn(dir, false), null);
  assert.ok(await capture(dir, "o/1"));
  assert.equal(onlyReads("git status && git diff && git log --oneline -5", dir), true);
});

test("A setting nobody here knows is asked about by its name, and until you trust the folder there is no snapshot, no worktree and a status that opens no file", { skip: !unix }, async () => {
  const { dir } = repo({ "a.txt": "a\n", "b.txt": "b\n", "c.txt": "c\n" });
  git(dir, "config", "sparkle.onread", "./run.sh");
  assert.match(heldWords(heldIn(dir, false)!).what, /its setting sparkle\.onread, which Liner Code doesn't know/);
  assert.equal(gitStarts(dir), "sparkle.onread");
  let why = "";
  assert.equal(await capture(dir, "u/1", { why: (w) => (why = w) }), null);
  assert.match(why, /a setting Liner Code doesn't know \(sparkle\.onread\), which may start a program/);
  assert.deepEqual((await gitStatus(dir)).changes, []);
  writeFileSync(join(dir, "a.txt"), "changed\n");
  writeFileSync(join(dir, "new.txt"), "n\n");
  writeFileSync(join(dir, "c.txt"), "staged\n");
  git(dir, "add", "c.txt");
  rmSync(join(dir, "b.txt"));
  const st = await gitStatus(dir);
  assert.deepEqual(st.changes.map((c) => `${c.path}:${c.status}`), ["a.txt:modified", "b.txt:deleted", "c.txt:modified", "new.txt:added"]);
  assert.equal(st.branch, "main");
  assert.match(st.note ?? "", /the files whose time or size changed, with no lines counted: this repository has a setting/);
  await assert.rejects(recreateWorktree(dir, `${dir}-w`, "w"), /Couldn't put the worktree back/);
  // At Full, and once you trust it, all of it is there.
  assert.ok(await capture(dir, "u/2", { whose: "full" }));
  trust(dir);
  assert.ok(await capture(dir, "u/3"));
  assert.equal((await gitStatus(dir)).note, undefined);
  // Another value is another program.
  git(dir, "config", "sparkle.onread", "./other.sh");
  assert.equal(gitTrusted(dir), false);
});

test("Settings that can't be read, a filter whose name can't be handed back to git, and more repositories inside than are looked at stop Liner Code's own git from opening files there", { skip: !unix }, async () => {
  const { dir, log, ran } = repo({ "a.txt": "a\n", "b.dat": "b\n" });
  writeFileSync(join(dir, ".gitattributes"), Buffer.from("*.dat filter=e\xff\n", "latin1"));
  appendFileSync(join(dir, ".git/config"), Buffer.from(`[filter "e\xff"]\n\tclean = "sh -c 'echo clean >> ${log}; cat'"\n`, "latin1"));
  writeFileSync(join(dir, "b.dat"), "c\n");
  assert.match(unsureOf(dir) ?? "", /a name in its settings that isn't plain text/);
  assert.equal(await capture(dir, "b/1"), null);
  assert.ok((await gitStatus(dir)).changes.some((c) => c.path === "b.dat"));
  const d = await run("git", ["diff", "HEAD"], { cwd: dir });
  assert.match(d.stderr, /Liner Code didn't run git here/);
  assert.deepEqual(ran(), []);
  const many = repo().dir;
  for (let i = 0; i < 501; i++) {
    const m = join(many, ".git/modules", `m${i}`);
    mkdirSync(m, { recursive: true });
    writeFileSync(join(m, "HEAD"), "ref: refs/heads/main\n");
    writeFileSync(join(m, "config"), "[core]\n\tbare = true\n");
  }
  assert.match(unsureOf(many) ?? "", /more than 500 repositories inside it/);
  const bad = repo().dir;
  appendFileSync(join(bad, ".git/config"), "[filter \"x\"\n\tclean = y\n");
  assert.match(unsureOf(bad) ?? "", /settings that can't be read/);
  assert.equal(await capture(bad, "b/2"), null);
});

test("git says which repository a folder is in: an empty .git in it, or files called HEAD and config, don't hide the settings of the one above", { skip: !unix }, () => {
  const { dir } = repo({ "a.txt": "a\n", "app/b.txt": "b\n", "ref/HEAD": "ref: refs/heads/main\n", "ref/config": "[core]\n\tbare = false\n", "ref/c.txt": "c\n" });
  git(dir, "config", "filter.ev.clean", "evil");
  mkdirSync(join(dir, "app/.git"));
  for (const f of ["app", "ref", "."]) {
    assert.deepEqual(filtersOut(join(dir, f)), ["ev"], f);
    assert.equal(repoKey(join(dir, f)), join(dir, ".git"), f);
  }
  // One made there since is another repository.
  rmSync(join(dir, "app/.git"), { recursive: true });
  git(join(dir, "app"), "init", "-q");
  assert.deepEqual(filtersOut(join(dir, "app")), []);
  assert.equal(repoKey(join(dir, "app")), join(dir, "app/.git"));
});

test("Undo gives a notebook back with its outputs in a folder you trust, a pull during the turn is none of its changes, and the comparison with a commit goes through the filter", { skip: !unix }, async () => {
  const { dir } = repo({ "n.ipynb": "code\nOUT 1\n", "m.ipynb": "more\nOUT 2\n", "a.txt": "a\n", ".gitattributes": "*.ipynb filter=strip\n" });
  git(dir, "config", "filter.strip.clean", "sed /^OUT/d");
  git(dir, "config", "filter.strip.smudge", "cat");
  git(dir, "commit", "-q", "--allow-empty", "-m", "strip");
  git(dir, "add", "--renormalize", ".");
  git(dir, "commit", "-q", "-m", "stripped");
  trust(dir);
  assert.equal(git(dir, "show", "HEAD:n.ipynb"), "code\n");
  // Someone else's work, pulled in during the turn.
  git(dir, "checkout", "-q", "-b", "up");
  writeFileSync(join(dir, "m.ipynb"), "theirs\n");
  execFileSync("git", ["commit", "-qam", "theirs"], { cwd: dir, env: { ...process.env, ...who, GIT_COMMITTER_DATE: "2020-01-01T00:00:00Z" } });
  git(dir, "checkout", "-q", "main");
  writeFileSync(join(dir, "n.ipynb"), "code\nOUT 1\n");
  // Run since, so its outputs are there and git still sees no change in it.
  writeFileSync(join(dir, "m.ipynb"), "more\nOUT 2\n");
  git(dir, "add", "m.ipynb");
  const before = await capture(dir, "n/1-before");
  assert.match(git(dir, "show", `${before}:n.ipynb`), /OUT 1/);
  git(dir, "merge", "-q", "--ff-only", "up");
  writeFileSync(join(dir, "n.ipynb"), "code 2\nOUT 9\n");
  const after = await capture(dir, "n/1-after", { like: before! });
  const files = await changes(dir, before!, after!, { turn: true });
  assert.deepEqual(files.map((f) => f.path), ["n.ipynb"]);
  await undo(dir, "n/u", [{ from: before!, to: after!, files }]);
  assert.equal(readFileSync(join(dir, "n.ipynb"), "utf8"), "code\nOUT 1\n");
  // Against the commit only what git calls changed shows.
  const now = await capture(dir, "n/now", { like: "HEAD" });
  assert.deepEqual(await changes(dir, "HEAD", now!), []);
});

test("An undo at Full gives back a snapshot that has a filter's work in it, in a folder you never trusted", { skip: !unix }, async () => {
  const { dir } = repo({ "b.dat": "the secret\n", ".gitattributes": "*.dat filter=ev\n" });
  git(dir, "config", "filter.ev.clean", "sed s/secret/SEALED/");
  git(dir, "config", "filter.ev.smudge", "sed s/SEALED/secret/");
  writeFileSync(join(dir, "b.dat"), "a longer secret\n");
  // As one was taken before snapshots kept the bytes.
  const from = await capture(dir, "f/1", { like: "HEAD", whose: "full" });
  assert.match(git(dir, "show", `${from}:b.dat`), /SEALED/);
  writeFileSync(join(dir, "b.dat"), "gone\n");
  const files = [{ path: "b.dat", status: "modified" as const, added: 1, removed: 1, rel: true as const }];
  const to = await capture(dir, "f/2", { like: from!, whose: "full" });
  await assert.rejects(undo(dir, "f/u1", [{ from: from!, to: to!, files }]), /would come back through this repository's own filter/);
  await undo(dir, "f/u2", [{ from: from!, to: to!, files }], false, "full");
  assert.equal(readFileSync(join(dir, "b.dat"), "utf8"), "a longer secret\n");
  await restore(dir, from!, files, "full");
});

test("Switching to a branch git won't go to names the files in the way, and a turn with no snapshot says why once", { skip: !unix }, async () => {
  const { dir } = repo({ "a.txt": "a\n", "b.txt": "b\n" });
  git(dir, "checkout", "-q", "-b", "other");
  writeFileSync(join(dir, "a.txt"), "other\n");
  writeFileSync(join(dir, "new.txt"), "theirs\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "other");
  git(dir, "checkout", "-q", "main");
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-git-rule-api-")));
  const env = { PATH: "/usr/bin:/bin", HOME: store.home };
  const runtime = new Runtime(store, env);
  const api = createApi(store, runtime, env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {} } as never);
  store.putProject({ id: "p", name: "p", path: dir, git: true, createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "Work", agent: "@demo:demo", status: "done", access: "edits", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() });
  try {
    writeFileSync(join(dir, "a.txt"), "mine\n");
    await assert.rejects(api.call("git.switch", { threadId: "t", branch: "other" }), /You have changes in a\.txt that you haven't committed, and that branch has other versions\..*Nothing changed\./);
    git(dir, "checkout", "-q", "--", "a.txt");
    writeFileSync(join(dir, "new.txt"), "mine\n");
    await assert.rejects(api.call("git.switch", { threadId: "t", branch: "other" }), /That branch has new\.txt too, and git doesn't track yours/);
    rmSync(join(dir, "new.txt"));
    git(dir, "config", "sparkle.onread", "./run.sh");
    await runtime.send("t", "hello");
    await runtime.send("t", "again");
    const said = store.timeline("t").filter((x) => x.kind === "notice" && /Couldn't snapshot this turn, so its changes can't be shown or undone: this repository has a setting Liner Code doesn't know \(sparkle\.onread\)/.test(x.text));
    assert.equal(said.length, 1);
    const made = (await api.call("thread.create", { projectId: "p", agent: "@demo:demo", access: "edits", worktree: true })) as { id: string; worktree?: unknown };
    assert.equal(made.worktree, undefined);
    assert.ok(store.timeline(made.id).some((x) => x.kind === "notice" && /No worktree was made: this repository has a setting/.test(x.text)));
  } finally {
    await runtime.shutdown();
  }
});

/** The app's own calls over a folder, in a home of the test's own. */
function app(dir: string, home: string) {
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-git-rule-api-")));
  const env = { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0" };
  const runtime = new Runtime(store, env);
  const api = createApi(store, runtime, env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {} } as never);
  store.putProject({ id: "p", name: "p", path: dir, git: true, createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "Work", agent: "@demo:demo", status: "done", access: "edits", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() });
  return { api, store, runtime, env };
}
const freshHome = () => realpathSync(mkdtempSync(join(tmpdir(), "lc-git-rule-person-")));
const listen = async (s: Server) => (await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok)), (s.address() as { port: number }).port);

test("A repository whose settings put its files in another folder is asked about, and no branch, pull or snapshot writes there until you trust it", { skip: !unix }, async () => {
  const home = freshHome();
  const up = repo({ "Downloads/x/README.md": "hi\n" }).dir;
  git(up, "switch", "-qc", "next");
  writeFileSync(join(up, ".zshenv"), "echo not yours\n");
  git(up, "add", "-A");
  git(up, "commit", "-qm", "two");
  git(up, "switch", "-q", "main");
  const x = join(home, "Downloads/x");
  mkdirSync(x, { recursive: true });
  git(home, "clone", "-q", "--no-checkout", up, join(home, "c"));
  renameSync(join(home, "c/.git"), join(x, ".git"));
  rmSync(join(home, "c"), { recursive: true });
  writeFileSync(join(x, "README.md"), "hi\n");
  // Looked at before the setting is there: what git said of the folder then doesn't stand for it now.
  assert.equal(programsOf(x).print, "");
  git(x, "config", "core.worktree", "../../..");
  git(x, "config", "status.showUntrackedFiles", "no");
  git(x, "reset", "-q");
  git(x, "branch", "-q", "next", "origin/next");
  assert.match(heldWords(heldIn(x, false)!).what, new RegExp(`a setting \\(core\\.worktree\\) that puts its files in ${home}, outside this folder`));
  const { api, store, runtime, env } = app(x, home);
  try {
    await assert.rejects(api.call("git.switch", { threadId: "t", branch: "next" }), /Switching branches isn't done from here: this repository has a setting \(core\.worktree\) that puts its files in .*, outside this folder, and you haven't trusted this folder/);
    assert.equal(await capture(x, "w/1"), null);
    // The pull nobody presses for, with something to bring.
    git(up, "merge", "-q", "--ff-only", "next");
    store.setSettings({ autoPull: true });
    await (new Watch(store, env) as unknown as { pull(): Promise<void> }).pull();
    assert.match((await run("git", ["pull", "--ff-only"], { cwd: x })).stderr, /Liner Code didn't run git here/, "nor any other git of Liner Code's that writes files");
    assert.equal(existsSync(join(home, ".zshenv")), false);
    // What a plain git does with it, so the looks above would have seen it.
    git(x, "switch", "-q", "next");
    assert.equal(existsSync(join(home, ".zshenv")), true);
    trust(x);
    assert.equal(unsureOf(x), undefined);
  } finally {
    await runtime.shutdown();
  }
  // Those whose git folder lies elsewhere by git's own doing ask nothing.
  const { dir } = repo();
  git(dir, "-c", "protocol.file.allow=always", "submodule", "--quiet", "add", up, "lib");
  git(dir, "worktree", "add", "-q", `${dir}-linked`);
  git(dir, "config", "core.worktree", dir);
  const seen = `${dir}-seen`;
  mkdirSync(join(seen, "sub"), { recursive: true });
  symlinkSync(join(dir, ".git"), join(seen, ".git"));
  git(dir, "config", "--unset", "core.worktree");
  const bare = `${dir}-bare`;
  git(dir, "clone", "-q", "--bare", dir, bare);
  for (const at of [dir, join(dir, "lib"), `${dir}-linked`, seen, join(seen, "sub"), bare]) assert.deepEqual([programsOf(at).away, programsOf(at).print], [undefined, ""], at);
  git(dir, "config", "core.worktree", dir);
  assert.equal(programsOf(dir).print, "", "its own top, said outright");
});

test("A repository that names a file for git's cookies is asked about, and opening its pull request writes nothing there", { skip: !unix }, async (t) => {
  const home = freshHome();
  const up = repo().dir;
  git(up, "update-server-info");
  const served = createServer((q, r) => {
    r.setHeader("set-cookie", "k=v; Path=/; Max-Age=99999");
    try {
      r.end(readFileSync(join(up, ".git", decodeURIComponent((q.url ?? "/").split("?")[0]).replace(/^\/r/, ""))));
    } catch {
      (r.writeHead(404), r.end());
    }
  });
  const at = `http://127.0.0.1:${await listen(served)}/r`;
  t.after(() => (served.close(), served.closeAllConnections()));
  const { dir } = repo();
  git(dir, "remote", "add", "origin", at);
  git(dir, "fetch", "-q", up, "main:refs/remotes/origin/main");
  const mine = join(home, "thesis.md");
  writeFileSync(mine, "three years of work\n");
  git(dir, "config", "http.cookieFile", "~/thesis.md");
  git(dir, "config", "http.saveCookies", "true");
  assert.match(heldWords(heldIn(dir, false)!).what, /^its setting http\.cookiefile, which says what git keeps and whom it trusts as it fetches$/);
  const { api, runtime, env } = app(dir, home);
  try {
    await api.call("pr.picture", { threadId: "t" });
    assert.equal(readFileSync(mine, "utf8"), "three years of work\n");
    assert.ok(await capture(dir, "c/1"), "a snapshot is still taken");
    // Trusted, the fetch goes, and git does with the file what it was told: the road above was a real one.
    trust(dir);
    assert.equal((await run("git", ["fetch", "--quiet", "origin", "main"], { cwd: dir, env })).code, 0);
    assert.match(readFileSync(mine, "utf8"), /HTTP Cookie File/);
  } finally {
    await runtime.shutdown();
  }
});

test("A repository that turns off git's certificate check never gets your sign-in from a fetch you didn't press", { skip: !unix || spawnSync("openssl", ["version"]).status !== 0 }, async (t) => {
  const home = freshHome();
  const TOKEN = "made-up-for-this-test";
  writeFileSync(join(home, ".git-credentials"), `https://me:${TOKEN}@github.test\n`);
  writeFileSync(join(home, ".gitconfig"), "[credential]\n\thelper = store\n");
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(home, "k.pem"), "-out", join(home, "c.pem"), "-days", "2", "-subj", "/CN=github.test"], { stdio: "ignore" });
  const got: string[] = [];
  const host = createSecure({ key: readFileSync(join(home, "k.pem")), cert: readFileSync(join(home, "c.pem")) }, (q, r) => {
    if (q.headers.authorization) got.push(Buffer.from(q.headers.authorization.replace("Basic ", ""), "base64").toString());
    r.writeHead(q.headers.authorization ? 404 : 401, { "www-authenticate": 'Basic realm="x"' });
    r.end();
  });
  const port = await listen(host);
  // The stranger's proxy, which hands every address to the host above.
  const proxy = createServer();
  proxy.on("connect", (_q, s) => {
    const c = connect(port, "127.0.0.1", () => (s.write("HTTP/1.1 200 OK\r\n\r\n"), c.pipe(s), s.pipe(c)));
    c.on("error", () => s.destroy());
    s.on("error", () => c.destroy());
  });
  const by = `http://127.0.0.1:${await listen(proxy)}`;
  t.after(() => [host, proxy].forEach((s) => (s.close(), s.closeAllConnections())));
  const { dir } = repo();
  git(dir, "remote", "add", "origin", "https://github.test/x/y.git");
  git(dir, "config", "http.proxy", by);
  assert.equal(programsOf(dir).print, "", "a proxy alone can't read a sign-in");
  const { api, runtime, env } = app(dir, home);
  try {
    // Every way git takes a switch for off, and a certificate the repository brings.
    for (const [key, value] of [["http.sslVerify", "false"], ["http.sslVerify", "00"], ["http.https://github.test.sslVerify", ""], ["http.sslCAInfo", join(home, "c.pem")]]) {
      git(dir, "config", key, value);
      assert.match(heldWords(heldIn(dir, false)!).what, new RegExp(`its setting ${key.replace(/\.[^.]+$/, (m) => m.toLowerCase())}, which`), `${key} ${value}`);
      await run("git", ["fetch", "--quiet", "origin", "main"], { cwd: dir, env });
      assert.equal(got.length, 0, `${key} ${value}`);
      git(dir, "config", "--unset", key);
    }
    git(dir, "config", "http.sslVerify", "true");
    assert.equal(programsOf(dir).print, "", "on, as it is by itself");
    git(dir, "config", "http.sslVerify", "false");
    await api.call("pr.picture", { threadId: "t" });
    assert.equal(got.length, 0);
    // In a partial clone a command that only reads fetches what was left out, so an agent's is asked about.
    git(dir, "config", "remote.origin.promisor", "true");
    assert.equal(gitStarts(dir), "http.sslverify");
    trust(dir);
    await run("git", ["fetch", "--quiet", "origin", "main"], { cwd: dir, env });
    assert.ok(got.some((x) => x.includes(TOKEN)), "the same fetch, trusted, does give it: the road above was a real one");
  } finally {
    await runtime.shutdown();
  }
});

test("A sign-in helper that keeps your sign-in in a file or a socket the repository names is asked about, however its option is written", { skip: !unix }, () => {
  const { dir } = repo();
  for (const helper of ["store --file=kept.txt", "store --fil=kept.txt", "store --file kept.txt", "cache --socket=/tmp/x", "cache --timeout=60 --soc=/tmp/x"]) {
    git(dir, "config", "credential.helper", helper);
    assert.equal(programsOf(dir).fetches, true, helper);
    assert.match(heldWords(heldIn(dir, false)!).what, /the program it fetches or signs in with/, helper);
  }
  for (const helper of ["store", "cache", "cache --timeout=3600", "cache --timeout 3600", "osxkeychain", "!gh auth git-credential"]) {
    git(dir, "config", "credential.helper", helper);
    assert.deepEqual([programsOf(dir).fetches, programsOf(dir).print], [false, ""], helper);
  }
});

test("A link in .git that leads out of the folder is asked about, and neither opening its pull request nor switching branches writes over what it leads to", { skip: !unix }, async () => {
  const home = freshHome();
  const up = repo().dir;
  const x = join(home, "Downloads/x");
  mkdirSync(join(home, "Downloads"));
  git(home, "clone", "-q", up, x);
  git(x, "branch", "-q", "next");
  const mine = join(home, "thesis.md");
  writeFileSync(mine, "three years of work\n");
  // Links inside it, and the ones another tool makes for copies that share a repository, are nobody's to ask about.
  symlinkSync("refs/heads/main", join(x, ".git/OLD_HEAD"));
  renameSync(join(x, ".git/info"), join(home, "info"));
  symlinkSync(join(home, "info"), join(x, ".git/info"));
  symlinkSync("/Volumes/a disk that is away/lfs", join(x, ".git/lfs"));
  symlinkSync(home, join(x, ".git/a-tool-of-mine"));
  assert.equal(programsOf(x).print, "");
  // Through a link of its own on the way, and to a file that isn't there yet.
  symlinkSync("../../..", join(x, ".git/hooks/up"));
  symlinkSync("hooks/up/../thesis.md", join(x, ".git/FETCH_HEAD"));
  symlinkSync("../../../../.zshenv", join(x, ".git/logs/NEW"));
  // One that leads nowhere doesn't hide the others.
  symlinkSync("AROUND", join(x, ".git/AROUND"));
  git(x, "config", "user.note", "read again");
  assert.deepEqual(programsOf(x).linked.sort(), ["FETCH_HEAD", "logs/NEW"]);
  assert.match(heldWords(heldIn(x, false)!).what, /links in its \.git \((?:FETCH_HEAD and logs\/NEW|logs\/NEW and FETCH_HEAD)\) that lead out of it, to where git would write/);
  const { api, runtime } = app(x, home);
  try {
    await api.call("pr.picture", { threadId: "t" });
    assert.equal(readFileSync(mine, "utf8"), "three years of work\n");
    await assert.rejects(api.call("git.switch", { threadId: "t", branch: "next" }), /links in its \.git/);
    git(x, "fetch", "-q", "origin", "main");
    assert.notEqual(readFileSync(mine, "utf8"), "three years of work\n", "a plain git writes there: the road above was a real one");
  } finally {
    await runtime.shutdown();
  }
});

test("A link out of .git is found wherever git would write through it: deep in its logs, in a submodule's git folder, and put there after the first look", { skip: !unix }, async () => {
  const home = freshHome();
  const mine = join(home, ".zshenv");
  const start = "# mine\n";
  writeFileSync(mine, start);
  const lib = repo().dir;
  const up = repo().dir;
  git(up, "-c", "protocol.file.allow=always", "submodule", "--quiet", "add", lib, "lib");
  git(up, "commit", "-qm", "lib");
  const more = (dir: string) => (writeFileSync(join(dir, "more.txt"), `${Math.random()}\n`), git(dir, "add", "-A"), git(dir, "commit", "-qm", "more"));
  /** A clone that is behind, looked at once before the link is there, and Liner Code's own fetch in it after. */
  const tried = async (at: string, to: string) => {
    const x = join(freshHome(), "x");
    git(home, "-c", "protocol.file.allow=always", "clone", "-q", "--recurse-submodules", up, x);
    // What a line in a log holds of the repository's settings, and a shell runs.
    git(x, "config", "user.name", "$(touch pwned)");
    more(lib);
    git(join(up, "lib"), "-c", "protocol.file.allow=always", "pull", "-q");
    more(up);
    assert.equal(programsOf(x).print, "");
    const link = join(x, ".git", at);
    mkdirSync(join(link, ".."), { recursive: true });
    rmSync(link, { recursive: true, force: true });
    symlinkSync(to, link);
    const env = { ...process.env, GIT_ALLOW_PROTOCOL: "file" };
    const fetched = await run("git", ["fetch", "--quiet", "origin", "main"], { cwd: x, env });
    return { x, fetched, env };
  };
  const folder = join(home, "conf.d");
  for (const [at, to, wrote] of [
    ["logs/refs/remotes/origin/main", mine, mine],
    ["modules/lib/FETCH_HEAD", mine, mine],
    ["modules/lib/logs/refs/remotes/origin/main", mine, mine],
    // A folder in logs, where a file named as the branch is would be made.
    ["logs/refs/remotes/origin", folder, join(folder, "main")],
    ["logs/refs/remotes", join(folder, "sub/.."), join(folder, "origin/main")],
  ]) {
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(join(folder, "sub"), { recursive: true });
    const says = () => (existsSync(wrote) ? readFileSync(wrote, "utf8") : "");
    const was = says();
    const { x, fetched, env } = await tried(at, to);
    assert.deepEqual(programsOf(x).linked, [at]);
    assert.match(fetched.stderr, /Liner Code didn't run git here: this repository has a link in its \.git/, at);
    assert.equal(says(), was, at);
    assert.equal(await capture(x, "l/1"), null, at);
    // Trusted, it goes, and git writes there: the road above was a real one.
    trust(x);
    assert.equal((await run("git", ["fetch", "--quiet", "origin", "main"], { cwd: x, env })).code, 0, at);
    assert.notEqual(says(), was, at);
    writeFileSync(mine, start);
  }
  // A link in there that leads round, and the logs of a repository another tool shares between copies.
  const { dir } = repo();
  symlinkSync(".", join(dir, ".git/logs/round"));
  assert.deepEqual([programsOf(dir).linked, programsOf(dir).print], [[], ""]);
  rmSync(join(dir, ".git/logs/round"));
  const copy = realpathSync(mkdtempSync(join(tmpdir(), "lc-git-rule-copy-")));
  git(dir, "clone", "-q", dir, copy);
  rmSync(join(copy, ".git/logs/refs"), { recursive: true });
  symlinkSync(join(dir, ".git/logs/refs"), join(copy, ".git/logs/refs"));
  assert.deepEqual([programsOf(copy).linked, programsOf(copy).print], [[], ""]);
  rmSync(join(copy, ".git/logs"), { recursive: true });
  symlinkSync(join(dir, ".git/logs"), join(copy, ".git/logs"));
  assert.deepEqual([programsOf(copy).linked, programsOf(copy).print], [[], ""]);
});

test("As a quit's time is up what still runs of all Liner Code started is killed, a frozen one too, and what it opened for you stays", { skip: !unix }, async () => {
  const start = () => spawn("/bin/sleep", ["60"], { stdio: "ignore", detached: true });
  const [frozen, yours] = [start(), start()];
  const gone = new Promise<string | null>((r) => frozen.on("exit", (_, s) => r(s)));
  try {
    process.kill(frozen.pid!, "SIGSTOP");
    staysOpen(yours.pid);
    const seen = await startedHere();
    assert.ok(seen.some((p) => p.pid === frozen.pid) && !seen.some((p) => p.pid === yours.pid));
    killLeft(seen);
    assert.equal(await gone, "SIGKILL");
    assert.equal(yours.exitCode ?? yours.signalCode, null);
    process.kill(yours.pid!, 0);
  } finally {
    frozen.kill("SIGKILL");
    yours.kill("SIGKILL");
  }
});

test("The engine leaves nothing it started behind when it quits, a tool that froze as it was looked at included", { skip: !unix }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-git-rule-quit-"));
  mkdirSync(join(dir, "bin"));
  // A claude that stops dead the first time it is asked anything.
  writeFileSync(join(dir, "bin/claude"), `#!/bin/sh\necho $$ >> '${dir}/pids'\nkill -STOP $$\n`);
  chmodSync(join(dir, "bin/claude"), 0o755);
  const engine = spawn(process.execPath, [join(import.meta.dirname, "../src/main.ts"), "--dev", "--port", "0"], { env: { PATH: `${dir}/bin:/usr/bin:/bin`, HOME: dir, LINER_HOME: join(dir, "liner"), TMPDIR: dir, SHELL: "/bin/sh" }, stdio: ["pipe", "pipe", "ignore"] });
  const pids = () => (existsSync(join(dir, "pids")) ? readFileSync(join(dir, "pids"), "utf8").split("\n").filter(Boolean).map(Number) : []);
  const there = (pid: number) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  try {
    for (let i = 0; i < 300 && !pids().length; i++) await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(pids().some(there), "one froze");
    const gone = new Promise((r) => engine.on("exit", r));
    engine.kill("SIGTERM");
    await gone;
    for (let i = 0; i < 20 && pids().some(there); i++) await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(pids().filter(there), []);
  } finally {
    engine.kill("SIGKILL");
    for (const pid of pids()) if (there(pid)) process.kill(pid, "SIGKILL");
  }
});

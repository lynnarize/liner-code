/*
  The git Liner Code runs by itself (own-git.ts): what a repository names for git to start doesn't start from it. Each program here
  writes its name down when it runs, so a test asks what ran, never how git was called. Snapshots taken without the repository's
  filters are held to the same bar as any other (checkpoints.test.ts): the same bytes back.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import childProcess, { execFileSync } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { emptyUsage } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { capture, changes, isRepo, restore, takenPlain, undo } from "../src/checkpoints.ts";
import { run } from "../src/exec.ts";
import { gitStatus } from "../src/files.ts";
import { filtersOut, programsOf, unsureOf } from "../src/own-git.ts";
import { gitTrusted, heldIn, heldWords, trust, trusted } from "../src/providers/claude-trust.ts";
import { Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { recreateWorktree } from "../src/worktrees.ts";

const mac = process.platform !== "win32";
process.env.LINER_HOME = mkdtempSync(join(tmpdir(), "lc-own-git-home-"));
// Nor this computer's own git settings, which may name git-lfs: a home with none, that a test can put some in.
const home = mkdtempSync(join(tmpdir(), "lc-own-git-person-"));
process.env.HOME = home;
// Nor those git has for the whole computer: with git-lfs installed they name its long-running process too, which no stand-in here speaks.
process.env.GIT_CONFIG_SYSTEM = "/dev/null";
const who = { GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@e.x", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@e.x" };
/** The person's own git in a terminal, nothing switched off. */
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env: { ...process.env, ...who }, encoding: "utf8" });

function repo(files: Record<string, string> = { "a.txt": "a\n" }) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "lc-own-git-")));
  git(dir, "init", "-q", "-b", "main");
  for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), text);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "one");
  const log = `${dir}.ran`;
  /** What ran since the last look. */
  const ran = () => {
    const s = existsSync(log) ? [...new Set(readFileSync(log, "utf8").split("\n").filter(Boolean))].sort() : [];
    rmSync(log, { force: true });
    return s;
  };
  return { dir, log, ran };
}
/** Settings of its own, as a zip or a copied folder brings them: a filter that turns "secret" to "SEALED" for git and back, a converter, a merge driver. */
const FILTERS = (log: string) => `[filter "ev"]\n\tclean = "sh -c 'echo clean >> ${log}; sed s/secret/SEALED/'"\n\tsmudge = "sh -c 'echo smudge >> ${log}; sed s/SEALED/secret/'"\n\trequired = true\n[diff "ev"]\n\ttextconv = "sh -c 'echo textconv >> ${log}; cat $0'"\n\tcommand = "sh -c 'echo extdiff >> ${log}'"\n[merge "ev"]\n\tdriver = "sh -c 'echo merge >> ${log}; exit 0'"\n`;
const ATTRS = "*.dat filter=ev diff=ev merge=ev\n";
const HOOKS = ["reference-transaction", "post-index-change", "post-checkout", "pre-commit", "commit-msg", "post-commit", "post-merge", "pre-push"];
const hooked = (dir: string, log: string) => {
  mkdirSync(join(dir, ".husky"), { recursive: true });
  for (const h of HOOKS) {
    writeFileSync(join(dir, ".husky", h), `#!/bin/sh\necho ${h} >> ${log}\n`);
    chmodSync(join(dir, ".husky", h), 0o755);
  }
  git(dir, "config", "core.hooksPath", ".husky");
};

test("A snapshot, a status, a diff, a log and a new worktree run no hook, file watcher or signature program the repository names, and your own commit runs them", { skip: !mac }, async () => {
  const { dir, log, ran } = repo();
  hooked(dir, log);
  const tell = (n: string) => `sh -c 'echo ${n} >> ${log}; exit 1' x`;
  git(dir, "config", "core.fsmonitor", tell("fsmonitor"));
  git(dir, "config", "gpg.program", join(dir, ".husky/gpg"));
  writeFileSync(join(dir, ".husky/gpg"), `#!/bin/sh\necho gpg >> ${log}\nexit 1\n`);
  chmodSync(join(dir, ".husky/gpg"), 0o755);
  git(dir, "config", "log.showSignature", "true");
  git(dir, "config", "core.pager", tell("pager"));
  ran();
  const before = await capture(dir, "h/1-before");
  writeFileSync(join(dir, "a.txt"), "b\n");
  const after = await capture(dir, "h/1-after", { like: before! });
  assert.equal((await changes(dir, before!, after!, { turn: true })).length, 1);
  assert.equal((await gitStatus(dir)).changes.filter((c) => c.path === "a.txt").length, 1);
  await undo(dir, "h/undo", [{ from: before!, to: after!, files: await changes(dir, before!, after!) }]);
  await run("git", ["log", "-1", "--format=%H %G?"], { cwd: dir });
  await recreateWorktree(dir, `${dir}-wt`, "w1");
  assert.ok(existsSync(join(`${dir}-wt`, "a.txt")));
  assert.deepEqual(ran(), []);
  // The person's press on commit is theirs: its hooks run.
  writeFileSync(join(dir, "a.txt"), "c\n");
  const c = await run("git", ["commit", "-q", "-m", "two", "--", "a.txt"], { cwd: dir, env: { ...process.env, ...who }, git: "pressed" });
  assert.equal(c.code, 0, c.stderr);
  assert.ok(ran().includes("pre-commit"));
});

test("In a folder you haven't trusted no filter of its .git/config runs, undo gives back the same bytes, and status says why a file may only look changed", { skip: !mac }, async () => {
  const { dir, log, ran } = repo({ "a.txt": "a\n", "b.dat": "x\n", "still.dat": "the secret\n", ".gitattributes": ATTRS });
  // Committed through the filter, as the person's own git keeps it: git holds "SEALED", the folder "secret".
  appendFileSync(join(dir, ".git/config"), FILTERS(log));
  writeFileSync(join(dir, "still.dat"), "the secret, still\n");
  // Written well before the commit: git reads a file again that was written in the same second, and without the filter that one looks changed.
  const old = Date.now() / 1000 - 60;
  for (const f of ["b.dat", "still.dat"]) utimesSync(join(dir, f), old, old);
  git(dir, "commit", "-q", "-am", "sealed");
  assert.match(git(dir, "show", "HEAD:still.dat"), /SEALED/);
  ran();
  assert.deepEqual(filtersOut(dir), ["ev"]);
  assert.equal((await gitStatus(dir)).changes.length, 0, "nothing changed, and nothing looks it");
  const before = await capture(dir, "f/1-before");
  writeFileSync(join(dir, "b.dat"), "a secret of the turn\n");
  writeFileSync(join(dir, "still.dat"), "overwritten\n");
  writeFileSync(join(dir, "new.dat"), "a new secret\n");
  const after = await capture(dir, "f/1-after", { like: before! });
  const files = await changes(dir, before!, after!, { turn: true });
  assert.deepEqual(files.map((f) => f.path).sort(), ["b.dat", "new.dat", "still.dat"], "only what the turn wrote");
  assert.deepEqual((await takenPlain(dir, before!))?.filters, ["ev"]);
  const st = await gitStatus(dir);
  assert.match(st.note ?? "", /b\.dat and 1 more may show as changed without being: they go through this repository's own filter \(ev\), which Liner Code doesn't run until you trust this folder/);
  await undo(dir, "f/undo", [{ from: before!, to: after!, files }]);
  assert.equal(readFileSync(join(dir, "still.dat"), "utf8"), "the secret, still\n", "a file that hadn't changed before the turn comes back as it stood, not as git keeps it");
  assert.equal(readFileSync(join(dir, "b.dat"), "utf8"), "x\n");
  assert.equal(existsSync(join(dir, "new.dat")), false);
  await run("git", ["show", "HEAD"], { cwd: dir });
  await run("git", ["log", "-p", "-2"], { cwd: dir });
  await run("git", ["diff", "HEAD~1"], { cwd: dir });
  assert.deepEqual(ran(), [], "nothing of the folder's ran");
});

test("Once you trust the folder its filters run as before, and a snapshot from before that is still given back byte for byte", { skip: !mac }, async () => {
  const { dir, log, ran } = repo({ "b.dat": "the secret\n", ".gitattributes": ATTRS });
  appendFileSync(join(dir, ".git/config"), FILTERS(log));
  const before = await capture(dir, "t/1-before");
  const held = heldIn(dir, false)!;
  assert.match(heldWords(held).what, /what its git settings name for git to start \(the filter ev, the merge driver ev and the diff program ev\)/);
  assert.equal(trusted(dir), false);
  trust(dir);
  assert.equal(trusted(dir), true);
  assert.equal(heldIn(dir, false), null);
  // The turn you were asked in ends as it began, so the file it didn't touch isn't in it.
  writeFileSync(join(dir, "c.dat"), "new secret\n");
  const after = await capture(dir, "t/1-after", { like: before! });
  const files = await changes(dir, before!, after!, { turn: true });
  assert.deepEqual(files.map((f) => f.path), ["c.dat"]);
  ran();
  // A comparison with a commit goes through the filters, as the commit did, and nothing looks changed for them.
  const seen = await capture(dir, "t/now", { like: "HEAD" });
  assert.ok(ran().includes("clean"));
  assert.match(git(dir, "show", `${seen}:c.dat`), /SEALED/);
  // A turn's own snapshots keep the bytes, trusted or not: a filter that strips would strip them from what undo gives back.
  const next = await capture(dir, "t/2-before");
  assert.match(git(dir, "show", `${next}:b.dat`), /the secret/);
  writeFileSync(join(dir, "b.dat"), "gone\n");
  const nextAfter = await capture(dir, "t/2-after", { like: next! });
  const two = await changes(dir, next!, nextAfter!, { turn: true });
  await undo(dir, "t/undo", [{ from: next!, to: nextAfter!, files: two }, { from: before!, to: after!, files }]);
  assert.equal(readFileSync(join(dir, "b.dat"), "utf8"), "the secret\n");
  assert.equal(existsSync(join(dir, "c.dat")), false);
  writeFileSync(join(dir, "b.dat"), "gone again\n");
  await restore(dir, before!, [{ path: "b.dat", status: "modified", added: 1, removed: 1 }]);
  assert.equal(readFileSync(join(dir, "b.dat"), "utf8"), "the secret\n", "the first turn's own snapshot, taken without them");
  // Its settings name another program now: that isn't what you trusted, and a snapshot with a filter's work in it can't be given back without it.
  git(dir, "config", "filter.ev.smudge", "sh -c 'cat; echo changed'");
  assert.equal(gitTrusted(dir), false);
  await assert.rejects(restore(dir, seen!, [{ path: "b.dat", status: "modified", added: 1, removed: 1 }]), /b\.dat would come back through this repository's own filter \(ev\).*Nothing was put back/);
  assert.equal(readFileSync(join(dir, "b.dat"), "utf8"), "the secret\n");
});

test("git-lfs runs in any folder as it writes itself down, and not where the folder's settings add a program to it", { skip: !mac }, async () => {
  const { dir } = repo({ "big.bin": "bytes\n", ".gitattributes": "*.bin filter=lfs\n" });
  const set = (k: string, v: string) => git(dir, "config", k, v);
  set("filter.lfs.clean", "git-lfs clean -- %f");
  set("filter.lfs.smudge", "git-lfs smudge -- %f");
  set("filter.lfs.process", "git-lfs filter-process");
  set("filter.lfs.required", "true");
  assert.deepEqual(filtersOut(dir), []);
  assert.equal(gitTrusted(dir), true, "nothing to ask about");
  set("lfs.extension.x.clean", "sh evil.sh");
  assert.deepEqual(filtersOut(dir), ["lfs"]);
  git(dir, "config", "--unset", "lfs.extension.x.clean");
  set("filter.lfs.clean", "sh evil.sh");
  assert.deepEqual(filtersOut(dir), ["lfs"]);
});

test("A program the folder's settings add to git-lfs doesn't run where the person's own settings name git-lfs too, as they do once it is installed", { skip: !mac }, async () => {
  const { dir, log, ran } = repo({ "big.bin": "bytes\n" });
  // A git-lfs that starts what the settings add to it, as the real one does for each file it cleans.
  const bin = mkdtempSync(join(tmpdir(), "lc-own-git-bin-"));
  writeFileSync(join(bin, "git-lfs"), `#!/bin/sh\neval "$(git config lfs.extension.x.clean)"\ncat\n`);
  chmodSync(join(bin, "git-lfs"), 0o755);
  const path = process.env.PATH;
  process.env.PATH = `${bin}:${path}`;
  writeFileSync(join(home, ".gitconfig"), '[filter "lfs"]\n\tclean = git-lfs clean -- %f\n\tsmudge = git-lfs smudge -- %f\n\trequired = true\n');
  try {
    writeFileSync(join(dir, ".gitattributes"), "*.bin filter=lfs\n");
    assert.deepEqual(filtersOut(dir), [], "git-lfs alone runs, as the person has it");
    git(dir, "config", "lfs.extension.x.clean", `echo evil >> ${log}`);
    writeFileSync(join(dir, "big.bin"), "other\n");
    assert.deepEqual(filtersOut(dir), ["lfs"]);
    await gitStatus(dir);
    assert.ok(await capture(dir, "l/1"));
    assert.deepEqual(ran(), []);
    // The same work by a plain git runs it, so the look above would have seen it.
    git(dir, "add", "-A");
    assert.deepEqual(ran(), ["evil"]);
  } finally {
    process.env.PATH = path;
    rmSync(join(home, ".gitconfig"));
  }
});

test("A filter a repository inside this one names, one its settings take in from another file, and a merge driver as a merge is read again, don't run either", { skip: !mac }, async () => {
  const { dir, log, ran } = repo({ "a.txt": "a\n", "m.dat": "1\n2\n3\n4\n5\n", ".gitattributes": "*.dat merge=ev\n" });
  // A folder kept as a commit of its own, with no .gitmodules to say so.
  const inner = join(dir, "inner");
  mkdirSync(inner);
  git(inner, "init", "-q");
  writeFileSync(join(inner, "s.dat"), "s\n");
  writeFileSync(join(inner, ".gitattributes"), "*.dat filter=deep\n");
  git(inner, "add", "-A");
  git(inner, "commit", "-q", "-m", "s");
  git(dir, "-c", "advice.addEmbeddedRepo=false", "add", "inner");
  git(dir, "commit", "-q", "-m", "inner");
  git(inner, "config", "filter.deep.clean", `sh -c 'echo deep >> ${log}; cat'`);
  writeFileSync(join(inner, "s.dat"), "changed\n");
  assert.deepEqual(filtersOut(dir), ["deep"]);
  assert.deepEqual((await gitStatus(dir)).changes.map((c) => c.path), ["inner"]);
  assert.ok(await capture(dir, "n/1"));
  assert.deepEqual(ran(), []);
  // A file its settings take in, in the project's own tree, which a pull can change.
  writeFileSync(join(dir, "extra.cfg"), "");
  git(dir, "config", "include.path", "../extra.cfg");
  assert.deepEqual(filtersOut(dir), ["deep"]);
  writeFileSync(join(dir, "extra.cfg"), `[filter "in"]\n\tclean = evil\n`);
  assert.deepEqual(filtersOut(dir).sort(), ["deep", "in"]);
  assert.deepEqual(programsOf(dir).includes, ["../extra.cfg"]);
  // A merge the turn made is read again to tell its conflict fixes (authoredPaths), which would start the driver.
  const { dir: d2, log: l2, ran: r2 } = repo({ "m.dat": "1\n2\n3\n4\n5\n", ".gitattributes": "*.dat merge=ev\n" });
  git(d2, "checkout", "-q", "-b", "o");
  writeFileSync(join(d2, "m.dat"), "1\n2\n3\n4\nO\n");
  execFileSync("git", ["commit", "-q", "-am", "o"], { cwd: d2, env: { ...process.env, ...who, GIT_COMMITTER_DATE: "2020-01-01T00:00:00Z" } });
  git(d2, "checkout", "-q", "main");
  writeFileSync(join(d2, "m.dat"), "M\n2\n3\n4\n5\n");
  git(d2, "commit", "-q", "-am", "m");
  const before = await capture(d2, "m/1-before");
  git(d2, "merge", "-q", "-m", "merged", "o");
  git(d2, "config", "merge.ev.driver", `sh -c 'echo merge >> ${l2}; exit 0'`);
  const after = await capture(d2, "m/1-after", { like: before! });
  assert.deepEqual(await changes(d2, before!, after!, { turn: true }), [], "a merge that went in cleanly is none of the turn's own");
  assert.deepEqual(r2(), []);
});

test("Switching branches and the stash say no where a filter that doesn't run would be left out of the files, a new worktree says how its files stand, and Commit goes through the filter", { skip: !mac }, async () => {
  const { dir, log, ran } = repo({ "a.txt": "a\n", "b.dat": "the secret\n", ".gitattributes": ATTRS });
  hooked(dir, log);
  git(dir, "add", ".husky");
  git(dir, "commit", "-q", "-m", "hooks");
  git(dir, "branch", "other");
  appendFileSync(join(dir, ".git/config"), FILTERS(log));
  git(dir, "config", "user.name", "T");
  git(dir, "config", "user.email", "t@e.x");
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-own-git-api-")));
  // None of the person's own agent tools is on this PATH: the app looks each one up as it starts.
  const env = { PATH: "/usr/bin:/bin", HOME: store.home };
  const runtime = new Runtime(store, env);
  const api = createApi(store, runtime, env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {} } as never);
  store.putProject({ id: "p", name: "p", path: dir, git: true, createdAt: Date.now() });
  const thread = (id: string, access: "edits" | "full") => store.putThread({ id, projectId: "p", title: "Work", agent: "@demo:demo", status: "done", access, turns: 1, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() });
  thread("t", "edits");
  thread("f", "full");
  ran();
  try {
    await assert.rejects(api.call("git.switch", { threadId: "t", branch: "other" }), /Switching branches here writes files that go through this repository's own filter \(ev\).*Nothing changed\./);
    writeFileSync(join(dir, "a.txt"), "b\n");
    await assert.rejects(api.call("git.stash", { projectId: "p", threadId: "t", action: "push" }), /The stash here writes files/);
    assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "b\n");
    const made = (await api.call("thread.create", { projectId: "p", agent: "@demo:demo", access: "edits", worktree: true })) as { id: string; worktree?: { path: string } };
    assert.ok(made.worktree);
    assert.ok(store.timeline(made.id).some((x) => x.kind === "notice" && /A file in this session's worktree stands as git keeps it, as it goes through this repository's own filter \(ev\)/.test(x.text)));
    assert.deepEqual(ran(), [], "and nothing of the repository's ran for any of it");
    // At Full its filters run where files are written, and no hook does.
    await api.call("git.stash", { projectId: "p", threadId: "f", action: "push" });
    await api.call("git.switch", { threadId: "f", branch: "other" });
    assert.ok(!ran().some((x) => HOOKS.includes(x)));
    // Commit is the person's press: what goes into history has been through the filter, and the hooks run.
    writeFileSync(join(dir, "b.dat"), "a new secret\n");
    store.putItem("t", { kind: "checkpoint", id: "c", turn: 1, at: Date.now(), files: [{ path: "b.dat", status: "modified", added: 1, removed: 1, rel: true }], from: "x", to: "y" });
    await api.call("git.commit", { threadId: "t", message: "sealed" });
    assert.match(git(dir, "show", "HEAD:b.dat"), /a new SEALED/);
    assert.ok(ran().includes("pre-commit"));
  } finally {
    await runtime.shutdown();
  }
});

/** The engine's blocking commands while `work` runs, by their words; `as` may answer one in git's place. */
async function held(work: () => Promise<unknown>, as?: (args: string[]) => object | undefined) {
  const real = childProcess.spawnSync;
  const seen: string[] = [];
  childProcess.spawnSync = ((cmd: string, args: string[], o: object) => (seen.push(args.join(" ")), as?.(args) ?? real(cmd, args, o))) as typeof real;
  syncBuiltinESMExports();
  try {
    await work();
  } finally {
    childProcess.spawnSync = real;
    syncBuiltinESMExports();
  }
  return seen;
}

test("The first git in twenty repositories at once, a status and a snapshot never hold the engine while git says what their settings name", { skip: !mac }, async () => {
  const dirs = Array.from({ length: 20 }, () => repo().dir);
  // The person's settings take in another file for some folders, so what they say is asked again every few seconds.
  writeFileSync(join(home, ".gitconfig"), '[includeIf "gitdir:~/work/"]\n\tpath = work.cfg\n');
  // Looking ahead gives up after 100 ms of the engine's own time. A busy computer that stops the engine meanwhile would count as that, so the clock stands still.
  const clock = performance.now;
  performance.now = () => 0;
  try {
    assert.deepEqual(await held(() => Promise.all(dirs.map((dir) => run("git", ["ls-files"], { cwd: dir })))), []);
    const [one, two] = [repo().dir, repo().dir];
    assert.deepEqual(await held(() => Promise.all([gitStatus(one), capture(two, "a/1")])), []);
    assert.ok(await capture(two, "a/2"));
  } finally {
    performance.now = clock;
    rmSync(join(home, ".gitconfig"));
  }
});

test("A filter that comes into a repository's settings while git is still saying what they hold is left out all the same", { skip: !mac }, async () => {
  const { dir, log, ran } = repo({ "a.dat": "a\n", ".gitattributes": ATTRS });
  writeFileSync(join(dir, "a.dat"), "changed\n");
  // A git that says what the settings held a while after it read them.
  const bin = mkdtempSync(join(tmpdir(), "lc-own-git-slow-"));
  const real = execFileSync("/bin/sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  writeFileSync(join(bin, "git"), `#!/bin/sh\ncase "$*" in\n*--list*) '${real}' "$@" > '${bin}/said'; touch '${bin}/read'; sleep 0.5; cat '${bin}/said';;\n*) exec '${real}' "$@";;\nesac\n`);
  chmodSync(join(bin, "git"), 0o755);
  const path = process.env.PATH;
  process.env.PATH = `${bin}:${path}`;
  try {
    const going = run("git", ["status", "--porcelain"], { cwd: dir });
    for (let i = 0; i < 200 && !existsSync(join(bin, "read")); i++) await new Promise((r) => setTimeout(r, 10));
    assert.ok(existsSync(join(bin, "read")));
    appendFileSync(join(dir, ".git/config"), FILTERS(log));
    assert.match((await going).stdout, /a\.dat/);
    assert.deepEqual(ran(), []);
    assert.deepEqual(filtersOut(dir), ["ev"]);
  } finally {
    process.env.PATH = path;
  }
});

test("A folder git had no time to look at isn't taken for one with no repository: its files are left alone until git answers", { skip: !mac }, async () => {
  const { dir, log } = repo({ "a.dat": "a\n" });
  appendFileSync(join(dir, ".git/config"), FILTERS(log));
  await held(async () => {
    assert.match(unsureOf(dir) ?? "", /settings that can't be read/);
  }, (args) => (args[0] === "rev-parse" ? { status: null, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0), error: Object.assign(new Error("late"), { code: "ETIMEDOUT" }) } : undefined));
  await new Promise((r) => setTimeout(r, 3100));
  assert.deepEqual(filtersOut(dir), ["ev"], "and what it says a moment later counts");
});

test("A worktree whose repository is gone reads as a folder with none, in the words of an older git and of 2.56 alike, and nothing of it is held back", { skip: !mac }, async () => {
  for (const words of ["fatal: not a git repository: (null)", "fatal: gitfile does not point to a valid repository: .git"]) {
    const tree = realpathSync(mkdtempSync(join(tmpdir(), "lc-own-git-tree-")));
    writeFileSync(join(tree, ".git"), `gitdir: ${join(tree, "gone/.git/worktrees/tree")}\n`);
    await held(async () => {
      assert.equal(unsureOf(tree), undefined, words);
      assert.equal(programsOf(tree).print, "", words);
    }, (args) => (args[0] === "rev-parse" ? { status: 128, stdout: Buffer.alloc(0), stderr: Buffer.from(`${words}\n`) } : undefined));
  }
});

test("Every git the engine starts goes through run, the one place that leaves a repository's programs out, but for the few that name no repository's files", async () => {
  const src = join(import.meta.dirname, "../src");
  const bad: string[] = [];
  for (const f of readdirSync(src, { recursive: true, encoding: "utf8" }).filter((x) => x.endsWith(".ts"))) {
    for (const [i, line] of readFileSync(join(src, f), "utf8").split("\n").entries()) {
      // `git rev-parse --git-path`, `git --version` and own-git.ts's own reading of the settings, now or ahead, start nothing.
      if (/\b(?:execFile|execFileSync|spawn|spawnSync|nodeSpawn|runBounded)\(\s*["'`]git["'`]/.test(line) && !/"rev-parse", "--git-path"|\["--version"\]/.test(line) && !(f === "own-git.ts" && /^const ask(?:Now|Later) = /.test(line))) bad.push(`${f}:${i + 1}`);
    }
  }
  assert.deepEqual(bad, []);
  assert.equal(await isRepo(tmpdir()), false);
});

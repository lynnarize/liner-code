/*
  Snapshots and undo on a throwaway repository: a bug here loses someone's code, so each kind of
  change goes round the whole loop (capture before, change, capture after, read the changes, undo)
  and the files have to come back byte for byte, with the staging area and HEAD left alone.
*/
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import fs, { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "./temp.ts";
import { dirname, join } from "node:path";
import { capture, changes, diffFiles, forget, isRepo, keep, local, prefixOf, restore, undo, type Undo } from "../src/checkpoints.ts";
import { gitStatus, listFiles } from "../src/files.ts";
import { run } from "../src/exec.ts";

const who = { GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" };
const git = async (cwd: string, ...args: string[]) => {
  const r = await run("git", ["-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd, env: { ...process.env, ...who }, git: "pressed" });
  assert.equal(r.code, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
};
const read = (dir: string, path: string) => readFileSync(join(dir, path));
const BINARY = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0x10, 0x00, 0x7f, 0x80]);

/** The repositories made here go as the file is done: some hold thousands of files, and a day of runs fills a disk. */
const made: string[] = [];
process.once("exit", () => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

async function repo(commit = true) {
  const dir = mkdtempSync(join(tmpdir(), "liner-cp-"));
  made.push(dir);
  await git(dir, "init", "-q", "-b", "main");
  writeFileSync(join(dir, ".gitignore"), "node_modules/\n");
  writeFileSync(join(dir, "keep.txt"), "one\ntwo\nthree\n");
  writeFileSync(join(dir, "gone.txt"), "about to be deleted\n");
  writeFileSync(join(dir, "old-name.txt"), "a file that moves\nwith a few lines\nso git sees a rename\n");
  writeFileSync(join(dir, "logo.png"), BINARY);
  if (commit) {
    await git(dir, "add", "-A");
    await git(dir, "commit", "-q", "-m", "start");
  }
  return dir;
}

/** One turn's worth of edits: a change, a new file in a new folder, a delete, a rename, a binary. */
function edit(dir: string) {
  writeFileSync(join(dir, "keep.txt"), "one\nTWO\nthree\nfour\n");
  mkdirSync(join(dir, "src"), { recursive: true });
  writeFileSync(join(dir, "src/new.ts"), "export const x = 1;\n");
  rmSync(join(dir, "gone.txt"));
  renameSync(join(dir, "old-name.txt"), join(dir, "new-name.txt"));
  writeFileSync(join(dir, "logo.png"), Buffer.from([0x00, 0x01, 0x02]));
  mkdirSync(join(dir, "node_modules/pkg"), { recursive: true });
  writeFileSync(join(dir, "node_modules/pkg/index.js"), "ignored\n");
}

test("a turn's changes are read file by file, and undo puts every file back as it was", async () => {
  const dir = await repo();
  const before = await capture(dir, "t1/1-before");
  assert.ok(before);
  edit(dir);
  const after = await capture(dir, "t1/1-after");
  assert.ok(after);

  const files = await changes(dir, before, after);
  const by = new Map(files.map((f) => [f.path, f]));
  assert.deepEqual({ ...by.get("keep.txt") }, { path: "keep.txt", status: "modified", added: 2, removed: 1, rel: true });
  assert.equal(by.get("src/new.ts")?.status, "added");
  assert.equal(by.get("gone.txt")?.status, "deleted");
  assert.equal(by.get("new-name.txt")?.status, "renamed");
  assert.equal(by.get("new-name.txt")?.from, "old-name.txt");
  assert.equal(by.get("logo.png")?.status, "modified");
  assert.ok(![...by.keys()].some((p) => p.startsWith("node_modules/")), "ignored files stay out of snapshots");

  await restore(dir, before, files);
  assert.equal(read(dir, "keep.txt").toString(), "one\ntwo\nthree\n");
  assert.equal(read(dir, "gone.txt").toString(), "about to be deleted\n");
  assert.ok(existsSync(join(dir, "old-name.txt")) && !existsSync(join(dir, "new-name.txt")), "a rename is undone");
  assert.ok(!existsSync(join(dir, "src/new.ts")), "an added file is removed");
  assert.deepEqual(read(dir, "logo.png"), BINARY, "a binary file comes back byte for byte");
  assert.ok(existsSync(join(dir, "node_modules/pkg/index.js")), "undo leaves ignored files alone");
  assert.equal(await git(dir, "status", "--porcelain", "--untracked-files=no"), "", "the tree matches HEAD again");
});

test("snapshots leave your staging area, HEAD and branch where they were", async () => {
  const dir = await repo();
  writeFileSync(join(dir, "keep.txt"), "staged on purpose\n");
  await git(dir, "add", "keep.txt");
  writeFileSync(join(dir, "scratch.txt"), "untracked, not staged\n");
  const head = await git(dir, "rev-parse", "HEAD");
  const staged = await git(dir, "diff", "--cached", "--name-only");

  const before = await capture(dir, "t2/1-before");
  writeFileSync(join(dir, "scratch.txt"), "the agent changed it\n");
  const after = await capture(dir, "t2/1-after");
  assert.ok(before && after);
  const files = await changes(dir, before, after);
  assert.deepEqual(files.map((f) => f.path), ["scratch.txt"], "an untracked file is in the snapshot too");
  await restore(dir, before, files);

  assert.equal(read(dir, "scratch.txt").toString(), "untracked, not staged\n");
  assert.equal(await git(dir, "rev-parse", "HEAD"), head);
  assert.equal(await git(dir, "rev-parse", "--abbrev-ref", "HEAD"), "main\n");
  assert.equal(await git(dir, "diff", "--cached", "--name-only"), staged, "the staging area is untouched");
  assert.equal(await git(dir, "ls-files", "--others", "--exclude-standard"), "scratch.txt\n", "undo doesn't stage what it puts back");
});

test("a file git is told to pass over still shows in a turn's changes", async () => {
  // Snapshots start from a copy of your index, which may say not to look at some files.
  const dir = await repo();
  await git(dir, "update-index", "--assume-unchanged", "keep.txt");
  await git(dir, "update-index", "--skip-worktree", "gone.txt");
  const before = await capture(dir, "t6/1-before");
  writeFileSync(join(dir, "keep.txt"), "changed under assume-unchanged\n");
  writeFileSync(join(dir, "gone.txt"), "changed under skip-worktree\n");
  const after = await capture(dir, "t6/1-after");
  assert.ok(before && after);
  assert.deepEqual((await changes(dir, before, after)).map((f) => f.path).sort(), ["gone.txt", "keep.txt"]);
});

test("a repository with no commits yet still gets snapshots and undo", async () => {
  const dir = await repo(false);
  const before = await capture(dir, "t3/1-before");
  assert.ok(before);
  edit(dir);
  const after = await capture(dir, "t3/1-after");
  assert.ok(after);
  await restore(dir, before, await changes(dir, before, after));
  assert.equal(read(dir, "keep.txt").toString(), "one\ntwo\nthree\n");
  assert.ok(existsSync(join(dir, "gone.txt")) && existsSync(join(dir, "old-name.txt")) && !existsSync(join(dir, "src/new.ts")));
  assert.equal((await run("git", ["rev-parse", "--verify", "-q", "HEAD"], { cwd: dir })).code, 1, "no commit appears on your branch");
});

test("Undo leaves a file git passed over before the turn, whether the turn took its line out of .gitignore or added it by force", async () => {
  for (const how of ["the line goes", "by force", "both"] as const) {
    const dir = await repo();
    mkdirSync(join(dir, "app/keys"), { recursive: true });
    writeFileSync(join(dir, ".gitignore"), "node_modules/\n.env\n");
    writeFileSync(join(dir, "app/.gitignore"), "keys/\n:odd\n");
    await git(dir, "add", "-A");
    await git(dir, "commit", "-q", "-m", "rules");
    for (const [f, text] of [[".env", "SECRET=1\n"], ["app/keys/a.pem", "a key\n"], ["app/:odd", "odd\n"]]) writeFileSync(join(dir, f), text);
    const before = await capture(dir, "e1/1-before");
    if (how !== "by force") for (const f of [".gitignore", "app/.gitignore"]) writeFileSync(join(dir, f), "node_modules/\n");
    writeFileSync(join(dir, "app/new.ts"), "export {};\n");
    if (how !== "the line goes") await git(dir, "add", "-f", "-A");
    const after = await capture(dir, "e1/1-after");
    const files = await changes(dir, before!, after!, { turn: true });
    assert.ok(files.some((f) => f.path === ".env" && f.status === "added"), `${how}: the turn's changes show it`);
    await undo(dir, "e1/undo", [{ from: before!, to: after!, files }]);
    assert.equal(read(dir, ".env").toString(), "SECRET=1\n", how);
    assert.equal(read(dir, "app/keys/a.pem").toString(), "a key\n", how);
    assert.equal(read(dir, "app/:odd").toString(), "odd\n", how);
    assert.ok(!existsSync(join(dir, "app/new.ts")), `${how}: what the turn made still goes`);
    assert.equal(read(dir, ".gitignore").toString(), "node_modules/\n.env\n", how);
  }
});

test("Undo in a folder of a bigger repository goes by the rules above it too, and by one no snapshot holds", async () => {
  const top = await repo();
  const dir = join(top, "web");
  mkdirSync(join(dir, "own"), { recursive: true });
  writeFileSync(join(top, ".gitignore"), ".env\n");
  writeFileSync(join(dir, "page.html"), "<p>\n");
  await git(top, "add", "-A");
  await git(top, "commit", "-q", "-m", "web");
  writeFileSync(join(dir, ".env"), "SECRET=1\n");
  writeFileSync(join(dir, "own/.gitignore"), "*\n");
  writeFileSync(join(dir, "own/notes.txt"), "mine\n");
  const before = await capture(dir, "e2/1-before");
  writeFileSync(join(dir, "made.txt"), "x\n");
  await git(dir, "add", "-f", ".env", "own/notes.txt", "made.txt");
  const after = await capture(dir, "e2/1-after");
  const files = await changes(dir, before!, after!, { turn: true });
  assert.deepEqual(files.map((f) => f.path).sort(), [".env", "made.txt", "own/notes.txt"]);
  await undo(dir, "e2/undo", [{ from: before!, to: after!, files }]);
  assert.equal(read(dir, ".env").toString(), "SECRET=1\n");
  assert.equal(read(dir, "own/notes.txt").toString(), "mine\n");
  assert.ok(!existsSync(join(dir, "made.txt")));
});

test("A file the turn took out of git and had it pass over, changed since, stops an undo, and a forced one keeps it in its snapshot", async () => {
  const dir = await repo();
  const before = await capture(dir, "e3/1-before");
  await git(dir, "rm", "-q", "--cached", "keep.txt");
  writeFileSync(join(dir, ".gitignore"), "node_modules/\nkeep.txt\n");
  const after = await capture(dir, "e3/1-after");
  const files = await changes(dir, before!, after!, { turn: true });
  assert.ok(files.some((f) => f.path === "keep.txt" && f.status === "deleted"));
  writeFileSync(join(dir, "keep.txt"), "written after the turn\n");
  await assert.rejects(undo(dir, "e3/undo", [{ from: before!, to: after!, files }]), /Changed after that turn: keep\.txt/);
  assert.equal(read(dir, "keep.txt").toString(), "written after the turn\n");
  const kept = await undo(dir, "e3/undo2", [{ from: before!, to: after!, files }], true);
  assert.equal(read(dir, "keep.txt").toString(), "one\ntwo\nthree\n");
  assert.equal(await git(dir, "show", `${kept}:keep.txt`), "written after the turn\n");
});

test("A snapshot that would add more to the repository than a turn may isn't taken, and says which file it is; what git has already doesn't count", async () => {
  const dir = await repo();
  const most = 100_000;
  const big = (seed: number, bytes = 150_000) => Buffer.from(Array.from({ length: bytes }, (_, i) => (i * 31 + seed * ((i % 251) + 7)) & 255));
  let why = "";
  const take = (name: string, like?: string) => ((why = ""), capture(dir, name, { most, ...(like ? { like } : {}), why: (w) => (why = w) }));
  const objects = async () => (await git(dir, "count-objects")).split(" ")[0];
  writeFileSync(join(dir, "data.bin"), big(1));
  const first = await take("s1/1-before");
  assert.ok(first, "a session's first is taken whatever it holds: the rest are measured from it");
  writeFileSync(join(dir, "small.txt"), "x\n");
  const second = await take("s1/1-after", first!);
  assert.ok(second, "the large file is there already");
  assert.deepEqual((await changes(dir, first!, second!)).map((f) => f.path), ["small.txt"]);
  writeFileSync(join(dir, "data.bin"), big(2));
  const was = await objects();
  assert.equal(await take("s1/2-after", second!), null);
  assert.match(why, /too large to keep, data\.bin most of all\./);
  assert.equal(await objects(), was, "nothing of it is left in the repository");
  // Many files that are each within it, and one left out by git: together they are what counts.
  writeFileSync(join(dir, "data.bin"), big(1));
  for (let i = 0; i < 4; i++) writeFileSync(join(dir, `part-${i}.bin`), big(i + 3, 30_000));
  assert.equal(await take("s1/3-before"), null);
  writeFileSync(join(dir, ".gitignore"), "node_modules/\npart-*.bin\n");
  assert.ok(await take("s1/4-before"));
});

test("undoing an earlier turn takes back only the files it touched", async () => {
  const dir = await repo();
  const t1 = await capture(dir, "t4/1-before");
  writeFileSync(join(dir, "keep.txt"), "turn one\n");
  const t1after = await capture(dir, "t4/1-after");
  writeFileSync(join(dir, "other.txt"), "turn two\n");
  const t2after = await capture(dir, "t4/2-after");
  assert.ok(t1 && t1after && t2after);
  await restore(dir, t1, await changes(dir, t1, t1after));
  assert.equal(read(dir, "keep.txt").toString(), "one\ntwo\nthree\n");
  assert.equal(read(dir, "other.txt").toString(), "turn two\n", "turn two's file stays");
});

test("a thread's snapshots are dropped when it's forgotten, and only that thread's", async () => {
  const dir = await repo();
  await capture(dir, "gone/1-before");
  await capture(dir, "kept/1-before");
  await forget(dir, "gone");
  const refs = await git(dir, "for-each-ref", "--format=%(refname)", "refs/liner/");
  assert.equal(refs, "refs/liner/kept/1-before\n");
});

test("a project in a folder of a bigger repository (a home folder that is one): its own paths, and a commit of them works", async () => {
  const top = await repo();
  const dir = join(top, "Project", "Liner Codes", "Test");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.html"), "<h1>one</h1>\n");
  const before = await capture(dir, "nested/1-before");
  writeFileSync(join(dir, "index.html"), "<h1>two</h1>\n");
  writeFileSync(join(top, "keep.txt"), "outside the project\n");
  const after = await capture(dir, "nested/1-after");
  assert.ok(before && after);
  const files = await changes(dir, before, after);
  assert.deepEqual(files.map((f) => f.path), ["index.html"], "the project's own path, and nothing from outside its folder");
  const [diff] = await diffFiles(dir, before, after, files);
  assert.deepEqual([diff.before, diff.after], ["<h1>one</h1>\n", "<h1>two</h1>\n"]);
  // What the commit card runs, from the project's folder.
  await git(dir, "add", "-A", "--", ...files.map((f) => f.path));
  await git(dir, "commit", "-q", "-m", "two", "--", ...files.map((f) => f.path));
  assert.match(await git(top, "show", "--name-only", "--format=", "HEAD"), /^Project\/Liner Codes\/Test\/index\.html$/m);
  // A checkpoint saved with paths from the repository's top still finds its files.
  const prefix = await prefixOf(dir);
  assert.equal(prefix, "Project/Liner Codes/Test/");
  assert.equal(local("Project/Liner Codes/Test/index.html", prefix), "index.html");
  await restore(dir, before, [{ path: "Project/Liner Codes/Test/index.html", status: "modified", added: 1, removed: 1 }]);
  assert.equal(read(dir, "index.html").toString(), "<h1>one</h1>\n");
  assert.equal(read(top, "keep.txt").toString(), "outside the project\n", "files outside the project are left alone");
  await forget(dir, "nested");
});

// A name from a Mac screenshot (a narrow no-break space before AM), one with an accent, and one
// git would read as a pattern unless it's told otherwise.
const ODD = ["café.txt", "Screenshot 9.41.00 AM.png", "*.txt", "dir é/naïve.md"];

test("names git would quote or read as patterns: read, shown and undone as they are", async () => {
  const dir = await repo();
  mkdirSync(join(dir, "dir é"), { recursive: true });
  for (const f of ODD) writeFileSync(join(dir, f), `${f} as it was\n`);
  await git(dir, "add", "-A");
  await git(dir, "commit", "-q", "-m", "odd names");
  const before = await capture(dir, "odd/1-before");
  writeFileSync(join(dir, "café.txt"), "changed\nand longer\n");
  writeFileSync(join(dir, "Screenshot 9.41.00 AM.png"), "changed\n");
  rmSync(join(dir, "*.txt"));
  renameSync(join(dir, "dir é/naïve.md"), join(dir, "dir é/rené.md"));
  writeFileSync(join(dir, "über.txt"), "new\n");
  const after = await capture(dir, "odd/1-after");
  assert.ok(before && after);
  const files = await changes(dir, before, after);
  const by = new Map(files.map((f) => [f.path, f]));
  assert.deepEqual({ ...by.get("café.txt") }, { path: "café.txt", status: "modified", added: 2, removed: 1, rel: true });
  assert.equal(by.get("Screenshot 9.41.00 AM.png")?.status, "modified");
  assert.equal(by.get("*.txt")?.status, "deleted");
  assert.equal(by.get("dir é/rené.md")?.from, "dir é/naïve.md");
  assert.equal(by.get("über.txt")?.status, "added");
  const [diff] = await diffFiles(dir, before, after, [by.get("café.txt")!]);
  assert.equal(diff.after, "changed\nand longer\n");

  await restore(dir, before, files);
  for (const f of ODD) assert.equal(read(dir, f).toString(), `${f} as it was\n`, f);
  assert.ok(!existsSync(join(dir, "über.txt")) && !existsSync(join(dir, "dir é/rené.md")));
  // keep.txt matches `*.txt`; a pattern would have put it back too, or failed.
  assert.equal(await git(dir, "status", "--porcelain"), "");

  // A turn that only deleted `*.txt`: undoing it puts back that file, not every .txt file.
  const b2 = await capture(dir, "odd/2-before");
  rmSync(join(dir, "*.txt"));
  const a2 = await capture(dir, "odd/2-after");
  assert.ok(b2 && a2);
  writeFileSync(join(dir, "keep.txt"), "edited after the turn\n");
  await restore(dir, b2, await changes(dir, b2, a2));
  assert.equal(read(dir, "*.txt").toString(), "*.txt as it was\n");
  assert.equal(read(dir, "keep.txt").toString(), "edited after the turn\n", "a pattern would have put keep.txt back too");

  // The Files panel and @ mentions read the same names.
  writeFileSync(join(dir, "café.txt"), "again\n");
  assert.ok((await listFiles(dir)).includes("café.txt"));
  assert.ok((await gitStatus(dir)).changes.some((c) => c.path === "café.txt" && c.status === "modified"));
});

test("undo that can't happen says so and changes nothing: a missing snapshot, a missing folder", async () => {
  const dir = await repo();
  writeFileSync(join(dir, "made.txt"), "the turn made this\n");
  const files = [
    { path: "made.txt", status: "added" as const, added: 1, removed: 0 },
    { path: "keep.txt", status: "modified" as const, added: 1, removed: 1 },
  ];
  await assert.rejects(restore(dir, "0123456789abcdef0123456789abcdef01234567", files), /snapshot from before that turn is gone/);
  assert.ok(existsSync(join(dir, "made.txt")), "nothing is deleted when the snapshot is gone");
  // A file the snapshot doesn't have: git refuses, and the turn's new file is still there.
  const head = (await git(dir, "rev-parse", "HEAD")).trim();
  await assert.rejects(restore(dir, head, [...files, { path: "never-there.txt", status: "modified", added: 1, removed: 0 }]), /git couldn't put the files back/);
  assert.ok(existsSync(join(dir, "made.txt")), "checkout comes before deleting, so a failed one deletes nothing");
  await assert.rejects(restore(join(dir, "gone-folder"), head, files), /isn't there any more/);
});

test("undo refuses to overwrite what changed after the turn, unless forced, and keeps a snapshot to undo the undo", async () => {
  const dir = await repo();
  const before = await capture(dir, "u/1-before");
  writeFileSync(join(dir, "keep.txt"), "turn one\n");
  writeFileSync(join(dir, "made.txt"), "turn one made it\n");
  const after = await capture(dir, "u/1-after");
  assert.ok(before && after);
  const turn = { from: before, to: after, files: await changes(dir, before, after) };
  // You edit the file afterwards.
  writeFileSync(join(dir, "keep.txt"), "my own edit\n");
  await assert.rejects(undo(dir, "u/undo-1", [turn]), /Changed after that turn: keep\.txt\./);
  assert.equal(read(dir, "keep.txt").toString(), "my own edit\n", "nothing was put back");
  assert.ok(existsSync(join(dir, "made.txt")));

  const redo = await undo(dir, "u/undo-2", [turn], true);
  assert.equal(read(dir, "keep.txt").toString(), "one\ntwo\nthree\n");
  assert.ok(!existsSync(join(dir, "made.txt")));
  // The undo itself can be taken back from its snapshot.
  assert.equal(await git(dir, "show", `${redo}:keep.txt`), "my own edit\n");
  assert.equal(await git(dir, "show", `${redo}:made.txt`), "turn one made it\n");
  assert.equal((await git(dir, "rev-parse", "refs/liner/u/undo-2")).trim(), redo);

  // Untouched since the turn: no force needed.
  const b2 = await capture(dir, "u/2-before");
  writeFileSync(join(dir, "other.txt"), "turn two\n");
  const a2 = await capture(dir, "u/2-after");
  assert.ok(b2 && a2);
  await undo(dir, "u/undo-3", [{ from: b2, to: a2, files: await changes(dir, b2, a2) }]);
  assert.ok(!existsSync(join(dir, "other.txt")));
});

test("a same-size edit in the second the index was written still shows in the snapshot", async () => {
  // git trusts a file's size and time when they're older than the index; a copy of the index
  // dated now would vouch for an edit made in the same second as the real one was written.
  const dir = await repo();
  for (let round = 0; round < 3; round++) {
    // Start at the top of a second, so the write, the add and the edit share one.
    await new Promise((ok) => setTimeout(ok, 1000 - (Date.now() % 1000) + 20));
    writeFileSync(join(dir, "race.txt"), `aaaa${round}\n`);
    await git(dir, "add", "race.txt");
    writeFileSync(join(dir, "race.txt"), `bbbb${round}\n`);
    // The snapshot is taken in a later second.
    await new Promise((ok) => setTimeout(ok, 1000 - (Date.now() % 1000) + 20));
    const snap = await capture(dir, `race/${round}`);
    assert.ok(snap);
    assert.equal(await git(dir, "show", `${snap}:race.txt`), `bbbb${round}\n`, `round ${round}`);
  }
});

test("a repository inside the project with no commit yet doesn't stop the snapshot", async () => {
  const dir = await repo();
  const sub = join(dir, "vendor", "lib");
  mkdirSync(sub, { recursive: true });
  await git(sub, "init", "-q", "-b", "main");
  writeFileSync(join(sub, "a.js"), "inner\n");
  const before = await capture(dir, "nest/1-before");
  assert.ok(before, "a snapshot, without the inner repository");
  writeFileSync(join(dir, "keep.txt"), "changed beside it\n");
  const after = await capture(dir, "nest/1-after");
  assert.ok(after);
  assert.deepEqual((await changes(dir, before, after)).map((f) => f.path), ["keep.txt"]);
});

test("a turn that pulls only claims the files it wrote, not the ones that came in with HEAD", async () => {
  const dir = await repo();
  // Upstream work, committed before the turn started.
  await git(dir, "checkout", "-q", "-b", "upstream");
  writeFileSync(join(dir, "gone.txt"), "changed upstream\n");
  writeFileSync(join(dir, "theirs.txt"), "added upstream\n");
  await git(dir, "add", "-A");
  await run("git", ["-c", "commit.gpgsign=false", "commit", "-q", "-m", "upstream"], { cwd: dir, env: { ...process.env, ...who, GIT_COMMITTER_DATE: "2020-01-01T00:00:00Z", GIT_AUTHOR_DATE: "2020-01-01T00:00:00Z" } });
  await git(dir, "checkout", "-q", "main");
  const before = await capture(dir, "pull/1-before");
  // The turn: a fast-forward pull, a file of its own, and a commit of its own.
  await git(dir, "merge", "-q", "--ff-only", "upstream");
  writeFileSync(join(dir, "mine.txt"), "the turn wrote this\n");
  writeFileSync(join(dir, "committed.txt"), "the turn committed this\n");
  await git(dir, "add", "committed.txt");
  await git(dir, "commit", "-q", "-m", "the turn's commit");
  const after = await capture(dir, "pull/1-after");
  assert.ok(before && after);
  assert.deepEqual((await changes(dir, before, after)).map((f) => f.path).sort(), ["committed.txt", "gone.txt", "mine.txt", "theirs.txt"]);
  assert.deepEqual((await changes(dir, before, after, { turn: true })).map((f) => f.path).sort(), ["committed.txt", "mine.txt"]);
  // HEAD didn't move: every change is the turn's.
  const b2 = await capture(dir, "pull/2-before");
  writeFileSync(join(dir, "keep.txt"), "edited\n");
  const a2 = await capture(dir, "pull/2-after");
  assert.ok(b2 && a2);
  assert.deepEqual((await changes(dir, b2, a2, { turn: true })).map((f) => f.path), ["keep.txt"]);
});

test("a folder its repository ignores isn't a Git project", async () => {
  const top = await repo();
  writeFileSync(join(top, ".gitignore"), "node_modules/\nscratch/\n");
  mkdirSync(join(top, "scratch", "app"), { recursive: true });
  mkdirSync(join(top, "web"), { recursive: true });
  assert.equal(await isRepo(join(top, "scratch", "app")), false);
  assert.equal(await isRepo(join(top, "web")), true);
  assert.equal(await isRepo(top), true);
  assert.equal(await isRepo(tmpdir()), false);
});

test("changes: a signed commit with log.showSignature on doesn't lose a file from the turn", async (t) => {
  const key = join(mkdtempSync(join(tmpdir(), "liner-key-")), "k");
  if ((await run("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", key])).code !== 0) return t.skip("no ssh-keygen");
  const dir = await repo();
  await git(dir, "checkout", "-q", "-b", "upstream");
  writeFileSync(join(dir, "theirs.txt"), "from upstream\n");
  await git(dir, "add", "-A");
  await run("git", ["-c", "commit.gpgsign=false", "commit", "-q", "-m", "upstream"], { cwd: dir, env: { ...process.env, ...who, GIT_COMMITTER_DATE: "2020-01-01T00:00:00Z" } });
  await git(dir, "checkout", "-q", "main");
  await git(dir, "config", "log.showSignature", "true");
  const before = await capture(dir, "signed/1-before");
  await git(dir, "merge", "-q", "--ff-only", "upstream");
  writeFileSync(join(dir, "signed.txt"), "the turn committed this\n");
  await git(dir, "add", "signed.txt");
  await git(dir, "-c", "gpg.format=ssh", "-c", `user.signingkey=${key}`, "commit", "-q", "-S", "-m", "signed");
  const after = await capture(dir, "signed/1-after");
  assert.ok(before && after);
  assert.deepEqual((await changes(dir, before, after, { turn: true })).map((f) => f.path), ["signed.txt"]);
});

test("keep: a fork's hold on the snapshots it copied is one ref each, the same commit once", async () => {
  const dir = await repo();
  const a = (await git(dir, "rev-parse", "HEAD")).trim();
  writeFileSync(join(dir, "keep.txt"), "a\n");
  await git(dir, "add", "-A");
  await git(dir, "commit", "-q", "-m", "two");
  const b = (await git(dir, "rev-parse", "HEAD")).trim();
  writeFileSync(join(dir, "keep.txt"), "b\n");
  await git(dir, "add", "-A");
  await git(dir, "commit", "-q", "-m", "three");
  const c = (await git(dir, "rev-parse", "HEAD")).trim();
  await keep(dir, "fork1", [a, b, c, a]);
  const refs = (await git(dir, "for-each-ref", "--format=%(refname) %(objectname)", "refs/liner/fork1")).trim().split("\n").filter(Boolean);
  assert.deepEqual(refs, [`refs/liner/fork1/kept-0 ${a}`, `refs/liner/fork1/kept-1 ${b}`, `refs/liner/fork1/kept-2 ${c}`]);
  await keep(dir, "fork2", []);
  assert.equal((await git(dir, "for-each-ref", "--format=%(refname)", "refs/liner/fork2")).trim(), "");
});

test("a turn that made a folder where a file was, or a file where a folder was, is put back and undone without a fault", async () => {
  // lstat of a path under what is a file now says ENOTDIR, not that nothing is there: the files were back and it still threw.
  const dir = await repo();
  mkdirSync(join(dir, "docs"));
  writeFileSync(join(dir, "docs/guide.txt"), "a guide in a folder\n");
  const before = await capture(dir, "kind/1-before");
  assert.ok(before);
  const turn = () => {
    rmSync(join(dir, "keep.txt"));
    mkdirSync(join(dir, "keep.txt/deep"), { recursive: true });
    writeFileSync(join(dir, "keep.txt/deep/inside.txt"), "the file became a folder\n");
    rmSync(join(dir, "docs"), { recursive: true });
    writeFileSync(join(dir, "docs"), "the folder became a file\n");
  };
  turn();
  const after = await capture(dir, "kind/1-after");
  assert.ok(after);
  const files = await changes(dir, before, after);
  const asBefore = () => {
    assert.equal(read(dir, "keep.txt").toString(), "one\ntwo\nthree\n");
    assert.equal(read(dir, "docs/guide.txt").toString(), "a guide in a folder\n");
  };
  await restore(dir, before, files);
  asBefore();
  // The other way, onto a folder that is as it was before: how work done on a server comes in.
  await restore(dir, after, await changes(dir, after, before));
  assert.equal(read(dir, "keep.txt/deep/inside.txt").toString(), "the file became a folder\n");
  assert.equal(read(dir, "docs").toString(), "the folder became a file\n");
  await undo(dir, "kind/1-undo", [{ from: before, to: after, files }]);
  asBefore();
});

/** A commit on top of `base`'s files with these put in place or taken out (null), as another computer would have made it: `->x` is a link to x. */
async function madeOf(dir: string, base: string, change: Record<string, string | null>) {
  const index = join(mkdtempSync(join(tmpdir(), "liner-idx-")), "index");
  const g = async (args: string[], input?: string) => {
    const r = await run("git", ["-c", "core.ignorecase=false", ...args], { cwd: dir, env: { ...process.env, ...who, GIT_INDEX_FILE: index }, input });
    assert.equal(r.code, 0, r.stderr);
    return r.stdout.trim();
  };
  await g(["read-tree", base]);
  for (const [path, text] of Object.entries(change)) {
    const sha = text === null ? "0".repeat(40) : await g(["hash-object", "-w", "--stdin"], text.replace(/^->/, ""));
    await g(["update-index", "-z", "--index-info"], `${text === null ? "0" : text.startsWith("->") ? "120000" : "100644"} ${sha}\t${path}\0`);
  }
  return g(["commit-tree", await g(["write-tree"]), "-p", base, "-m", "x"]);
}
/** Whether this disk takes two spellings of a name for one file, as a Mac's does unless it was set up otherwise. */
const oneName = (() => {
  const d = mkdtempSync(join(tmpdir(), "liner-case-"));
  writeFileSync(join(d, "a"), "");
  return existsSync(join(d, "A"));
})();

test("Putting files back never removes one under another spelling of its name: another case, a folder's case, an accent written in two ways", async () => {
  const dir = await repo(false);
  mkdirSync(join(dir, "src/components"), { recursive: true });
  writeFileSync(join(dir, "readme.md"), "the person's readme\n");
  writeFileSync(join(dir, "src/components/Button.tsx"), "export const Button = 1;\n");
  writeFileSync(join(dir, "caf\u00e9.txt"), "one accent\n");
  await git(dir, "add", "-A");
  await git(dir, "commit", "-q", "-m", "start");
  const was = (await capture(dir, "case/before"))!;
  for (const [from, to, text] of [["readme.md", "README.md", "the person's readme\n"], ["src/components/Button.tsx", "src/Components/Button.tsx", "export const Button = 1;\n"], ["caf\u00e9.txt", "cafe\u0301.txt", "one accent\n"]] as const) {
    const there = await madeOf(dir, was, { [from]: null, [to]: text });
    // In: what the other computer renamed. Then back out again, which is what Undo does.
    await restore(dir, there, await changes(dir, there, was));
    assert.equal(read(dir, to).toString(), text, `${from} as ${to}`);
    assert.equal(readdirSync(join(dir, to, "..")).filter((f) => f.normalize("NFC").toLowerCase() === to.split("/").pop()!.normalize("NFC").toLowerCase()).length, 1);
    await restore(dir, was, await changes(dir, was, there));
    assert.equal(read(dir, from).toString(), text, `${from} is back`);
    if (oneName) assert.ok(readdirSync(dir, { recursive: true }).map((f) => String(f).normalize("NFC")).includes(from.normalize("NFC")), `${from} is spelled as it was`);
  }
  // One that is only new there stands on the person's own of another case here: taking the new one out again leaves theirs.
  const both = await madeOf(dir, was, { "README.md": "another file, on a disk that has both\n" });
  await restore(dir, was, await changes(dir, was, both));
  assert.equal(read(dir, "readme.md").toString(), "the person's readme\n");
  // A folder that none of what goes was in, as it is called here, keeps its name: the rest of the project calls it so.
  if (!oneName) return;
  writeFileSync(join(dir, "src/components/Card.tsx"), "export const Card = 1;\n");
  const third = await madeOf(dir, was, { "src/components/Button.tsx": null, "src/COMPONENTS/Button.tsx": "2\n" });
  const second = await madeOf(dir, was, { "src/components/Button.tsx": null, "src/Components/Button.tsx": "1\n" });
  await restore(dir, second, await changes(dir, second, third));
  assert.deepEqual([readdirSync(join(dir, "src")), read(dir, "src/components/Button.tsx").toString()], [["components"], "1\n"]);
});

test("Putting files back writes, renames and removes nothing through a link, and says which link stopped it", async () => {
  const dir = await repo();
  const other = mkdtempSync(join(tmpdir(), "liner-other-"));
  writeFileSync(join(other, "index.ts"), "// another project's own\n");
  symlinkSync(other, join(dir, "shared"));
  const was = (await capture(dir, "link/before"))!;
  // The turn put a real folder in the link's place: undone, the link is back and what it points at was never touched.
  rmSync(join(dir, "shared"));
  mkdirSync(join(dir, "shared"));
  writeFileSync(join(dir, "shared/index.ts"), "// a stub\n");
  const after = (await capture(dir, "link/after"))!;
  await restore(dir, was, await changes(dir, was, after));
  assert.ok(lstatSync(join(dir, "shared")).isSymbolicLink());
  assert.deepEqual([readdirSync(other), readFileSync(join(other, "index.ts"), "utf8")], [["index.ts"], "// another project's own\n"]);
  // A folder of the project's that is a link by now: neither what comes back nor what goes is looked for in it.
  mkdirSync(join(dir, "docs"));
  writeFileSync(join(dir, "docs/index.ts"), "before\n");
  writeFileSync(join(dir, "docs/more.ts"), "before\n");
  const a = (await capture(dir, "link/2-before"))!;
  const b = await madeOf(dir, a, { "docs/index.ts": "after\n", "docs/new.ts": "after\n" });
  rmSync(join(dir, "docs"), { recursive: true });
  symlinkSync(other, join(dir, "docs"));
  writeFileSync(join(other, "new.ts"), "// also another project's\n");
  for (const [to, from] of [[a, b], [b, a]] as const) await assert.rejects(restore(dir, to, await changes(dir, to, from)), /docs is a link here/);
  assert.ok(lstatSync(join(dir, "docs")).isSymbolicLink());
  assert.deepEqual([readdirSync(other).sort(), readFileSync(join(other, "index.ts"), "utf8")], [["index.ts", "new.ts"], "// another project's own\n"]);
});

test("A file never takes the place of a folder that holds something the turn didn't make, which git would throw away with it", async () => {
  const dir = await repo(false);
  writeFileSync(join(dir, ".gitignore"), "*.log\n");
  writeFileSync(join(dir, "data"), "a file\n");
  await git(dir, "add", "-A");
  await git(dir, "commit", "-q", "-m", "start");
  const before = (await capture(dir, "place/before"))!;
  rmSync(join(dir, "data"));
  mkdirSync(join(dir, "data"));
  writeFileSync(join(dir, "data/x.txt"), "the turn's\n");
  const after = (await capture(dir, "place/after"))!;
  writeFileSync(join(dir, "data/my.log"), "the person's, and git ignores it\n");
  const files = await changes(dir, before, after);
  await assert.rejects(restore(dir, before, files), /data\/my\.log/);
  assert.equal(read(dir, "data/my.log").toString(), "the person's, and git ignores it\n");
  assert.equal(read(dir, "data/x.txt").toString(), "the turn's\n", "and nothing else was touched");
  rmSync(join(dir, "data/my.log"));
  await restore(dir, before, files);
  assert.equal(read(dir, "data").toString(), "a file\n");
});

const put = (dir: string, path: string, text: string) => (mkdirSync(dirname(join(dir, path)), { recursive: true }), writeFileSync(join(dir, path), text));
/** Turns made one after another, and what undo is asked with: newest first. `between` is what the person does after each. */
async function turnsOf(dir: string, name: string, list: ((dir: string) => void)[], between: ((dir: string) => void)[] = []): Promise<Undo[]> {
  const out: Undo[] = [];
  for (const [i, turn] of list.entries()) {
    const from = (await capture(dir, `${name}/${i}-before`))!;
    turn(dir);
    const to = (await capture(dir, `${name}/${i}-after`))!;
    out.unshift({ from, to, files: await changes(dir, from, to) });
    between[i]?.(dir);
  }
  return out;
}
/** Every file in a folder but git's own, with what is in it, by the names the disk has. */
const all = (dir: string) => Object.fromEntries((readdirSync(dir, { recursive: true }) as string[]).filter((f) => !/^\.git(\/|$)/.test(f) && !lstatSync(join(dir, f)).isDirectory()).sort().map((f) => [f, lstatSync(join(dir, f)).isSymbolicLink() ? "a link" : readFileSync(join(dir, f), "utf8")]));
/** Counts how often `work` reads a folder of the project's (git's own is looked into before every git) and how many names it compares, and how often the event loop came round between its first removal and its last. */
async function counted(t: TestContext, work: () => Promise<unknown>) {
  const n = { reads: 0, names: 0, removed: 0, rounds: 0 };
  let [round, first, last] = [0, 0, 0];
  const real = { readdirSync: fs.readdirSync, rmSync: fs.rmSync, normalize: String.prototype.normalize };
  Object.assign(fs, {
    readdirSync: (...a: Parameters<typeof real.readdirSync>) => ((n.reads += /\.git(?:\/|$)/.test(String(a[0])) ? 0 : 1), real.readdirSync(...a)),
    rmSync: (...a: Parameters<typeof real.rmSync>) => (n.removed++, (first ||= round + 1), (last = round + 1), real.rmSync(...a)),
  });
  syncBuiltinESMExports();
  String.prototype.normalize = function (this: string, form?: string) {
    n.names++;
    return real.normalize.call(this, form);
  };
  let on = true;
  const turn = () => void (on && (round++, setImmediate(turn)));
  setImmediate(turn);
  const back = () => {
    on = false;
    Object.assign(fs, { readdirSync: real.readdirSync, rmSync: real.rmSync });
    syncBuiltinESMExports();
    String.prototype.normalize = real.normalize;
  };
  t.after(back);
  try {
    await work();
  } finally {
    back();
  }
  return { ...n, rounds: last - first };
}

test("Undo of thousands of new files in one folder reads that folder once, compares each name once, and lets the engine go on meanwhile", { timeout: 240_000 }, async (t) => {
  // Counted, not timed: a folder read again for each of its files, and each file put back compared with each one taken away, stood the whole engine still for most of a minute.
  const N = 5000;
  const dir = await repo();
  const was = all(dir);
  const turns = await turnsOf(dir, "many", [(d) => (mkdirSync(join(d, "icons")), Array.from({ length: N }, (_, i) => writeFileSync(join(d, `icons/icon-${i}.svg`), `<svg id="${i}"/>\n`)))]);
  const n = await counted(t, () => undo(dir, "many/undo", turns));
  assert.deepEqual(all(dir), was);
  assert.ok(n.removed >= N, `${n.removed} removed`);
  assert.equal(n.reads, 1, "the one folder");
  assert.ok(n.names <= 30 * N, `${n.names} spellings made`);
  assert.ok(n.rounds >= 3, `the event loop came round ${n.rounds} times while ${N} files went`);
});

test("Undo of a folder moved with thousands of files in it compares each name once, and reads each folder once", { timeout: 240_000 }, async (t) => {
  const N = 2000;
  const dir = await repo(false);
  for (let i = 0; i < N; i++) put(dir, `src/part-${i % 20}/file-${i}.ts`, `export const v${i} = ${i};\n`);
  await git(dir, "add", "-A");
  await git(dir, "commit", "-q", "-m", "start");
  const was = all(dir);
  const turns = await turnsOf(dir, "moved", [(d) => (mkdirSync(join(d, "app")), renameSync(join(d, "src"), join(d, "app/src")))]);
  const n = await counted(t, () => undo(dir, "moved/undo", turns));
  assert.deepEqual(all(dir), was);
  assert.equal(n.reads, 20, "each of the 20 folders");
  assert.ok(n.names <= 40 * N, `${n.names} spellings made for ${N} files`);
});

test("A folder renamed only in its case comes back under its old name with all its files, each folder read once", { timeout: 120_000 }, async (t) => {
  const N = 200;
  const dir = await repo(false);
  for (let i = 0; i < N; i++) put(dir, `src/comp/file-${i}.ts`, `${i}\n`);
  await git(dir, "add", "-A");
  await git(dir, "commit", "-q", "-m", "start");
  const was = all(dir);
  const before = (await capture(dir, "folder/before"))!;
  const after = await madeOf(dir, before, Object.fromEntries(Array.from({ length: N }, (_, i) => [[`src/comp/file-${i}.ts`, null], [`src/Comp/file-${i}.ts`, `${i}\n`]] as [string, string | null][]).flat()));
  await restore(dir, after, await changes(dir, after, before));
  assert.ok(readdirSync(join(dir, "src")).includes("Comp"));
  const n = await counted(t, async () => restore(dir, before, await changes(dir, before, after)));
  assert.deepEqual(all(dir), was);
  assert.ok(n.reads <= (oneName ? 3 : 4), `each folder was read ${n.reads} times`);
  assert.ok(n.names <= 60 * N, `${n.names} spellings made for ${N} files`);
});

/** Undoes a turn that made `N` files in out/, with `someone` at work in the folder as soon as the first of them is gone. */
async function meanwhile(dir: string, name: string, N: number, someone: () => void) {
  const file = (i: number) => `out/f-${String(i).padStart(5, "0")}.txt`;
  const turns = await turnsOf(dir, name, [(d) => (mkdirSync(join(d, "out")), Array.from({ length: N }, (_, i) => writeFileSync(join(d, file(i)), "x\n")))]);
  let on = true;
  const look = () => void (on && (existsSync(join(dir, file(0))) ? setImmediate(look) : ((on = false), existsSync(join(dir, file(N - 1))) && someone())));
  setImmediate(look);
  await undo(dir, `${name}/undo`, turns);
  on = false;
}
test("What someone does in the folder while an undo is at work there is seen: a file they renamed stays, and so does what a folder they made a link points at", { timeout: 120_000 }, async () => {
  const N = 3000;
  const last = `f-${String(N - 1).padStart(5, "0")}.txt`;
  if (oneName) {
    const dir = await repo();
    await meanwhile(dir, "case", N, () => renameSync(join(dir, "out", last), join(dir, "out", last.toUpperCase())));
    assert.deepEqual(readdirSync(join(dir, "out")), [last.toUpperCase()]);
  }
  const dir = await repo();
  const other = mkdtempSync(join(tmpdir(), "liner-other-"));
  put(other, last, "another project's own\n");
  await meanwhile(dir, "link", N, () => (renameSync(join(dir, "out"), join(dir, "out-was")), symlinkSync(other, join(dir, "out"))));
  assert.deepEqual([readdirSync(other), existsSync(join(dir, "out-was", last))], [[last], true]);
});

test("Undo over several turns looks at every one of them before the first file is written: what stops an older one leaves the newer one's work alone", async () => {
  const start = async () => {
    const dir = await repo(false);
    for (const [p, text] of [[".gitignore", "*.log\n"], ["conf", "a file\n"], ["a.txt", "1\n"], ["docs/index.ts", "before\n"]] as const) put(dir, p, text);
    await git(dir, "add", "-A");
    await git(dir, "commit", "-q", "-m", "start");
    return dir;
  };
  const folder = (d: string) => (rmSync(join(d, "conf")), put(d, "conf/x.txt", "x\n"));
  const newer = (d: string) => put(d, "a.txt", "2\n");
  const stopped = async (dir: string, name: string, turns: Undo[], why: RegExp, force = false) => {
    const was = all(dir);
    await assert.rejects(undo(dir, `${name}/undo`, turns, force), (e: Error) => why.test(e.message) && /othing (?:was|could be) put back|can't be put back/.test(e.message) && !/Not put back/.test(e.message));
    assert.deepEqual(all(dir), was, `${name}: nothing was written`);
  };
  // What git ignores stands in a folder the older turn made of a file.
  const a = await start();
  await stopped(a, "log", await turnsOf(a, "log", [(d) => (folder(d), put(d, "conf/run.log", "log\n")), newer]), /conf\/run\.log is in the way of conf/);
  // The older turn's snapshot is gone.
  const b = await start();
  const two = await turnsOf(b, "gone", [(d) => put(d, "b.txt", "b\n"), newer]);
  await stopped(b, "gone", [two[0], { ...two[1], from: "0123456789012345678901234567890123456789" }], /snapshot from before that turn is gone/);
  // A folder of the older turn's files is a link by now.
  const c = await start();
  const linked = await turnsOf(c, "link", [(d) => put(d, "docs/index.ts", "after\n"), newer]);
  const other = mkdtempSync(join(tmpdir(), "liner-other-"));
  rmSync(join(c, "docs"), { recursive: true });
  symlinkSync(other, join(c, "docs"));
  await stopped(c, "link", linked, /docs is a link here/, true);
  // The person's own file, which the newer turn took away, would come back into a folder that has to be a file again for the older one.
  const d = await start();
  await stopped(d, "between", await turnsOf(d, "between", [folder, (x) => (newer(x), rmSync(join(x, "conf/mine.txt")))], [(x) => put(x, "conf/mine.txt", "mine\n")]), /conf\/mine\.txt is in the way of conf/);
});

test("Undo over several turns puts each file back as the oldest of them found it, whatever became of it in between", async () => {
  const dir = await repo(false);
  for (const [p, text] of [["both.txt", "0\n"], ["flip", "a file\n"], ["dir/a.txt", "a\n"], ["dir/b.txt", "b\n"], ["readme.md", "r\n"], ["old.txt", "a file that moves\nwith a few lines\nso git sees it\n"], ["back.txt", "back\n"]] as const) put(dir, p, text);
  await git(dir, "add", "-A");
  await git(dir, "commit", "-q", "-m", "start");
  const was = all(dir);
  const turns = await turnsOf(dir, "chain", [
    (d) => (put(d, "both.txt", "1\n"), rmSync(join(d, "flip")), put(d, "flip/x.txt", "x\n"), put(d, "dir/a.txt", "a2\n"), renameSync(join(d, "old.txt"), join(d, "mid.txt")), put(d, "new.txt", "new\n"), rmSync(join(d, "back.txt")), renameSync(join(d, "readme.md"), join(d, "README.md"))),
    (d) => (put(d, "both.txt", "2\n"), put(d, "flip/y.txt", "y\n"), rmSync(join(d, "dir"), { recursive: true }), symlinkSync(".", join(d, "dir")), renameSync(join(d, "mid.txt"), join(d, "last.txt")), put(d, "new.txt", "newer\n"), put(d, "back.txt", "another\n"), put(d, "README.md", "r2\n")),
    (d) => (rmSync(join(d, "both.txt")), rmSync(join(d, "flip"), { recursive: true }), put(d, "flip", "another file\n"), rmSync(join(d, "new.txt")), put(d, "last.txt", "all of it is other words now\n")),
  ]);
  await undo(dir, "chain/undo", turns);
  assert.deepEqual(all(dir), was);
});

test("An undo that breaks off as it writes says which files are back, which aren't and which it left broken, and never that nothing was put back", async (t) => {
  if (process.getuid?.() === 0) return t.skip("nothing is locked for root");
  const dir = await repo(false);
  for (const p of ["b.txt", "f/a.txt", "z.txt"]) put(dir, p, "1\n");
  await git(dir, "add", "-A");
  await git(dir, "commit", "-q", "-m", "start");
  const turns = await turnsOf(dir, "half", [(d) => (put(d, "f/a.txt", "2\n"), put(d, "f/n.txt", "n\n")), (d) => (put(d, "b.txt", "2\n"), put(d, "z.txt", "2\n"))]);
  chmodSync(join(dir, "f"), 0o555);
  t.after(() => chmodSync(join(dir, "f"), 0o755));
  const now = all(dir);
  await assert.rejects(undo(dir, "half/undo", turns), (e: Error) => {
    assert.match(e.message, /Permission denied\. Put back: b\.txt, z\.txt\. Not put back: f\/a\.txt, f\/n\.txt\. The files as they were are kept in refs\/liner\/half\/undo\.$/);
    return true;
  });
  assert.deepEqual(all(dir), { ...now, "b.txt": "1\n", "z.txt": "1\n" });
  // A project that is a folder of a bigger repository says its own paths.
  const inside = await repo(false);
  for (const p of ["web/b.txt", "web/f/a.txt", "f/a.txt"]) put(inside, p, "1\n");
  await git(inside, "add", "-A");
  await git(inside, "commit", "-q", "-m", "start");
  const web = join(inside, "web");
  const its = await turnsOf(web, "web", [(d) => (put(d, "f/a.txt", "2\n"), put(d, "b.txt", "2\n"))]);
  chmodSync(join(web, "f"), 0o555);
  t.after(() => chmodSync(join(web, "f"), 0o755));
  await assert.rejects(undo(web, "web/undo", its), /Put back: b\.txt\. Not put back: f\/a\.txt\. The files/);
  // Git took a file away and couldn't write it again (a full disk): that one is neither, and nothing else was touched.
  const full = await repo();
  const one = await turnsOf(full, "full", [(d) => (put(d, "keep.txt", "2\n"), put(d, "gone.txt", "2\n"))]);
  const bin = mkdtempSync(join(tmpdir(), "liner-bin-"));
  const real = (await run("sh", ["-c", "command -v git"], {})).stdout.trim();
  writeFileSync(join(bin, "git"), `#!/bin/sh\nfor a in "$@"; do [ "$a" = checkout ] && { rm keep.txt; echo "error: unable to write file keep.txt" >&2; exit 1; }; done\nexec "${real}" "$@"\n`, { mode: 0o755 });
  const path = process.env.PATH;
  t.after(() => void (process.env.PATH = path));
  process.env.PATH = `${bin}:${path}`;
  await assert.rejects(undo(full, "full/undo", one), /unable to write file keep\.txt\. Nothing was put back\. Left broken: keep\.txt\. The files as they were are kept in/);
  process.env.PATH = path;
  assert.equal((await git(full, "show", "refs/liner/full/undo:keep.txt")).toString(), "2\n");
});

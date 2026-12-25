/*
  The files of a session on their way to a server and back (trip-copy.ts), on throwaway repositories: a bug here loses someone's code
  or sends a secret of theirs. Each side is a clone of its own, and what crosses between them is only the bundle's bytes.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Item } from "../../contracts/src/index.ts";
import { capture, unlike } from "../src/checkpoints.ts";
import { run } from "../src/exec.ts";
import { CannotGo, chatSince, chatWith, commitsHere, copyOf, copyRef, landIn, mayLand, packTo, refAt, refsIn, secretPath, secretSent, shared, titleOf, treeAt, tripItems, unpack } from "../src/trip-copy.ts";
import { temp } from "./trips-temp.ts";

const who = { GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" };
const git = async (cwd: string, ...args: string[]) => {
  const r = await run("git", ["-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd, env: { ...process.env, ...who }, git: "pressed" });
  assert.equal(r.code, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
};
const put = (dir: string, path: string, text: string | Buffer) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
};
const read = (dir: string, path: string) => readFileSync(join(dir, path), "utf8");
/** A key as the ones that must never leave look, made here so a search of the bundle can't find it by chance. */
const KEY = "sk-never-leaves-0123456789abcdef";

/** The person's folder with a remote, and the server's clone of that remote. */
async function two() {
  const dir = temp("mac");
  await git(dir, "init", "-q", "-b", "main");
  put(dir, ".gitignore", ".env\n.env.local\nnode_modules/\n*.log\n");
  put(dir, "a.txt", "one\ntwo\nthree\n");
  put(dir, "b.txt", "bee\n");
  put(dir, "gone.txt", "to be deleted\n");
  put(dir, "old.txt", "a file that moves\nwith a few lines\nso git sees it\n");
  put(dir, "src/app.ts", "export const a = 1;\n");
  await git(dir, "add", "-A");
  await git(dir, "commit", "-q", "-m", "start");
  const bare = join(temp("origin"), "app.git");
  await git(dir, "clone", "-q", "--bare", dir, bare);
  await git(dir, "remote", "add", "origin", bare);
  await git(dir, "fetch", "-q", "origin");
  const far = join(temp("server"), "app");
  await git(dirname(far), "clone", "-q", bare, far);
  return { dir, far, bare };
}
/** What the person did since: a commit not pushed, edits, a new file, a deletion, a rename, a program, a link and a picture. */
async function work(dir: string) {
  put(dir, "c.txt", "committed, not pushed\n");
  await git(dir, "add", "c.txt");
  await git(dir, "commit", "-q", "-m", "not pushed");
  put(dir, "a.txt", "one\nTWO\nthree\n");
  put(dir, "src/new.ts", "export const b = 2;\n");
  rmSync(join(dir, "gone.txt"));
  renameSync(join(dir, "old.txt"), join(dir, "new.txt"));
  put(dir, "run.sh", "#!/bin/sh\necho hi\n");
  chmodSync(join(dir, "run.sh"), 0o755);
  symlinkSync("a.txt", join(dir, "link"));
  put(dir, "logo.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0x10, 0x00]));
}
/** The folder's copy made here and taken out there, in a worktree of its own as the server makes one. */
async function send(dir: string, far: string, id = "t1") {
  const c = await copyOf(dir, id);
  const have = await shared(dir, await commitsHere(far));
  const pack = await packTo(dir, [copyRef(id)], have);
  await unpack(far, pack, [{ from: copyRef(id), to: copyRef(id), over: true }]);
  const root = join(temp("tree"), "w");
  await git(far, "worktree", "add", "-q", "-b", `liner/trip-${id}`, root, c.head);
  await git(root, "restore", `--source=${c.commit}`, "--worktree", "--", ":/");
  return { c, pack, root };
}
/** What was done in the server's worktree, back in the person's repository at refs/liner/trips/x/there. */
async function back(root: string, dir: string, c: { commit: string; head: string }, id = "t1") {
  const there = await copyOf(root, id);
  await unpack(dir, await packTo(root, [copyRef(id)], [c.head, c.commit]), [{ from: copyRef(id), to: "refs/liner/trips/x/there" }]);
  return { base: c.commit, to: there.commit, head: c.head, branch: "main", thereHead: there.head, there };
}
const land = async (dir: string, o: Awaited<ReturnType<typeof back>>) => {
  const may = await mayLand(dir, o);
  assert.deepEqual(may.in, true, JSON.stringify(may));
  return landIn(dir, { base: o.base, to: o.to, keep: "refs/liner/trips/x/before" });
};

test("A copy holds commits not pushed, edits, new files, deletions, links and executables, and its tree on the other side is the same", async () => {
  const { dir, far } = await two();
  await work(dir);
  const { c, root } = await send(dir, far);
  assert.equal(await treeAt(far, c.commit), c.tree);
  const there = await copyOf(root, "t1");
  assert.equal(there.tree, c.tree, "the folder there holds the same files");
  assert.equal(there.head, c.head);
  assert.equal(read(root, "c.txt"), "committed, not pushed\n");
  assert.equal(read(root, "a.txt"), "one\nTWO\nthree\n");
  assert.ok(!existsSync(join(root, "gone.txt")) && !existsSync(join(root, "old.txt")));
  assert.equal(readlinkSync(join(root, "link")), "a.txt");
  assert.ok(lstatSync(join(root, "run.sh")).mode & 0o100);
  assert.deepEqual(readFileSync(join(root, "logo.png")), readFileSync(join(dir, "logo.png")));
  // The person's own index and branch are as they were.
  assert.equal(await git(dir, "diff", "--cached", "--name-only"), "");
  assert.equal(await git(dir, "log", "-1", "--format=%s"), "not pushed");
});

test("No byte of a .env file or a key is in what is sent, tracked or not, and the names of those left out are said", async () => {
  const { dir, far } = await two();
  put(dir, "conf/.env.production", "KEY=public-default\n");
  await git(dir, "add", "-f", "conf/.env.production");
  await git(dir, "commit", "-q", "-m", "a tracked one");
  await git(dir, "push", "-q", "origin", "main");
  await git(far, "fetch", "-q");
  // Ignored, not ignored, tracked and edited since, and a key by its name.
  put(dir, ".env", `KEY=${KEY}\n`);
  put(dir, "web/.env.staging", `KEY=${KEY}\n`);
  put(dir, "conf/.env.production", `KEY=${KEY}\n`);
  put(dir, "deploy/server.pem", `${KEY}\n`);
  put(dir, ".env.example", "KEY=\n");
  put(dir, "a.txt", "changed too\n");
  const { c, pack, root } = await send(dir, far);
  assert.deepEqual(c.left, [".env", "conf/.env.production", "deploy/server.pem", "web/.env.staging"]);
  assert.equal(read(root, "conf/.env.production"), "KEY=public-default\n", "a tracked one goes as its commit has it");
  assert.equal(read(root, ".env.example"), "KEY=\n");
  for (const p of [".env", "web/.env.staging", "deploy/server.pem"]) assert.ok(!existsSync(join(root, p)), p);
  // Everything the bundle brought, unpacked and read: the key is in none of it.
  assert.ok(!pack.includes(KEY));
  const objects = (await git(far, "cat-file", "--batch-all-objects", "--batch-check=%(objectname) %(objecttype)")).split("\n").filter((l) => l.endsWith(" blob"));
  for (const l of objects) assert.ok(!(await git(far, "cat-file", "blob", l.split(" ")[0])).includes(KEY), l);
  // They are still here.
  assert.equal(read(dir, ".env"), `KEY=${KEY}\n`);
});

test("A secret in a commit not pushed is found, also one taken out again since, so its session stays", async () => {
  const { dir, far } = await two();
  put(dir, "keys/id_rsa", `${KEY}\n`);
  await git(dir, "add", "-A");
  await git(dir, "commit", "-q", "-m", "oops");
  await git(dir, "rm", "-q", "keys/id_rsa");
  await git(dir, "commit", "-q", "-m", "taken out");
  const have = await shared(dir, await commitsHere(far));
  assert.equal(await secretSent(dir, (await git(dir, "rev-parse", "HEAD")), have), "keys/id_rsa");
  // One the remote has already is no news.
  await git(dir, "push", "-q", "origin", "main");
  await git(far, "fetch", "-q");
  assert.equal(await secretSent(dir, (await git(dir, "rev-parse", "HEAD")), await shared(dir, await commitsHere(far))), undefined);
});

test("A folder whose files can't be told apart on the other side stays here: no commit, a merge open, a submodule, a folder of a bigger repository, git-lfs, a shallow clone", async () => {
  const says = async (dir: string) => copyOf(dir, "t1").then(() => "went", (e) => (e instanceof CannotGo ? `${e.id}: ${e.what}` : String(e)));
  const none = temp("none");
  assert.match(await says(none), /^git: .*isn't a git repository/);
  await git(none, "init", "-q", "-b", "main");
  put(none, "a.txt", "a\n");
  assert.match(await says(none), /^git: .*no commit yet/);
  const { dir, bare } = await two();
  assert.match(await says(join(dir, "src")), /^git: .*bigger repository/);
  put(dir, ".gitattributes", "*.psd filter=lfs diff=lfs merge=lfs -text\n");
  put(dir, "big.psd", "not a picture\n");
  assert.match(await says(dir), /^git: big\.psd goes through a filter/);
  rmSync(join(dir, "big.psd"));
  await git(dir, "checkout", "-q", "-b", "side");
  put(dir, "b.txt", "side\n");
  await git(dir, "commit", "-qam", "side");
  await git(dir, "checkout", "-q", "main");
  put(dir, "b.txt", "main\n");
  await git(dir, "commit", "-qam", "main");
  await run("git", ["merge", "side"], { cwd: dir, env: { ...process.env, ...who }, git: "pressed" });
  assert.match(await says(dir), /^git: A merge is open/);
  await git(dir, "merge", "--abort");
  assert.equal(await says(dir), "went");
  put(dir, ".gitmodules", '[submodule "x"]\n\tpath = x\n\turl = ../x\n');
  assert.match(await says(dir), /^git: .*submodules/);
  const cut = join(temp("shallow"), "app");
  await git(dirname(cut), "clone", "-q", "--depth", "1", `file://${bare}`, cut);
  put(cut, "a.txt", "x\n");
  // One commit is a whole history: another is needed for it to be cut short.
  const shallow = (await git(cut, "rev-parse", "--is-shallow-repository")) === "true";
  if (shallow) assert.match(await says(cut), /^git: .*shallow/);
});

test("Files past the limit keep the session here, and the biggest one is named", async () => {
  const { dir } = await two();
  put(dir, "small.bin", Buffer.alloc(200_000, 1));
  put(dir, "film.bin", randomBytes(400_000));
  await copyOf(dir, "t1");
  await assert.rejects(packTo(dir, [copyRef("t1")], [await git(dir, "rev-parse", "HEAD")], 50_000), (e: unknown) => e instanceof CannotGo && e.id === "size" && e.what.startsWith("film.bin ("));
});

test("What the server changed comes in, and the staging area, .env and ignored files are as they were", async () => {
  const { dir, far } = await two();
  await work(dir);
  put(dir, ".env", `KEY=${KEY}\n`);
  put(dir, "node_modules/x/index.js", "mine\n");
  await git(dir, "add", "a.txt");
  const staged = await git(dir, "diff", "--cached");
  const { c, root } = await send(dir, far);
  put(root, "a.txt", "one\nTWO\nthree\nfour\n");
  put(root, "src/there.ts", "export const there = true;\n");
  rmSync(join(root, "b.txt"));
  renameSync(join(root, "new.txt"), join(root, "newer.txt"));
  chmodSync(join(root, "run.sh"), 0o644);
  rmSync(join(root, "link"));
  symlinkSync("src/there.ts", join(root, "link"));
  // A file there became a folder.
  rmSync(join(root, "c.txt"));
  put(root, "c.txt/inside.txt", "deep\n");
  // Its own .env is its own.
  put(root, ".env", "KEY=made-there\n");
  const o = await back(root, dir, c);
  const files = await land(dir, o);
  assert.equal(files.length, 8);
  assert.equal(read(dir, "a.txt"), "one\nTWO\nthree\nfour\n");
  assert.equal(read(dir, "src/there.ts"), "export const there = true;\n");
  assert.ok(!existsSync(join(dir, "b.txt")) && !existsSync(join(dir, "new.txt")));
  assert.equal(read(dir, "c.txt/inside.txt"), "deep\n");
  assert.equal(readlinkSync(join(dir, "link")), "src/there.ts");
  assert.equal(lstatSync(join(dir, "run.sh")).mode & 0o111, 0);
  assert.equal((await copyOf(dir, "t2")).tree, o.there.tree, "the very tree the server had");
  assert.equal(read(dir, ".env"), `KEY=${KEY}\n`);
  assert.equal(read(dir, "node_modules/x/index.js"), "mine\n");
  assert.equal(await git(dir, "diff", "--cached"), staged);
  assert.ok(await refAt(dir, "refs/liner/trips/x/before"), "the folder from before is kept");
});

test("One file changed on both sides keeps every file out, and nothing in the folder is touched", async () => {
  const { dir, far } = await two();
  const { c, root } = await send(dir, far);
  put(root, "a.txt", "the server's\n");
  put(root, "b.txt", "the server's\n");
  put(root, "fresh.txt", "the server's\n");
  const o = await back(root, dir, c);
  put(dir, "a.txt", "the person's\n");
  assert.deepEqual(await mayLand(dir, o), { in: false, why: "changed", files: ["a.txt"] });
  assert.equal(read(dir, "b.txt"), "bee\n");
  assert.ok(!existsSync(join(dir, "fresh.txt")));
  // The same change on both sides stands in nobody's way.
  put(dir, "a.txt", "the server's\n");
  await land(dir, o);
  assert.equal(read(dir, "b.txt"), "the server's\n");
});

test("An ignored file of the person's is not written over by a new one from the server, nor a folder of theirs by a file", async () => {
  const { dir, far } = await two();
  const { c, root } = await send(dir, far);
  put(root, ".gitignore", "node_modules/\n");
  put(root, "notes.log", "the server's\n");
  put(root, "out", "a file\n");
  put(root, "deep/x.txt", "the server's\n");
  const o = await back(root, dir, c);
  put(dir, "notes.log", "the person's, which git ignores\n");
  assert.deepEqual(await mayLand(dir, o), { in: false, why: "changed", files: ["notes.log"] });
  rmSync(join(dir, "notes.log"));
  put(dir, "out/run.log", "the person's, ignored in a folder of theirs\n");
  const may = await mayLand(dir, o);
  assert.equal(may.in, false);
  assert.equal(!may.in && may.why, "inway");
  rmSync(join(dir, "out"), { recursive: true });
  // A file of theirs where a folder comes, and a link that leads the server's file somewhere else.
  put(dir, ".git/info/exclude", "deep\n");
  put(dir, "deep", "a file git ignores\n");
  assert.equal((await mayLand(dir, o)).in, false);
  rmSync(join(dir, "deep"));
  const away = temp("away");
  symlinkSync(away, join(dir, "deep"));
  assert.equal((await mayLand(dir, o)).in, false);
  rmSync(join(dir, "deep"));
  await land(dir, o);
  assert.equal(read(dir, "notes.log"), "the server's\n");
  assert.equal(read(dir, "out"), "a file\n");
});

test("What came back stays beside when the folder moved to another commit or branch, or the server made a commit", async () => {
  const { dir, far } = await two();
  const { c, root } = await send(dir, far);
  put(root, "a.txt", "the server's\n");
  const o = await back(root, dir, c);
  await git(dir, "checkout", "-q", "-b", "other");
  assert.deepEqual(await mayLand(dir, o), { in: false, why: "moved", files: [] });
  await git(dir, "checkout", "-q", "main");
  assert.equal((await mayLand(dir, o)).in, true);
  await git(dir, "commit", "-q", "--allow-empty", "-m", "the person's");
  assert.deepEqual(await mayLand(dir, o), { in: false, why: "moved", files: [] });
  await git(dir, "reset", "-q", "--hard", "HEAD~1");
  await git(root, "commit", "-qam", "the server's");
  const two2 = await back(root, dir, c).catch(() => undefined);
  assert.equal(two2, undefined, "a ref that is there is never written over");
  const there = await copyOf(root, "t1");
  await unpack(dir, await packTo(root, [copyRef("t1")], [c.head, c.commit]), [{ from: copyRef("t1"), to: "refs/liner/trips/y/there" }]);
  assert.deepEqual(await mayLand(dir, { ...o, to: there.commit, thereHead: there.head }), { in: false, why: "commits", files: [] });
});

test("Two names a Mac's disk holds as one, a secret's name and a repository inside are not taken in", async () => {
  const { dir, far } = await two();
  const { c } = await send(dir, far);
  // Made by git alone, as a Linux disk would hold them side by side.
  const made = async (path: string, mode = "100644") => {
    const blob = mode === "160000" ? c.head : (await run("git", ["hash-object", "-w", "--stdin"], { cwd: dir, input: "x\n" })).stdout.trim();
    const index = join(temp("index"), "i");
    const env = { ...process.env, ...who, GIT_INDEX_FILE: index };
    await run("git", ["read-tree", c.commit], { cwd: dir, env });
    await run("git", ["update-index", "--add", "--cacheinfo", `${mode},${blob},${path}`], { cwd: dir, env });
    const tree = (await run("git", ["write-tree"], { cwd: dir, env })).stdout.trim();
    return (await run("git", ["commit-tree", tree, "-p", c.head, "-m", "x"], { cwd: dir, env })).stdout.trim();
  };
  const may = async (path: string, mode?: string) => mayLand(dir, { base: c.commit, to: await made(path, mode), head: c.head, branch: "main", thereHead: c.head });
  assert.deepEqual(await may("A.txt"), { in: false, why: "path", files: ["A.txt"] });
  assert.deepEqual(await may("SRC/other.ts"), { in: false, why: "path", files: ["SRC/other.ts"] });
  assert.deepEqual(await may("web/.env"), { in: false, why: "path", files: ["web/.env"] });
  assert.deepEqual(await may("lib", "160000"), { in: false, why: "path", files: ["lib"] });
  assert.equal((await may("web/page.ts")).in, true);
});

test("Going over it again after half of it went in ends the same, and what the person saved in between is kept", async () => {
  const { dir, far } = await two();
  await work(dir);
  const { c, root } = await send(dir, far);
  put(root, "a.txt", "the server's\n");
  put(root, "b.txt", "the server's\n");
  put(root, "fresh/one.txt", "the server's\n");
  rmSync(join(root, "src/new.ts"));
  const o = await back(root, dir, c);
  // As a crash after the first files leaves it: the snapshot from before is there, one file is in, one is out, the rest are to come.
  assert.ok(await capture(dir, "trips/x/before"));
  put(dir, "a.txt", "the server's\n");
  put(dir, "fresh/one.txt", "the server's\n");
  await land(dir, o);
  assert.equal((await copyOf(dir, "t2")).tree, o.there.tree);
  await land(dir, o);
  assert.equal((await copyOf(dir, "t2")).tree, o.there.tree);
  // Of a file saved in the moment between the look and the writing, nothing is lost: none goes in.
  const d2 = await two();
  const s2 = await send(d2.dir, d2.far);
  put(s2.root, "a.txt", "the server's\n");
  put(s2.root, "b.txt", "the server's\n");
  const o2 = await back(s2.root, d2.dir, s2.c);
  assert.equal((await mayLand(d2.dir, o2)).in, true);
  put(d2.dir, "a.txt", "the person's, just now\n");
  await assert.rejects(landIn(d2.dir, { base: o2.base, to: o2.to, keep: "refs/liner/trips/x/before" }), /a\.txt changed as this was about to go in/);
  assert.equal(read(d2.dir, "a.txt"), "the person's, just now\n");
  assert.equal(read(d2.dir, "b.txt"), "bee\n");
});

test("A file reads as unlike its commit by its bytes, its kind or its right to run, and an ignored one by its bytes too", async () => {
  const { dir } = await two();
  await work(dir);
  const { commit } = await copyOf(dir, "t1");
  const paths = ["a.txt", "run.sh", "link", "none.txt", "src/app.ts"];
  assert.deepEqual(await unlike(dir, commit, paths), []);
  chmodSync(join(dir, "run.sh"), 0o644);
  rmSync(join(dir, "link"));
  put(dir, "link", "a.txt");
  put(dir, "none.txt", "now there\n");
  assert.deepEqual(await unlike(dir, commit, paths), ["run.sh", "link", "none.txt"]);
});

test("The chat goes without attachments, snapshots and long outputs, the oldest turns stay past the limit, and a change to it is told apart from a wrong one", () => {
  const at = 1;
  const items: Item[] = [
    { kind: "user", id: "u1", turn: 1, at, text: "Do it", files: ["/Users/me/shot.png"] },
    { kind: "tool", id: "t1", turn: 1, at, tool: "Bash", toolKind: "exec", title: "Run", output: "x".repeat(20_000), status: "done" },
    { kind: "checkpoint", id: "c1", turn: 1, at, files: [], from: "a", to: "b" },
    { kind: "page", id: "p1", turn: 1, at, title: "A page", html: "<p>" },
    { kind: "text", id: "x2", turn: 2, at, text: "y".repeat(3000), streaming: false },
    { kind: "text", id: "x3", turn: 3, at, text: "z".repeat(3000), streaming: false },
  ];
  const sent = tripItems(items);
  assert.deepEqual(sent.map((x) => x.id), ["u1", "t1", "c1", "x2", "x3"]);
  assert.equal((sent[0] as { text: string }).text, "Do it\n(attached on the Mac: shot.png)");
  assert.ok(!JSON.stringify(sent).includes("/Users/me"));
  assert.ok((sent[1] as { output: string }).output.length < 8100);
  assert.ok(!("from" in sent[2]) && !("to" in sent[2]));
  assert.deepEqual(tripItems(items, 4000).map((x) => x.id), ["u1", "x3"]);
  // Only what changed goes the second time, and the list there is the same one.
  const later = [...sent.slice(1), { ...sent[0], text: "Do it now" } as Item];
  const d = chatSince(sent, later);
  assert.ok(!d.whole);
  const more = chatSince(sent, [...sent, { kind: "text", id: "x4", turn: 4, at, text: "new", streaming: false }]);
  assert.deepEqual(more.items.map((x) => x.id), ["x4"]);
  assert.deepEqual(chatWith(sent, more)?.map((x) => x.id), ["u1", "t1", "c1", "x2", "x3", "x4"]);
  assert.equal(chatWith(sent.slice(1), more), undefined, "another list than the one it is a change of");
});

test("A file git is told to overlook goes as it was committed, so a key somebody wrote into it here stays here", async () => {
  const { dir, far } = await two();
  put(dir, "config.js", "key = ''\n");
  put(dir, "other.js", "key = ''\n");
  await git(dir, "add", "-A");
  await git(dir, "commit", "-q", "-m", "config");
  await git(dir, "push", "-q", "origin", "main");
  await git(far, "fetch", "-q");
  await git(dir, "update-index", "--skip-worktree", "config.js");
  await git(dir, "update-index", "--assume-unchanged", "other.js");
  for (const f of ["config.js", "other.js"]) put(dir, f, `key = '${KEY}'\n`);
  put(dir, "a.txt", "changed\n");
  const { c, pack, root } = await send(dir, far);
  assert.deepEqual([read(root, "config.js"), read(root, "other.js"), read(root, "a.txt")], ["key = ''\n", "key = ''\n", "changed\n"]);
  assert.deepEqual(c.left, ["config.js", "other.js"], "and they are named");
  assert.ok(!pack.includes(KEY));
});

test("The names that say a secret are known, and an ordinary file's isn't taken for one", () => {
  for (const p of [".env", ".env.local", ".envrc", ".dev.vars", "credentials.json", "config/service-account.json", "service-account-prod.json", "AuthKey_ABC.p8", "release.keystore", "my.jks", "infra/terraform.tfstate", "terraform.tfstate.backup", "prod.tfvars", "prod.auto.tfvars", ".htpasswd", "config/master.key", ".npmrc", ".netrc", "auth.json", "secrets.json", "secrets.yaml", ".aws/credentials", "id_rsa", ".ENV", ".vault_pass", "client_secret_123.json", ".pypirc", ".pgpass", ".git-credentials", "local.settings.json"]) assert.equal(secretPath(p), true, p);
  for (const p of ["src/tokens.ts", "PasswordField.tsx", "src/credentials.ts", "docs/secrets.md", "package.json", "src/auth.ts", "keys.ts", "tests/service-account.test.ts", "environment.ts", "src/env.ts"]) assert.equal(secretPath(p), false, p);
});

test("What a tool read or wrote of a file with a secret's name stays here, and what looks like a key is masked in every row that goes", () => {
  const at = { turn: 1, at: 1 };
  const row = (id: string, o: Partial<Extract<Item, { kind: "tool" }>>): Item => ({ kind: "tool", id, ...at, tool: "Read", toolKind: "read", title: "Read .env", status: "done", ...o }) as Item;
  const KEYS = ["sk_" + "live_4eC39HqLyjWDarjtT1zdp7dc", "AKIAIOSFODNN7EXAMPLX", "ghp_16C7e42F292c6912E7710c838347Ae178B4a"];
  const items: Item[] = [
    { kind: "user", id: "u", ...at, text: `use ${KEYS[0]} for it` } as Item,
    row("r1", { path: "/x/app/.env", input: '{"file_path":"/x/app/.env"}', output: "PLAIN=hunter2hunter2\n" }),
    row("r2", { tool: "Bash", toolKind: "exec", title: "Run cat .env", input: '{"command":"cat config/.env.local | head"}', output: "PLAIN=hunter2hunter2\n" }),
    row("r3", { tool: "Write", toolKind: "write", title: "Write credentials.json", path: "credentials.json", input: '{"content":"hunter2hunter2"}' }),
    row("r4", { tool: "Bash", toolKind: "exec", title: `Run curl -H ${KEYS[1]}`, input: `{"command":"curl -H 'x: ${KEYS[1]}'"}`, output: `token ${KEYS[2]} ok` }),
    { kind: "text", id: "t", ...at, text: `The key is ${KEYS[2]}.` } as Item,
    { kind: "checkpoint", id: "c", ...at, files: [{ path: "a.ts", status: "modified", added: 1, removed: 0 }] } as Item,
  ];
  const goes = JSON.stringify(tripItems(items));
  for (const k of [...KEYS, "hunter2"]) assert.ok(!goes.includes(k), k);
  const of = (id: string) => tripItems(items).find((x) => x.id === id) as Extract<Item, { kind: "tool" }>;
  assert.deepEqual([of("r1").title, of("r1").input, /stayed on the Mac/.test(of("r1").output ?? "")], ["Read .env", undefined, true]);
  assert.match(of("r4").input!, /curl -H/, "the rest of a row is there");
  assert.equal(JSON.stringify(items).includes(KEYS[0]), true, "the chat here is as it was");
  assert.ok(!titleOf(`Use ${KEYS[0]} there`).includes(KEYS[0]), "nor is it in the session's name");
  assert.equal(JSON.stringify(tripItems(items)), goes, "and the same each time, or both computers would hold another chat");
});

test("While a session's files are packed or taken in, nobody else on that computer can read them: a server's temporary folder is everybody's there", async (t) => {
  const { dir, far } = await two();
  await work(dir);
  const seen = join(temp("seen"), "log");
  const tmp = temp("everybodys");
  const bin = temp("bin");
  const real = (await run("sh", ["-c", "command -v git"], {})).stdout.trim();
  // A git that, before and after it did what it was asked, writes down what lies in the shared folder and who may read it.
  writeFileSync(join(bin, "git"), `#!/bin/sh\n/bin/ls -l "${tmp}" >> "${seen}"\n"${real}" "$@"\nr=$?\n/bin/ls -l "${tmp}" >> "${seen}"\nexit $r\n`, { mode: 0o755 });
  const was = { path: process.env.PATH, tmp: process.env.TMPDIR, mask: process.umask(0o022) };
  t.after(() => ((process.env.PATH = was.path), was.tmp === undefined ? delete process.env.TMPDIR : (process.env.TMPDIR = was.tmp), process.umask(was.mask)));
  const c = await copyOf(dir, "t1");
  Object.assign(process.env, { PATH: `${bin}:${was.path}`, TMPDIR: tmp });
  const pack = await packTo(dir, [copyRef("t1")], await commitsHere(far));
  await unpack(far, pack, [{ from: copyRef("t1"), to: copyRef("t1"), over: true }]);
  assert.ok((await refsIn(far, pack)).get(copyRef("t1")) === c.commit);
  const lines = readFileSync(seen, "utf8").split("\n").filter((l) => /^[-dl]/.test(l));
  assert.ok(lines.length >= 3, "it lay there while git worked on it");
  assert.deepEqual(lines.filter((l) => !/^[-d]...------/.test(l)), []);
  assert.deepEqual(readdirSync(tmp), [], "and nothing of it is left");
});

test("Whether work may come in compares each name once and lets the engine go on, in a project of thousands of files", { timeout: 240_000 }, async (t) => {
  // Counted, not timed: each new file compared with every file of the project stood the engine still for seconds.
  const [N, M] = [6000, 500];
  const { dir } = await two();
  for (let i = 0; i < N; i++) put(dir, `packages/p${i % 50}/src/file-${i}.ts`, `export const v${i} = ${i};\n`);
  await git(dir, "add", "-A");
  await git(dir, "commit", "-q", "-m", "more");
  const c = await copyOf(dir, "left");
  for (let i = 0; i < M; i++) put(dir, `packages/new/src/made-${i}.ts`, `${i}\n`);
  const to = await copyOf(dir, "came");
  rmSync(join(dir, "packages/new"), { recursive: true });
  const normalize = String.prototype.normalize;
  let [names, on, rounds] = [0, true, 0];
  const turn = () => void (on && (rounds++, setImmediate(turn)));
  const back = () => ((on = false), (String.prototype.normalize = normalize));
  t.after(back);
  String.prototype.normalize = function (this: string, form?: string) {
    names++;
    return normalize.call(this, form);
  };
  setImmediate(turn);
  const may = await mayLand(dir, { base: c.commit, to: to.commit, head: c.head, branch: "main", thereHead: c.head });
  back();
  assert.deepEqual(may, { in: true, files: M });
  assert.ok(names <= 20 * (N + M), `${names} spellings made for ${N} files and ${M} new ones`);
  assert.ok(rounds > 3);
});

test("A file that would come where this folder holds something git ignores is held back and named, and one with only the project's own files in it isn't", async () => {
  const { dir } = await two();
  put(dir, "conf/x.txt", "x\n");
  await git(dir, "add", "-A");
  await git(dir, "commit", "-q", "-m", "a folder");
  const c = await copyOf(dir, "left");
  rmSync(join(dir, "conf"), { recursive: true });
  put(dir, "conf", "a file\n");
  const to = await copyOf(dir, "came");
  rmSync(join(dir, "conf"));
  put(dir, "conf/x.txt", "x\n");
  const may = () => mayLand(dir, { base: c.commit, to: to.commit, head: c.head, branch: "main", thereHead: c.head });
  assert.deepEqual(await may(), { in: true, files: 2 });
  put(dir, "conf/deep/my.log", "the person's\n");
  assert.deepEqual(await may(), { in: false, why: "inway", files: ["conf/deep/my.log"] });
});

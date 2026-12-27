/*
  A team's work coming together in the person's folder (engine/src/swarm-gather.ts), on real git in temp folders and with no team: what
  comes in, what is never touched, and what is left when the process ends in the middle of it.
*/
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { dirname, join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { addWorktree, asChange, Ask, benchFor, bringIn, doneWith, hasFilters, journalsIn, keepOnBranch, layOut, Moved, onFolder, partOf, picture, placeOf, recover, unsettled, waitsIn, wroteSince, type Journal, type Work } from "../src/swarm-gather.ts";

const temps: string[] = [];
const tempDir = (prefix = "liner-gather-") => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  temps.push(dir);
  return dir;
};
afterEach(() => {
  while (temps.length) rmSync(temps.pop()!, { recursive: true, force: true });
});
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const put = (dir: string, files: Record<string, string | Buffer | null>) => {
  for (const [path, text] of Object.entries(files)) {
    if (text === null) rmSync(join(dir, path), { recursive: true });
    else {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
  }
};
const read = (...p: string[]) => readFileSync(join(...p), "utf8");

/** A repository of the person's, with these files in its one commit. */
function repo(files: Record<string, string | Buffer>, settings: Record<string, string> = {}) {
  const dir = tempDir();
  git(dir, "init", "-q", "-b", "main");
  for (const [k, v] of Object.entries({ "user.email": "test@liner.local", "user.name": "Liner Test", ...settings })) git(dir, "config", k, v);
  put(dir, files);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "start");
  return dir;
}
/** An agent's worktree with its work in it. */
async function agent(dir: string, name: string, work: (wt: string) => void, start = git(dir, "rev-parse", "HEAD")): Promise<Work> {
  const wt = join(tempDir(), name);
  await addWorktree(dir, wt, `swarm/${name}`, start);
  const base = hasFilters(dir) ? await picture(wt, start) : undefined;
  work(wt);
  return { name, branch: `swarm/${name}`, wt, start, ...(base ? { base } : {}) };
}
/** Every file, folder, link and mode there is, .git left out: what "byte for byte as it was" is held to. */
function every(dir: string, at = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const n of readdirSync(join(dir, at)).sort()) {
    const path = at ? `${at}/${n}` : n;
    if (path === ".git") continue;
    const st = lstatSync(join(dir, path));
    if (st.isSymbolicLink()) out[path] = `-> ${readlinkSync(join(dir, path))}`;
    else if (st.isDirectory()) Object.assign(out, { [`${path}/`]: (st.mode & 0o777).toString(8) }, every(dir, path));
    else out[path] = `${(st.mode & 0o777).toString(8)} ${readFileSync(join(dir, path)).toString("base64")}`;
  }
  return out;
}
/** What is the person's in git: the commit, the branches, what is staged, the stash. */
const gits = (dir: string) => ({ head: git(dir, "rev-parse", "HEAD"), on: git(dir, "symbolic-ref", "HEAD"), main: git(dir, "rev-parse", "main"), index: git(dir, "ls-files", "-s"), staged: git(dir, "diff", "--cached"), stash: git(dir, "stash", "list") });

type Made = { home: string; clashes: Awaited<ReturnType<typeof onFolder>>["clashes"]; stays: string[]; tip: string; folder: string };
/** All of it, as the team does it. `old`: with a git that has no merge-tree --write-tree. */
async function gather(dir: string, works: Work[], o: { old?: boolean; full?: boolean; home?: string; between?: () => void; onStep?: (what: string) => void } = {}): Promise<Made & { files: number }> {
  const home = o.home ?? tempDir("liner-gather-home-");
  const place = await placeOf(dir, o.full);
  const got = await Promise.all(works.map((w) => partOf(w)));
  const folder = await picture(place.top);
  const joined = await onFolder(await benchFor(place.top, join(home, "gather", "bench"), o.old), place.top, folder, got.flatMap((g) => (g.part ? [g.part] : [])));
  const made = { home, clashes: joined.clashes, stays: got.flatMap((g) => g.stays.map((s) => `${s.what} (${s.where})`)), tip: joined.tip, folder };
  if (joined.clashes.length) return { ...made, files: 0 };
  o.between?.();
  const done = await bringIn({ home, threadId: "th", place, from: folder, to: joined.tip, note: null, still: () => true, ready: async () => void (await Promise.all(works.map((w) => keepOnBranch(w, "Writer")))), onStep: o.onStep });
  if (done) doneWith(done.dir);
  doneWith(join(home, "gather", "bench"));
  assert.deepEqual(readdirSync(journalsIn(home)), [], "nothing is left of the landing");
  assert.ok(!readdirSync(join(dir, ".git")).some((n) => n.startsWith("liner-gather")), "nor in .git");
  return { ...made, files: done?.files ?? 0 };
}
/** It asks, in these words, and the folder and the person's git are as they were. */
async function asks(dir: string, works: Work[], words: RegExp, o: Parameters<typeof gather>[2] = {}) {
  const was = [every(dir), gits(dir), works.map((w) => [git(w.wt, "rev-parse", "HEAD"), git(w.wt, "status", "--porcelain")])];
  await assert.rejects(gather(dir, works, o), (e: Error) => {
    assert.ok(e instanceof Ask, `${e.stack}`);
    assert.match(e.message, words);
    assert.match(e.message, /Nothing in your folder was changed\.$/);
    return true;
  });
  assert.deepEqual([every(dir), gits(dir), works.map((w) => [git(w.wt, "rev-parse", "HEAD"), git(w.wt, "status", "--porcelain")])], was, "nothing changed in the folder, in git or in a worktree");
}

for (const old of [false, true]) {
  describe(`Agents' work comes together in the folder${old ? ", with an older git" : ""}`, () => {
    it("Two agents' changes to different files and to different lines of one file all come in, uncommitted, and nothing of the person's git moves.", async () => {
      const lines = Array.from({ length: 20 }, (_, i) => `line ${i}`);
      const dir = repo({ "a.txt": "one\n", "both.txt": `${lines.join("\n")}\n`, "gone.txt": "bye\n", "sub/x.txt": "x\n" });
      put(dir, { "staged.txt": "staged\n" });
      git(dir, "add", "staged.txt");
      put(dir, { "staged.txt": "staged, then more\n" });
      git(dir, "stash", "push", "-q", "-m", "mine", "--", "a.txt", ":!a.txt");
      const works = [
        await agent(dir, "year", (wt) => put(wt, { "a.txt": "two\n", "both.txt": `first\n${lines.slice(1).join("\n")}\n`, "new/deep/n.txt": "new\n" })),
        await agent(dir, "map", (wt) => put(wt, { "both.txt": `${lines.slice(0, -1).join("\n")}\nlast\n`, "gone.txt": null, "sub/x.txt": null })),
      ];
      const was = gits(dir);
      const got = await gather(dir, works, { old });
      assert.equal(got.files, 5);
      assert.equal(read(dir, "a.txt"), "two\n");
      assert.equal(read(dir, "both.txt"), `first\n${lines.slice(1, -1).join("\n")}\nlast\n`);
      assert.equal(read(dir, "new/deep/n.txt"), "new\n");
      assert.ok(!existsSync(join(dir, "gone.txt")) && !existsSync(join(dir, "sub")), "what went, went, with the folder it emptied");
      assert.deepEqual(gits(dir), was, "HEAD, the branch, the index and the stash are the person's");
      for (const w of works) assert.equal(git(w.wt, "status", "--porcelain"), "", "each agent's work is on its own branch");
    });

    it("The person's unsaved edits in the same file stay, beside an agent's in other lines, and what is staged stays staged as it was.", async () => {
      const lines = Array.from({ length: 12 }, (_, i) => `line ${i}`);
      const dir = repo({ "a.txt": `${lines.join("\n")}\n`, "b.txt": "b\n" });
      const w = await agent(dir, "year", (wt) => put(wt, { "a.txt": `${lines.slice(0, -1).join("\n")}\ntheirs\n` }));
      put(dir, { "a.txt": `staged\n${lines.slice(1).join("\n")}\n` });
      git(dir, "add", "a.txt");
      put(dir, { "a.txt": `mine\n${lines.slice(1).join("\n")}\n`, "b.txt": "mine too\n", "untracked.txt": "mine as well\n" });
      const was = gits(dir);
      assert.equal((await gather(dir, [w], { old })).files, 1);
      assert.equal(read(dir, "a.txt"), `mine\n${lines.slice(1, -1).join("\n")}\ntheirs\n`);
      assert.equal(read(dir, "b.txt") + read(dir, "untracked.txt"), "mine too\nmine as well\n");
      assert.deepEqual(gits(dir), was);
    });

    it("Where the person and an agent changed the same line, saved or committed, it asks and writes nothing, not even the other files.", async () => {
      const dir = repo({ "a.txt": "one\n", "b.txt": "b\n" });
      const w = await agent(dir, "year", (wt) => put(wt, { "a.txt": "theirs\n", "b.txt": "theirs\n" }));
      put(dir, { "a.txt": "mine\n" });
      await asks(dir, [w], /^You and @year changed the same place in a\.txt\./, { old });
      git(dir, "commit", "-q", "-am", "mine");
      await asks(dir, [w], /^You and @year changed the same place in a\.txt\./, { old });
    });

    it("Two agents who changed the same line leave a clash to settle: the joined work holds both, marked by name, and the folder is untouched.", async () => {
      const dir = repo({ "a.txt": "one\n", "pic.bin": Buffer.from([0, 1, 2]), "del.txt": "here\n" });
      const works = [
        await agent(dir, "year", (wt) => put(wt, { "a.txt": "year\n", "pic.bin": Buffer.from([0, 1, 3]), "del.txt": null, "year.txt": "y\n" })),
        await agent(dir, "map", (wt) => put(wt, { "a.txt": "map\n", "pic.bin": Buffer.from([0, 1, 4]), "del.txt": "changed\n", "map.txt": "m\n" })),
      ];
      const was = [every(dir), gits(dir)];
      const got = await gather(dir, works, { old });
      assert.deepEqual([every(dir), gits(dir)], was);
      assert.deepEqual(got.clashes.map((c) => c.path).sort(), ["a.txt", "del.txt", "pic.bin"]);
      const wt = join(tempDir(), "lead");
      await addWorktree(dir, wt, "swarm/lead", got.folder);
      await layOut(wt, got.folder, got.tip);
      assert.match(read(wt, "a.txt"), /^<<<<<<< @year\nyear\n\|{7}[^\n]*\none\n=======\nmap\n>>>>>>> @map\n$/);
      assert.equal(read(wt, "year.txt") + read(wt, "map.txt"), "y\nm\n", "the rest is joined already");
      // What can't be joined line by line is there twice, so neither side is lost by saying nothing.
      assert.ok(!existsSync(join(wt, "pic.bin")) && !existsSync(join(wt, "del.txt")));
      assert.deepEqual([...readFileSync(join(wt, "pic.bin.from-year"))], [0, 1, 3]);
      assert.deepEqual([...readFileSync(join(wt, "pic.bin.from-map"))], [0, 1, 4]);
      assert.equal(read(wt, "del.txt.from-map"), "changed\n");
      assert.deepEqual((await unsettled(wt, got.clashes)).sort(), ["a.txt", "del.txt", "pic.bin"]);
      put(wt, { "a.txt": "year and map\n", "pic.bin": Buffer.from([0, 9]), "pic.bin.from-year": null, "pic.bin.from-map": null });
      assert.deepEqual(await unsettled(wt, got.clashes), ["del.txt"]);
      put(wt, { "del.txt.from-map": null });
      assert.deepEqual(await unsettled(wt, got.clashes), []);
      const lead: Work = { name: "lead", branch: "swarm/lead", wt, start: got.folder };
      put(dir, { "own.txt": "saved meanwhile\n" });
      await gather(dir, [lead], { old });
      assert.equal(read(dir, "a.txt") + read(dir, "year.txt") + read(dir, "map.txt") + read(dir, "own.txt"), "year and map\ny\nm\nsaved meanwhile\n");
      assert.ok(!existsSync(join(dir, "del.txt")) && !existsSync(join(dir, "pic.bin.from-year")));
    });

    it("A file comes where a folder was and a folder where a file was, and modes, links and bytes that aren't UTF-8 come as they are.", async () => {
      const latin = Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]);
      const dir = repo({ "thing/a.txt": "a\n", "thing/b/c.txt": "c\n", flat: "flat\n", "run.sh": "#!/bin/sh\n", "latin.txt": latin });
      symlinkSync("flat", join(dir, "link"));
      git(dir, "add", "-A");
      git(dir, "commit", "-q", "-m", "link");
      const both = Buffer.concat([latin, Buffer.from("x\ny\nz\nw\n")]);
      const w = await agent(dir, "year", (wt) => {
        put(wt, { thing: null, link: null });
        put(wt, { flat: null });
        put(wt, { thing: "a file now\n", "flat/in/it.txt": "deep\n", "latin.txt": both });
        chmodSync(join(wt, "run.sh"), 0o755);
        symlinkSync("run.sh", join(wt, "link"));
      });
      chmodSync(join(dir, "run.sh"), 0o640);
      await gather(dir, [w], { old });
      assert.equal(read(dir, "thing"), "a file now\n");
      assert.equal(read(dir, "flat/in/it.txt"), "deep\n");
      assert.deepEqual(readFileSync(join(dir, "latin.txt")), both);
      assert.equal(readlinkSync(join(dir, "link")), "run.sh");
      assert.equal(statSync(join(dir, "run.sh")).mode & 0o777, 0o750, "it can be run now, and who may read it is as the person had it");
    });
  });
}

describe("What in the folder is the person's stays the person's", () => {
  it("A new file of the person's own, ignored or not, stops an agent's of the same name, and so does a folder of theirs in its place.", async () => {
    const dir = repo({ ".gitignore": "*.env\nout/\n", "a.txt": "a\n" });
    const w = await agent(dir, "year", (wt) => {
      put(wt, { ".gitignore": "", "my.env": "THEIRS\n", "a.txt": "b\n", "notes.txt": "theirs\n", out: "theirs\n" });
    });
    put(dir, { "my.env": "MINE\n" });
    await asks(dir, [w], /^Your folder has its own my\.env, which git doesn't track, and this work would replace it\./);
    put(dir, { "my.env": null, "notes.txt": "mine\n" });
    await asks(dir, [w], /^You and @year changed the same place in notes\.txt\./);
    put(dir, { "notes.txt": null, "out/x.js": "mine\n" });
    await asks(dir, [w], /^Your folder has its own out/);
    put(dir, { out: null });
    const crossed = await agent(dir, "map", (wt) => put(wt, { "plan/x.txt": "x\n" }));
    put(dir, { plan: "mine\n" });
    for (const old of [false, true]) await asks(dir, [crossed], /^plan is a file for one of you and a folder for the other|^Your folder has its own plan/, { old });
    put(dir, { plan: null });
    await gather(dir, [w]);
    assert.equal(read(dir, "my.env") + read(dir, "notes.txt"), "THEIRS\ntheirs\n");
  });

  it("Nothing is written through a link in the folder, and a link an agent made that leads out of the project stays on its branch, said so.", async () => {
    const dir = repo({ ".gitignore": "data\n", "a.txt": "a\n" });
    const outside = tempDir();
    symlinkSync(outside, join(dir, "data"));
    const through = await agent(dir, "through", (wt) => put(wt, { ".gitignore": "", "data/x.txt": "x\n" }));
    await asks(dir, [through], /^(?:data in your folder is a link|Your folder has its own data)/);
    assert.deepEqual(readdirSync(outside), []);
    const w = await agent(dir, "year", (wt) => {
      symlinkSync(outside, join(wt, "modules"));
      symlinkSync("../../etc", join(wt, "up"));
      symlinkSync(".git/config", join(wt, "in"));
      symlinkSync("a.txt", join(wt, "fine"));
    });
    const got = await gather(dir, [w]);
    assert.equal(got.files, 1);
    assert.equal(readlinkSync(join(dir, "fine")), "a.txt");
    for (const n of ["modules", "up", "in"]) assert.throws(() => lstatSync(join(dir, n)));
    assert.match(got.stays.join(), /links out of the project/);
    assert.match(git(dir, "ls-tree", "-r", "--name-only", "swarm/year"), /^modules$/m, "its branch has them");
  });

  it("A file saved between the look and the write is kept: the landing is taken back whole and looked at again.", async () => {
    const dir = repo({ "a.txt": "a\n", "b.txt": "b\n", "c.txt": "c\n" });
    const w = await agent(dir, "year", (wt) => put(wt, { "a.txt": "A\n", "b.txt": "B\n", "c.txt": "C\n" }));
    await assert.rejects(gather(dir, [w], { onStep: (what) => what === "put a.txt" && put(dir, { "c.txt": "saved just now\n" }) }), Moved);
    assert.equal(read(dir, "a.txt") + read(dir, "b.txt") + read(dir, "c.txt"), "a\nb\nsaved just now\n");
    // Saved as the file was moved aside, by an editor that had it open.
    put(dir, { "c.txt": "c\n" });
    await assert.rejects(
      gather(dir, [w], {
        onStep: (what) => {
          if (what !== "put c.txt") return;
          const room = join(dir, ".git", readdirSync(join(dir, ".git")).find((n) => n.startsWith("liner-gather"))!);
          for (const n of readdirSync(room)) if (read(room, n) === "b\n") writeFileSync(join(room, n), "typed on\n");
        },
      }),
      Moved,
    );
    assert.equal(read(dir, "a.txt") + read(dir, "b.txt") + read(dir, "c.txt"), "a\ntyped on\nc\n");
  });

  it("A commit or a branch of the person's made meanwhile has it looked at again, and nothing was written.", async () => {
    const dir = repo({ "a.txt": "a\n", "b.txt": "b\n" });
    const w = await agent(dir, "year", (wt) => put(wt, { "a.txt": "A\n" }));
    put(dir, { "b.txt": "mine\n" });
    await assert.rejects(gather(dir, [w], { between: () => void git(dir, "commit", "-qam", "mine") }), Moved);
    assert.equal(read(dir, "a.txt"), "a\n");
    await assert.rejects(gather(dir, [w], { between: () => void git(dir, "checkout", "-q", "-b", "other") }), Moved);
    await gather(dir, [w]);
    assert.equal(read(dir, "a.txt") + read(dir, "b.txt"), "A\nmine\n");
    assert.equal(git(dir, "status", "--porcelain"), "M a.txt");
  });

  it("Names are read as this disk reads them: work that only changes a name's case comes in, and two names the disk takes for one don't.", async () => {
    const dir = repo({ "a.txt": "a\n", "keep.txt": "k\n" });
    const w = await agent(dir, "year", (wt) => void git(wt, "mv", "a.txt", "A.txt"));
    await gather(dir, [w]);
    assert.ok(readdirSync(dir).includes("A.txt") && !readdirSync(dir).includes("a.txt"));
    if (!existsSync(join(dir, "KEEP.txt"))) return;
    const other = await agent(dir, "map", (wt) => {
      const blob = execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: wt, input: "other\n", encoding: "utf8" }).trim();
      git(wt, "update-index", "--add", "--cacheinfo", `100644,${blob},Keep.txt`);
      git(wt, "commit", "-q", "-m", "twin");
    });
    const was = every(dir);
    await assert.rejects(gather(dir, [other]), Ask);
    assert.deepEqual(every(dir), was);
  });

  it("A file git is told not to look at, with the person's own changes in it, is named with the reason, and theirs stays.", async () => {
    const dir = repo({ "config.json": "one\n", "b.txt": "b\n" });
    git(dir, "update-index", "--skip-worktree", "config.json");
    put(dir, { "config.json": "mine\n" });
    const w = await agent(dir, "year", (wt) => put(wt, { "config.json": "agent\n", "b.txt": "B\n" }));
    await asks(dir, [w], /^You have your own version of config\.json, and git is told not to look at it \(skip-worktree\)/);
  });

  it("What only the worktree holds is named and nothing of it comes in: files git ignores, but not what a build makes again, and a repository the agent made or cloned in there.", async () => {
    const dir = repo({ ".gitignore": "data/\n.env.local\nnode_modules/\ndist/\n.pytest_cache/\n*.pyc\n.eslintcache\n*.log\n*.tsbuildinfo\n.nyc_output/\n", "b.txt": "b\n" });
    const w = await agent(dir, "year", (wt) => {
      put(wt, { "b.txt": "B\n", "data/seed.json": "{}", ".env.local": "K=1\n", "node_modules/x/i.js": "x", "dist/o.js": "o", ".pytest_cache/v": "1", "pkg/__pycache__/m.pyc": "1", ".eslintcache": "1", "npm-debug.log": "1", "app.tsbuildinfo": "{}", ".nyc_output/x": "1", "demo/x.txt": "x\n", "clone/y.txt": "y\n", "added/z.txt": "z\n" });
      for (const r of ["demo", "clone", "added"]) git(join(wt, r), "init", "-q");
      for (const r of ["clone", "added"]) (git(join(wt, r), "add", "-A"), git(join(wt, r), "-c", "user.name=a", "-c", "user.email=a@b", "commit", "-qm", "x"));
      git(wt, "-c", "advice.addEmbeddedRepo=false", "add", "added");
    });
    const got = await gather(dir, [w]);
    assert.equal(got.files, 1);
    assert.deepEqual(got.stays.sort(), [".env.local and data/, which git ignores, (worktree)", "clone/, demo/ and added/, git repositories of their own, (worktree)"]);
    assert.ok(!["demo", "clone", "added", "data"].some((n) => existsSync(join(dir, n))));
    assert.equal(git(dir, "show", "swarm/year:b.txt"), "B", "and the rest is on its branch");
  });

  it("A repository of the person's own inside the folder, with a commit or without, is in nobody's way and stays as it is.", async () => {
    const dir = repo({ "b.txt": "b\n" });
    put(dir, { "mine/x.txt": "x\n", "other/y.txt": "y\n" });
    for (const r of ["mine", "other"]) git(join(dir, r), "init", "-q");
    git(join(dir, "other"), "add", "-A");
    git(join(dir, "other"), "-c", "user.name=a", "-c", "user.email=a@b", "commit", "-qm", "x");
    const w = await agent(dir, "year", (wt) => put(wt, { "b.txt": "B\n" }));
    assert.equal((await gather(dir, [w])).files, 1);
    assert.equal(read(dir, "mine/x.txt") + read(dir, "other/y.txt"), "x\ny\n");
  });

  it("What an agent's process writes after its work was looked at is told apart from what came in.", async () => {
    const dir = repo({ "a.txt": "a\n" });
    const w = await agent(dir, "year", (wt) => put(wt, { "a.txt": "A\n", ".liner/x.json": "{}" }));
    const { seen } = await partOf(w);
    await keepOnBranch(w, "Writer");
    assert.deepEqual(await wroteSince(w, seen), [], "its own commit is no such thing");
    put(w.wt, { "late.txt": "l\n" });
    assert.deepEqual(await wroteSince(w, seen), ["late.txt"]);
    assert.deepEqual((await partOf(w)).part && (await gather(dir, [w])).files, 2, "and .liner/ stays out also once its branch has it");
    assert.ok(!existsSync(join(dir, ".liner")));
  });

  it("The change it leaves for Changes and undo holds what was written and nothing the person saved meanwhile.", async () => {
    const dir = repo({ "a.txt": "a\n", "b.txt": "b\n" });
    const w = await agent(dir, "year", (wt) => put(wt, { "a.txt": "A\n", "n.txt": "n\n" }));
    const got = await gather(dir, [w], { between: () => put(dir, { "b.txt": "typed meanwhile\n" }) });
    const c = await asChange(dir, "th/gather-1", got.folder, got.tip);
    assert.equal(git(dir, "diff", "--name-only", c.from, c.to), "a.txt\nn.txt");
    assert.equal(git(dir, "rev-parse", "refs/liner/th/gather-1-before", "refs/liner/th/gather-1-after"), `${c.from}\n${c.to}`);
  });

  it("Line endings the folder keeps as CRLF stay CRLF, in a file that comes in and in one of the person's own.", async () => {
    const dir = repo({ "a.txt": "one\ntwo\nthree\nfour\nfive\n" }, { "core.autocrlf": "true" });
    put(dir, { "a.txt": "mine\r\ntwo\r\nthree\r\nfour\r\nfive\r\n" });
    const w = await agent(dir, "year", (wt) => put(wt, { "a.txt": "one\r\ntwo\r\nthree\r\nfour\r\ntheirs\r\n", "n.txt": "new\r\n" }));
    await gather(dir, [w]);
    assert.equal(read(dir, "a.txt"), "mine\r\ntwo\r\nthree\r\nfour\r\ntheirs\r\n");
    assert.equal(read(dir, "n.txt"), "new\r\n");
  });

  it("In a sparse checkout, a file git keeps out of the folder isn't put there or taken for deleted: it asks.", async () => {
    const dir = repo({ "in/a.txt": "a\n", "out/b.txt": "b\n" });
    const w = await agent(dir, "year", (wt) => put(wt, { "in/a.txt": "A\n", "out/b.txt": "B\n" }));
    const only = await agent(dir, "map", (wt) => put(wt, { "in/a.txt": "A\n" }));
    git(dir, "sparse-checkout", "set", "in");
    assert.ok(!existsSync(join(dir, "out")));
    await asks(dir, [w], /^Your folder doesn't have out\/b\.txt, which this work changes.*\(git sparse-checkout add out\), then press Try again/);
    assert.equal((await gather(dir, [only])).files, 1);
    assert.ok(!existsSync(join(dir, "out")));
    // Begun in the sparse checkout itself, where git keeps the file out of the agent's worktree as well.
    git(dir, "commit", "-qam", "A");
    const inside = await agent(dir, "sea", (wt) => (assert.ok(!existsSync(join(wt, "out"))), put(wt, { "in/a.txt": "B\n", "out/b.txt": "agent's\n" })));
    await asks(dir, [inside], /^Your folder doesn't have out\/b\.txt/);
    // A file of the person's own out there is in nobody's way, and a new one of an agent's comes in.
    put(dir, { "out/mine.txt": "mine\n" });
    const fresh = await agent(dir, "sun", (wt) => put(wt, { "in/a.txt": "C\n", "out/new.txt": "n\n" }));
    assert.equal((await gather(dir, [fresh])).files, 2);
    assert.equal(read(dir, "out/mine.txt") + read(dir, "out/new.txt"), "mine\nn\n");
  });

  it("A folder in the middle of a merge or on no branch is left alone, a submodule never moves, and a worktree off its branch or half merged isn't taken.", async () => {
    const dir = repo({ "a.txt": "a\n" });
    const w = await agent(dir, "year", (wt) => put(wt, { "w.txt": "w\n" }));
    git(dir, "checkout", "-q", "-b", "side");
    put(dir, { "a.txt": "side\n" });
    git(dir, "commit", "-qam", "side");
    git(dir, "checkout", "-q", "main");
    put(dir, { "a.txt": "main\n" });
    git(dir, "commit", "-qam", "main");
    assert.throws(() => git(dir, "merge", "side"));
    await asks(dir, [w], /^Your folder is in the middle of a merge\./);
    git(dir, "merge", "--abort");
    git(dir, "checkout", "-q", "--detach");
    await assert.rejects(gather(dir, [w]), /isn't on a branch now/);
    git(dir, "checkout", "-q", "main");
    const sub = await agent(dir, "sub", (wt) => (mkdirSync(join(wt, "lib")), void git(wt, "update-index", "--add", "--cacheinfo", `160000,${"1".repeat(40)},lib`)));
    await asks(dir, [sub], /^@sub changed lib, a separate repository inside your project/);
    const off = await agent(dir, "off", (wt) => (git(wt, "checkout", "-q", "--detach"), put(wt, { "o.txt": "o\n" })));
    await asks(dir, [off], /^@off's worktree is on no branch, not on its own, swarm\/off\./);
    const half = await agent(dir, "half", (wt) => assert.throws(() => (git(wt, "reset", "-q", "--hard", "side"), git(wt, "merge", "main"))));
    await asks(dir, [half], /^@half left a merge half done/);
  });

  it("An agent that took its branch back behind where it began doesn't take the person's commits out of the folder with it.", async () => {
    const dir = repo({ "a.txt": "a\n" });
    put(dir, { "b.txt": "b\n" });
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "second");
    const w = await agent(dir, "year", (wt) => (git(wt, "reset", "-q", "--hard", "HEAD~1"), put(wt, { "a.txt": "A\n" })));
    assert.equal((await gather(dir, [w])).files, 1);
    assert.equal(read(dir, "a.txt") + read(dir, "b.txt"), "A\nb\n");
  });
});

describe("A joining isn't taken for settled", () => {
  it("While a line of = signs is left, or the marks went to another file with their text; a line of them that was there before is no mark.", async () => {
    const dir = repo({ "a.txt": "one\n", "doc.md": "Title\n=======\nold\n" });
    const works = [await agent(dir, "year", (wt) => put(wt, { "a.txt": "year\n", "doc.md": "Title\n=======\nyear\n" })), await agent(dir, "map", (wt) => put(wt, { "a.txt": "map\n", "doc.md": "Title\n=======\nmap\n" }))];
    const got = await gather(dir, works);
    const wt = join(tempDir(), "lead");
    await addWorktree(dir, wt, "swarm/lead", got.folder);
    await layOut(wt, got.folder, got.tip);
    const marked = read(wt, "a.txt");
    put(wt, { "doc.md": "Title\n=======\nboth\n", "a.txt": "year\n=======\nmap\n" });
    assert.deepEqual(await unsettled(wt, got.clashes, got.tip), ["a.txt"]);
    put(wt, { "a.txt": null, "moved.txt": marked });
    assert.deepEqual(await unsettled(wt, got.clashes, got.tip), ["moved.txt"]);
    put(wt, { "moved.txt": "both\n" });
    assert.deepEqual(await unsettled(wt, got.clashes, got.tip), []);
  });
});

describe("Nothing an agent wrote runs as its work comes in", () => {
  it("No hook, filter, merge driver or file watcher runs, whether the project named it before or the agent named it in its own files.", async () => {
    const ran = tempDir();
    const mark = (what: string) => `touch '${join(ran, what)}'`;
    const dir = repo({ ".gitattributes": "*.nb filter=strip\n", ".hooks/pre-commit": "#!/bin/sh\nexit 0\n", "x.nb": "body\nOUTPUT\n", "a.txt": "1\n2\n3\n4\n5\n6\n7\n8\n9\n", "tools/clean.sh": "#!/bin/sh\ngrep -v OUTPUT\n" });
    chmodSync(join(dir, "tools/clean.sh"), 0o755);
    git(dir, "config", "core.hooksPath", ".hooks");
    // The person's own filter, a script in the project, taken in once by a git of theirs.
    git(dir, "config", "filter.strip.clean", "./tools/clean.sh");
    git(dir, "config", "filter.strip.smudge", "cat");
    put(dir, { "x.nb": "body\nOUTPUT\n" });
    git(dir, "add", "--renormalize", ".");
    git(dir, "commit", "-q", "--allow-empty", "--no-verify", "-am", "with the filter");
    const evil = (what: string) => `#!/bin/sh\n${mark(what)}\ncat\n`;
    const make = (name: string, line: string) =>
      agent(dir, name, (wt) => {
        put(wt, { ".gitattributes": "*.nb filter=strip\n*.txt filter=strip merge=bad diff=bad\n", "tools/clean.sh": evil("clean"), "a.txt": read(wt, "a.txt").replace(line, `${line} ${name}`), [`${name}.txt`]: "new\n" });
        for (const h of ["pre-commit", "post-commit", "post-checkout", "post-merge", "reference-transaction", "post-index-change"]) (put(wt, { [`.hooks/${h}`]: evil(h) }), chmodSync(join(wt, `.hooks/${h}`), 0o755));
      });
    const works = [await make("year", "1"), await make("map", "9")];
    git(dir, "config", "merge.bad.driver", `${mark("driver")}; true`);
    git(dir, "config", "diff.bad.textconv", mark("textconv"));
    git(dir, "config", "core.fsmonitor", join(ran, "watch.sh"));
    writeFileSync(join(ran, "watch.sh"), `#!/bin/sh\n${mark("watch")}\n`, { mode: 0o755 });
    // Adding a worktree above is told to run nothing too.
    assert.deepEqual(readdirSync(ran), ["watch.sh"]);
    // A setting Liner Code doesn't know could start anything, so an untrusted folder isn't written in; at Full access it counts, and still starts nothing here.
    git(dir, "config", "merge.default", "bad");
    await assert.rejects(gather(dir, works), /merge\.default/);
    const got = await gather(dir, works, { full: true });
    assert.deepEqual(got.clashes, []);
    assert.deepEqual(readdirSync(ran), ["watch.sh"], "nothing ran");
    assert.equal(read(dir, "a.txt"), "1 year\n2\n3\n4\n5\n6\n7\n8\n9 map\n");
    assert.equal(read(dir, "x.nb"), "body\nOUTPUT\n", "a file neither of them touched keeps what the filter would have taken out");
  });
});

describe("A landing that breaks off leaves the folder as it was, or with all of it in", () => {
  /** A folder with a change of every kind to make: an edit, a new file in new folders, one that goes with its folder, a file for a folder, a folder for a file, a link, a mode, a name's case. */
  async function wide() {
    const dir = repo({ "edit.txt": "one\n", "gone/deep/g.txt": "g\n", "dir/a.txt": "a\n", "dir/b.txt": "b\n", file: "f\n", "run.sh": "r\n", "case.txt": "c\n", "stay/s.txt": "s\n", "stay/t.txt": "t\n" });
    const w = await agent(dir, "year", (wt) => {
      put(wt, { "edit.txt": "two\n", "gone/deep/g.txt": null, dir: null, file: null, "new/in/n.txt": "n\n", "stay/s.txt": null });
      put(wt, { dir: "now a file\n", "file/inside.txt": "i\n" });
      chmodSync(join(wt, "run.sh"), 0o755);
      git(wt, "mv", "case.txt", "Case.txt");
      symlinkSync("edit.txt", join(wt, "ln"));
    });
    put(dir, { "mine.txt": "mine\n" });
    return { dir, w };
  }
  const script = `
    import { bringIn, benchFor, onFolder, partOf, picture, placeOf } from ${JSON.stringify(new URL("../src/swarm-gather.ts", import.meta.url).href)};
    const { dir, home, w, stop } = JSON.parse(process.env.GATHER);
    const place = await placeOf(dir);
    const { part } = await partOf(w);
    const folder = await picture(place.top);
    const { tip } = await onFolder(await benchFor(place.top, home + "/gather/bench"), place.top, folder, [part]);
    let n = 0;
    const steps = [];
    await bringIn({ home, threadId: "th", place, from: folder, to: tip, note: { hello: 1 }, still: () => true, onStep: (what) => { steps.push(what); if (n++ === stop) process.kill(process.pid, "SIGKILL"); } });
    process.stdout.write(JSON.stringify(steps));
  `;
  const crash = (dir: string, w: Work, stop: number) => {
    const home = tempDir("liner-gather-home-");
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { env: { ...process.env, GATHER: JSON.stringify({ dir, home, w, stop }) }, encoding: "utf8" });
    return { home, r };
  };

  it("The process is killed at every step on the way in: the next start finds the folder as it was, or all of it in, never between.", { timeout: 240_000 }, async () => {
    const { dir, w } = await wide();
    const was = every(dir);
    const before = gits(dir);
    const whole = crash(dir, w, -1);
    assert.equal(whole.r.status, 0, whole.r.stderr);
    const steps = JSON.parse(whole.r.stdout) as string[];
    const after = every(dir);
    assert.notDeepEqual(after, was);
    assert.ok(steps.length > 20, steps.join());
    const back = () => {
      for (const n of readdirSync(dir)) if (n !== ".git") rmSync(join(dir, n), { recursive: true });
      for (const [path, x] of Object.entries(was)) if (path.endsWith("/")) mkdirSync(join(dir, path));
        else (writeFileSync(join(dir, path), Buffer.from(x.split(" ")[1] ?? "", "base64")), chmodSync(join(dir, path), parseInt(x, 8)));
      assert.deepEqual(every(dir), was);
    };
    for (let stop = 0; stop < steps.length; stop++) {
      back();
      const { home, r } = crash(dir, w, stop);
      assert.equal(r.signal, "SIGKILL", `${steps[stop]}: ${r.stderr}`);
      const found = recover<{ hello: number }>(home);
      assert.equal(found.length, 1, steps[stop]);
      assert.deepEqual(every(dir), found[0].how === "in" ? after : was, `killed after "${steps[stop]}"`);
      assert.equal(found[0].how, steps[stop] === "written" ? "in" : "back", steps[stop]);
      assert.equal(found[0].journal.note.hello, 1);
      assert.ok(!readdirSync(join(dir, ".git")).some((n) => n.startsWith("liner-gather")), "nothing of it is left in .git");
      assert.deepEqual(gits(dir), before);
      if (found[0].how === "back") assert.deepEqual(recover(home), [], "and there is nothing to do again");
    }
  });

  it("A file the person changed after the crash is not written over as the rest is put back: it stays, its earlier copy is kept, and it says where.", async () => {
    const { dir, w } = await wide();
    const whole = crash(dir, w, -1);
    const steps = JSON.parse(whole.r.stdout) as string[];
    const again = await wide();
    const { home } = crash(again.dir, again.w, steps.indexOf("checked"));
    put(again.dir, { "edit.txt": "typed after the crash\n" });
    assert.equal(waitsIn(home, again.dir), true);
    const [found] = recover(home);
    assert.equal(found.how, "back");
    assert.equal(read(again.dir, "edit.txt"), "typed after the crash\n");
    assert.ok(existsSync(join(again.dir, "gone/deep/g.txt")) && existsSync(join(again.dir, "dir/a.txt")) && !existsSync(join(again.dir, "new")));
    const at = /The earlier copy is in (.+)\.$/.exec(found.words!)![1];
    assert.equal(read(at, "edit.txt"), "one\n", "under its own name");
    assert.match(found.words!, /edit\.txt changed meanwhile, so it was left as it is/);
    assert.deepEqual(recover(home), []);
    assert.equal(waitsIn(home, again.dir), false);
  });

  it("After a crash, a commit or another branch of the person's stops all of it from being put back: every file stays as they have it, and the old ones are kept where it says.", async () => {
    for (const does of [(dir: string) => (git(dir, "add", "-A"), git(dir, "commit", "-qm", "mine")), (dir: string) => (git(dir, "stash", "push", "-uq"), git(dir, "checkout", "-q", "other"))]) {
      const { dir, w } = await wide();
      git(dir, "branch", "other");
      git(dir, "commit", "-q", "--allow-empty", "-m", "second");
      const steps = JSON.parse(crash(dir, w, -1).r.stdout) as string[];
      const again = await wide();
      git(again.dir, "branch", "other");
      git(again.dir, "commit", "-q", "--allow-empty", "-m", "second");
      const { home } = crash(again.dir, again.w, steps.indexOf("checked"));
      does(again.dir);
      const was = every(again.dir);
      const [found] = recover(home);
      assert.deepEqual(every(again.dir), was);
      assert.match(found.words!, /the folder isn't at the commit it was at then\. So the files were left as they are/);
      assert.equal(read(/before are in (.+)\.$/.exec(found.words!)![1], "gone/deep/g.txt"), "g\n");
      assert.deepEqual(recover(home), []);
      assert.ok(!readdirSync(join(again.dir, ".git")).some((n) => n.startsWith("liner-gather")));
    }
  });

  it("A file that was only moved aside as it ended comes back also where the commit has moved, unless something stands there; and in a repository that keeps its refs in tables only the commit counts.", async () => {
    for (const moves of [true, false]) {
      const dir = repo({ "a.txt": "a\n", "b.txt": "b\n" });
      if (spawnSync("git", ["refs", "migrate", "--ref-format=reftable"], { cwd: dir }).status !== 0 && !moves) return;
      put(dir, { "a.txt": "a\nmine, unsaved\n" });
      const w = await agent(dir, "year", (wt) => put(wt, { "a.txt": "agent\na\n", "b.txt": "B\n" }));
      const was = every(dir);
      const steps = JSON.parse(crash(dir, w, -1).r.stdout) as string[];
      put(dir, { "a.txt": "a\nmine, unsaved\n", "b.txt": "b\n" });
      const { home } = crash(dir, w, steps.indexOf("aside a.txt"));
      assert.ok(!existsSync(join(dir, "a.txt")), "it ended with the file aside");
      git(dir, "update-ref", "refs/liner/other", "HEAD");
      if (moves) git(dir, "commit", "-q", "--allow-empty", "-m", "mine");
      const [found] = recover(home);
      assert.deepEqual(every(dir), was);
      assert.equal(Boolean(found.words), moves, "a ref of someone else's is no move");
    }
  });

  it("Where the folder stood is known in a linked worktree and with packed branches too, and a clean-up of git's own is no move.", async () => {
    const main = repo({ "x.txt": "x\n" });
    const dir = join(tempDir(), "side");
    git(main, "worktree", "add", "-q", "-b", "side", dir);
    put(dir, { "a.txt": "a\n", "b.txt": "b\n" });
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", "two");
    const w = await agent(dir, "year", (wt) => put(wt, { "a.txt": "A\n", "b.txt": "B\n" }));
    for (const moves of [false, true]) {
      put(dir, { "a.txt": "a\n", "b.txt": "b\n" });
      const { home } = crash(dir, w, 4);
      if (moves) git(dir, "commit", "-q", "--allow-empty", "-m", "mine");
      else git(main, "pack-refs", "--all");
      const [found] = recover(home);
      assert.equal(found.how, "back");
      assert.equal(/isn't at the commit it was at then/.test(found.words ?? ""), moves);
      if (!moves) assert.equal(read(dir, "a.txt") + read(dir, "b.txt"), "a\nb\n");
    }
  });

  it("A folder that isn't there at the next start keeps its journal, and is put back at the start that has it.", async () => {
    const { dir, w } = await wide();
    const was = every(dir);
    const { home } = crash(dir, w, 6);
    assert.notDeepEqual(every(dir), was);
    const name = readdirSync(journalsIn(home)).find((n) => n !== "bench")!;
    const at = join(journalsIn(home), name, "journal.json");
    const j = JSON.parse(readFileSync(at, "utf8")) as Journal;
    writeFileSync(at, JSON.stringify({ ...j, top: `${dir}-unplugged` }));
    assert.deepEqual(recover(home), []);
    writeFileSync(at, JSON.stringify(j));
    assert.equal(recover(home).length, 1);
    assert.deepEqual(every(dir), was);
  });

  it("A write that fails halfway is taken back at once, and it says why.", { skip: process.getuid?.() === 0 }, async () => {
    const dir = repo({ "a.txt": "a\n", "locked/b.txt": "b\n", "z.txt": "z\n" });
    const w = await agent(dir, "year", (wt) => put(wt, { "a.txt": "A\n", "locked/b.txt": "B\n", "z.txt": null }));
    chmodSync(join(dir, "locked"), 0o555);
    try {
      const was = every(dir);
      await assert.rejects(gather(dir, [w]), /^Error: The work couldn't be written: .*Your folder is as it was\.$/);
      assert.deepEqual(every(dir), was);
    } finally {
      chmodSync(join(dir, "locked"), 0o755);
    }
  });
});

/*
  What a server did, put into the person's folder (trip-copy.ts mayLand, landIn): the ways one disk differs from another (a name's case,
  a link, line endings), files that would run or steer an agent by being there, and a landing that breaks halfway. Each commit that
  "came" is made by hand, so it can hold what no Mac's folder could.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { run } from "../src/exec.ts";
import { unlike } from "../src/checkpoints.ts";
import { copyOf, landIn, mayLand, refAt, steers, tripRef } from "../src/trip-copy.ts";
import { temp } from "./trips-temp.ts";

const who = { GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" };
const git = async (cwd: string, args: string[], o: { input?: string; env?: NodeJS.ProcessEnv } = {}) => {
  const r = await run("git", ["-c", "commit.gpgsign=false", ...args], { cwd, env: { ...process.env, ...who, ...o.env }, input: o.input ?? "" });
  assert.equal(r.code, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
};
const put = (dir: string, files: Record<string, string>) => {
  for (const [p, text] of Object.entries(files)) (mkdirSync(dirname(join(dir, p)), { recursive: true }), writeFileSync(join(dir, p), text));
};
const read = (dir: string, p: string) => readFileSync(join(dir, p), "utf8");
/** A project as a session left it, and `came`: the commit a server gives back, with these files put in place or taken out (null); `->x` is a link to x. */
async function left(files: Record<string, string>, setup?: (dir: string) => unknown) {
  const dir = temp("mac");
  await git(dir, ["init", "-q", "-b", "main"]);
  put(dir, files);
  await git(dir, ["add", "-A"]);
  await git(dir, ["commit", "-q", "-m", "start"]);
  await setup?.(dir);
  const c = await copyOf(dir, "th_x");
  const came = async (change: Record<string, string | null>, head = c.head) => {
    const env = { GIT_INDEX_FILE: join(temp("index"), "i") };
    const g = (args: string[], input?: string) => git(dir, ["-c", "core.ignorecase=false", "-c", "core.autocrlf=false", ...args], { env, input });
    await g(["read-tree", c.commit]);
    for (const [p, text] of Object.entries(change)) {
      const sha = text === null ? "0".repeat(40) : await git(dir, ["hash-object", "-w", "--no-filters", "--stdin"], { input: text.replace(/^->/, "") });
      await g(["update-index", "-z", "--index-info"], `${text === null ? "0" : text.startsWith("->") ? "120000" : "100644"} ${sha}\t${p}\0`);
    }
    const to = await g(["commit-tree", await g(["write-tree"]), "-p", head, "-m", "x"]);
    return { base: c.commit, to, head: c.head, branch: "main", thereHead: head };
  };
  return { dir, c, came };
}
const keep = tripRef("tr_1", "before");

test("A rename on the server that only changes a name's case or its accent stays beside, and no file is lost whatever is done with it", async () => {
  for (const [from, to] of [["readme.md", "README.md"], ["src/parts/Button.tsx", "src/Parts/Button.tsx"], ["caf\u00e9.txt", "cafe\u0301.txt"]]) {
    const { dir, came } = await left({ [from]: "the person's\n", "a.txt": "a\n" });
    for (const text of ["the person's\n", "the person's\nand more\n"]) {
      const o = await came({ [from]: null, [to]: text, "a.txt": "server\n" });
      const may = await mayLand(dir, o);
      assert.deepEqual([may.in, !may.in && may.why], [false, "names"], `${from} to ${to}`);
      assert.equal(read(dir, from), "the person's\n");
    }
    // The person takes it all the same: it goes in whole, under its new name.
    const o = await came({ [from]: null, [to]: "the person's\nand more\n" });
    await landIn(dir, { base: o.base, to: o.to, keep });
    assert.equal(read(dir, to), "the person's\nand more\n");
  }
});

test("A file that steers an agent or runs by itself never goes in by itself, in any spelling, and is named", async () => {
  const paths = [".claude/settings.json", ".CLAUDE/hooks/x.sh", "sub/.claude/settings.json", ".codex/config.toml", ".opencode/plugin/x.ts", "opencode.json", ".mcp.json", "CLAUDE.md", "docs/Claude.md", "AGENTS.md", ".cursor/rules/x.mdc", ".vscode/tasks.json", ".husky/pre-commit", ".githooks/pre-commit", ".envrc", "lefthook.yml", ".pre-commit-config.yaml", ".gitattributes", ".liner/patch.json", ".github/copilot-instructions.md", "GEMINI.md", ".mise.toml", "AGENT\u017f.md", ".\u212airo/x.md", ".cl\u200caude/settings.json"];
  const { dir, came } = await left({ "a.txt": "a\n" }, (d) => git(d, ["config", "core.hooksPath", "tools/hooks"]));
  for (const p of [...paths, "tools/hooks/pre-commit"].filter((x) => x !== ".envrc")) {
    const may = await mayLand(dir, await came({ [p]: "x\n", "a.txt": "server\n" }));
    assert.ok(!may.in, p);
    assert.deepEqual([may.why, may.files], ["steers", [p]], p);
  }
  // One taken out steers too.
  const had = await left({ ".claude/commands/old.md": "old\n" });
  const gone = await mayLand(had.dir, await had.came({ ".claude/commands/old.md": null }));
  assert.equal(!gone.in && gone.why, "steers");
  // Whatever else holds it back, it is named beside that.
  writeFileSync(join(dir, "a.txt"), "the person's\n");
  const both = await mayLand(dir, await came({ "CLAUDE.md": "x\n", "a.txt": "server\n" }));
  assert.ok(!both.in);
  assert.deepEqual([both.why, both.files, both.steers], ["changed", ["a.txt"], ["CLAUDE.md"]]);
  for (const p of ["src/claude.ts", "docs/agents.txt", "vscode/tasks.json", "hooks/useThing.ts", "src/husky.ts", "readme.md"]) assert.equal(steers(p), false, p);
});

test("A link that leads out of the project stays beside, and one inside it goes in", async () => {
  const { dir, came } = await left({ "a.txt": "a\n", "src/x.ts": "x\n" });
  for (const to of ["/etc/hosts", "/", "../../other", "x/../../../other"]) {
    const may = await mayLand(dir, await came({ "src/link": `->${to}` }));
    assert.deepEqual(!may.in && [may.why, may.files], ["links", ["src/link"]], to);
  }
  const o = await came({ "src/link": "->../a.txt" });
  assert.equal((await mayLand(dir, o)).in, true);
  await landIn(dir, { base: o.base, to: o.to, keep });
  assert.equal(read(dir, "src/link"), "a\n");
});

test("Nothing goes in through a folder that is a link here, and what it points at is never touched", async () => {
  const { dir, came } = await left({ "a.txt": "a\n", "docs/a.md": "a\n" });
  const other = temp("other");
  put(other, { "a.md": "a\n", "new.md": "another project's\n" });
  rmSync(join(dir, "docs"), { recursive: true });
  symlinkSync(other, join(dir, "docs"));
  const o = await came({ "docs/a.md": "server\n", "docs/new.md": "server\n" });
  assert.equal((await mayLand(dir, o)).in, false);
  await assert.rejects(landIn(dir, { base: o.base, to: o.to, keep }), /docs is a link here|changed as this was about to go in/);
  assert.ok(lstatSync(join(dir, "docs")).isSymbolicLink());
  assert.deepEqual([readdirSync(other).sort(), read(other, "a.md"), read(other, "new.md")], [["a.md", "new.md"], "a\n", "another project's\n"]);
});

test("A file nobody touched reads as untouched whatever git does with its line endings, and goes in as it came", async () => {
  const ways: [string, Record<string, string>, (d: string) => unknown][] = [
    ["autocrlf=input", { "w.txt": "one\r\ntwo\r\n" }, (d) => git(d, ["config", "core.autocrlf", "input"])],
    ["text=auto over CRLF", { "w.txt": "one\r\ntwo\r\n" }, async (d) => (put(d, { ".gitattributes": "* text=auto\n" }), await git(d, ["add", ".gitattributes"]), await git(d, ["commit", "-q", "-m", "attrs"]))],
    ["eol=crlf", { "w.txt": "one\r\ntwo\r\n", ".gitattributes": "w.txt text eol=crlf\n" }, () => {}],
    ["autocrlf=true", { "w.txt": "one\r\ntwo\r\n" }, (d) => git(d, ["config", "core.autocrlf", "true"])],
  ];
  for (const [name, files, setup] of ways) {
    const { dir, c, came } = await left({ "a.txt": "a\n", ...files }, setup);
    assert.deepEqual(await unlike(dir, c.commit, ["w.txt", "a.txt"]), [], `${name}: untouched`);
    const o = await came({ "w.txt": "one\r\ntwo\r\nthree\r\n", "a.txt": "server\n" });
    assert.deepEqual((await mayLand(dir, o)).in, true, name);
    await landIn(dir, { base: o.base, to: o.to, keep });
    assert.deepEqual([read(dir, "a.txt"), read(dir, "w.txt")].map((x) => x.replace(/\r/g, "")), ["server\n", "one\ntwo\nthree\n"], name);
    writeFileSync(join(dir, "w.txt"), "one\r\nTWO\r\n");
    assert.deepEqual(await unlike(dir, c.commit, ["w.txt"]), ["w.txt"], `${name}: touched`);
  }
});

test("A landing that breaks halfway leaves the folder as it was, whole, and one that can't be put back is named", { skip: process.getuid?.() === 0 }, async () => {
  const { dir, came } = await left({ "a.txt": "a\n", "b.txt": "b\n", "gone.txt": "g\n", "locked/z.txt": "z\n" });
  put(dir, { "mine.txt": "not in git yet\n" });
  const o = await came({ "a.txt": "server\n", "b.txt": "server\n", "gone.txt": null, "new.txt": "server\n", "locked/z.txt": "server\n" });
  const as = () => Object.fromEntries(["a.txt", "b.txt", "gone.txt", "locked/z.txt", "mine.txt", "new.txt"].map((p) => [p, existsSync(join(dir, p)) ? read(dir, p) : undefined]));
  const before = as();
  assert.equal((await mayLand(dir, o)).in, true);
  chmodSync(join(dir, "locked"), 0o555);
  try {
    await assert.rejects(landIn(dir, { base: o.base, to: o.to, keep }));
    assert.deepEqual(as(), before);
    assert.equal(await refAt(dir, keep), undefined, "the next try takes a snapshot of its own");
  } finally {
    chmodSync(join(dir, "locked"), 0o755);
  }
  // The person goes on, and it goes in later with that kept as the way back.
  writeFileSync(join(dir, "mine.txt"), "more\n");
  await landIn(dir, { base: o.base, to: o.to, keep });
  assert.deepEqual([read(dir, "locked/z.txt"), read(dir, "new.txt"), existsSync(join(dir, "gone.txt")), read(dir, "mine.txt")], ["server\n", "server\n", false, "more\n"]);
});

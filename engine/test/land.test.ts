/*
  What both Lands ask before git touches the person's folder (engine/src/land.ts). What they do with the answers is in
  swarm.test.ts and bots-land.test.ts. Run with `node --test engine/test/land.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { arriving, midway, takeBack } from "../src/land.ts";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();

/** A repository whose main and side changed the same line. */
function parted() {
  const dir = mkdtempSync(join(tmpdir(), "lc-land-"));
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "test@liner.local");
  git(dir, "config", "user.name", "Liner Test");
  const commit = (text: string) => {
    writeFileSync(join(dir, "a.txt"), `${text}\n`);
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", text);
  };
  commit("start");
  git(dir, "checkout", "-q", "-b", "side");
  commit("side");
  git(dir, "checkout", "-q", "main");
  commit("main");
  return dir;
}

test("Taking a landing back leaves a merge the person opened meanwhile, and takes back only the landing's own", async () => {
  const dir = parted();
  try {
    assert.throws(() => git(dir, "merge", "side"));
    await takeBack(dir, git(dir, "rev-parse", "main"), process.env);
    assert.equal(await midway(dir, process.env), "merge", "a merge of another commit is the person's");
    await takeBack(dir, git(dir, "rev-parse", "side"), process.env);
    assert.equal(await midway(dir, process.env), undefined);
    assert.equal(git(dir, "status", "--porcelain"), "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("When git can't say what the work changes, landing stops rather than reading it as nothing to write", async () => {
  const dir = parted();
  try {
    await assert.rejects(arriving(dir, "0".repeat(40), process.env), /^Error: Git couldn't say what this work changes, so it can't land: .*Nothing changed\.$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

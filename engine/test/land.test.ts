/*
  What both Lands ask before git touches the person's folder (engine/src/land.ts). What they do with the answers is in
  swarm.test.ts and bots-land.test.ts. Run with `node --test engine/test/land.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { arriving, midway, signerOf, takeBack } from "../src/land.ts";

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

test("Only what git lacks for a commit is filled in with Liner Code's own: a name git takes from the account on this computer stays, and nobody is left with no address", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-land-who-"));
  try {
    // A git on a computer with no full host name: it knows who the account is of, and can make no address of it.
    writeFileSync(join(dir, "git"), `#!/bin/sh\ncase "$*" in *user.email=*) echo "Ana Putri <bots@liner.local> 1 +0700";; *) echo "fatal: unable to auto-detect email address (got 'ana@mac.(none)')" >&2; exit 128;; esac\n`);
    chmodSync(join(dir, "git"), 0o755);
    assert.deepEqual(await signerOf(dir, { PATH: `${dir}:/usr/bin:/bin` }), { GIT_AUTHOR_EMAIL: "bots@liner.local", GIT_COMMITTER_EMAIL: "bots@liner.local" });
    rmSync(join(dir, "git"));
    // The real git, told to make nothing up. It answers with an empty address for the one who commits, once the one who writes has one.
    const env = { PATH: process.env.PATH, HOME: dir, GIT_CONFIG_NOSYSTEM: "1" };
    const set = (...l: [string, string][]) => writeFileSync(join(dir, ".gitconfig"), `[user]\n\tuseConfigOnly = true\n${l.map(([k, v]) => `[${k.split(".")[0]}]\n\t${k.split(".")[1]} = ${v}\n`).join("")}`);
    execFileSync("git", ["init", "-q"], { cwd: dir, env });
    const who = async () => {
      const signs = { ...env, ...(await signerOf(dir, env)) };
      return ["AUTHOR", "COMMITTER"].map((w) => execFileSync("git", ["var", `GIT_${w}_IDENT`], { cwd: dir, env: signs, encoding: "utf8" }).replace(/ \d+ \S+\n$/, ""));
    };
    const own = "Liner Code <bots@liner.local>";
    set();
    assert.deepEqual(await who(), [own, own]);
    set(["user.name", "Ana"]);
    assert.deepEqual(await who(), ["Ana <bots@liner.local>", "Ana <bots@liner.local>"]);
    set(["user.name", "Ana"], ["user.email", "ana@example.com"]);
    assert.deepEqual(await signerOf(dir, env), {});
    set(["author.name", "Ana"], ["author.email", "ana@example.com"]);
    assert.deepEqual(await who(), ["Ana <ana@example.com>", own]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

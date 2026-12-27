/*
  The target's first step of a move (bot-move.ts prepare): a folder of each project's repository, found by its remote however its
  address is written, or cloned into Liner Projects with no hook run and no prompt; an address that would run a command or reads
  as an option is never cloned. Run with `node --test engine/test/bots-move-prepare.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { cloneUrlProblem, repoKey } from "../src/land.ts";
import { addProject, boot, fake, git, repo } from "./bots-stand-in.ts";

const temp = (name: string) => realpathSync(mkdtempSync(join(tmpdir(), `lc-prep-${name}-`)));
type Prepared = { map: Record<string, string>; problems: Record<string, string> };

test("One repository is one key however its address is written, and two repositories never share one", () => {
  const same = ["git@github.com:liner/tide.git", "https://github.com/liner/tide", "ssh://git@github.com/liner/tide.git", "https://GitHub.com/Liner/tide/", "ssh://git@github.com:22/liner/tide"];
  for (const u of same) assert.equal(repoKey(u), "github.com/liner/tide", u);
  assert.equal(repoKey("file:///srv/git/tide.git"), repoKey("/srv/git/tide"));
  assert.notEqual(repoKey("https://github.com/liner/tide"), repoKey("https://github.com/liner/tides"));
  assert.notEqual(repoKey("https://github.com/liner/tide"), repoKey("https://gitlab.com/liner/tide"));
  assert.equal(repoKey(""), "");
});

test("Only addresses git clones without running anything of the address's choosing are cloned", () => {
  for (const u of ["https://github.com/o/n.git", "ssh://git@host/o/n", "git@github.com:o/n.git", "file:///srv/tide.git", "/srv/tide.git"]) assert.equal(cloneUrlProblem(u), undefined, u);
  for (const u of ["-uhoh", "--upload-pack=touch x", "ext::sh -c touch% x", "fd::3", "http://plain.example/o/n", "https://", "tide", "https://host/o n"]) assert.ok(cloneUrlProblem(u), u);
});

test("Prepare finds a folder of the same repository by its remote, else clones it into Liner Projects with no hook run, and names a bad address", async () => {
  const f = fake();
  try {
    const src = await repo();
    const bare = join(temp("origin"), "tide.git");
    await git(src, "clone", "-q", "--bare", src, bare);
    const e = boot();
    e.bots.move.projectsDir = join(temp("home"), "Liner Projects");
    // A hook a clone would run from git's template folder, were hooks not off.
    const template = temp("template");
    mkdirSync(join(template, "hooks"));
    const ran = join(temp("ran"), "hook-ran");
    writeFileSync(join(template, "hooks", "post-checkout"), `#!/bin/sh\ntouch '${ran}'\n`);
    chmodSync(join(template, "hooks", "post-checkout"), 0o755);
    (e.env as NodeJS.ProcessEnv).GIT_TEMPLATE_DIR = template;
    mkdirSync(join(e.bots.move.projectsDir, "tide"), { recursive: true });
    const out = await e.call<Prepared>("move.prepare", { projects: [{ projectId: "pr_a", name: "tide", origin: bare }, { projectId: "pr_b", name: "evil", origin: "ext::sh -c touch% x" }, { projectId: "pr_c", name: "scratch" }] });
    const made = e.store.project(out.map.pr_a);
    assert.equal(made.path, join(e.bots.move.projectsDir, "tide-2"), "a folder of its own, beside one already there");
    assert.equal((await git(made.path, "remote", "get-url", "origin")).trim(), bare);
    assert.ok(!existsSync(ran), "no hook ran");
    assert.match(out.problems.pr_b, /runs a command/);
    assert.equal(out.problems.pr_c, "“scratch” has no remote the server can clone. Push it first.");
    assert.equal(Object.keys(out.map).length, 1);
    // Asked again, the clone is the folder found: written another way, the same repository.
    const again = await e.call<Prepared>("move.prepare", { projects: [{ projectId: "pr_a", name: "tide", origin: `file://${bare}/` }] });
    assert.equal(again.map.pr_a, made.id);
    // And a project of the person's own of that repository is found too.
    const other = boot();
    const mine = join(temp("mine"), "tide");
    await git(src, "clone", "-q", bare, mine);
    const p = await addProject(other, mine);
    assert.deepEqual((await other.call<Prepared>("move.prepare", { projects: [{ projectId: "pr_a", name: "tide", origin: bare }] })).map, { pr_a: p.id });
  } finally {
    f.restore();
  }
});

test("A server clones no project whose remote is a folder, unless it is a test's stand-in that shares the disk", async () => {
  const f = fake();
  try {
    const src = await repo();
    const bare = join(temp("origin"), "tide.git");
    await git(src, "clone", "-q", "--bare", src, bare);
    const e = boot();
    e.bots.server = { name: "harbor", zone: "UTC" };
    e.bots.move.projectsDir = join(temp("home"), "Liner Projects");
    for (const origin of [bare, `file://${bare}`]) {
      const r = await e.call<Prepared>("move.prepare", { projects: [{ projectId: "p1", name: "tide", origin }] });
      assert.deepEqual(r.map, {}, origin);
      assert.match(r.problems.p1, /a folder on the other computer, which this server can't clone/);
    }
    assert.equal(existsSync(e.bots.move.projectsDir), false, "nothing was cloned");
    (e.env as NodeJS.ProcessEnv).LINER_ALLOW_LOCAL_ORIGIN = "1";
    const ok = await e.call<Prepared>("move.prepare", { projects: [{ projectId: "p1", name: "tide", origin: bare }] });
    assert.deepEqual(ok.problems, {});
    assert.ok(ok.map.p1);
  } finally {
    f.restore();
  }
});

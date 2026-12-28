/*
  Land on a server pushes, and Land here brings it in (step 5): on a server's engine, Land commits what the work's copy holds on
  its own branch and pushes that branch to the project's remote, never forced and never to the remote's own branch; on the Mac,
  Land here fetches that branch into the person's own folder of the same repository with Land's guards. Real git repositories in
  temporary folders, with a bare one as the remote. Claude Code is faked (bots-stand-in.ts).
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Bot, BotTask } from "../../contracts/src/index.ts";
import { addProject, boot, fake, git, makeBot, repo, sessionsOf, until, who, type Engine } from "./bots-stand-in.ts";
import { rig } from "./bots-team-rig.ts";

type Landing = { files: number; added: number; removed: number; onto?: string; can: boolean; why?: string };
const temp = (name: string) => realpathSync(mkdtempSync(join(tmpdir(), `lc-push-${name}-`)));
const taskOf = (e: Engine, key: string) => e.store.botTasks.find((t) => t.key === key)!;

/** A bare remote and a clone of it at `dir`. */
async function remote() {
  const src = await repo();
  const bare = join(temp("origin"), "tide.git");
  await git(src, "clone", "-q", "--bare", src, bare);
  return bare;
}
const clone = async (bare: string, name: string) => {
  const dir = join(temp(name), "tide");
  await git(temp("x"), "clone", "-q", bare, dir);
  return dir;
};

/** A server's engine whose bot changed a.txt in its copy of “tide”, cloned from `bare`, and ended. */
async function worked(bare: string) {
  const f = fake(async (_t, sink, _s, cwd) => {
    if (cwd.includes("/bots/")) return sink.text("ok");
    writeFileSync(join(cwd, "a.txt"), "two\n");
    sink.text("Changed it.");
  });
  const srv = boot();
  srv.bots.server = { name: "harbor", zone: "UTC" };
  const dir = await clone(bare, "srv");
  const p = await addProject(srv, dir);
  const bot: Bot = await makeBot(srv);
  await srv.bots.call(bot.threadId, "bot_work", { id: "w", project: p.name, title: "Make a say two", brief: "Change a.txt so it says two." });
  await until(() => taskOf(srv, "w").state === "done", "the work ended");
  const t = sessionsOf(srv, taskOf(srv, "w").id)[0];
  return { f, srv, dir, t, task: taskOf(srv, "w") };
}

const tipOf = async (bare: string, branch: string) => (await git(bare, "rev-parse", `refs/heads/${branch}`)).trim();

/**
  An engine's git as a new server has it: no name or email in its environment, none in its home, and none made up from the
  computer's own name (user.useConfigOnly: git on a server whose hostname has no domain refuses in the same way). `known`: what
  the person set there.
*/
function noName(e: Engine, known: { name?: string; email?: string } = {}) {
  const home = temp("nobody");
  const file = join(home, "gitconfig");
  writeFileSync(file, ["[user]", "\tuseConfigOnly = true", ...Object.entries(known).map(([k, v]) => `\t${k} = ${v}`), ""].join("\n"));
  for (const k of Object.keys(who)) delete (e.env as NodeJS.ProcessEnv)[k];
  Object.assign(e.env, { HOME: home, GIT_CONFIG_SYSTEM: file });
}

for (const [known, author] of [
  [{}, "Liner Code <bots@liner.local>"],
  [{ name: "Ada" }, "Ada <bots@liner.local>"],
  [{ name: "Ada", email: "ada@example.com" }, "Ada <ada@example.com>"],
] as const)
  test(`Land works on a server whose git has ${known.name ? ("email" in known ? "a name and email, and signs with them" : "a name and no email, and keeps the name") : "no name and email yet, and signs as Liner Code"}`, async () => {
    const bare = await remote();
    const { f, srv, t, task } = await worked(bare);
    try {
      noName(srv, known);
      await srv.call("bots.land", { taskId: task.id });
      assert.equal(await git(bare, "show", `refs/heads/${t.worktree!.branch}:a.txt`), "two\n", "its work left the server");
      assert.equal((await git(bare, "log", "-1", "--format=%an <%ae>|%cn <%ce>", t.worktree!.branch)).trim(), `${author}|${author}`);
    } finally {
      f.restore();
    }
  });

test("On a server whose git has no name and email, a check of a plan starts from the change it waited for, not from the code without it", async () => {
  let read = "";
  const r = await rig(({ who: bot, text, sink, cwd }) => {
    if (!bot && text.includes("Make the change")) writeFileSync(join(cwd, "a.txt"), "two\n");
    if (!bot && text.includes("Check the change")) read = readFileSync(join(cwd, "a.txt"), "utf8");
    sink.text("Done.");
  });
  try {
    noName(r.e);
    await r.e.bots.call(r.cove.threadId, "bot_plan", { project: r.p.name, rows: [{ bot: "Keel", title: "Change", brief: "Make the change now." }, { bot: "Gull", title: "Check", brief: "Check the change now.", after: "Keel" }] });
    await r.e.call("bots.plan.start", { id: r.e.store.botPlans.at(-1)!.id });
    await until(() => Boolean(r.e.store.botPlans.at(-1)!.ended), "the plan ended", 1500);
    assert.equal(read, "two\n");
  } finally {
    r.f.restore();
  }
});

test("Land on a server pushes the work's own branch to the project's remote, says so on the task, and then has nothing more to push", async () => {
  const bare = await remote();
  const { f, srv, dir, t, task } = await worked(bare);
  try {
    const branch = t.worktree!.branch;
    const l = await srv.call<Landing>("bots.landing", { taskId: task.id });
    assert.deepEqual(l, { files: 1, added: 1, removed: 1, onto: branch, can: true });
    const r = await srv.call<{ files: number; onto?: string }>("bots.land", { taskId: task.id });
    assert.deepEqual(r, { files: 1, onto: branch });
    assert.equal((await git(bare, "show", `refs/heads/${branch}:a.txt`)), "two\n", "the remote has the work on its branch");
    assert.equal((await git(bare, "rev-parse", "refs/heads/main")).trim(), (await git(dir, "rev-parse", "HEAD")).trim(), "the remote's own branch is as it was");
    assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "one\n", "nothing was merged into the server's folder");
    const pushed = (srv.store.botTasks.find((x) => x.id === task.id) as BotTask).pushed!;
    assert.deepEqual({ ...pushed, at: 0 }, { at: 0, branch, origin: bare, files: 1, sha: await tipOf(bare, branch) });
    const again = await srv.call<Landing>("bots.landing", { taskId: task.id });
    assert.equal(again.can, false);
    assert.match(again.why!, /Everything it changed is pushed/);
  } finally {
    f.restore();
  }
});

test("Land on a server is refused when the remote's branch has commits the copy doesn't, and nothing is forced", async () => {
  const bare = await remote();
  const { f, srv, t, task } = await worked(bare);
  try {
    const branch = t.worktree!.branch;
    await srv.call("bots.land", { taskId: task.id });
    // Someone else pushes to the same branch meanwhile.
    const other = await clone(bare, "other");
    await git(other, "checkout", "-q", branch);
    writeFileSync(join(other, "c.txt"), "sea\n");
    await git(other, "add", "-A");
    await git(other, "commit", "-q", "-m", "theirs");
    await git(other, "push", "-q", "origin", branch);
    const theirs = await tipOf(bare, branch);
    writeFileSync(join(t.worktree!.path, "b.txt"), "bees\n");
    await assert.rejects(srv.call("bots.land", { taskId: task.id }), /has commits this copy doesn't, so it wasn't pushed\. Nothing was forced/);
    assert.equal(await tipOf(bare, branch), theirs, "their commit is still the branch's tip");
  } finally {
    f.restore();
  }
});

test("Land on a server never pushes to the remote's own branch", async () => {
  const bare = await remote();
  const { f, srv, t, task } = await worked(bare);
  try {
    const branch = t.worktree!.branch;
    // As if the remote's default were the copy's branch.
    await git(t.worktree!.path, "symbolic-ref", "refs/remotes/origin/HEAD", `refs/remotes/origin/${branch}`);
    const l = await srv.call<Landing>("bots.landing", { taskId: task.id });
    assert.equal(l.can, false);
    assert.match(l.why!, /Land never pushes there/);
    await assert.rejects(srv.call("bots.land", { taskId: task.id }), /Land never pushes there/);
    assert.equal((await git(bare, "branch", "--list", branch)).trim(), "");
  } finally {
    f.restore();
  }
});

test("Land here brings a branch a server pushed into the Mac's own folder of the same repository", async () => {
  const bare = await remote();
  const { f, srv, t, task } = await worked(bare);
  try {
    const branch = t.worktree!.branch;
    await srv.call("bots.land", { taskId: task.id });
    const sha = srv.store.botTasks.find((x) => x.id === task.id)!.pushed!.sha!;
    assert.equal(sha, await tipOf(bare, branch), "the task keeps the commit it pushed");
    const mac = boot();
    const mine = await clone(bare, "mac");
    await addProject(mac, mine);
    await assert.rejects(mac.call("servers.landHere", { origin: bare, branch }), /doesn't know which commit was pushed/);
    // The same repository written another way finds the folder too.
    const r = await mac.call<{ files: number; onto?: string; folder: string }>("servers.landHere", { origin: `file://${bare}/`, branch, sha });
    assert.deepEqual(r, { files: 1, onto: "main", folder: mine });
    assert.equal(readFileSync(join(mine, "a.txt"), "utf8"), "two\n");
    await assert.rejects(srv.call("servers.landHere", { origin: bare, branch, sha }), /the Mac's to do/);
    await assert.rejects(mac.call("servers.landHere", { origin: "https://example.com/o/other.git", branch, sha }), new RegExp(`${branch.replace(/\//g, "\\/")} can't land here`));
    await assert.rejects(mac.call("servers.landHere", { origin: bare, branch: "-x", sha }), /isn't a branch/);
  } finally {
    f.restore();
  }
});

test("Land here works on a Mac whose git has no name and email yet, and its merge is signed as Liner Code", async () => {
  const bare = await remote();
  const { f, srv, t, task } = await worked(bare);
  try {
    const branch = t.worktree!.branch;
    await srv.call("bots.land", { taskId: task.id });
    const sha = srv.store.botTasks.find((x) => x.id === task.id)!.pushed!.sha!;
    const mac = boot();
    const mine = await clone(bare, "mac");
    await addProject(mac, mine);
    // A commit of the folder's own, so landing takes a merge.
    writeFileSync(join(mine, "mine.txt"), "mine\n");
    await git(mine, "add", "-A");
    await git(mine, "commit", "-q", "-m", "mine");
    noName(mac);
    await mac.call("servers.landHere", { origin: bare, branch, sha });
    assert.equal(readFileSync(join(mine, "a.txt"), "utf8"), "two\n");
    assert.equal((await git(mine, "log", "-1", "--format=%s|%an <%ae>|%cn <%ce>")).trim(), `Land ${branch}|Liner Code <bots@liner.local>|Liner Code <bots@liner.local>`);
  } finally {
    f.restore();
  }
});

test("Land here is refused, with nothing changed, when the branch would write over a file in the Mac's folder that git doesn't track", async () => {
  const bare = await remote();
  const f = fake(async (_t, sink, _s, cwd) => {
    if (cwd.includes("/bots/")) return sink.text("ok");
    writeFileSync(join(cwd, "notes.txt"), "theirs\n");
    sink.text("Added notes.");
  });
  try {
    const srv = boot();
    srv.bots.server = { name: "harbor", zone: "UTC" };
    const p = await addProject(srv, await clone(bare, "srv"));
    const bot = await makeBot(srv);
    await srv.bots.call(bot.threadId, "bot_work", { id: "w", project: p.name, title: "Add notes", brief: "Add a notes.txt file please." });
    await until(() => taskOf(srv, "w").state === "done", "the work ended");
    const branch = sessionsOf(srv, taskOf(srv, "w").id)[0].worktree!.branch;
    await srv.call("bots.land", { taskId: taskOf(srv, "w").id });
    const mac = boot();
    const mine = await clone(bare, "mac");
    await addProject(mac, mine);
    writeFileSync(join(mine, "notes.txt"), "mine\n");
    const head = (await git(mine, "rev-parse", "HEAD")).trim();
    await assert.rejects(mac.call("servers.landHere", { origin: bare, branch, sha: taskOf(srv, "w").pushed!.sha }), /has its own notes\.txt, which git doesn't track/);
    assert.equal(readFileSync(join(mine, "notes.txt"), "utf8"), "mine\n");
    assert.equal((await git(mine, "rev-parse", "HEAD")).trim(), head, "nothing was merged");
    assert.ok(!existsSync(join(mine, ".git", "MERGE_HEAD")));
  } finally {
    f.restore();
  }
});

test("Land here is refused, with nothing changed, when someone pushed to the branch after the server did", async () => {
  const bare = await remote();
  const { f, srv, t, task } = await worked(bare);
  try {
    const branch = t.worktree!.branch;
    await srv.call("bots.land", { taskId: task.id });
    const sha = srv.store.botTasks.find((x) => x.id === task.id)!.pushed!.sha!;
    // Someone else's commit on the branch since.
    const other = await clone(bare, "other");
    await git(other, "fetch", "-q", "origin", branch);
    await git(other, "checkout", "-q", "-b", branch, `origin/${branch}`);
    writeFileSync(join(other, "c.txt"), "theirs\n");
    await git(other, "add", "-A");
    await git(other, "commit", "-q", "-m", "theirs");
    await git(other, "push", "-q", "origin", branch);
    const mac = boot();
    const mine = await clone(bare, "mac");
    await addProject(mac, mine);
    const head = (await git(mine, "rev-parse", "HEAD")).trim();
    await assert.rejects(mac.call("servers.landHere", { origin: bare, branch, sha }), new RegExp(`Someone pushed to ${branch.replace(/\//g, "\\/")} since`));
    assert.equal((await git(mine, "rev-parse", "HEAD")).trim(), head, "nothing was merged");
    assert.ok(!existsSync(join(mine, "c.txt")));
  } finally {
    f.restore();
  }
});

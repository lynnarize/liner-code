/*
  Land (bots.land): the person's press that brings a bot's work from its copy into their folder. Agents never land; this is
  an RPC of the app's. Run with `node --test engine/test/bots-land.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Bot } from "../../contracts/src/index.ts";
import { addProject, boot, fake, Gates, git, makeBot, repo, sessionsOf, until, type Engine } from "./bots-stand-in.ts";

type Landing = { files: number; added: number; removed: number; onto?: string; can: boolean; why?: string };
const taskOf = (e: Engine, key: string) => e.store.botTasks.find((t) => t.key === key)!;

/** A bot whose one piece of work changed a.txt in its copy, and has ended. */
async function worked(change: (cwd: string) => void | Promise<void> = (cwd) => writeFileSync(join(cwd, "a.txt"), "two\n"), o: { limit?: "reads" | "shows"; dir?: string } = {}) {
  const f = fake(async (_t, sink, _s, cwd) => {
    if (cwd.includes("/bots/")) return sink.text("ok");
    await change(cwd);
    sink.text("Changed it.");
  });
  const e = boot();
  const dir = o.dir ?? (await repo());
  const p = await addProject(e, dir);
  const bot: Bot = await makeBot(e, o.limit ? { limit: o.limit } : {});
  await e.bots.call(bot.threadId, "bot_work", { id: "w", project: p.name, title: "Make a say two", brief: "Change a.txt so it says two." });
  await until(() => taskOf(e, "w").state === "done", "the work ended");
  const t = sessionsOf(e, taskOf(e, "w").id)[0];
  return { f, e, dir, t, task: taskOf(e, "w") };
}

test("Landing says how many files would come into the folder and onto which branch, then brings them, committed in the copy with the work's title", async () => {
  const { f, e, dir, t, task } = await worked();
  try {
    const l = await e.call<Landing>("bots.landing", { taskId: task.id });
    assert.deepEqual(l, { files: 1, added: 1, removed: 1, onto: "main", can: true });
    assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "one\n", "nothing in the folder yet");
    const r = await e.call<{ files: number; onto?: string }>("bots.land", { taskId: task.id });
    assert.deepEqual(r, { files: 1, onto: "main" });
    assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "two\n");
    assert.match(await git(dir, "log", "--format=%s"), /Make a say two/);
    assert.ok(existsSync(t.worktree!.path), "the copy stays: its session goes on there");
    assert.ok(taskOf(e, "w").landed);
    assert.equal(taskOf(e, "w").landed!.files, 1);
    const cp = e.store.timeline(t.id).find((x) => x.kind === "checkpoint");
    assert.ok(cp?.kind === "checkpoint" && cp.committed, "its turn reads as committed");
    const again = await e.call<Landing>("bots.landing", { taskId: task.id });
    assert.equal(again.can, false);
    assert.equal(again.why, "Everything it changed is landed.");
  } finally {
    f.restore();
  }
});

test("Your own changes not committed in other files stay as they are when work lands", async () => {
  const { f, e, dir, task } = await worked();
  try {
    writeFileSync(join(dir, "b.txt"), "mine\n");
    await e.call("bots.land", { taskId: task.id });
    assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "two\n");
    assert.equal(readFileSync(join(dir, "b.txt"), "utf8"), "mine\n");
  } finally {
    f.restore();
  }
});

test("Your own changes not committed in a file the work changes too stop the land, which names the file and changes nothing", async () => {
  const { f, e, dir, task } = await worked();
  try {
    writeFileSync(join(dir, "a.txt"), "mine\n");
    await assert.rejects(e.call("bots.land", { taskId: task.id }), /You have changes you haven't committed in a\.txt, which this work changes too\..*Nothing changed\./);
    assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "mine\n");
    assert.ok(!existsSync(join(dir, ".git", "MERGE_HEAD")));
    assert.equal(taskOf(e, "w").landed, undefined);
  } finally {
    f.restore();
  }
});

test("Work that changes the same lines as a commit in your folder since doesn't land: the merge is taken back, never forced", async () => {
  const { f, e, dir, task } = await worked();
  try {
    writeFileSync(join(dir, "a.txt"), "three\n");
    await git(dir, "commit", "-qam", "mine");
    const head = (await git(dir, "rev-parse", "HEAD")).trim();
    await assert.rejects(e.call("bots.land", { taskId: task.id }), /It changes the same lines as your folder in a\.txt, so it can't land\. Nothing changed\./);
    assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "three\n");
    assert.equal((await git(dir, "rev-parse", "HEAD")).trim(), head);
    assert.ok(!existsSync(join(dir, ".git", "MERGE_HEAD")));
    assert.equal((await git(dir, "status", "--porcelain")).trim(), "");
  } finally {
    f.restore();
  }
});

test("Landing runs none of the hooks the repository names, as the work could have written them", async () => {
  const dir = await repo();
  mkdirSync(join(dir, "hooks"));
  for (const h of ["pre-commit", "post-commit", "pre-merge-commit", "post-merge"]) {
    writeFileSync(join(dir, "hooks", h), `#!/bin/sh\ntouch "${join(dir, `ran-${h}`)}"\n`);
    chmodSync(join(dir, "hooks", h), 0o755);
  }
  await git(dir, "add", "-A");
  await git(dir, "commit", "-qm", "hooks");
  await git(dir, "config", "core.hooksPath", "hooks");
  const { f, e, task } = await worked(undefined, { dir });
  try {
    await e.call("bots.land", { taskId: task.id });
    assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "two\n");
    for (const h of ["pre-commit", "post-commit", "pre-merge-commit", "post-merge"]) assert.ok(!existsSync(join(dir, `ran-${h}`)), h);
  } finally {
    f.restore();
  }
});

test("Work can't land while its session works, or when it changed nothing", async () => {
  const gates = new Gates();
  const f = fake(async (t, sink, signal, cwd) => {
    if (cwd.includes("/bots/")) return sink.text("ok");
    if (t.includes("again")) {
      writeFileSync(join(cwd, "b.txt"), "changed\n");
      await gates.wait(signal);
    }
    sink.text("Looked.");
  });
  try {
    const e = boot();
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    await e.bots.call(bot.threadId, "bot_work", { id: "w", project: p.name, title: "Look", brief: "Look at the files please." });
    await until(() => taskOf(e, "w").state === "done", "ended");
    const none = await e.call<Landing>("bots.landing", { taskId: taskOf(e, "w").id });
    assert.deepEqual(none, { files: 0, added: 0, removed: 0, onto: "main", can: false, why: "It changed nothing to land." });
    await assert.rejects(e.call("bots.land", { taskId: taskOf(e, "w").id }), /It changed nothing to land/);
    // The person asks its session for more, by hand: it works again.
    const t = sessionsOf(e, taskOf(e, "w").id)[0];
    await e.call("thread.send", { id: t.id, text: "again" });
    await until(() => e.runtime.isRunning(t.id) && existsSync(join(t.worktree!.path, "b.txt")) && readFileSync(join(t.worktree!.path, "b.txt"), "utf8") === "changed\n", "it works again");
    const busy = await e.call<Landing>("bots.landing", { taskId: taskOf(e, "w").id });
    assert.equal(busy.can, false);
    assert.equal(busy.why, "Its session is still working. Wait for it to finish.");
    await assert.rejects(e.call("bots.land", { taskId: taskOf(e, "w").id }), /still working/);
    gates.open();
    await until(() => !e.runtime.isRunning(t.id), "it rests");
  } finally {
    f.restore();
  }
});

test("Work done in the folder itself has nothing to land", async () => {
  const f = fake((_t, sink) => sink.text("Read it."));
  try {
    const e = boot();
    const { mkdtempSync, realpathSync } = await import("node:fs");
    const { tmpdir } = await import("./temp.ts");
    const bare = realpathSync(mkdtempSync(join(tmpdir(), "lc-bots-bare-")));
    const p = await addProject(e, bare);
    const bot = await makeBot(e, { limit: "reads" });
    await e.bots.call(bot.threadId, "bot_work", { id: "w", project: p.name, title: "Look", brief: "Look at the files please." });
    await until(() => taskOf(e, "w").state === "done", "ended");
    const l = await e.call<Landing>("bots.landing", { taskId: taskOf(e, "w").id });
    assert.equal(l.can, false);
    assert.equal(l.why, "It works in your folder already, so there is nothing to land.");
  } finally {
    f.restore();
  }
});

test("Work doesn't land while your folder is in the middle of a merge of your own, and that merge is left exactly as it was", async () => {
  const { f, e, dir, task } = await worked();
  try {
    await git(dir, "checkout", "-qb", "side");
    writeFileSync(join(dir, "c.txt"), "side\n");
    await git(dir, "add", "-A");
    await git(dir, "commit", "-qm", "side");
    await git(dir, "checkout", "-q", "main");
    writeFileSync(join(dir, "d.txt"), "main\n");
    await git(dir, "add", "-A");
    await git(dir, "commit", "-qm", "main");
    await git(dir, "merge", "--no-commit", "--no-ff", "side");
    const before = await git(dir, "status", "--porcelain");
    const l = await e.call<Landing>("bots.landing", { taskId: task.id });
    assert.equal(l.can, false);
    assert.equal(l.why, "Your folder is in the middle of a merge. Finish it or cancel it, then land.");
    await assert.rejects(e.call("bots.land", { taskId: task.id }), /in the middle of a merge/);
    assert.ok(existsSync(join(dir, ".git", "MERGE_HEAD")), "your merge is still open");
    assert.equal(await git(dir, "status", "--porcelain"), before);
  } finally {
    f.restore();
  }
});

test("Work doesn't land in a folder that is on no branch, where the commit would belong to nothing", async () => {
  const { f, e, dir, task } = await worked();
  try {
    await git(dir, "checkout", "-q", "--detach");
    const l = await e.call<Landing>("bots.landing", { taskId: task.id });
    assert.equal(l.can, false);
    assert.match(l.why ?? "", /isn't on a branch now/);
  } finally {
    f.restore();
  }
});

test("Work whose copy left its own branch, for another or for none, doesn't land: it never says landed while the work stays behind", async () => {
  for (const leave of [["checkout", "-q", "-b", "elsewhere"], ["checkout", "-q", "--detach"]]) {
    const { f, e, dir, t, task } = await worked();
    try {
      const copy = t.worktree!.root ?? t.worktree!.path;
      await git(copy, ...leave);
      writeFileSync(join(copy, "a.txt"), "three\n");
      const l = await e.call<Landing>("bots.landing", { taskId: task.id });
      assert.equal(l.can, false);
      assert.match(l.why ?? "", new RegExp(`not on its own, ${t.worktree!.branch}`));
      await assert.rejects(e.call("bots.land", { taskId: task.id }), /not on its own/);
      assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "one\n", "nothing came into the folder");
      assert.equal(readFileSync(join(copy, "a.txt"), "utf8"), "three\n", "the copy is left as it was, nothing committed");
      assert.equal(taskOf(e, "w").landed, undefined);
    } finally {
      f.restore();
    }
  }
});

test("Land never replaces a file of yours that git doesn't track, even an ignored one the work un-ignores and writes its own of, and says so before you press it", async () => {
  const dir = await repo();
  writeFileSync(join(dir, ".gitignore"), ".env\n");
  await git(dir, "add", "-A");
  await git(dir, "commit", "-qm", "ignore");
  writeFileSync(join(dir, ".env"), "MINE=1\n");
  const { f, e, task } = await worked((cwd) => {
    writeFileSync(join(cwd, ".gitignore"), "");
    writeFileSync(join(cwd, ".env"), "THEIRS=1\n");
  }, { dir });
  try {
    const words = "Your folder has its own .env, which git doesn't track, and this work would replace it. Move it or rename it, then land. Nothing changed.";
    const l = await e.call<Landing>("bots.landing", { taskId: task.id });
    assert.equal(l.can, false);
    assert.equal(l.why, words);
    await assert.rejects(e.call("bots.land", { taskId: task.id }), (err: Error) => err.message === words);
    assert.equal(readFileSync(join(dir, ".env"), "utf8"), "MINE=1\n");
    assert.equal(readFileSync(join(dir, ".gitignore"), "utf8"), ".env\n");
    assert.equal(taskOf(e, "w").landed, undefined);
  } finally {
    f.restore();
  }
});

test("Land never puts a folder where you have a file git doesn't track, nor a file where you have a folder of your own, and reads names as the disk does", async () => {
  const dir = await repo();
  writeFileSync(join(dir, ".gitignore"), "notes\nbuild/\nCache.txt\n");
  await git(dir, "add", "-A");
  await git(dir, "commit", "-qm", "ignore");
  const { f, e, task } = await worked((cwd) => {
    writeFileSync(join(cwd, ".gitignore"), "");
    mkdirSync(join(cwd, "notes"));
    writeFileSync(join(cwd, "notes", "a.md"), "theirs\n");
  }, { dir });
  try {
    writeFileSync(join(dir, "notes"), "my notes\n");
    assert.match((await e.call<Landing>("bots.landing", { taskId: task.id })).why ?? "", /^Your folder has its own notes, which git doesn't track/);
    await assert.rejects(e.call("bots.land", { taskId: task.id }), /its own notes/);
    assert.equal(readFileSync(join(dir, "notes"), "utf8"), "my notes\n");
  } finally {
    f.restore();
  }
  const two = await worked((cwd) => {
    writeFileSync(join(cwd, ".gitignore"), "");
    writeFileSync(join(cwd, "build"), "theirs\n");
    writeFileSync(join(cwd, "cache.txt"), "theirs\n");
  }, { dir: await (async () => {
    const d = await repo();
    writeFileSync(join(d, ".gitignore"), "build/\nCache.txt\n");
    await git(d, "add", "-A");
    await git(d, "commit", "-qm", "ignore");
    return d;
  })() });
  try {
    mkdirSync(join(two.dir, "build"));
    writeFileSync(join(two.dir, "build", "out.js"), "mine\n");
    assert.match((await two.e.call<Landing>("bots.landing", { taskId: two.task.id })).why ?? "", /^Your folder has its own build, /);
    rmSync(join(two.dir, "build"), { recursive: true });
    // On a disk that doesn't tell Cache.txt from cache.txt, the work's cache.txt would write over yours.
    writeFileSync(join(two.dir, "Cache.txt"), "mine\n");
    if (existsSync(join(two.dir, "cache.txt"))) assert.match((await two.e.call<Landing>("bots.landing", { taskId: two.task.id })).why ?? "", /^Your folder has its own cache\.txt, /);
    assert.equal(readFileSync(join(two.dir, "Cache.txt"), "utf8"), "mine\n");
  } finally {
    two.f.restore();
  }
});

test("A project in a folder of a bigger repository lands everything its copy changed, counted whole, and says how many uncommitted files of the project's own folder the copy left out", async () => {
  const dir = await repo();
  mkdirSync(join(dir, "app"));
  writeFileSync(join(dir, "app", "main.txt"), "one\n");
  await git(dir, "add", "-A");
  await git(dir, "commit", "-qm", "app");
  // Not committed: one in the project's folder, one beside it in the repository.
  writeFileSync(join(dir, "app", "draft.txt"), "mine\n");
  writeFileSync(join(dir, "elsewhere.txt"), "mine\n");
  const { f, e, task } = await worked((cwd) => {
    writeFileSync(join(cwd, "main.txt"), "two\n");
    writeFileSync(join(cwd, "..", "a.txt"), "two\n");
  }, { dir: join(dir, "app") });
  try {
    assert.equal(task.left, 1, "the project's own folder only");
    const l = await e.call<Landing>("bots.landing", { taskId: task.id });
    assert.equal(l.files, 2, "both files it changed, in the project's folder and beside it");
    assert.equal(l.can, true);
    const r = await e.call<{ files: number }>("bots.land", { taskId: task.id });
    assert.equal(r.files, 2);
    assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "two\n");
    assert.equal(readFileSync(join(dir, "app", "main.txt"), "utf8"), "two\n");
  } finally {
    f.restore();
  }
});

test("When git won't land work for changes you staged, Land says so without naming files the work doesn't touch", async () => {
  const { f, e, dir, task } = await worked();
  try {
    writeFileSync(join(dir, "b.txt"), "bee two\n");
    await git(dir, "commit", "-qam", "mine");
    writeFileSync(join(dir, "staged.txt"), "mine\n");
    await git(dir, "add", "staged.txt");
    await assert.rejects(e.call("bots.land", { taskId: task.id }), (err: Error) => {
      assert.equal(err.message, "Your folder has changes staged for a commit, so git won't land this work into it. Commit them or unstage them, then land again. Nothing changed.");
      return true;
    });
    assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "one\n");
    assert.match(await git(dir, "status", "--porcelain"), /^A {2}staged\.txt/m);
  } finally {
    f.restore();
  }
});

test("Work can't land while another session that may change files works in the same copy; a side chat that only reads doesn't hold it", async () => {
  const gates = new Gates();
  const f = fake(async (t, sink, signal, cwd) => {
    if (cwd.includes("/bots/")) return sink.text("ok");
    if (t.includes("side")) await gates.wait(signal);
    else writeFileSync(join(cwd, "a.txt"), "two\n");
    sink.text("Done.");
  });
  try {
    const e = boot();
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    await e.bots.call(bot.threadId, "bot_work", { id: "w", project: p.name, title: "Make a say two", brief: "Change a.txt so it says two." });
    await until(() => taskOf(e, "w").state === "done", "the work ended");
    const t = sessionsOf(e, taskOf(e, "w").id)[0];
    const side = await e.call<{ id: string }>("thread.side", { id: t.id });
    await e.call("thread.send", { id: side.id, text: "a side question" });
    await until(() => e.runtime.isRunning(side.id), "the side chat works");
    assert.equal((await e.call<Landing>("bots.landing", { taskId: taskOf(e, "w").id })).can, true, "a side chat at Read only changes nothing");
    e.store.patchThread(side.id, { access: "auto" });
    const l = await e.call<Landing>("bots.landing", { taskId: taskOf(e, "w").id });
    assert.equal(l.can, false);
    assert.match(l.why ?? "", /is working in its copy\. Wait for it to finish\./);
    await assert.rejects(e.call("bots.land", { taskId: taskOf(e, "w").id }), /working in its copy/);
    gates.open();
    await until(() => !e.runtime.isRunning(side.id), "the side chat rests");
  } finally {
    // A wait left open by a failed check would keep the test running.
    gates.open();
    f.restore();
  }
});

test("Work that moves a submodule doesn't land: plain words, and nothing changes", async () => {
  const { f, e, dir, task } = await worked(async (cwd) => {
    writeFileSync(join(cwd, "a.txt"), "two\n");
    // A submodule's folder, not filled in, pointing at a commit only it has.
    mkdirSync(join(cwd, "lib"));
    await git(cwd, "update-index", "--add", "--cacheinfo", `160000,${"1".repeat(40)},lib`);
  });
  try {
    const l = await e.call<Landing>("bots.landing", { taskId: task.id });
    assert.equal(l.can, false);
    assert.equal(l.why, "It changes lib, a separate repository inside your project (a submodule), and that change can't be brought over. It can't land. Nothing changed.");
    await assert.rejects(e.call("bots.land", { taskId: task.id }), /a submodule/);
    assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "one\n");
  } finally {
    f.restore();
  }
});

test("Work can't land while another session works in your folder", async () => {
  const gates = new Gates();
  const { f, e, dir, task } = await worked();
  try {
    f.work = async (t, sink, signal) => {
      if (t.includes("hold on")) await gates.wait(signal);
      sink.text("Done.");
    };
    const p = e.store.projects.find((x) => x.path === dir)!;
    const mine = await e.call<{ id: string }>("thread.create", { projectId: p.id, title: "My own work" });
    await e.call("thread.send", { id: mine.id, text: "hold on" });
    await until(() => e.runtime.isRunning(mine.id), "the person's session works");
    const l = await e.call<Landing>("bots.landing", { taskId: task.id });
    assert.equal(l.can, false);
    assert.equal(l.why, "“My own work” is working in your folder. Wait for it to finish.");
    await assert.rejects(e.call("bots.land", { taskId: task.id }), /working in your folder/);
    assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "one\n");
    gates.open();
    await until(() => !e.runtime.isRunning(mine.id), "it rests");
  } finally {
    // A wait left open by a failed check would keep the test running.
    gates.open();
    f.restore();
  }
});

test("Work that only changes a file name's case lands, on a disk that doesn't tell cases apart too", async () => {
  const { f, e, dir, task } = await worked((cwd) => git(cwd, "mv", "a.txt", "A.txt").then(() => undefined));
  try {
    const l = await e.call<Landing>("bots.landing", { taskId: task.id });
    assert.equal(l.why, undefined);
    assert.equal(l.can, true);
    await e.call("bots.land", { taskId: task.id });
    assert.match(await git(dir, "ls-files"), /^A\.txt$/m);
  } finally {
    f.restore();
  }
});

test("Land never loses a file you stopped tracking since the work began and keep, nor one in a folder the work puts a file in place of", async () => {
  const dir = await repo();
  writeFileSync(join(dir, ".env"), "START=1\n");
  mkdirSync(join(dir, "build"));
  writeFileSync(join(dir, "build", "tracked.txt"), "tracked\n");
  await git(dir, "add", "-A");
  await git(dir, "commit", "-qm", "start");
  const { f, e, task } = await worked((cwd) => {
    writeFileSync(join(cwd, ".env"), "THEIRS=1\n");
    rmSync(join(cwd, "build"), { recursive: true });
    writeFileSync(join(cwd, "build"), "theirs\n");
  }, { dir });
  try {
    await git(dir, "rm", "-q", "--cached", ".env");
    writeFileSync(join(dir, ".gitignore"), ".env\nbuild/cache\n");
    await git(dir, "add", "-A");
    await git(dir, "commit", "-qm", "stop tracking .env");
    writeFileSync(join(dir, ".env"), "MINE=1\n");
    assert.match((await e.call<Landing>("bots.landing", { taskId: task.id })).why ?? "", /^Your folder has its own \.env, /);
    await assert.rejects(e.call("bots.land", { taskId: task.id }), /its own \.env/);
    assert.equal(readFileSync(join(dir, ".env"), "utf8"), "MINE=1\n");
    rmSync(join(dir, ".env"));
    writeFileSync(join(dir, "build", "cache"), "mine\n");
    assert.match((await e.call<Landing>("bots.landing", { taskId: task.id })).why ?? "", /^Your folder has its own build\/cache, /);
    await assert.rejects(e.call("bots.land", { taskId: task.id }), /its own build\/cache/);
    assert.equal(readFileSync(join(dir, "build", "cache"), "utf8"), "mine\n");
  } finally {
    f.restore();
  }
});

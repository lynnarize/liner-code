/*
  The review round of the polish build's second phase, for the engine: design.all's designs from Code (read from the log
  without keeping timelines, titles compared as a design file keeps them, one row per title, the newest, and a worktree
  session's row kept until the project's own folder has the file), and Changes' working tree diff (none for a side chat or a
  scan, and against git's empty tree before the first commit). Behaviour tests against throwaway folders and repositories.
  Run with `node --test engine/test/polish-b-review-engine.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { FileDiff, Item, ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { createFile, designCtx } from "../src/canvas.ts";
import { allDesigns, type StartHost } from "../src/design-start.ts";
import { Designs, type DesignItem } from "../src/designs.ts";
import { run } from "../src/exec.ts";
import { Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";

/* ---------- design.all: the designs a Code session drew ---------- */

const thread = (id: string, p: Partial<Thread> = {}): Thread => ({ id, projectId: "site", title: "Design a home screen", agent: "forge", status: "done", access: "edits", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...p });
const page = (body: string) => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`;

function setup() {
  const home = mkdtempSync(join(tmpdir(), "lc-pbre-home-"));
  const root = mkdtempSync(join(tmpdir(), "lc-pbre-site-"));
  const store = new Store(home);
  store.putProject({ id: "site", name: "Sample project", path: root, git: false, createdAt: 1 });
  const designs = new Designs(store);
  designs.cwdOf = () => root;
  const env = { PATH: "/usr/bin:/bin", HOME: home } as NodeJS.ProcessEnv;
  const ctx = designCtx(store, { env });
  // design.all reads only the store and the canvas.
  const host = { store, ctx: () => ctx, env } as unknown as StartHost;
  return { home, root, store, designs, ctx, host };
}
/** The store's timelines in memory (private to it): what design.all must not fill. */
const held = (store: Store) => (store as unknown as { items: Map<string, Item[]> }).items;
const codeOf = (host: StartHost) => allDesigns(host).find((x) => x.project.id === "site")?.code;

test("design.all reads a session's design cards from its log and leaves a timeline that was let go of out of memory", () => {
  const { store, designs, host } = setup();
  store.putThread(thread("t1"));
  designs.show("t1", { title: "Tide screen", html: page("<h1>High water</h1>") });
  held(store).delete("t1");
  assert.deepEqual(codeOf(host)?.map((d) => d.title), ["Tide screen"], "the design isn't listed from the log");
  assert.equal(held(store).has("t1"), false, "listing the designs read the whole timeline back into memory");
});

test("A design shown with odd spaces in its title is kept and listed by the title its design file gets, and leaves the list once that file is there", () => {
  const { root, store, designs, ctx, host } = setup();
  store.putThread(thread("t1"));
  const { item } = designs.show("t1", { title: "  Tide   screen\t", html: page("<h1>High water</h1>") });
  assert.equal(item.title, "Tide screen", "design_show kept the title's spaces as given");
  // The same design asked for by its title with other spaces is the same design: a second version, not a second design.
  const again = designs.show("t1", { title: "Tide screen ", html: page("<h1>High water, later</h1>") });
  assert.equal(again.item.design, item.design);
  assert.equal(again.item.version, 2);
  assert.deepEqual(codeOf(host)?.map((d) => d.title), ["Tide screen"]);
  createFile(ctx, root, "Tide   screen");
  assert.equal(codeOf(host), undefined, "the design brought in is still listed from Code");
});

test("A design card kept before titles were made single is still known by its design file's title", () => {
  const { root, store, designs, ctx, host } = setup();
  store.putThread(thread("t1"));
  const { item } = designs.show("t1", { title: "Tide screen", html: page("<h1>High water</h1>") });
  // As an older engine kept it: the spaces as the agent gave them.
  store.putItem("t1", { ...item, title: "Tide  screen " } as DesignItem);
  assert.deepEqual(codeOf(host)?.map((d) => d.title), ["Tide screen"], "the row's title isn't the one Open in Liner Design names its file by");
  createFile(ctx, root, "Tide screen");
  assert.equal(codeOf(host), undefined, "a design file of its title doesn't take the row's place");
});

test("Two sessions of one project with a design of the same title list it once, as the session that changed it last", () => {
  const { store, designs, host } = setup();
  store.putThread(thread("t1"));
  store.putThread(thread("t2"));
  const one = designs.show("t1", { title: "Tide screen", html: page("one") }).item;
  const two = designs.show("t2", { title: "Tide screen", html: page("two") }).item;
  // The later session's design is the newer one: before the fix the first session's row was kept whatever its age.
  store.putItem("t1", { ...one, at: 1000 } as DesignItem);
  store.putItem("t2", { ...two, at: 2000 } as DesignItem);
  assert.deepEqual(codeOf(host)?.map((d) => [d.threadId, d.updated]), [["t2", 2000]]);
  store.putItem("t1", { ...one, at: 3000 } as DesignItem);
  assert.deepEqual(codeOf(host)?.map((d) => [d.threadId, d.updated]), [["t1", 3000]]);
});

test("A worktree session's design stays listed from Code when its worktree has the file, until the project's own folder has one of its title", () => {
  const { root, store, designs, ctx, host } = setup();
  const wt = mkdtempSync(join(tmpdir(), "lc-pbre-wt-"));
  store.putThread(thread("t1", { worktree: { path: wt, branch: "liner/tide" } }));
  designs.cwdOf = () => wt;
  designs.show("t1", { title: "Tide screen", html: page("<h1>High water</h1>") });
  assert.deepEqual(codeOf(host)?.map((d) => d.title), ["Tide screen"]);
  // Open in Liner Design makes the file in the worktree, which design.all doesn't list under the project: the row stays, as the way to it.
  createFile(ctx, wt, "Tide screen");
  assert.deepEqual(codeOf(host)?.map((d) => d.title), ["Tide screen"], "the row went with nothing listed in its place");
  createFile(ctx, root, "Tide screen");
  assert.equal(codeOf(host), undefined);
});

/* ---------- checkpoint.diff "worktree" ---------- */

const who = { GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" };
const git = async (cwd: string, ...args: string[]) => {
  const r = await run("git", ["-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd, env: { ...process.env, ...who } });
  assert.equal(r.code, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
};
const info = (id: ProviderInfo["id"], models: string[]): ProviderInfo => ({ id, label: id, available: true, adapter: true, login: "", models: models.map((m) => ({ id: m, label: m, description: "" })), supports: { approvals: true, resume: true, effort: true, plan: true } });

async function repo(commit: boolean) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "lc-pbre-repo-")));
  await git(dir, "init", "-q", "-b", "main");
  writeFileSync(join(dir, "tides.js"), "one\ntwo\n");
  if (commit) {
    await git(dir, "add", "-A");
    await git(dir, "commit", "-q", "-m", "start");
    writeFileSync(join(dir, "tides.js"), "one\n2\n");
  }
  mkdirSync(join(dir, "docs"));
  writeFileSync(join(dir, "docs", "notes.md"), "# Notes\n");
  const store = new Store(realpathSync(mkdtempSync(join(tmpdir(), "lc-pbre-repo-home-"))));
  store.putProject({ id: "p", name: "p", path: dir, git: true, createdAt: Date.now() });
  const env = { PATH: "/usr/bin:/bin", ...who };
  const runtime = new Runtime(store, env);
  runtime.providerInfo = [info("claude", ["claude-opus-5-5"])];
  const api = createApi(store, runtime, env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {} } as never);
  const diff = async (threadId: string) => (await api.call("checkpoint.diff", { threadId, itemId: "worktree" })) as { files: FileDiff[]; total: number };
  return { dir, store, api, diff };
}
const refs = async (dir: string) => (await git(dir, "for-each-ref", "--format=%(refname)", "refs/liner")).split("\n").filter(Boolean);

test("Changes' working tree diff in a repository with no commit yet shows every file as new, against git's empty tree", async () => {
  const { api, diff } = await repo(false);
  const t = (await api.call("thread.create", { projectId: "p", agent: "@claude:claude-opus-5-5", review: false })) as Thread;
  const d = await diff(t.id);
  assert.equal(d.total, 2, "a repository with no commit showed nothing changed");
  assert.deepEqual(d.files.map((f) => [f.path, f.status, f.before, f.after]).sort(), [["docs/notes.md", "added", undefined, "# Notes\n"], ["tides.js", "added", undefined, "one\ntwo\n"]]);
});

test("A side chat and a Liner Security session that only reads get no working tree diff, and leave nothing under refs/liner", async () => {
  const { dir, store, api, diff } = await repo(true);
  const t = (await api.call("thread.create", { projectId: "p", agent: "@claude:claude-opus-5-5", review: false })) as Thread;
  store.putThread({ ...t, id: "side", sideOf: t.id });
  store.putThread({ ...t, id: "scan", security: { kind: "scan" } as Thread["security"] });
  store.putThread({ ...t, id: "ask", security: { kind: "ask" } as Thread["security"] });
  for (const id of ["side", "scan", "ask"]) assert.deepEqual(await diff(id), { files: [], total: 0 }, `${id} got a diff`);
  assert.deepEqual(await refs(dir), [], "a session that only reads left a snapshot in the repository");
  // The session itself still sees its working tree.
  assert.equal((await diff(t.id)).total, 2);
  assert.deepEqual(await refs(dir), [`refs/liner/${t.id}/now`]);
});

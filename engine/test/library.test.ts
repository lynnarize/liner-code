/*
  The Library (engine/src/library.ts): what counts as a thing an agent made and what doesn't, one entry per thing, what is new,
  the first count, hostile paths, opening, running an app and asking for a change. Run with `npm test -w engine`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "./temp.ts";
import { dirname, join } from "node:path";
import type { FileChange, Item, Thread, UserShown } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { Library, type LibraryHost } from "../src/library.ts";
import { Launcher, readLaunch } from "../src/launch.ts";
import { Store } from "../src/store.ts";

const temp = (name: string) => realpathSync(mkdtempSync(join(tmpdir(), `lc-library-${name}-`)));

function setup(o: Partial<LibraryHost> = {}) {
  const home = temp("home");
  const dir = temp("project");
  const store = new Store(home);
  store.putProject({ id: "p", name: "Harbour", path: dir, git: false, createdAt: 1 });
  const thread = (id: string, more: Partial<Thread> = {}) => store.putThread({ id, projectId: "p", title: `Session ${id}`, agent: "demo", status: "idle", access: "auto", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...more });
  const sent: { threadId: string; text: string; shown: UserShown; files?: { name: string; data: string }[] }[] = [];
  const created: { projectId: string; title: string }[] = [];
  const opened: string[] = [];
  const host: LibraryHost = {
    store,
    cwdOf: (id) => store.thread(id).worktree?.path ?? store.project(store.thread(id).projectId).path,
    send: async (threadId, text, shown, files) => void sent.push({ threadId, text, shown, files }),
    create: async (projectId, title) => (created.push({ projectId, title }), thread(`new${created.length}`, { projectId, title })),
    open: async (abs) => void opened.push(abs),
    startMs: 1e9,
    settleMs: 1e9,
    pauseMs: 1e9,
    slowMs: 1e9,
    ...o,
  };
  const open = () => new Library(host);
  const write = (rel: string, text = "x") => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  };
  let n = 0;
  const added = (threadId: string, paths: string[], more: { at?: number; status?: FileChange["status"]; reverted?: boolean; from?: string } = {}) => {
    const item: Item = { kind: "checkpoint", id: `cp${++n}`, turn: n, at: more.at ?? 1000 + n, files: paths.map((path) => ({ path, status: more.status ?? "added", added: 1, removed: 0, rel: true, ...(more.from ? { from: more.from } : {}) })), ...(more.reverted ? { reverted: true } : {}) };
    store.putItem(threadId, item);
    return item;
  };
  const page = (threadId: string, title: string, html: string, at = 1000 + ++n) => store.putItem(threadId, { kind: "page", id: `pg${++n}`, turn: n, at, title, html });
  return { home, dir, store, thread, sent, created, opened, open, write, added, page, host };
}

const names = (lib: Library) => lib.list().items.map((x) => x.name).sort();

test("Documents, pictures and pages an agent added are things; code, a project's usual files and files in tool, test and hidden folders are not", () => {
  const s = setup();
  s.thread("a");
  const files = ["docs/report.md", "notes.txt", "art/logo.svg", "site/index.html", "README.md", "Changelog.txt", "requirements.txt", "CMakeLists.txt", "LICENSE", ".github/plan.md", "node_modules/x/guide.pdf", "dist/out.png", "test/fixtures/shot.png", "__snapshots__/a.png", "src/app.ts", "data.json"];
  for (const f of files) s.write(f);
  const lib = s.open();
  s.added("a", files);
  lib.settle();
  assert.deepEqual(names(lib), ["index.html", "logo.svg", "notes.txt", "report.md"]);
  const kinds = Object.fromEntries(lib.list().items.map((x) => [x.name, x.kind]));
  assert.deepEqual(kinds, { "index.html": "page", "logo.svg": "picture", "notes.txt": "document", "report.md": "document" });
  assert.equal(lib.list().items.find((x) => x.name === "report.md")?.path, "docs/report.md");
  assert.equal(lib.list().items.find((x) => x.name === "report.md")?.ext, "md");
  lib.close();
});

test("A turn that added more than six files of one kind was adding material, so none of that kind counts", () => {
  const s = setup();
  s.thread("a");
  const icons = Array.from({ length: 7 }, (_, i) => `icons/i${i}.png`);
  for (const f of [...icons, "summary.md"]) s.write(f);
  const lib = s.open();
  s.added("a", [...icons, "summary.md"]);
  lib.settle();
  assert.deepEqual(names(lib), ["summary.md"]);
  lib.close();
});

test("A shown page is one entry per title in a session, and its newest version is the one read", () => {
  const s = setup();
  s.thread("a");
  s.thread("b");
  const lib = s.open();
  s.page("a", "Tides", "<p>old</p>", 1000);
  s.page("a", "Tides", "<p>new</p>", 2000);
  s.page("b", "Tides", "<p>other</p>", 1500);
  lib.settle();
  const pages = lib.list().items.filter((x) => x.kind === "page");
  assert.equal(pages.length, 2);
  const a = pages.find((x) => x.from?.threadId === "a")!;
  assert.equal(a.at, 2000);
  assert.equal(a.shown, true);
  assert.deepEqual(lib.read(a.id), { kind: "html", html: "<p>new</p>" });
  lib.close();
});

test("A later turn that changes a listed file makes it newer, and one that deletes it or a reverted turn takes it away", () => {
  const s = setup();
  s.thread("a");
  s.thread("b");
  s.write("plan.md");
  s.write("gone.md");
  const lib = s.open();
  s.added("a", ["plan.md", "gone.md"], { at: 1000 });
  s.added("b", ["plan.md"], { at: 5000, status: "modified" });
  lib.settle();
  assert.equal(lib.list().items.find((x) => x.name === "plan.md")?.at, 5000);
  s.added("a", ["gone.md"], { at: 6000, status: "deleted" });
  const undone = s.added("a", ["undone.md"], { at: 7000 });
  s.write("undone.md");
  lib.settle();
  assert.deepEqual(names(lib), ["plan.md", "undone.md"]);
  s.store.putItem("a", { ...undone, reverted: true } as Item);
  lib.settle();
  assert.deepEqual(names(lib), ["plan.md"]);
  lib.close();
});

test("A file that isn't in the folder any more isn't listed", () => {
  const s = setup();
  s.thread("a");
  s.write("brief.pdf");
  const lib = s.open();
  s.added("a", ["brief.pdf"]);
  lib.settle();
  assert.deepEqual(names(lib), ["brief.pdf"]);
  rmSync(join(s.dir, "brief.pdf"));
  const again = s.open();
  assert.deepEqual(names(again), []);
  lib.close();
  again.close();
});

test("What the first count finds is not new; a change after it is, and opening it clears that", () => {
  let now = 10_000;
  const s = setup({ now: () => now });
  s.thread("a");
  s.write("old.md");
  s.added("a", ["old.md"], { at: 5000 });
  const lib = s.open();
  lib.count(true);
  assert.equal(lib.counting, false);
  const old = lib.list().items[0];
  assert.equal(old.name, "old.md");
  assert.equal(old.fresh, undefined);
  now = 20_000;
  s.added("a", ["old.md"], { at: 20_000, status: "modified" });
  lib.settle();
  assert.equal(lib.list().items[0].fresh, true);
  lib.seen(old.id);
  assert.equal(lib.list().items[0].fresh, undefined);
  lib.close();
});

test("The first count goes on after a restart where it left off, and the list answers meanwhile with counting", () => {
  const s = setup();
  for (const id of ["a", "b", "c", "d", "e"]) {
    s.thread(id);
    s.page(id, `Page ${id}`, "<p></p>");
  }
  const first = s.open();
  first.count();
  assert.equal(first.list().items.length, 3);
  assert.equal(first.list().counting, true);
  first.close();
  const again = s.open();
  assert.equal(again.list().items.length, 3);
  assert.equal(again.list().counting, true);
  again.count(true);
  assert.equal(again.list().items.length, 5);
  assert.equal(again.list().counting, undefined);
  again.close();
});

test("Side chats, Liner Security's sessions and another computer's files are left out, while a mirror's shown pages stay", () => {
  const s = setup();
  s.thread("main");
  s.thread("side", { sideOf: "main" });
  s.thread("scan", { security: { kind: "scan" } as Thread["security"] });
  s.thread("far", { remote: { computerId: "c1" } as Thread["remote"] });
  s.write("side.md");
  s.write("scan.md");
  s.write("far.md");
  const lib = s.open();
  s.added("side", ["side.md"]);
  s.page("side", "Side page", "<p></p>");
  s.added("scan", ["scan.md"]);
  s.added("far", ["far.md"]);
  s.page("far", "Far page", "<p></p>");
  lib.settle();
  assert.deepEqual(names(lib), ["Far page"]);
  lib.close();
});

test("Removing a session drops the pages it showed but keeps the files it made", () => {
  const s = setup();
  s.thread("a");
  s.write("kept.md");
  const lib = s.open();
  s.added("a", ["kept.md"]);
  s.page("a", "Shown", "<p></p>");
  lib.settle();
  assert.deepEqual(names(lib), ["Shown", "kept.md"]);
  s.store.removeThread("a");
  s.store.emit({ type: "thread.removed", id: "a" });
  lib.settle();
  assert.deepEqual(names(lib), ["kept.md"]);
  assert.equal(lib.list().items[0].from, undefined);
  lib.close();
});

test("Paths that leave the folder (.., absolute, a link out of it) are never listed, read or opened", () => {
  const s = setup();
  const out = temp("outside");
  writeFileSync(join(out, "secret.md"), "secret");
  writeFileSync(join(s.dir, "inside.md"), "inside");
  s.thread("a");
  symlinkSync(join(s.dir, "inside.md"), join(s.dir, "link.md"));
  const lib = s.open();
  s.added("a", ["../outside/secret.md", join(out, "secret.md"), "link.md"]);
  lib.settle();
  const link = lib.list().items.find((x) => x.name === "link.md");
  assert.ok(link, "a link to a file inside the folder is a file like any");
  assert.deepEqual(names(lib), ["link.md"]);
  unlinkSync(join(s.dir, "link.md"));
  symlinkSync(join(out, "secret.md"), join(s.dir, "link.md"));
  assert.throws(() => lib.read(link.id), /outside|isn't there/);
  return assert.rejects(lib.open(link.id), /outside|isn't there/).then(() => {
    assert.deepEqual(s.opened, []);
    const again = s.open();
    assert.deepEqual(names(again), []);
    again.close();
    lib.close();
  });
});

test("Open refuses a file whose real name is another kind, one marked as a program, a design and an app", async () => {
  const s = setup({ designs: () => [{ project: s.store.project("p"), files: [{ id: "tide", title: "Tide", frames: 1, updated: 1 }] }] });
  s.thread("a");
  s.write("run.command", "#!/bin/sh\n");
  symlinkSync(join(s.dir, "run.command"), join(s.dir, "notes.md"));
  s.write("report.pdf");
  chmodSync(join(s.dir, "report.pdf"), 0o755);
  s.write("ok.md", "# ok");
  const lib = s.open();
  s.added("a", ["notes.md", "report.pdf", "ok.md"]);
  lib.settle();
  const by = (name: string) => lib.list().items.find((x) => x.name === name)!;
  await assert.rejects(lib.open(by("notes.md").id), /only documents, pictures and pages/);
  if (process.platform !== "win32") await assert.rejects(lib.open(by("report.pdf").id), /program/);
  await assert.rejects(lib.open(by("Tide").id), /Liner Design/);
  await lib.open(by("ok.md").id);
  assert.deepEqual(s.opened, [join(s.dir, "ok.md")]);
  assert.deepEqual(lib.read(by("ok.md").id), { kind: "text", text: "# ok" });
  lib.close();
});

test("A long document reads as its start, cut, and a picture as data with its type", () => {
  const s = setup();
  s.thread("a");
  s.write("long.txt", "a".repeat(300 * 1024));
  s.write("logo.svg", "<svg/>");
  const lib = s.open();
  s.added("a", ["long.txt", "logo.svg"]);
  lib.settle();
  const by = (name: string) => lib.list().items.find((x) => x.name === name)!;
  const text = lib.read(by("long.txt").id);
  assert.equal(text.kind, "text");
  assert.equal(text.kind === "text" && text.cut, true);
  assert.equal(text.kind === "text" && text.text.length, 200 * 1024);
  assert.deepEqual(lib.read(by("logo.svg").id), { kind: "data", mime: "image/svg+xml", data: Buffer.from("<svg/>").toString("base64") });
  lib.close();
});

test("A change goes to the session that made it with only your words shown, and to a new session when that one is gone", async () => {
  const s = setup();
  s.thread("a");
  s.write("docs/report.md");
  const lib = s.open();
  s.added("a", ["docs/report.md"]);
  s.page("a", "Tides", "<p>tides</p>");
  lib.settle();
  const by = (name: string) => lib.list().items.find((x) => x.name === name)!;
  await assert.rejects(lib.change(by("report.md").id, "   "), /Say what to change/);
  await assert.rejects(lib.change(by("report.md").id, "x".repeat(5000)), /over/);
  assert.deepEqual(await lib.change(by("report.md").id, "  Make it shorter  "), { threadId: "a" });
  assert.equal(s.sent[0].threadId, "a");
  assert.deepEqual(s.sent[0].shown, { text: "Make it shorter" });
  assert.match(s.sent[0].text, /^This is about the document “report\.md” at docs\/report\.md\. Change that one/);
  assert.match(s.sent[0].text, /Make it shorter/);
  await lib.change(by("Tides").id, "Bigger numbers");
  assert.match(s.sent[1].text, /the page you showed in this chat titled “Tides”/);
  assert.match(s.sent[1].text, /show it again under the same title/);
  s.store.patchThread("a", { archived: true });
  const r = await lib.change(by("Tides").id, "Bigger numbers");
  assert.deepEqual(s.created, [{ projectId: "p", title: "Tides" }]);
  assert.equal(r.threadId, "new1");
  assert.equal(s.sent[2].threadId, "new1");
  assert.equal(Buffer.from(s.sent[2].files![0].data, "base64").toString(), "<p>tides</p>");
  lib.close();
});

test("A design file and a design a Code session showed are each one thing, and one removed leaves", () => {
  const s = setup();
  s.thread("a");
  let files = [{ id: "tide", title: "Tide", frames: 1, updated: 50 }];
  s.host.designs = () => [{ project: s.store.project("p"), files, code: [{ threadId: "a", design: "d1", title: "Chart", size: "desktop", updated: 60 }] }];
  const lib = s.open();
  lib.settle();
  assert.deepEqual(names(lib), ["Chart", "Tide"]);
  assert.deepEqual(lib.list().items.find((x) => x.name === "Tide")?.design, { file: "tide" });
  files = [];
  s.store.emit({ type: "canvas.changed", cwd: s.dir, file: "tide", by: "you", at: 1 });
  lib.settle();
  assert.deepEqual(names(lib), ["Chart"]);
  lib.close();
});

test("An index on disk that is cut short is counted again rather than stopping the Library", () => {
  const s = setup();
  s.thread("a");
  s.page("a", "Kept", "<p></p>");
  writeFileSync(join(s.home, "library.json"), '{"v":1,"since":1,"items":[{"id"');
  const lib = s.open();
  lib.count(true);
  assert.deepEqual(names(lib), ["Kept"]);
  lib.close();
});

const freePort = () =>
  new Promise<number>((done) => {
    const srv = createServer();
    srv.listen(0, "127.0.0.1", () => {
      const a = srv.address();
      srv.close(() => done(typeof a === "object" && a ? a.port : 0));
    });
  });

test("An app is listed once it has run, and starting it again keeps the ask for an entry nobody said yes to", async () => {
  const s = setup();
  s.thread("a");
  const port = await freePort();
  const entry = (args: string[]) => writeFileSync(join(s.dir, ".claude", "launch.json"), JSON.stringify({ version: "0.0.1", configurations: [{ name: "web", runtimeExecutable: process.execPath, runtimeArgs: args, port }] }));
  mkdirSync(join(s.dir, ".claude"));
  entry(["-e", "require('http').createServer((q,r)=>r.end('ok')).listen(process.env.PORT)"]);
  const launcher = new Launcher({ env: process.env, emit: (e) => s.store.emit(e), cwdOf: s.host.cwdOf, sessionsIn: () => [{ id: "a", busy: false }] });
  s.host.launcher = launcher;
  const lib = s.open();
  try {
    lib.settle();
    assert.deepEqual(names(lib), [], "an entry that never ran isn't an app yet");
    const ask = await launcher.press("a", "web");
    assert.ok(ask.ask);
    await launcher.press("a", "web", { allow: ask.ask.key });
    lib.settle();
    const app = lib.list().items.find((x) => x.kind === "app")!;
    assert.equal(app.name, "web");
    assert.ok(app.app?.state === "running" || app.app?.state === "starting");
    await lib.stop(app.id);
    lib.settle();
    assert.equal(lib.list().items[0].app?.state, "stopped");
    assert.equal(lib.list().items[0].app?.ended, undefined, "a stop is no bad end");
    entry(["-e", "require('http').createServer((q,r)=>r.end('changed')).listen(process.env.PORT)"]);
    const again = await lib.start(app.id);
    assert.ok(again.ask, "a changed entry comes back with ask, not running");
    assert.equal(again.status, "stopped");
    assert.throws(() => lib.shot(app.id, Buffer.from("not a png").toString("base64")), /PNG/);
    lib.shot(app.id, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(8)]).toString("base64"));
    assert.equal(lib.read(app.id).kind, "data");
  } finally {
    await launcher.stop("a");
    await launcher.quit(500);
    lib.close();
  }
});

test("The Library says it changed only when its list really did", () => {
  const s = setup();
  s.thread("a");
  let said = 0;
  s.store.on((e) => void (e.type === "library" && said++));
  const lib = s.open();
  s.page("a", "Once", "<p>1</p>");
  lib.settle();
  assert.equal(said, 1);
  s.store.patchThread("a", { unread: true });
  lib.settle();
  assert.equal(said, 1, "a session changing what the Library doesn't show says nothing");
  s.page("a", "Twice", "<p>2</p>");
  lib.settle();
  assert.equal(said, 2);
  lib.close();
});

test("A change that hadn't settled when the engine stopped is read on the next start, is new, and doesn't say counting", () => {
  const s = setup();
  s.thread("a");
  const first = s.open();
  first.count(true);
  s.write("late.md");
  s.added("a", ["late.md"], { at: Date.now() + 1000 });
  s.store.patchThread("a", { status: "idle" });
  // The engine stops here without the wait settling (a crash): the first Library is never closed.
  const again = s.open();
  assert.equal(again.list().counting, undefined);
  again.settle();
  const late = again.list().items.find((x) => x.name === "late.md");
  assert.ok(late, "the change before the stop is listed");
  assert.equal(late.fresh, true);
  assert.equal(again.list().counting, undefined);
  again.close();
});

test("Closing the Library keeps a change still settling", () => {
  const s = setup();
  s.thread("a");
  const lib = s.open();
  lib.count(true);
  s.page("a", "Kept on quit", "<p></p>");
  lib.close();
  assert.match(readFileSync(join(s.home, "library.json"), "utf8"), /Kept on quit/);
});

test("Another session's change keeps a thing newer when its own session is read again, and an undo of that change takes it back", () => {
  const s = setup();
  s.thread("a");
  s.thread("b");
  s.write("plan.md");
  const lib = s.open();
  s.added("a", ["plan.md"], { at: 1000 });
  const theirs = s.added("b", ["plan.md"], { at: 5000, status: "modified" });
  lib.settle();
  assert.equal(lib.list().items[0].at, 5000);
  s.page("a", "Something else", "<p></p>", 2000);
  lib.settle();
  assert.equal(lib.list().items.find((x) => x.name === "plan.md")?.at, 5000, "session a read again doesn't put its older time back");
  s.store.putItem("b", { ...theirs, reverted: true } as Item);
  lib.settle();
  assert.equal(lib.list().items.find((x) => x.name === "plan.md")?.at, 1000);
  lib.close();
});

test("A change whose session is gone starts a plain new session through the real handlers, which gets the message", async () => {
  const { createApi } = await import("../src/api.ts");
  const { Runtime } = await import("../src/runtime.ts");
  const home = temp("api-home");
  const dir = temp("api-project");
  const store = new Store(home);
  store.putProject({ id: "p", name: "Harbour", path: dir, git: false, createdAt: 1 });
  const env = { PATH: "/usr/bin:/bin", HOME: home };
  const runtime = new Runtime(store, env);
  const api = createApi(store, runtime, env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {} } as never);
  const call = <T>(m: string, p: unknown) => api.call(m, p) as Promise<T>;
  const maker = await call<Thread>("thread.create", { projectId: "p", agent: "demo", title: "Maker" });
  store.putItem(maker.id, { kind: "page", id: "pg", turn: 0, at: Date.now(), title: "Tides", html: "<p>tides</p>" });
  api.library!.settle();
  const item = (await call<{ items: { id: string; name: string }[] }>("library.list", {})).items.find((x) => x.name === "Tides")!;
  await call("thread.remove", { id: maker.id });
  api.library!.settle();
  const pages = (await call<{ items: { id: string }[] }>("library.list", {})).items;
  assert.equal(pages.length, 0, "a removed session's shown page leaves");
  // Kept: the maker archived rather than removed, so the page stays listed and the change goes to a new session.
  const second = await call<Thread>("thread.create", { projectId: "p", agent: "demo", title: "Second" });
  store.putItem(second.id, { kind: "page", id: "pg2", turn: 0, at: Date.now(), title: "Tides", html: "<p>tides</p>" });
  store.patchThread(second.id, { archived: true });
  api.library!.settle();
  const shown = (await call<{ items: { id: string; name: string }[] }>("library.list", {})).items.find((x) => x.name === "Tides")!;
  assert.notEqual(shown.id, item.id);
  const plain = await call<Thread>("thread.create", { projectId: "p", title: "Plain" });
  const { threadId } = await call<{ threadId: string }>("library.change", { id: shown.id, text: "Bigger numbers" });
  const made = store.thread(threadId);
  assert.notEqual(threadId, second.id);
  assert.equal(made.title, "Tides");
  assert.equal(made.agent, plain.agent, "the same tool a plain New chat there starts with");
  assert.equal(made.sidekick, plain.sidekick);
  assert.equal(made.access, plain.access);
  assert.equal(made.access, store.settings.defaultAccess);
  const until = Date.now() + 8000;
  let said: Item | undefined;
  while (!(said = store.timeline(threadId).find((x) => x.kind === "user")) && Date.now() < until) await new Promise((r) => setTimeout(r, 20));
  assert.ok(said && said.kind === "user", "the message reached the new session");
  assert.deepEqual(said.shown, { text: "Bigger numbers" });
  assert.match(said.text, /titled “Tides”/);
  await call("thread.stop", { id: threadId }).catch(() => {});
  api.library!.close();
});

test("While this computer's turns run the first count reads, writes and says nothing, yet reads a few after a while so it ends", () => {
  let now = 1_000_000;
  const s = setup({ now: () => now, quiet: () => false });
  for (const id of ["a", "b", "c", "d"]) s.thread(id), s.page(id, `Page ${id}`, "<p></p>");
  const lib = s.open();
  const file = join(s.home, "library.json");
  const before = statSync(file).mtimeMs + ":" + readFileSync(file, "utf8");
  let said = 0;
  s.store.on((e) => void (e.type === "library" && said++));
  lib.count();
  assert.equal(statSync(file).mtimeMs + ":" + readFileSync(file, "utf8"), before, "a busy tick writes nothing");
  assert.equal(said, 0);
  assert.equal(lib.list().items.length, 0);
  now += 31_000;
  lib.count();
  assert.equal(lib.list().items.length, 3, "busy for long, it reads a few anyway");
  lib.close();
});

test("Another computer's session working doesn't hold this computer's first count", async () => {
  const { createApi } = await import("../src/api.ts");
  const { Runtime } = await import("../src/runtime.ts");
  const home = temp("busy-home");
  const store = new Store(home);
  store.putProject({ id: "p", name: "P", path: temp("busy-project"), git: false, createdAt: 1 });
  store.putThread({ id: "far", projectId: "p", title: "Far", agent: "demo", status: "running", access: "auto", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, remote: { computerId: "c1" } as Thread["remote"] });
  store.putThread({ id: "here", projectId: "p", title: "Here", agent: "demo", status: "idle", access: "auto", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1 });
  store.putItem("here", { kind: "page", id: "pg", turn: 0, at: 5, title: "Mine", html: "<p></p>" });
  const env = { PATH: "/usr/bin:/bin", HOME: home };
  const api = createApi(store, new Runtime(store, env), env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {} } as never);
  api.library!.count();
  assert.ok(api.library!.list().items.some((x) => x.name === "Mine"));
  api.library!.close();
  api.updates.stop();
});

test("Headless builds no Library, and its calls say so", async () => {
  const { createApi } = await import("../src/api.ts");
  const { Runtime } = await import("../src/runtime.ts");
  const home = temp("headless-home");
  const store = new Store(home);
  const env = { PATH: "/usr/bin:/bin", HOME: home };
  const api = createApi(store, new Runtime(store, env), env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {}, library: false } as never);
  assert.equal(api.library, undefined);
  await assert.rejects(Promise.resolve().then(() => api.call("library.list", {})), /isn't available here/);
  assert.match(readFileSync(new URL("../src/headless/daemon.ts", import.meta.url), "utf8"), /library: false/);
  api.updates.stop();
});

test("A settle looks on disk only at the changed session's files; the slow look finds what went from the rest", () => {
  let now = 1_000_000;
  const s = setup({ now: () => now });
  s.thread("a");
  s.thread("b");
  s.write("a.md");
  s.write("b.md");
  const lib = s.open();
  s.added("a", ["a.md"]);
  s.added("b", ["b.md"]);
  lib.settle();
  assert.deepEqual(names(lib), ["a.md", "b.md"]);
  rmSync(join(s.dir, "b.md"));
  now += 60_000;
  s.page("a", "New page", "<p></p>");
  lib.settle();
  assert.deepEqual(names(lib), ["New page", "a.md", "b.md"], "b's file isn't looked for when only a changed");
  lib.look(10);
  assert.deepEqual(names(lib), ["New page", "a.md"]);
  lib.close();
});

test("A drawing agent's canvas changes look again only at that folder's designs", () => {
  const scopes: unknown[] = [];
  const s = setup();
  const other = temp("other");
  s.store.putProject({ id: "q", name: "Other", path: other, git: false, createdAt: 1 });
  s.host.designs = (only) => (scopes.push(only), [{ project: s.store.project("p"), files: [{ id: "tide", title: "Tide", frames: 1, updated: 50 }] }, ...(only ? [] : [{ project: s.store.project("q"), files: [{ id: "sea", title: "Sea", frames: 1, updated: 40 }] }])]);
  const lib = s.open();
  lib.settle();
  assert.deepEqual(names(lib), ["Sea", "Tide"]);
  scopes.length = 0;
  s.store.emit({ type: "canvas.changed", cwd: s.dir, file: "tide", by: "agent", at: 1 });
  lib.settle();
  assert.equal(scopes.length, 1);
  assert.deepEqual([...((scopes[0] as { projects: Set<string> }).projects ?? [])], ["p"]);
  assert.deepEqual(names(lib), ["Sea", "Tide"], "the other project's design stays without being read");
  lib.close();
});

test("Two worktree sessions' copies of one file are one entry, the newest, once both are found in the project's folder", () => {
  const s = setup();
  const w1 = temp("wt1");
  const w2 = temp("wt2");
  s.thread("a", { worktree: { path: w1, branch: "a" } });
  s.thread("b", { worktree: { path: w2, branch: "b" } });
  for (const d of [w1, w2, s.dir]) writeFileSync(join(d, "notes.md"), "x");
  const lib = s.open();
  s.added("a", ["notes.md"], { at: 1000 });
  s.added("b", ["notes.md"], { at: 2000 });
  lib.settle();
  assert.equal(lib.list().items.length, 2, "two worktrees, two files");
  rmSync(w1, { recursive: true });
  rmSync(w2, { recursive: true });
  const again = s.open();
  const items = again.list().items;
  assert.equal(items.length, 1);
  assert.equal(items[0].from?.threadId, "b");
  lib.close();
  again.close();
});

test("An old path is shortened only by the folder's own way down, never to a same-named file nearer the top", () => {
  const s = setup();
  s.thread("a");
  s.write("report.md");
  const lib = s.open();
  const own = s.dir.split("/").pop()!;
  s.store.putItem("a", { kind: "checkpoint", id: "old", turn: 1, at: 10, files: [{ path: "elsewhere/report.md", status: "added", added: 1, removed: 0 }] });
  lib.settle();
  assert.deepEqual(lib.list().items, [], "a path that starts elsewhere isn't taken for the file at the top");
  s.store.putItem("a", { kind: "checkpoint", id: "older", turn: 2, at: 20, files: [{ path: `${own}/report.md`, status: "added", added: 1, removed: 0 }] });
  lib.settle();
  const items = lib.list().items;
  assert.equal(items.length, 1, "the path that starts with the folder's own name is found");
  assert.equal(items[0].path, "report.md");
  lib.close();
});

test("A launch.json that is a pipe is refused rather than read", { skip: process.platform === "win32" }, () => {
  const dir = temp("fifo");
  mkdirSync(join(dir, ".claude"));
  execFileSync("mkfifo", [join(dir, ".claude", "launch.json")]);
  const r = readLaunch(dir);
  assert.equal(r.entries.length, 0);
  assert.match(r.error ?? "", /isn't a file/);
});

test("A .key file that isn't a Keynote file is no document, and one that is lists and opens", async () => {
  const s = setup();
  s.thread("a");
  s.write("server.key", "-----BEGIN PRIVATE KEY-----\n");
  s.write("deck.key", "PK\u0003\u0004rest");
  const lib = s.open();
  s.added("a", ["server.key", "deck.key"]);
  lib.settle();
  assert.deepEqual(names(lib), ["deck.key"]);
  await lib.open(lib.list().items[0].id);
  assert.deepEqual(s.opened, [join(s.dir, "deck.key")]);
  lib.close();
});

test("An app's port is its own only when it is the one its entry names and not the engine's; one it only printed isn't", async () => {
  const s = setup();
  s.thread("a");
  const port = await freePort();
  const other = await freePort();
  mkdirSync(join(s.dir, ".claude"));
  const entry = (code: string) => writeFileSync(join(s.dir, ".claude", "launch.json"), JSON.stringify({ version: "0.0.1", configurations: [{ name: "web", runtimeExecutable: process.execPath, runtimeArgs: ["-e", code], port }] }));
  const launcher = new Launcher({ env: process.env, emit: (e) => s.store.emit(e), cwdOf: s.host.cwdOf, sessionsIn: () => [{ id: "a", busy: false }] });
  s.host.launcher = launcher;
  const lib = s.open();
  const running = async () => {
    for (let i = 0; i < 100 && lib.list().items[0]?.app?.state !== "running"; i++) await new Promise((r) => setTimeout(r, 50));
    return lib.list().items[0].app!;
  };
  try {
    entry("require('http').createServer((q,r)=>r.end('ok')).listen(process.env.PORT)");
    const ask = await launcher.press("a", "web");
    await launcher.press("a", "web", { allow: ask.ask!.key });
    lib.settle();
    assert.equal((await running()).own, true);
    lib.enginePorts = () => [port];
    assert.equal(lib.list().items[0].app?.own, undefined, "never the engine's port");
    lib.enginePorts = () => [];
    await launcher.stop("a");
    entry(`require('http').createServer((q,r)=>r.end('ok')).listen(${other},()=>console.log('http://localhost:${other}'))`);
    const ask2 = await launcher.press("a", "web");
    await launcher.press("a", "web", { allow: ask2.ask!.key });
    const app = await running();
    assert.equal(app.port, other);
    assert.equal(app.own, undefined, "a port it only printed isn't its own");
  } finally {
    await launcher.stop("a");
    await launcher.quit(500);
    lib.close();
  }
});

test("On Windows a file with a comma in its name isn't handed to explorer, which would split it", async () => {
  const { openOnComputer } = await import("../src/library.ts");
  const was = Object.getOwnPropertyDescriptor(process, "platform")!;
  Object.defineProperty(process, "platform", { value: "win32" });
  try {
    await assert.rejects(openOnComputer("C:\\Users\\me\\a,b.pdf"), /comma/);
  } finally {
    Object.defineProperty(process, "platform", was);
  }
});

test("A thing a bot's work made says which bot, also once its session is gone and for an index from before bots were kept, and a helper's doesn't", () => {
  const s = setup();
  s.thread("w", { work: { botId: "bot_pilot", taskId: "t1" } });
  s.thread("h", { work: { botId: "bot_pilot", taskId: "t2", helper: true } });
  s.thread("mine");
  for (const f of ["week.md", "help.md", "own.md"]) s.write(f);
  let lib = s.open();
  s.added("w", ["week.md"]);
  s.added("h", ["help.md"]);
  s.added("mine", ["own.md"]);
  lib.settle();
  const bots = () => Object.fromEntries(lib.list().items.map((x) => [x.name, x.botId]));
  assert.deepEqual(bots(), { "week.md": "bot_pilot", "help.md": undefined, "own.md": undefined });
  lib.close();
  // An index an earlier build wrote has no bot in it.
  const file = join(s.home, "library.json");
  const saved = JSON.parse(readFileSync(file, "utf8"));
  for (const k of saved.items) delete k.bot;
  writeFileSync(file, JSON.stringify(saved));
  lib = s.open();
  assert.equal(bots()["week.md"], "bot_pilot", "an older index never learns who made its things");
  s.store.removeThread("w");
  lib.settle();
  assert.equal(bots()["week.md"], "bot_pilot", "who made it goes with its session");
  lib.close();
});

const JPG = (n = 8) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(n)]).toString("base64");

test("A page's still picture is kept with where its file is served, and is stale again once the page or the session that made it changes", async () => {
  const served: string[] = [];
  // Ahead of the clock the store dates its sessions by, so only what this test changes is newer than a picture.
  let now = Date.now() + 60_000;
  const s = setup({ serve: async (root) => (served.push(root), "http://127.0.0.1:5000"), now: () => now });
  s.thread("a");
  s.write("my games/index one.html", '<script src="game.js"></script>');
  utimesSync(join(s.dir, "my games/index one.html"), (now - 9000) / 1000, (now - 9000) / 1000);
  s.added("a", ["my games/index one.html"], { at: now - 9000 });
  const lib = s.open();
  lib.count(true);
  const [it] = lib.list().items;
  const none = await lib.picture(it.id);
  assert.deepEqual(none, { at: now, stale: true, url: "http://127.0.0.1:5000/my%20games/index%20one.html" });
  assert.deepEqual(served, [s.dir], "served from another folder than the session's");
  let said = 0;
  s.store.on((e) => void (e.type === "library" && said++));
  now += 4000;
  lib.pictured(it.id, JPG(), none.at);
  const kept = await lib.picture(it.id);
  assert.equal(kept.data, JPG());
  assert.equal(kept.stale, undefined, "taken again though nothing changed");
  assert.equal(said, 0, "a picture is no news of the list");
  // The session worked since: it may have changed a script beside the page, which is no change of the page's own.
  s.store.thread("a").updatedAt = now;
  assert.equal((await lib.picture(it.id)).stale, true, "a picture from before the session's last work passes for new");
  assert.equal((await lib.picture(it.id)).data, JPG(), "the last picture goes while a new one is due");
  // Dated when it was asked for, not when it came: a change made while it was taken makes it stale.
  lib.pictured(it.id, JPG(9), now);
  assert.equal((await lib.picture(it.id)).stale, undefined);
  utimesSync(join(s.dir, "my games/index one.html"), (now + 1000) / 1000, (now + 1000) / 1000);
  assert.equal((await lib.picture(it.id)).stale, true, "a page changed on disk keeps its old picture");
  lib.close();
});

test("Only a JPEG of a page in a file or of a design is kept as a still picture, under a name no id can lead out of, and it goes with its thing", async () => {
  const s = setup({ serve: async () => "http://127.0.0.1:5000", designs: () => [{ project: s.store.project("p"), files: [{ id: "home", title: "Home", frames: 1, updated: 5 }] }] });
  s.thread("a");
  s.write("site.html");
  s.write("notes.md");
  s.added("a", ["site.html", "notes.md"]);
  s.page("a", "Shown", "<p>1</p>");
  const lib = s.open();
  lib.count(true);
  const of = (name: string) => lib.list().items.find((x) => x.name === name)!.id;
  assert.throws(() => lib.pictured(of("site.html"), Buffer.from("not a jpeg").toString("base64"), 1), /JPEG/);
  assert.throws(() => lib.pictured(of("notes.md"), JPG(), 1), /Only a page/);
  await assert.rejects(lib.picture(of("Shown")), /Only a page/, "a page shown in a chat has no file to picture");
  const id = of("Home");
  lib.pictured(id, JPG(), Date.now(), "../../../out");
  lib.pictured(id, JPG(2), Date.now(), "f2");
  assert.deepEqual([(await lib.picture(id, "../../../out")).data, (await lib.picture(id, "f2")).data, (await lib.picture(id, "f3")).data], [JPG(), JPG(2), undefined]);
  const shots = join(s.home, "library-shots");
  assert.ok(readdirSync(shots).length === 2 && readdirSync(shots).every((f) => /^[a-f0-9]{20}-[a-f0-9]{8}\.jpg$/.test(f)), readdirSync(shots).join(" "));
  s.store.removeProject("p");
  assert.deepEqual(readdirSync(shots), [], "a project's pictures stay behind it");
  lib.close();
});

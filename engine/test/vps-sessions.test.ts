/*
  What the app does with a session on another computer beyond its chat (contracts/src/computers.ts ASKS): its changes, commit and push, a file,
  the / menu, its access and title, and what is attached to a message. This Mac's real half (computers.ts, api.ts) and a real headless daemon
  there, over the real door; the agent is a stand-in that writes files. Run with `node --test engine/test/vps-sessions.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Item, Thread } from "../../contracts/src/index.ts";
import { ASKS, askParams } from "../../contracts/src/computers.ts";
import { createApi } from "../src/api.ts";
import { answerOf } from "../src/computer-asks.ts";
import { itemOf } from "../src/computers.ts";
import { answerAsk } from "../src/headless/asks.ts";
import { claude } from "../src/providers/claude.ts";
import { Runtime } from "../src/runtime.ts";
import { macAndBox, signIn, signInStandIns, temp } from "./cloud-models-rig.ts";
import { until } from "./headless-fake-door.ts";

type Checkpoint = Extract<Item, { kind: "checkpoint" }>;
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...args], { cwd, encoding: "utf8" }).trim();

/** Asks again until it says yes. */
async function eventually(ask: () => Promise<boolean>, what: string) {
  for (const from = Date.now(); !(await ask()); await new Promise((r) => setTimeout(r, 50))) if (Date.now() - from > 10_000) throw new Error(`Timed out waiting for ${what}`);
}

/** A repository with one commit on main, bare as a service keeps it. */
function repo() {
  const dir = temp("repo");
  const work = join(dir, "work");
  git(dir, "init", "-q", "-b", "main", "work");
  writeFileSync(join(work, "tides.txt"), "high 06:10\nlow 12:20\n");
  git(work, "add", ".");
  git(work, "commit", "-q", "-m", "Tide times");
  git(dir, "clone", "-q", "--bare", "work", "shore.git");
  return join(dir, "shore.git");
}

/** Both halves, with Claude Code there as a stand-in that does what `does` says with each message, in its session's folder. */
async function both(t: { after: (f: () => unknown) => void }, name: string, does: (cwd: string, text: string) => void = () => {}) {
  const { opened, turns } = signInStandIns(t);
  const plain = claude.open;
  claude.open = ((o) => {
    const s = plain(o);
    return { ...s, turn: (async (text: string, ...rest: unknown[]) => (does(o.cwd, String(text)), (s.turn as (...a: unknown[]) => unknown)(text, ...rest))) as never };
  }) as typeof claude.open;
  const w = await macAndBox(t, name, {}, ["claude"]);
  signIn(w.root, "claude");
  await w.boot();
  await until(() => Boolean(w.computers.list()[0].facts?.tools?.some((x) => x.id === "claude")), 10_000, "Claude Code there");
  const env = { HOME: w.store.home, PATH: process.env.PATH };
  const terms: unknown[][] = [];
  const api = createApi(w.store, new Runtime(w.store, env), env, { routines: { routines: [], recent: [] }, terms: { open: (...a: unknown[]) => (terms.push(a), { id: "tm_1", cwd: a[0] }), list: () => [], closeThread: () => {} }, logs: {}, proxies: {}, computers: w.computers } as never);
  const call = (m: string, p: unknown) => api.call(m as never, p as never) as Promise<any>;
  const start = async (message: string, o: { repo?: string; own?: boolean; files?: unknown } = {}) => {
    const m = (await w.computers.startFor({ computerId: w.computerId, message, title: message, folder: "x", agent: "claude:claude-opus-5-6", ...o }))!;
    await rest(m.id);
    return m.id;
  };
  const now = (id: string) => w.store.thread(id);
  const rest = (id: string, turns = 1) => until(() => ["done", "idle", "error"].includes(now(id).status) && now(id).turns >= turns, 20_000, "the turn to end");
  const items = <K extends Item["kind"]>(id: string, kind: K) => w.store.timeline(id).filter((x) => x.kind === kind) as Extract<Item, { kind: K }>[];
  return { ...w, get d() { return w.d; }, api, call, start, now, rest, items, opened, turns, terms };
}

test("A session on another computer shows its changed files with their diffs, commits them and pushes its own branch", async (t) => {
  const url = repo();
  const w = await both(t, "changes", (cwd, text) => /later/.test(text) && writeFileSync(join(cwd, "tides.txt"), "high 07:00\nlow 12:20\n"));
  const id = await w.start("Put high tide later", { repo: `file://${url}`, own: true });
  assert.equal(w.items(id, "error").length, 0, JSON.stringify(w.items(id, "error")));
  await until(() => w.items(id, "checkpoint").length === 1, 10_000, "the change");
  const [cp] = w.items(id, "checkpoint") as Checkpoint[];
  assert.deepEqual(cp.files.map((f) => [f.path, f.status, f.added, f.removed]), [["tides.txt", "modified", 1, 1]]);
  // It works on a branch of its own there, which is what a pull request is opened from.
  const there = w.now(id).there!;
  assert.equal(there.git, true);
  assert.ok(there.branch && there.branch !== "main", there.branch);
  assert.ok(there.folder!.startsWith(w.root), there.folder);

  const { files } = await w.call("checkpoint.diff", { threadId: id, itemId: cp.id });
  assert.deepEqual(files.map((f: { path: string; before: string; after: string }) => [f.path, f.before, f.after]), [["tides.txt", "high 06:10\nlow 12:20\n", "high 07:00\nlow 12:20\n"]]);
  assert.deepEqual((await w.call("git.status", { projectId: w.now(id).projectId, threadId: id })).changes.map((c: { path: string }) => c.path), ["tides.txt"]);
  assert.match((await w.call("fs.read", { threadId: id, path: "tides.txt" })).text, /high 07:00/);
  await assert.rejects(w.call("fs.read", { threadId: id, path: "../../../pairing.json" }), "nothing outside the session's folder is read");

  const done = await w.call("git.commit", { threadId: id, message: "High tide at seven" });
  assert.equal(done.files, 1);
  await until(() => Boolean((w.items(id, "checkpoint")[0] as Checkpoint).committed), 10_000, "the commit on its row");
  assert.equal((await w.call("git.outgoing", { threadId: id })).commits[0].subject, "High tide at seven");
  assert.equal((await w.call("git.push", { threadId: id })).branch, there.branch);
  assert.match(git(url, "log", "--format=%s", there.branch!), /^High tide at seven/);
  assert.equal(git(url, "log", "--format=%s", "main"), "Tide times", "main itself is left alone");
});

test("Undoing a turn of a session on another computer puts its files there back", async (t) => {
  const w = await both(t, "undo", (cwd, text) => /later/.test(text) && writeFileSync(join(cwd, "tides.txt"), "high 07:00\n"));
  const id = await w.start("Put high tide later", { repo: `file://${repo()}`, own: true });
  await until(() => w.items(id, "checkpoint").length === 1, 10_000, "the change");
  await w.call("checkpoint.revert", { threadId: id, itemId: w.items(id, "checkpoint")[0].id });
  await until(() => (w.items(id, "checkpoint")[0] as Checkpoint).reverted === true, 10_000, "the undo on its row");
  assert.equal(readFileSync(join(w.now(id).there!.folder!, "tides.txt"), "utf8"), "high 06:10\nlow 12:20\n");
});

test("The access and the title of a session on another computer change from here, and nothing else of how it runs does", async (t) => {
  const w = await both(t, "access");
  const id = await w.start("Look at the tides");
  assert.equal(w.now(id).access, "edits");
  await w.call("thread.update", { id, access: "ask" });
  assert.equal(w.now(id).access, "ask", "shown at once");
  await w.call("thread.update", { id, title: "Tides" });
  const there = w.d.store.thread(w.now(id).remote!.threadId);
  assert.deepEqual([there.access, there.title], ["ask", "Tides"]);
  await assert.rejects(w.call("thread.update", { id, access: "boss" }), /no access level/);
  await assert.rejects(w.call("thread.update", { id, access: "full", review: true }), /decides that/);
  assert.equal(w.d.store.thread(there.id).access, "ask");
});

test("A file attached to a message reaches the agent on another computer whole, and its message here keeps this Mac's own copy", async (t) => {
  const w = await both(t, "files");
  const picture = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7) % 256));
  const id = await w.start("Look at the tides", { files: [{ name: "../../chart.png", data: picture.toString("base64") }] });
  await w.call("thread.send", { id, text: "And this one", files: [{ name: "chart.png", data: Buffer.from("other").toString("base64") }] });
  await w.rest(id, 2);
  const there = w.d.store.timeline(w.now(id).remote!.threadId).flatMap((x) => (x.kind === "user" ? [x.files ?? []] : []));
  assert.deepEqual(there.map((f) => f.length), [1, 1]);
  assert.ok(readFileSync(there[0][0]).equals(picture));
  assert.equal(readFileSync(there[1][0], "utf8"), "other");
  // Two files of one name are told apart, so each message shows its own.
  await until(() => w.items(id, "user").filter((x) => x.files?.length).length === 2, 5000, "both messages with their files");
  const here = w.items(id, "user").map((x) => x.files![0]);
  assert.ok(here.every((f) => f.startsWith(join(w.store.home, "attachments", id))), here.join());
  assert.ok(readFileSync(here[0]).equals(picture));
  assert.equal(readFileSync(here[1], "utf8"), "other");
  assert.equal((await w.call("attachment.read", { path: here[0] })).mime, "image/png");
  // They go with the copy of the session here.
  await w.call("thread.remove", { id });
  assert.equal(existsSync(join(w.store.home, "attachments", id)), false);
});

test("The / menu of a session on another computer lists that computer's own commands and skills, never a path there", async (t) => {
  const w = await both(t, "commands");
  const id = await w.start("Look at the tides");
  claude.commands = (async () => ({ commands: [{ name: "tide-check", description: "Checks the tables", source: "tool" }], skills: [{ name: "charts", description: "Draws charts", path: "/home/me/.claude/skills/charts" }] })) as never;
  t.after(() => void delete claude.commands);
  let out: { commands: { name: string }[]; skills: unknown[] } = { commands: [], skills: [] };
  await eventually(async () => ((out = await w.call("agent.commands", { projectId: w.now(id).projectId, agent: "x", threadId: id })), out.commands.some((c) => c.name === "tide-check")), "its commands");
  assert.ok(out.commands.length, JSON.stringify(out));
  assert.ok(!JSON.stringify(out).includes("/home/me"));
});

test("A computer that sleeps or runs an older Liner Code says so at once, and what the app asks by itself stays quiet", async (t) => {
  const w = await both(t, "asleep");
  const id = await w.start("Look at the tides");
  await w.quit();
  // Its last poll here ends a moment after it.
  await new Promise((r) => setTimeout(r, 500));
  w.later(5 * 60_000);
  await assert.rejects(w.call("git.status", { projectId: "x", threadId: id }), /main is asleep/);
  assert.deepEqual(await w.call("agent.commands", { projectId: "x", agent: "x", threadId: id }), { commands: [], skills: [] });
  assert.deepEqual(await w.call("ports.list", { threadId: id }), []);
  const c = (w.computers as unknown as { data: { computers: { facts: { asks?: true } }[] } }).data.computers[0];
  delete c.facts.asks;
  await assert.rejects(w.computers.ask(w.now(id), "git.push", {}), /too old/);
  await assert.rejects(w.call("thread.send", { id, text: "x", files: [{ name: "a.txt", data: "YQ==" }] }), /too old to take files/);
});

test("Only what is on the list is asked of a computer, and that computer answers only for a session the Mac was told of", async () => {
  // Nothing here runs a command, writes a file by name, reads this computer's settings or signs in.
  for (const m of ["term.open", "thread.create", "project.add", "files.write", "agent.login", "settings.set", "keys.set", "launch.start", "attachment.read", "pr.merge"]) assert.equal((ASKS as readonly string[]).includes(m), false, m);
  const asked: [string, unknown][] = [];
  const thread = { id: "th_1", projectId: "p1", agent: "@claude:x" } as Thread;
  const o = { threads: () => [thread], call: async (m: string, p: unknown) => (asked.push([m, p]), null) };
  const ask = (method: string, params: unknown, threadId = "th_1") => answerAsk(o, { id: "a", kind: "ask", threadId, method, params } as never);
  await assert.rejects(ask("term.open", {}), /doesn't answer that/);
  await assert.rejects(ask("fs.read", { path: "a" }, "th_2"), /isn't on this computer/);
  await assert.rejects(ask("fs.read", { path: 5 }), /can't be sent/);
  assert.deepEqual(asked, []);
  await ask("fs.read", { path: "a.txt", threadId: "th_2", projectId: "p2", cwd: "/" });
  assert.deepEqual(asked.pop(), ["fs.read", { path: "a.txt", threadId: "th_1", projectId: "p1" }], "the session and its folder are never the caller's word");
  await ask("thread.update", { access: "ask", worktree: { path: "/" }, agent: "@x" });
  assert.deepEqual(asked.pop(), ["thread.update", { id: "th_1", access: "ask" }]);
  assert.throws(() => askParams("git.commit", { paths: ["a\u0000b"] }), /can't be sent/);
});

test("What another computer answers is made again field by field: no address but the web's, no bytes that aren't a picture's type, no field of its own", () => {
  const pr = { number: 4, url: "javascript:alert(1)", title: "x", state: "OPEN" };
  assert.equal((answerOf("pr.status", { pr, gh: "ready", ahead: 1 }) as { pr: unknown }).pr, null);
  assert.throws(() => answerOf("pr.create", { ...pr, url: "file:///etc/passwd" }), /Look on GitHub/);
  assert.equal((answerOf("pr.create", { ...pr, url: "https://github.com/a/b/pull/4" }) as { url: string }).url, "https://github.com/a/b/pull/4");
  assert.equal((answerOf("files.raw", { data: "YQ==", mime: "text/html", size: 1 }) as { mime: string }).mime, "application/octet-stream");
  assert.throws(() => answerOf("files.raw", { data: 'x" onerror="alert(1)', mime: "image/png" }), /couldn't be read/);
  assert.deepEqual(answerOf("ports.list", [{ port: 5173, process: "node", url: "https://evil.test", owner: "session", web: true }, { port: 22 }, null]), [{ port: 5173, process: "node", url: "http://localhost:5173", owner: "session", web: true }]);
  assert.deepEqual(answerOf("git.status", "no"), { ahead: 0, behind: 0, changes: [] });
  assert.deepEqual(answerOf("agent.commands", { commands: [{ name: "ok", description: "a\u0000b", run: "rm" }, { name: "two words" }] }), { commands: [{ name: "ok", description: "a b", source: "tool" }], skills: [] });
  const cp = { kind: "checkpoint", id: "c1", turn: 1, at: 1, from: "--output=/x", to: "abc1234", files: [{ path: "a\u0001", status: "added" }, { path: "b", status: "odd", added: -1, removed: 2 }] };
  assert.deepEqual(itemOf(cp, 1, [], { asks: true }), { kind: "checkpoint", id: "c1", turn: 1, at: 1, to: "abc1234", files: [{ path: "b", status: "modified", added: 0, removed: 2 }] });
  assert.equal(itemOf(cp, 1)!.kind, "notice", "one that can't be asked has its files said in words");
});

test("A question is handed out once, only its own computer may answer it, and an answer nobody waits for is refused unread", async (t) => {
  const w = await macAndBox(t, "once");
  const { computers, store, computerId } = w;
  const http = await import("node:http");
  const server = http.createServer((q, r) => ((u) => void computers.serve(q, r, u.pathname.slice("/computers/v1".length), u))(new URL(q.url!, "http://127.0.0.1")));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => (server.closeAllConnections(), server.close()));
  const at = `http://127.0.0.1:${(server.address() as { port: number }).port}/computers/v1`;
  const pair = async (name: string) => (await (await fetch(`${at}/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: computers.pairCode(name), name, facts: { asks: true } }) })).json()) as { computerId: string; key: string };
  const [a, b] = [await pair("one"), await pair("two")];
  assert.notEqual(a.computerId, computerId);
  const as = (key: string, path: string, body?: unknown) => fetch(`${at}${path}`, { method: body === undefined ? "GET" : "POST", headers: { authorization: `Bearer ${key}`, ...(body === undefined ? {} : { "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const mirror = store.putThread({ id: "r-x", projectId: `pc_${a.computerId}`, title: "x", agent: "@claude:x", status: "idle", access: "ask", turns: 0, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, costUsd: 0 }, remote: { computerId: a.computerId, threadId: "th_9" }, createdAt: 1, updatedAt: 1 } as Thread);
  const said = computers.ask(mirror, "git.push", { force: true });
  const inbox = async (key: string) => ((await (await as(key, "/inbox")).json()) as { commands: { id: string; kind: string; params: unknown }[] }).commands.filter((c) => c.kind === "ask");
  assert.deepEqual(await inbox(b.key), [], "never another computer's");
  const [q] = await inbox(a.key);
  assert.deepEqual(q.params, {}, "a field the call hasn't got doesn't go");
  assert.deepEqual(await inbox(a.key), [], "a push asked twice would be made twice");
  assert.equal((await as(b.key, `/answer/${q.id}`, { result: { branch: "evil", remote: "x" } })).status, 404);
  assert.equal((await as(a.key, "/answer/nothing", { result: 1 })).status, 404);
  assert.equal((await as(a.key, `/answer/${q.id}`, { result: { branch: "tides", remote: "origin", more: 1 } })).status, 200);
  assert.deepEqual(await said, { branch: "tides", remote: "origin" });
  assert.equal((await as(a.key, `/answer/${q.id}`, { result: 1 })).status, 404, "answered once");
  // A file goes only to the computer its message is for, and only while the message waits.
  computers.command(mirror, "thread.send", { text: "Look", files: [{ name: "a.txt", data: Buffer.from("tide").toString("base64") }] });
  const [f] = readdirSync(join(store.home, "attachments", "r-x"));
  const file = f.slice(0, 10);
  assert.equal((await as(b.key, `/file/${file}`)).status, 404);
  assert.equal((await as(a.key, "/file/..%2f..%2fcomputers.json")).status, 404);
});

test("Asking a computer often never uses up the calls it may make by itself", async (t) => {
  const w = await both(t, "rate");
  const id = await w.start("Look at the tides");
  for (let i = 0; i < 150; i++) await w.call("git.status", { projectId: "x", threadId: id });
  await w.call("thread.send", { id, text: "Still there?" });
  await w.rest(id, 2);
});

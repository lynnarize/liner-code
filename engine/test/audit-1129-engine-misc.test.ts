/*
  Pre-release audit 2026-11-29, engine odds and ends: the person's own search over sessions, the files a project lists
  when it sits in a repository that ignores it or holds links, a pull request template that links out of the repository,
  and liner_sessions reading only the logs of the sessions on its page. Run with
  `node --test engine/test/audit-1129-engine-misc.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { findFiles, listFiles, tree } from "../src/files.ts";
import { searchSessions } from "../src/memory.ts";
import { Outside } from "../src/outside-tools.ts";
import { prTemplate, prTemplateNote } from "../src/sourcecontrol.ts";
import { Store } from "../src/store.ts";

const thread = (id: string, extra: Partial<Thread> = {}): Thread => ({ id, projectId: "p", title: id, agent: "forge", status: "done", access: "edits", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...extra });

test("The person's search gives one hit a session and leaves archived sessions out, so a busy session can't hide the others", () => {
  const home = mkdtempSync(join(tmpdir(), "lc-a1129-search-"));
  const store = new Store(home);
  store.putThread(thread("old", { archived: true }));
  store.putThread(thread("busy"));
  store.putThread(thread("live"));
  for (let i = 0; i < 10; i++) {
    store.putItem("old", { kind: "text", id: `o${i}`, turn: 1, at: 1000 + i, text: `The login form now checks the login token (${i}).`, streaming: false });
    store.putItem("busy", { kind: "user", id: `b${i}`, turn: 1, at: 500 + i, text: `Look at the login page again, login step ${i}.` });
  }
  store.putItem("live", { kind: "user", id: "l1", turn: 1, at: 10, text: "fix the login redirect" });
  store.flush();
  const fresh = new Store(home);
  const ids = searchSessions(fresh, "p", "login", { person: true }).map((h) => h.threadId);
  assert.deepEqual([...ids].sort(), ["busy", "live"]);
  // The agent's sessions_search still reaches archived sessions and keeps several hits a session.
  const agent = searchSessions(fresh, "p", "login").map((h) => h.threadId);
  assert.ok(agent.includes("old"));
  assert.ok(agent.filter((id) => id === "old").length > 1);
});

test("A project inside a parent repository that ignores everything still lists its files", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-a1129-home-"));
  execFileSync("git", ["init", "-q"], { cwd: dir, stdio: "pipe" });
  writeFileSync(join(dir, ".gitignore"), "*\n");
  const proj = join(dir, "code", "site");
  mkdirSync(join(proj, "src"), { recursive: true });
  writeFileSync(join(proj, "src", "a.ts"), "export {};\n");
  writeFileSync(join(proj, "README.md"), "# Site\n");
  assert.deepEqual((await listFiles(proj)).sort(), ["README.md", "src/a.ts"]);
  assert.ok((await tree(proj)).some((e) => e.dir && e.path === "src"), "the tree has the src folder");
  assert.ok((await findFiles(proj, "a")).some((f) => f.path === "src/a.ts"));
});

test("A folder that isn't a Git project lists its own files and doesn't follow a link out of it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-a1129-walk-"));
  const other = mkdtempSync(join(tmpdir(), "lc-a1129-other-"));
  writeFileSync(join(other, "b.txt"), "b\n");
  writeFileSync(join(dir, "a.txt"), "a\n");
  mkdirSync(join(dir, "docs"));
  writeFileSync(join(dir, "docs", "c.md"), "c\n");
  symlinkSync(other, join(dir, "out"));
  assert.deepEqual((await listFiles(dir)).sort(), ["a.txt", "docs/c.md"]);
});

test("A pull request template that links to a file outside the repository is not read into the draft", () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-a1129-tpl-"));
  mkdirSync(join(dir, "outside"));
  writeFileSync(join(dir, "outside", "key"), "SECRET-KEY\n");
  writeFileSync(join(dir, "outside", "a.md"), "SECRET-KEY in a folder\n");
  // The file itself links out.
  const one = join(dir, "one");
  mkdirSync(join(one, ".github"), { recursive: true });
  symlinkSync("../../outside/key", join(one, ".github", "pull_request_template.md"));
  assert.equal(prTemplate(one), undefined);
  assert.doesNotMatch(prTemplateNote({ followPrTemplates: true }, one), /SECRET-KEY/);
  // The templates folder links out.
  const two = join(dir, "two");
  mkdirSync(join(two, ".github"), { recursive: true });
  symlinkSync("../../outside", join(two, ".github", "PULL_REQUEST_TEMPLATE"));
  assert.equal(prTemplate(two), undefined);
  // A file in the templates folder links out.
  const three = join(dir, "three");
  mkdirSync(join(three, ".github", "PULL_REQUEST_TEMPLATE"), { recursive: true });
  symlinkSync("../../../outside/key", join(three, ".github", "PULL_REQUEST_TEMPLATE", "a.md"));
  assert.equal(prTemplate(three), undefined);
  // The .github folder itself links out.
  const four = join(dir, "four");
  mkdirSync(join(dir, "outside", ".github"));
  writeFileSync(join(dir, "outside", ".github", "pull_request_template.md"), "SECRET-KEY via .github\n");
  mkdirSync(four);
  symlinkSync("../outside/.github", join(four, ".github"));
  assert.equal(prTemplate(four), undefined);
  // A link that stays inside the repository is still read.
  const five = join(dir, "five");
  mkdirSync(join(five, ".github"), { recursive: true });
  mkdirSync(join(five, "docs"));
  writeFileSync(join(five, "docs", "tpl.md"), "## What\n");
  symlinkSync("../docs/tpl.md", join(five, ".github", "pull_request_template.md"));
  assert.equal(prTemplate(five), "## What");
});

test("Listing sessions reads the logs of only the sessions on the page it sends", async () => {
  const threads = Array.from({ length: 60 }, (_, i) => thread(`t${i}`, { updatedAt: 1000 - i }));
  let peeks = 0;
  const store = { threads, projects: [{ id: "p", name: "Counter", path: "/work/counter", git: true, createdAt: 1 }], peek: () => (peeks++, []) } as unknown as Store;
  const o = new Outside(store, { call: async () => null });
  const r = await o.call("liner_sessions", {});
  const text = (r.content[0] as { text: string }).text;
  assert.equal(text.split("\n").filter((l) => l.includes(" · Counter · ")).length, 20);
  assert.match(text, /^t0 · t0 · Counter · done/);
  assert.match(text, /Next cursor: 20 \(40 more\)$/);
  assert.ok(peeks <= 20, `peek ran ${peeks} times`);
  peeks = 0;
  const next = (await o.call("liner_sessions", { cursor: 40, limit: 50 })).content[0] as { text: string };
  assert.match(next.text, /^t40 · /);
  assert.doesNotMatch(next.text, /Next cursor/);
  assert.ok(peeks <= 20, `peek ran ${peeks} times on the last page`);
});

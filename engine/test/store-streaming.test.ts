/*
  Text that is still being written (engine/src/store.ts saveStreaming): it is logged as it grows, so an engine that is killed, or a
  power cut, doesn't take an answer the person has already read. Run with `node --test engine/test/store-streaming.test.ts`.
*/
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import fs, { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { emptyUsage, type Item, type Thread } from "../../contracts/src/index.ts";
import { Store } from "../src/store.ts";
import { Hider } from "../src/vault-hide.ts";

const home = () => mkdtempSync(join(tmpdir(), "lc-streaming-"));
const thread = (extra: Partial<Thread> = {}): Thread => ({ id: "t", projectId: "p", title: "t", agent: "@claude:claude-opus-5-5", status: "running", access: "auto", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...extra });
const words = (s: Store, id = "t") => s.timeline(id).flatMap((x) => (x.kind === "text" ? [[x.text, x.streaming]] : []));
const lines = (s: Store, id = "t") => (existsSync(s.logFile(id)) ? readFileSync(s.logFile(id), "utf8").split("\n").filter(Boolean).length : 0);
const begin = (s: Store, id = "t", item = "a") => {
  s.putThread(thread({ id }));
  s.putItem(id, { kind: "text", id: item, turn: 1, at: 1, text: "", streaming: true } as Item, false);
};

test("An answer cut off by a crash is still in the chat after the next start, and is no longer being written", () => {
  const h = home();
  const s = new Store(h);
  begin(s);
  s.appendText("t", "a", "The tide turns at six. ");
  s.appendText("t", "a", "Bring boots.");
  s.saveStreaming();
  s.flush();
  // The engine is gone here: nothing of it says goodbye.
  assert.deepEqual(words(new Store(h)), [["The tide turns at six. Bring boots.", false]]);
});

test("What grew little since is not written again, so a long answer's lines stay a few times its size", () => {
  const s = new Store(home());
  begin(s);
  s.appendText("t", "a", "x".repeat(1000));
  s.saveStreaming();
  assert.equal(lines(s), 1);
  s.saveStreaming();
  s.appendText("t", "a", "x".repeat(200));
  s.saveStreaming();
  assert.equal(lines(s), 1);
  s.appendText("t", "a", "x".repeat(100));
  s.saveStreaming();
  assert.equal(lines(s), 2);
  for (let i = 0; i < 2000; i++) (s.appendText("t", "a", "y".repeat(50)), s.saveStreaming());
  assert.ok(readFileSync(s.logFile("t")).length < 6 * 101_300);
});

test("Words taken back while they were written don't return, one that ended is logged once more and then left, and a deleted chat's log stays gone", () => {
  const h = home();
  const s = new Store(h);
  begin(s);
  s.appendText("t", "a", "A half that is taken back.");
  s.saveStreaming();
  s.timeline("t").splice(0, 1);
  s.truncate("t", Number.POSITIVE_INFINITY);
  s.saveStreaming();
  assert.deepEqual(words(new Store(h)), []);

  s.putItem("t", { kind: "text", id: "b", turn: 1, at: 2, text: "", streaming: true }, false);
  s.appendText("t", "b", "Done.");
  s.putItem("t", { kind: "text", id: "b", turn: 1, at: 2, text: "Done.", streaming: false });
  const n = lines(s);
  s.saveStreaming();
  assert.equal(lines(s), n);

  begin(s, "u", "c");
  s.appendText("u", "c", "Gone with its chat.");
  s.removeThread("u");
  s.saveStreaming();
  assert.ok(!existsSync(s.logFile("u")));
});

test("Another computer's chat is that computer's to keep, and what may be the start of a value in Vault isn't written early", () => {
  const s = new Store(home());
  const h = new Hider();
  h.set([{ name: "DB_PASS", value: "Sunflower7xQz" }]);
  s.hider = h;
  begin(s);
  s.appendText("t", "a", "The login is Sunflow");
  s.saveStreaming();
  assert.ok(!readFileSync(s.logFile("t"), "utf8").includes("Sunfl"));
  s.putThread(thread({ id: "far", remote: { computer: "c1", threadId: "x" } as unknown as Thread["remote"] }));
  s.putItem("far", { kind: "text", id: "z", turn: 1, at: 1, text: "", streaming: true }, false);
  s.appendText("far", "z", "Written there.");
  s.saveStreaming();
  assert.equal(lines(s, "far"), 0);
});

test("The store does it by itself while something is being written, and stops once nothing is", async () => {
  const h = home();
  const s = new Store(h);
  begin(s);
  s.appendText("t", "a", "Written with nobody asking for it.");
  const timer = () => (s as unknown as { writingTimer: unknown }).writingTimer;
  assert.ok(timer());
  for (let i = 0; i < 700 && !lines(s); i++) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(words(new Store(h)), [["Written with nobody asking for it.", false]]);
  s.putItem("t", { ...(s.timeline("t").find((x) => x.id === "a") as Extract<Item, { kind: "text" }>), streaming: false });
  s.saveStreaming();
  assert.equal(timer(), null);
});

test("A disk that fills up while an answer is logged takes nothing of it: the half line goes again, and the whole answer is there after a restart", () => {
  const h = home();
  const s = new Store(h);
  s.putThread(thread());
  s.putItem("t", { kind: "user", id: "u", turn: 1, at: 1, text: "When is high tide?" } as Item);
  s.putItem("t", { kind: "text", id: "a", turn: 1, at: 1, text: "", streaming: true }, false);
  s.appendText("t", "a", "At six, and again at half past six. ".repeat(100));
  const before = readFileSync(s.logFile("t"), "utf8");
  // As a full disk does it: what fits is written, and then it says no.
  const append = fs.appendFileSync;
  const full = mock.method(fs, "appendFileSync", (file: string, line: string) => {
    append(file, line.slice(0, line.length / 2));
    throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
  });
  syncBuiltinESMExports();
  try {
    assert.throws(() => s.saveStreaming(), /ENOSPC/);
    assert.throws(() => s.putItem("t", { kind: "text", id: "n", turn: 1, at: 2, text: "Said meanwhile.", streaming: false }), /ENOSPC/);
  } finally {
    full.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(readFileSync(s.logFile("t"), "utf8"), before, "the room it took is given back");
  // Room again: the answer ends, whole.
  s.putItem("t", { ...(s.timeline("t").find((x) => x.id === "a") as Extract<Item, { kind: "text" }>), streaming: false });
  s.flush();
  assert.deepEqual(new Store(h).timeline("t").map((x) => [x.id, x.kind === "text" ? x.text.length : 0]), [["u", 0], ["a", 3600]]);
});

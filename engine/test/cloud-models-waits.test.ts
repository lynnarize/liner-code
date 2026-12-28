/*
  What a session on a cloud computer does while the tool that runs it is still being got ready there (engine/src/headless/daemon.ts held,
  reporter.ts runOnItsOwn, go.ts firstTool), as after that computer started afresh with a message waiting: with nothing picked it never turns
  to Claude Code meanwhile, the model picked is waited for rather than refused, a stop gets through, messages keep their order, and what
  failed for a while is tried again. The stand-ins are cloud-models-rig.ts's. Run with `node --test engine/test/cloud-models-waits.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import type { ComputerTool } from "../../contracts/src/computers.ts";
import { comesYet, firstTool } from "../src/headless/go.ts";
import { GO_PATH, REFUSED_MS } from "../src/headless/relay.ts";
import { opencodeAsset } from "../src/headless/runners.ts";
import { calls, errorOf, GO_EXPIRED, OPENCODE, sent, signIn, signInStandIns, temp, tool, world } from "./cloud-models-rig.ts";
import { until } from "./headless-fake-door.ts";

const FW = "@opencode.fw:accounts/fireworks/models/glm-5p4";
/** A home whose OpenCode waits to be ready until `go`, and Claude Code signed in there before anything starts. */
function slow(name: string) {
  const root = temp(name);
  signIn(root, "claude");
  writeFileSync(join(root, "hold"), "");
  return { root, go: () => rmSync(join(root, "hold"), { force: true }) };
}

test("What runs with nothing picked: a key that works, then nothing while one is on its way, then a sign-in, and a key that was turned away last", () => {
  const t = (id: string, o: Partial<ComputerTool> = {}): ComputerTool => ({ id, kind: id === "claude" ? "signin" : id === "opencode-go" ? "go" : "endpoint", label: id, models: [{ ref: `${id}:m`, label: "m" }], ...o });
  const claude = t("claude");
  const first = (...tools: ComputerTool[]) => firstTool(tools)?.id;
  assert.equal(first(t("opencode-go"), t("fw"), claude), "opencode-go");
  assert.equal(first(t("opencode-go", { why: "fetching", models: [] }), t("fw"), claude), "fw", "one that works isn't kept waiting for another");
  assert.equal(first(t("opencode-go", { why: "fetching" }), t("fw", { why: "refused" }), claude), undefined);
  assert.equal(comesYet([t("opencode-go", { why: "refused" }), t("fw", { why: "fetching" }), claude])?.id, "fw");
  for (const why of ["failed", "no-key", "refused"] as const) assert.equal(first(t("opencode-go", { why }), t("fw", { why }), claude), "claude", why);
  assert.equal(first(t("opencode-go", { doubt: true }), t("fw"), claude), "fw");
  assert.equal(first(t("opencode-go", { doubt: true }), t("fw", { why: "fetching" }), claude), undefined);
  assert.equal(first(t("opencode-go", { doubt: true }), claude), "claude");
  assert.equal(first(t("opencode-go", { why: "refused" }), t("fw", { doubt: true })), "fw");
  assert.equal(first(t("opencode-go", { why: "refused" }), t("claude", { why: "signed-out", models: [] })), "opencode-go");
  assert.equal(first(claude), "claude");
  assert.equal(comesYet([t("fw", { why: "refused" }), t("claude", { why: "fetching", models: [] })])?.id, "claude", "a sign-in being looked at, before a key that is refused");
});

test("With nothing picked, a session that comes while OpenCode is still being got ready waits for it, and never runs on the person's own sign-in", async (t) => {
  const { opened } = signInStandIns(t);
  const s = slow("unpicked");
  const w = await world("unpicked", {}, { root: s.root, install: ["claude"], early: true });
  try {
    await until(() => Boolean(tool(w, "claude")?.models.length), 8000, "Claude Code, signed in");
    w.door.inbox.push({ id: "c_one", kind: "start", threadId: "th_one", text: "Fix the failing test" });
    await wait(700);
    assert.equal(w.door.acks.flat().includes("c_one"), false, "it waits");
    assert.deepEqual(opened, []);
    s.go();
    await until(() => w.door.acks.flat().includes("c_one"), 15_000, "it to start");
    // Whichever of the two that run on a key was ready first.
    assert.match(w.d.store.thread("th_one").agent, /^@opencode[:.]/);
    assert.equal(errorOf(w, "th_one"), "");
    assert.deepEqual(opened, []);
  } finally {
    s.go();
    await w.down();
  }
});

test("With OpenCode Go alone, its list is waited for too; where it can't be had, the sign-in there runs the session, and the list is asked for again by itself", async (t) => {
  signInStandIns(t);
  const only = { endpoints: [], keys: { "opencode-go": "go-real-key-1234" } };
  const s = slow("go-only");
  let w = await world("go-only", only, { root: s.root, install: ["claude"], early: true });
  try {
    await until(() => Boolean(tool(w, "claude")?.models.length), 8000, "Claude Code, signed in");
    w.door.inbox.push({ id: "c_one", kind: "start", threadId: "th_one", text: "Fix it" });
    await wait(500);
    s.go();
    await until(() => w.door.acks.flat().includes("c_one"), 15_000, "it to start");
    assert.equal(w.d.store.thread("th_one").agent, "@opencode:opencode-go/beam-contributor");
    await w.down(true);
    // OpenCode starts there now, and can't list Go's models.
    writeFileSync(join(s.root, "broken"), "");
    w = await world("go-only", only, { root: s.root, up: w.up, install: ["claude"], daemon: { againMs: 300, waits: { min: 30, max: 200, gather: 10, facts: 100 } } });
    await until(() => tool(w, "opencode-go")?.why === "failed" && Boolean(tool(w, "claude")?.models.length), 8000, "Go to fail");
    await sent(w, { kind: "start", threadId: "th_two", text: "Fix it" });
    assert.match(w.d.store.thread("th_two").agent, /^@claude:/, "nothing on a key is on its way");
    rmSync(join(s.root, "broken"));
    await until(() => tool(w, "opencode-go")?.why === undefined && tool(w, "opencode-go")!.models.length === 2, 10_000, "Go to be asked again");
    await sent(w, { kind: "start", threadId: "th_three", text: "Fix it" });
    assert.match(w.d.store.thread("th_three").agent, /^@opencode:opencode-go\//);
  } finally {
    s.go();
    await w.down();
  }
});

test("The model picked is waited for while OpenCode starts, for a new session and a going one; a stop for another gets through, and messages keep their order", async (t) => {
  const { turns, opened } = signInStandIns(t);
  const s = slow("picked");
  const w = await world("picked", {}, { root: s.root, install: ["claude"], early: true });
  try {
    await until(() => Boolean(tool(w, "claude")?.models.length), 8000, "Claude Code, signed in");
    await sent(w, { kind: "start", threadId: "th_c", text: "Hold on, paint the shed", agent: "claude:claude-opus-5-6" });
    await until(() => turns.length === 1, 8000, "a turn at work");
    w.door.inbox.push(
      { id: "c_new", kind: "start", threadId: "th_new", text: "Fix it", agent: "opencode.fw:tide-2" },
      { id: "c_after", kind: "send", threadId: "th_new", text: "And the docs" },
      { id: "c_stop", kind: "stop", threadId: "th_c" },
    );
    await until(() => turns[0].stopped === true, 5000, "the stop to get through");
    assert.ok(!["c_new", "c_after"].some((id) => w.door.acks.flat().includes(id)));
    // The going one is moved to a model that isn't ready yet, with another message behind it.
    w.door.inbox.push({ id: "c_move", kind: "send", threadId: "th_c", text: "Now the fence", agent: "opencode.fw:tide-2" }, { id: "c_then", kind: "send", threadId: "th_c", text: "Then the gate" });
    // The Mac hands out again what wasn't acked in a minute: it runs once.
    w.door.inbox.push({ id: "c_new", kind: "start", threadId: "th_new", text: "Fix it", agent: "opencode.fw:tide-2" }, { id: "c_move", kind: "send", threadId: "th_c", text: "Now the fence", agent: "opencode.fw:tide-2" });
    await wait(500);
    assert.equal(w.d.store.thread("th_c").agent, "@claude:claude-opus-5-6", "nothing was moved before it can run");
    s.go();
    await until(() => ["c_new", "c_after", "c_move", "c_then"].every((id) => w.door.acks.flat().includes(id)), 15_000, "all of them to run");
    assert.deepEqual([w.d.store.thread("th_new").agent, w.d.store.thread("th_c").agent], ["@opencode.fw:tide-2", "@opencode.fw:tide-2"]);
    assert.equal(errorOf(w, "th_new").includes("didn't start here"), false);
    // What was said in each, in the order it was written: in its timeline, or in the queue behind a turn.
    const said = (id: string) => [...w.d.store.timeline(id).flatMap((x) => (x.kind === "user" ? [x.text] : [])), ...(w.d.store.thread(id).queue ?? []).map((q) => q.text)];
    await until(() => said("th_c").length === 3 && said("th_new").length === 2, 8000, "both to have been said");
    assert.deepEqual(said("th_new"), ["Fix it", "And the docs"]);
    assert.deepEqual(said("th_c"), ["Hold on, paint the shed", "Now the fence", "Then the gate"]);
    assert.equal(opened.length, 1, "nothing of it ran on Claude Code");
  } finally {
    s.go();
    await w.down();
  }
});

test("An ordinary message to a session whose tool is still being got ready waits as well, and a stop ends the wait with its words kept", async (t) => {
  signInStandIns(t);
  const s = slow("going");
  s.go();
  let w = await world("going", {}, { root: s.root });
  try {
    await sent(w, { kind: "start", threadId: "th_a", text: "Fix it", agent: "opencode.fw:tide-2" });
    await until(() => w.d.store.thread("th_a").status !== "running", 15_000, "its turn to end");
    await w.down(true);
    writeFileSync(join(s.root, "hold"), "");
    w = await world("going", {}, { root: s.root, up: w.up, early: true });
    const before = w.d.store.timeline("th_a").length;
    w.door.inbox.push({ id: "c_go", kind: "send", threadId: "th_a", text: "Go on" });
    await wait(500);
    assert.equal(w.d.store.timeline("th_a").length, before, "nothing failed meanwhile");
    w.door.inbox.push({ id: "c_stop", kind: "stop", threadId: "th_a" });
    await until(() => ["c_go", "c_stop"].every((id) => w.door.acks.flat().includes(id)), 5000, "the stop to end the wait");
    const last = w.d.store.timeline("th_a").at(-1)!;
    assert.ok(last.kind === "notice" && /wasn't sent: You stopped it while it waited for OpenCode\./.test(last.text) && /What you wrote: Go on/.test(last.text), JSON.stringify(last));
    // Past its time it says so rather than wait for ever.
    await w.d.quit();
    await w.door.close();
    w = await world("going", {}, { root: s.root, up: w.up, early: true, daemon: { readyMs: 400 } });
    await sent(w, { kind: "start", threadId: "th_late", text: "Fix it", agent: "opencode.fw:tide-2" });
    assert.match(errorOf(w, "th_late"), /OpenCode, which Fireworks runs through, is still being got ready on this computer\. Send it again in a minute\./);
    await sent(w, { kind: "start", threadId: "th_none", text: "Fix it" });
    assert.match(errorOf(w, "th_none"), /still being got ready/, "and with nothing picked it says the same");
  } finally {
    s.go();
    await w.down();
  }
});

test("While OpenCode is really being downloaded the session is there and says so, isn't stopped as silent, goes on after Liner there started again, and starts once it is here", async (t) => {
  signInStandIns(t);
  // OpenCode's release on 127.0.0.1, held back until the test lets it go.
  const pkg = temp("rel");
  writeFileSync(join(pkg, "opencode"), OPENCODE);
  chmodSync(join(pkg, "opencode"), 0o755);
  const asset = opencodeAsset()!;
  if (asset.endsWith(".zip")) execFileSync("zip", ["-q", join(pkg, asset), "opencode"], { cwd: pkg });
  else execFileSync("tar", ["-czf", join(pkg, asset), "-C", pkg, "opencode"]);
  const bytes = readFileSync(join(pkg, asset));
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  const server = createServer((_q, r) => void held.then(() => r.writeHead(200).end(bytes)));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const env = { LINER_BIN_OPENCODE: undefined, LINER_OPENCODE_RELEASES: `http://127.0.0.1:${(server.address() as { port: number }).port}`, LINER_OPENCODE_SHA256: createHash("sha256").update(bytes).digest("hex") };
  const root = temp("download");
  const start = { id: "c_one", kind: "start" as const, threadId: "th_one", text: "Fix it", agent: "opencode.fw:tide-2" };
  // Silent for longer than a turn may be, and past the wait for a tool that only starts.
  let w = await world("download", {}, { root, env, early: true, daemon: { stallMs: 300, everyMs: 50, readyMs: 500 } });
  const says = () => w.d.store.timeline("th_one").filter((x) => x.kind === "notice" && /OpenCode, which Fireworks runs through, is being downloaded on this computer\. This session starts once it is here\./.test(x.text)).length;
  try {
    w.door.inbox.push(start);
    await until(() => w.d.store.threads.some((x) => x.id === "th_one") && says() === 1, 8000, "the session to say so");
    await until(() => w.door.pushes.some((p) => p.threads?.some((x) => x.id === "th_one" && x.status === "running" && x.agent === "@opencode.fw:tide-2")), 5000, "the Mac to see it as under way");
    await wait(900);
    assert.equal(w.d.store.thread("th_one").status, "running");
    assert.equal(errorOf(w, "th_one"), "");
    // Liner there stops meanwhile: the start wasn't acked, so the Mac hands it out again, and the session it made goes on.
    await w.down(true);
    assert.ok(!w.door.acks.flat().includes("c_one"));
    // Its download ends with its process; here both are in one.
    server.closeAllConnections();
    await wait(300);
    w = await world("download", {}, { root, env, up: w.up, early: true });
    w.door.inbox.push(start);
    await until(() => says() === 2, 8000, "it to wait again");
    release();
    await until(() => w.door.acks.flat().includes("c_one"), 15_000, "it to start");
    assert.equal(w.d.store.threads.filter((x) => x.id === "th_one").length, 1);
    await until(() => w.d.store.timeline("th_one").some((x) => x.kind === "user" && x.text === "Fix it"), 8000, "its message to go");
  } finally {
    release();
    await w.down();
    server.closeAllConnections();
    server.close();
  }
});

test("A day after a key was turned away it can be picked again, isn't what a session starts on until its service has taken it once, and then is", async () => {
  const w = await world("doubt");
  try {
    await until(() => Boolean(tool(w, "opencode-go")?.models.length), 8000, "Go's models");
    w.up.bad.set("go-real-key-1234", { status: 401, body: GO_EXPIRED });
    await calls(w, GO_PATH);
    await until(() => tool(w, "opencode-go")?.why === "refused", 5000, "the refusal");
    w.d.relay.turnedAway.get(GO_PATH)!.at -= REFUSED_MS;
    w.d.reporter.factsNow();
    await until(() => tool(w, "opencode-go")?.doubt === true, 5000, "the day to have passed");
    assert.equal(tool(w, "opencode-go")!.why, undefined);
    await sent(w, { kind: "start", threadId: "th_none", text: "Fix it" });
    assert.equal(w.d.store.thread("th_none").agent, FW);
    await sent(w, { kind: "start", threadId: "th_go", text: "Fix it", agent: "opencode:opencode-go/kimi-k3" });
    assert.equal(errorOf(w, "th_go").includes("didn't start here"), false);
    assert.equal(w.d.store.thread("th_go").agent, "@opencode:opencode-go/kimi-k3");
    w.up.bad.clear();
    await calls(w, GO_PATH);
    await until(() => Boolean(tool(w, "opencode-go")) && !tool(w, "opencode-go")!.doubt, 5000, "its service to have taken it");
    await sent(w, { kind: "start", threadId: "th_first", text: "Fix it" });
    assert.match(w.d.store.thread("th_first").agent, /^@opencode:opencode-go\//);
  } finally {
    await w.down();
  }
});

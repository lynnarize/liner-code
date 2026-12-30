/*
  The engine starts on the PATH the person's shell gave at the last launch and hears this launch's on its stdin (main.ts shellKnown,
  exec.ts takeShell): it answers the window meanwhile, and looks for no tool before it. And what its start doesn't read.
*/
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { test } from "node:test";
import { firstLine, secretsFrom, takeShell } from "../src/exec.ts";
import { Box } from "../src/vault-box.ts";
import { tmpdir } from "./temp.ts";

const TOKEN = "shell-token-0123456789abcdef";
const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The engine as the app starts it, with a Codex that only this launch's PATH has. */
const start = (o: { last?: string } = {}) => {
  const home = mkdtempSync(join(tmpdir(), "lc-shell-soon-"));
  const bin = join(home, "now");
  mkdirSync(bin);
  writeFileSync(join(bin, "codex"), `#!/bin/sh\necho "codex-cli 0.150.0"\n`);
  chmodSync(join(bin, "codex"), 0o755);
  const engine = spawn(process.execPath, [join(import.meta.dirname, "../src/main.ts"), "--port", "0"], { env: { PATH: o.last ?? "/usr/bin:/bin", HOME: home, LINER_HOME: join(home, "liner"), LINER_SECRETS: "stdin", LINER_UPDATE_REPO: "" }, stdio: ["pipe", "pipe", "ignore"] });
  let out = "";
  engine.stdout.on("data", (d: Buffer) => (out += d.toString()));
  const ended = new Promise<void>((r) => engine.once("exit", () => r()));
  const said = async (re: RegExp) => {
    for (let i = 0; i < 600 && !re.test(out); i++) await nap(25);
    return re.exec(out) ?? assert.fail(`never said ${re}`);
  };
  const tell = (...lines: unknown[]) => engine.stdin.write(lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
  const rpc = async <T>(method: string, params: unknown = {}) => {
    const port = (await said(/LINER_READY \{"port":(\d+)/))[1];
    const r = (await (await fetch(`http://127.0.0.1:${port}/rpc`, { method: "POST", headers: { "content-type": "application/json", "x-liner-token": TOKEN }, body: JSON.stringify({ method, params }) })).json()) as { ok: boolean; result: T; error?: string };
    assert.ok(r.ok, r.error);
    return r.result;
  };
  const codex = (list: { id: string; available: boolean }[]) => list.find((p) => p.id === "codex")?.available;
  return { home, path: `${bin}:/usr/bin:/bin`, engine, ended, said, tell, rpc, codex };
};

test("The window is answered before the shell has said its PATH, and the tools are looked for on the one it says", async () => {
  const e = start();
  try {
    e.tell({ token: TOKEN, keys: {}, shellSoon: true });
    await e.rpc("machine.info");
    let looked = false;
    const tools = e.rpc<{ id: string; available: boolean }[]>("providers.refresh").finally(() => (looked = true));
    await nap(500);
    assert.equal(looked, false, "it looks for the tools on the last launch's PATH");
    e.tell({ shell: { PATH: e.path, JAVA_HOME: null } });
    assert.equal(e.codex(await tools), true);
    // Its stdin is still what it lives by: the shell gone, it goes.
    e.engine.stdin.end();
    await Promise.race([e.ended, new Promise((_, no) => setTimeout(() => no(new Error("it lives on without the shell")), 10_000).unref())]);
  } finally {
    e.engine.kill("SIGKILL");
  }
});

test("The shell's line may come together with the first one, and Vault's key after it is still heard", async () => {
  const e = start();
  const KEY = { key: Buffer.alloc(32, 7).toString("base64") };
  try {
    e.tell({ token: TOKEN, keys: {}, vault: { fresh: true }, shellSoon: true }, { shell: { PATH: e.path } });
    assert.equal(e.codex(await e.rpc<{ id: string; available: boolean }[]>("providers.refresh")), true);
    const save = e.rpc("vault.add", { name: "STRIPE_TEST_KEY", value: "not-a-real-key-4242424242" });
    await e.said(/^LINER_VAULT_KEEP$/m);
    e.tell({ vault: KEY });
    await save;
    assert.equal((new Box(join(e.home, "liner"), KEY).read() as { entries: unknown[] }).entries.length, 1);
  } finally {
    e.engine.kill("SIGKILL");
  }
});

test("The app's window has its sessions before the tools are looked for, as that look holds the engine up", async () => {
  const e = start();
  const ran = join(e.home, "ran");
  writeFileSync(join(e.home, "now", "codex"), `#!/bin/sh\necho x >> ${ran}\necho "codex-cli 0.150.0"\n`);
  // As at a second launch: the list of the first one is there, so the window has something to show.
  mkdirSync(join(e.home, "liner"), { recursive: true });
  writeFileSync(join(e.home, "liner", "tools.json"), JSON.stringify([{ id: "codex", label: "Codex", available: true, adapter: true, login: "", models: [], supports: { approvals: true, resume: true, effort: true, plan: true } }]));
  try {
    e.tell({ token: TOKEN, keys: {}, shellSoon: true }, { shell: { PATH: e.path } });
    await e.rpc("machine.info");
    await nap(300);
    assert.equal(existsSync(ran), false, "the tools are looked for before the window has asked for anything");
    const port = (await e.said(/LINER_READY \{"port":(\d+)/))[1];
    const cut = new AbortController();
    const events = await fetch(`http://127.0.0.1:${port}/events`, { headers: { "x-liner-token": TOKEN }, signal: cut.signal });
    const first = new TextDecoder().decode((await events.body!.getReader().read()).value);
    assert.match(first, /^\{"type":"hello"/);
    for (let i = 0; i < 20 && !existsSync(ran); i++) await nap(25);
    assert.ok(existsSync(ran), "the look comes at once after it");
    cut.abort();
  } finally {
    e.engine.kill("SIGKILL");
  }
});

test("What the shell says goes into the one environment everything was handed, and a name it no longer has goes", () => {
  const dir = join(mkdtempSync(join(tmpdir(), "lc-shell-env-")), "bin");
  const own: NodeJS.ProcessEnv = { PATH: "/last", JAVA_HOME: "/old" };
  const env: NodeJS.ProcessEnv = { PATH: `${dir}:/last`, JAVA_HOME: "/old", KEEP: "1" };
  takeShell(JSON.stringify({ shell: { PATH: "/now:/usr/bin", JAVA_HOME: null, LANG: "id_ID.UTF-8", BAD: 3 } }), dir, env, own);
  assert.deepEqual(env, { PATH: `${dir}:/now:/usr/bin`, LANG: "id_ID.UTF-8", KEEP: "1" });
  assert.deepEqual(own, { PATH: "/now:/usr/bin", LANG: "id_ID.UTF-8" });
  for (const nothing of [null, "", "{}", "{not json"]) takeShell(nothing, dir, env, own);
  assert.equal(env.PATH, `${dir}:/now:/usr/bin`);
  assert.equal(secretsFrom('{"token":"t","keys":{},"shellSoon":true}').shellSoon, true);
});

test("Lines that come in one piece, or cut in the middle, are read one at a time", async () => {
  const s = new Readable({ read() {} });
  s.push("one\ntwo\nth");
  assert.equal(await firstLine(s), "one");
  assert.equal(await firstLine(s), "two");
  const third = firstLine(s);
  s.push("ree\n");
  assert.equal(await third, "three");
  s.push(null);
  assert.equal(await firstLine(s), null);
});

test("The engine's start reads neither Claude's SDK nor the patterns for customers, which take longer than the rest of it", async () => {
  // Asked of the modules themselves, in a Node of their own: what this one has loaded by now says nothing.
  const src = join(import.meta.dirname, "..", "src");
  const code = `
let made = 0;
const Real = RegExp;
globalThis.RegExp = new Proxy(Real, { construct: (t, a, n) => (made += String(a[0]).length, Reflect.construct(t, a, n === globalThis.RegExp ? t : n)) });
const { registerHooks } = await import("node:module");
const read = [];
registerHooks({ load: (url, c, next) => (url.includes("claude-agent-sdk") && read.push(url), next(url, c)) });
const { onlyTheirs } = await import(${JSON.stringify(`file://${src}/telegram/checks.ts`)});
const before = made;
onlyTheirs("We open at nine.", []);
const { sdk } = await import(${JSON.stringify(`file://${src}/providers/claude.ts`)});
const atStart = read.length;
await sdk.getSessionMessages("00000000-0000-4000-8000-000000000000", { dir: "/" }).catch(() => {});
console.log(JSON.stringify({ before, after: made, atStart, asked: read.length }));`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, HOME: mkdtempSync(join(tmpdir(), "lc-lazy-")), NODE_NO_WARNINGS: "1" } });
  let out = "";
  child.stdout.on("data", (d: Buffer) => (out += d.toString()));
  await new Promise((r) => child.once("exit", r));
  const got = JSON.parse(out) as { before: number; after: number; atStart: number; asked: number };
  assert.ok(got.after - got.before > got.before / 2, `the long patterns are made as the engine starts (${JSON.stringify(got)})`);
  assert.equal(got.atStart, 0, "Claude's SDK is read as the engine starts");
  assert.ok(got.asked > 0, "Claude's SDK is read when it is asked for something");
});

/*
  Values are taken out before Liner Code cuts a text to size or looks for words in it, wherever it does either: a server's lines, a tool's
  last words, an export's diffs, a bot's memory. A value cut first is left in part, and a search over what isn't hidden yet tells one a
  letter at a time. Run with `node --test engine/test/vault-cuts.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { tailLines } from "../src/exec.ts";
import { Launcher } from "../src/launch.ts";
import { RunnerExited } from "../src/providers/types.ts";
import { Vault } from "../src/vault.ts";
import { Hider, LONGEST, unmarked } from "../src/vault-hide.ts";
import { addProject, boot, fake, makeBot, repo, until } from "./bots-stand-in.ts";

const SHORT = "rk-Oyster7-Lagoon5-Marsh3-Q9";
/** A key of 5,000 letters, as a certificate chain can be. */
const LONG = Array.from({ length: 625 }, (_, i) => `${String.fromCharCode(97 + (i % 26))}${String(i).padStart(4, "0")}Zq7`).join("");
const hider = () => {
  const h = new Hider();
  h.set([{ name: "REV_SHORT", value: SHORT }, { name: "REV_LONG", value: LONG }]);
  return h;
};

test("a text is cut to size with its values out first, and one Liner Code had cut before loses the value it was cut in", () => {
  const h = hider();
  assert.equal(h.short(`${"x".repeat(389)} key=${SHORT} and on`, 400), `${"x".repeat(389)} key=•••• R`);
  assert.equal(h.short(`KEY=${LONG}`, 400), "KEY=•••• REV_LONG");
  // Cut while a value ran on: nothing of what is shown is its start.
  const run = `KEY=${LONG.slice(0, 4000)}\u2026`;
  assert.equal(h.short(run, 2000), "KEY=•••• REV_LONG\u2026".slice(0, 2000));
  assert.equal(h.short("a line of its own\u2026", 400), "a line of its own\u2026");
  assert.ok(LONGEST > 32 * 1024 + 400, "a value that starts where it is shown is whole in what is kept");
  assert.equal(unmarked("was •••• REV_SHORT and •••• [password for localhost:5173]!").includes("•"), false);
});

test("a server's last lines, and the words of one that ended at once, have no part of a value in them", async () => {
  const root = mkdtempSync(join(tmpdir(), "lc-cuts-"));
  mkdirSync(join(root, ".claude"));
  writeFileSync(join(root, "crash.js"), `console.error("x".repeat(389) + " key=${SHORT}"); console.error("KEY=${LONG}"); process.exit(3);`);
  writeFileSync(join(root, ".claude", "launch.json"), JSON.stringify({ version: "0.0.1", configurations: [{ name: "crash", runtimeExecutable: process.execPath, runtimeArgs: ["crash.js"], port: 43991 }] }));
  const h = hider();
  const l = new Launcher({ env: process.env, emit: () => {}, cwdOf: () => root, sessionsIn: () => [{ id: "t", busy: false }], short: (line, most) => h.short(line, most) });
  const said = await l.start("t", "crash", { trust: true } as never).then(() => "", (e: Error) => e.message);
  assert.match(said, /key=••••/);
  const state = JSON.stringify(await l.list("t"));
  for (const part of ["rk-O", LONG.slice(0, 12)]) assert.ok(!said.includes(part) && !state.includes(part), part);
  assert.ok(l.logs("t", "crash").lines.some((x) => x.includes(LONG)), "a line is kept whole, for the values to be found in it");
});

/** An engine with a Vault, as main.ts puts them together. */
function withVault() {
  const e = boot();
  const vault = new Vault(e.store, { handed: { key: randomBytes(32).toString("base64") } });
  vault.host = e.runtime;
  e.runtime.vault = vault;
  vault.add({ name: "REV_SHORT", value: SHORT, projects: [] });
  return { e, vault };
}

test("a tool that broke is kept with its last words cut to size after the values went out, not with the end of one", async () => {
  const f = fake(() => {
    throw new RunnerExited("The tool stopped.", { exitCode: 1, stderr: `${"y".repeat(300)} ${SHORT}${"z".repeat(1985)}` });
  });
  try {
    const { e } = withVault();
    const p = await addProject(e, await repo());
    const t = await e.call<{ id: string }>("thread.create", { projectId: p.id, agent: "@claude:claude-opus-5-5" });
    await e.call("thread.send", { id: t.id, text: "Go" });
    await until(() => Boolean(e.store.thread(t.id).problem), "it broke");
    const kept = JSON.stringify(e.store.thread(t.id).problem);
    assert.match(kept, /zzz/);
    assert.ok(!kept.includes("Marsh3-Q9") && !kept.includes("arsh3-Q9"), kept.slice(0, 200));
  } finally {
    f.restore();
  }
});

test("a bot's memory is looked through with every value out, so what it finds or doesn't tells nothing of one", async () => {
  const f = fake();
  try {
    const { e, vault } = withVault();
    const bot = await makeBot(e);
    await e.call("bots.saveMemory", { id: bot.id, lines: [`Deploys use ${SHORT.slice(0, 6)}`, "The tests run with npm test."], had: [] });
    // Known only since: the line was kept before.
    vault.add({ name: "LATE", value: SHORT.slice(0, 6), projects: [] });
    const chat = e.store.thread(bot.threadId);
    (e.runtime as unknown as { personSpoke: () => boolean }).personSpoke = () => true;
    const say = async (tool: string, args: object) => ((await e.bots.call(chat.id, tool, args as Record<string, unknown>)).content[0] as { text: string }).text;
    assert.match(await say("bot_forget", { fact: "rk-Oy" }), /No line in your memory says that/);
    assert.ok(!(await say("bot_recall", { words: "rk-Oy" })).includes("Deploys"));
    assert.match(await say("bot_recall", { words: "npm test" }), /npm test/);
    assert.match(await say("bot_forget", { fact: "npm test" }), /Forgotten/);
  } finally {
    f.restore();
  }
});

test("an export's diffs and a test run's output go through the hiding before they are cut", () => {
  const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
  assert.match(src("api.ts"), /const diff = async \(from: string, to: string\) => \(\(d\) => x\.vault\?\.hide\(d\) \?\? d\)/);
  assert.match(src("runtime.ts"), /out = this\.hide\(out\)\.slice\(-200000\)/);
  assert.match(src("runtime.ts"), /output: tailOf\(this\.hide\(out\)\)/);
});

test("the end of what an agent tool printed is cut between lines, so a secret at the cut isn't left there in part", () => {
  const secret = "sk-tide-0123456789abcdefghij";
  const text = `${"x".repeat(50)}\nTOKEN=${secret}\nlast words`;
  // Every place the cut can fall: the secret is there whole, for the hiding to find, or not at all.
  for (let max = 1; max <= text.length + 1; max++) {
    const out = tailLines(text, max);
    assert.ok(out.includes(secret) || !out.includes(secret.slice(-4)), `cut at ${max}: ${out}`);
    assert.ok(out.length <= Math.max(max, 1));
  }
  assert.equal(tailLines(text, 10), "last words", "a cut right behind a new line keeps the whole last line");
  assert.equal(tailLines(text, 14), "last words");
  assert.equal(tailLines("one long line with no end", 5), "\u2026");
  // The drivers keep that end this way, each.
  for (const f of ["claude", "codex", "codex-server", "opencode-server"]) assert.match(readFileSync(join(import.meta.dirname, "..", "src", "providers", `${f}.ts`), "utf8"), /tailLines\(/, f);
});

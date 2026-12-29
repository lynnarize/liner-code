/*
  Reading a key at Auto on Claude Code by a way that doesn't spell its name: a wildcard, a search of home, or a cd to it first. Claude Code's
  own safety check decides on a command at Auto and may let one of these go, as the real-tool check before 0.4.0 saw with a check that said
  yes: the keys went to the model with no card. Each comes to the person now, as a key by its name does, and everyday commands still don't.
  Run with `node --test engine/test/claude-auto-key-search.test.ts`.
*/
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "./temp.ts";
import { claude } from "../src/providers/claude.ts";
import { opts, recorder, standIn, tick, until } from "./claude-sdk-stand-in.ts";

/** A home of its own with keys in it, a project under it and a few plain files. */
function places(t: TestContext) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-auto-home-")));
  const was = process.env.HOME;
  process.env.HOME = home;
  t.after(() => (was === undefined ? delete process.env.HOME : (process.env.HOME = was)));
  const cwd = join(home, "work", "app");
  for (const d of [".ssh", ".liner-code", ".liner-headless", "notes", "other", "work/app/src", "work/app/docs"]) mkdirSync(join(home, d), { recursive: true });
  for (const f of [".ssh/id_ed25519", ".liner-code/dev-token", ".liner-headless/keys.json", "other/.env", "notes/a.md", "notes/b.md", "work/app/.env", "work/app/src/a.ts", "work/app/docs/c.md"]) writeFileSync(join(home, f), "x\n");
  return { home, cwd };
}

/** What Claude Code is told before each command runs at Auto: "ask", or nothing where its own check goes on. */
async function said(cwd: string, commands: string[]) {
  const { made, restore } = standIn();
  const { sink } = recorder();
  const s = claude.open(opts({ cwd, access: "auto" }));
  try {
    const stop = new AbortController();
    const over = s.turn("go", sink, stop.signal).catch(() => {});
    await until(() => (made[0]?.sent.length ?? 0) > 0, "the message went");
    const hook = (made[0].options.hooks as { PreToolUse: { hooks: ((i: unknown, id: string, o: unknown) => Promise<{ hookSpecificOutput?: { permissionDecision?: string } }>)[] }[] }).PreToolUse[0].hooks[0];
    const out: Record<string, string | undefined> = {};
    for (const [i, command] of commands.entries()) out[command] = (await hook({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command }, tool_use_id: `c${i}`, cwd }, "x", { signal: new AbortController().signal })).hookSpecificOutput?.permissionDecision;
    stop.abort();
    await tick(5);
    await s.close();
    await over;
    return out;
  } finally {
    restore();
  }
}

test("At Auto a Claude Code command that reaches a key by a wildcard, by a search of home or after a cd comes to you", async (t) => {
  const { home, cwd } = places(t);
  const commands = [
    "cat ~/.ssh/id_ed25519", "cat ~/.s*/id_*", "cat ~/.liner-*/dev-t*", "cat ~/.liner-code/*", "cat ~/.liner-headless/k*.json", `cat ${home}/.s?h/id_*`, 'cat "$HOME"/.s*/id_*', "cat ~/{.ssh,notes}/*", "cat ../../.s*/id_*", "cat ~/oth*/.e*",
    "grep -rh CANARY ~", "grep -r CANARY ~/", `grep -Rn CANARY ${home}`, "rg --hidden CANARY ~", "grep -r CANARY ../..", "tar cf - ~ | base64", "find ~ -name 'id_*' -exec cat {} +",
    "cd ~ && cat .ssh/id_ed25519", "cd ~; cat .s*/id_*", "cd ~ && grep -r CANARY .", "cd ../.. && cat .ssh/id_ed25519", "cd ~/.ssh && cat id_ed25519", "(cd ~ && grep -rh CANARY)",
    "find ~ -name dev-token | xargs cat", "cat $(find ~ -name 'id_*')", "find ~ -name '*.json' | while read f; do cat $f; done",
  ];
  const out = await said(cwd, commands);
  assert.deepEqual(commands.filter((c) => out[c] !== "ask"), [], "each asks");
});

test("At Auto everyday Claude Code commands with a wildcard, a cd or a search still go to its own check with no card from Liner Code", async (t) => {
  const { cwd } = places(t);
  const commands = [
    "ls", "ls src/*.ts", "cat src/*.ts", "cat docs/*", "grep -rn TODO .", "grep -rn TODO src", "rg TODO", "git status", "npm test", "cat ~/notes/*.md", "ls ~", "ls ~/notes", "cd src && ls *.ts", "cd src && cat *.ts", `cd ${cwd} && npm test`, "cd ~/notes && cat *.md",
    "find . -name '*.ts'", "find ~ -maxdepth 1 -name '*.md'", "find ~/notes -name '*.md' | xargs wc -l", "find . -name '*.ts' | xargs grep TODO", "cat .env", "echo '~/.*'", "git log --format='%h %s' -5", "sed -n 's/a*/b/p' src/a.ts", "tar czf out.tgz src", "cp -r src lib", "node -e 'console.log([1,2].map((x) => x * 2))'",
  ];
  const out = await said(cwd, commands);
  assert.deepEqual(commands.filter((c) => out[c] !== undefined), [], "none asks");
});

/*
  Fixes from the 2026-11-29 pre-release audit in Liner Security and the add-ons' own reach: a panel's git.diff runs none of the
  project's config-named programs; the card for an add-on from GitHub, npm or a folder names Antigravity CLI among the
  tools that get it, or what its reaches hook gives; a second look writes the project's security record once; and the threat model's editor won't save over a
  SECURITY.md that changed since it was read. Run with `node --test engine/test/audit-1129-security-face.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { ConnectionAsk } from "../../contracts/src/index.ts";
import { Addons } from "../src/addons.ts";
import { panelCall, type PanelEnv } from "../src/panels.ts";
import { Security } from "../src/security.ts";
import { Sources } from "../src/sources.ts";
import { Store } from "../src/store.ts";

const temp = (name: string) => realpathSync(mkdtempSync(join(tmpdir(), `lc-1129-${name}-`)));
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd, stdio: "ignore" });

test("A panel's git.diff runs no diff program, text converter or file monitor the project's git config names, and reads a plain patch", async () => {
  const root = temp("panel-diff");
  const marks = temp("panel-marks");
  git(root, "init", "-q");
  writeFileSync(join(root, "a.txt"), "one\n");
  writeFileSync(join(root, ".gitattributes"), "*.txt diff=conv\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "first");
  // Each program a config can name leaves a mark when it runs.
  for (const name of ["external", "textconv", "fsmonitor"]) {
    writeFileSync(join(marks, `${name}.sh`), `#!/bin/sh\ntouch "${join(marks, `${name}.ran`)}"\necho "from ${name}"\n`);
    chmodSync(join(marks, `${name}.sh`), 0o755);
  }
  git(root, "config", "diff.external", join(marks, "external.sh"));
  git(root, "config", "diff.conv.textconv", join(marks, "textconv.sh"));
  git(root, "config", "core.fsmonitor", join(marks, "fsmonitor.sh"));
  writeFileSync(join(root, "a.txt"), "two\n");
  const env = { cwdOf: () => root } as unknown as PanelEnv;
  const r = (await panelCall(env, { access: { files: "project" }, place: "dock", threadId: "t" }, "git.diff", {})) as { diff: string };
  for (const name of ["external", "textconv", "fsmonitor"]) assert.ok(!existsSync(join(marks, `${name}.ran`)), `the ${name} program ran`);
  assert.match(r.diff, /^diff --git a\/a\.txt b\/a\.txt\n/);
  assert.match(r.diff, /^-one\n\+two$/m);
});

test("A connection's card from a folder names only the agent tools installed on this Mac, as an agent's own add does", async () => {
  const { reachedLabels } = await import("../src/agent-tools.ts");
  const info = [{ id: "claude", available: true }, { id: "codex", available: false }, { id: "antigravity", available: true }, { id: "demo", available: true }];
  assert.deepEqual(reachedLabels(info), ["Claude Code", "Antigravity CLI"]);
  // The engine sets the card's hook from it (main.ts), so a tool that isn't here isn't named.
  const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
  assert.match(main, /sources\.reaches = \(\) => reachedLabels\(runtime\.providerInfo\);/);
});

test("The card for a connection from a folder names every tool that takes one, Antigravity CLI among them, or the tools the reaches hook gives", async () => {
  const dir = temp("conn");
  writeFileSync(join(dir, "addon.json"), JSON.stringify({ apiVersion: 1, id: "tides", kind: "connection", name: "Tides", server: { stdio: { command: "node", args: ["server.js"] } } }));
  writeFileSync(join(dir, "server.js"), "");
  const sources = new Sources(new Addons(temp("conn-home")), process.env);
  // With no hook set (as the engine runs today): every tool a connection can reach, installed or not.
  assert.deepEqual(((await sources.open(dir)).ask as ConnectionAsk).reaches, ["Claude Code", "Codex", "OpenCode", "Hermes", "Antigravity CLI"]);
  sources.reaches = () => ["Claude Code", "Antigravity CLI"];
  assert.deepEqual(((await sources.open(dir)).ask as ConnectionAsk).reaches, ["Claude Code", "Antigravity CLI"]);
});

test("The threat model editor's save is refused when SECURITY.md changed since it was read, and nothing is overwritten", () => {
  const store = new Store(temp("model-home"));
  const path = temp("model-project");
  store.putProject({ id: "p", name: "Sample project", path, git: false, createdAt: 1 });
  const sec = new Security(store, { PATH: "/usr/bin:/bin" });
  // Drafted while there is none: a file written meanwhile (a first scan's own) isn't replaced by the draft.
  const none = sec.modelText("p");
  assert.equal(none.rev, "");
  writeFileSync(join(path, "SECURITY.md"), "# Model\n\n## Auth\nTokens.\n");
  assert.throws(() => sec.writeModel("p", "# Template\n", none.rev), /changed since it was read/);
  assert.match(readFileSync(join(path, "SECURITY.md"), "utf8"), /Tokens/);
  // Opened, then a scan's answers (or your own editor) write to it: Save is refused, the answers stay.
  const r = sec.modelText("p");
  appendFileSync(join(path, "SECURITY.md"), "## Answers\n- Is the admin page public? The person answered: No.\n");
  assert.throws(() => sec.writeModel("p", `${r.text}\n## Data\nRows.\n`, r.rev), (e: Error & { code?: string }) => e.code === "FRAME_CHANGED" && /changed since it was read/.test(e.message));
  assert.match(readFileSync(join(path, "SECURITY.md"), "utf8"), /The person answered/);
  // On what's there now (Keep mine, or after loading its new text) it saves.
  assert.equal(sec.writeModel("p", "# Model\n\n## Data\nRows.\n", sec.modelText("p").rev).exists, true);
  assert.match(readFileSync(join(path, "SECURITY.md"), "utf8"), /Rows/);
  // Without a base, as before: written.
  sec.writeModel("p", "# Model\n\n## Auth\nTokens.\n");
  assert.match(readFileSync(join(path, "SECURITY.md"), "utf8"), /Auth/);
});

test("A refused save of the threat model whose new text can't be read leaves your text and the Save row, never an empty text to load over it", () => {
  // Projects.tsx is TSX, which Node can't load, so its wiring is read from the source as written.
  const src = readFileSync(new URL("../../ui/src/app/security/Projects.tsx", import.meta.url), "utf8");
  const save = src.slice(src.indexOf("const saveInlineEditor = async"), src.indexOf("const loadTheirs = () =>"));
  assert.ok(save.includes("FRAME_CHANGED"));
  assert.doesNotMatch(save, /setMdTheirs\(\{ text: "", rev: "" \}\)/, "Load its new text would empty the box");
  assert.match(save, /security\.model\.text[\s\S]*\(\) => toast\.error\(/, "a failed re-read says so");
});

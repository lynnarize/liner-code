/*
  The 2026-11-29 pre-release audit, the desktop shell: nothing the shell runs or writes goes through the shared temporary
  folder, where an agent may write freely; a refused liner-code link is never a folder; the scheme is claimed only by a
  packaged copy. Run with `node --test desktop/test/audit-1129-server-desktop.test.ts`.
*/
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { systemTmpdir, tmpdir } from "../../engine/test/temp.ts";
import { join } from "node:path";
import { test } from "node:test";
import { swapArgs } from "../src/swap.ts";
import { writeScript } from "../src/temp.ts";
import { claimsScheme, extractLaunchTarget } from "../src/deeplink.ts";

/** A pid that has already exited: the swap's wait for the app to quit ends at once. */
const deadPid = () => spawnSync("/usr/bin/true").pid ?? 999_999;

test("The update swap runs from bash's own text, so a link planted in the temporary folder is never written through", { skip: process.platform === "win32" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-swap-"));
  const victim = join(dir, "victim.txt");
  writeFileSync(victim, "keep me\n");
  // What an agent could leave at the old script's name, for this pid and the one the swap is given.
  const pid = deadPid();
  for (const p of [process.pid, pid]) symlinkSync(victim, join(systemTmpdir(), `liner-update-${p}.sh`));
  try {
    const ready = join(dir, "ready.json");
    writeFileSync(ready, "{}");
    const args = swapArgs(pid, { path: join(dir, "new.app"), bundle: join(dir, "missing", "Liner Code.app"), ready }, false, []);
    assert.equal(args[0], "-c");
    assert.ok(args[1].includes("swap-failed.txt"), "the script's text itself is the argument");
    spawnSync("/bin/bash", args, { timeout: 30_000 });
    // The bundle wasn't there, so the swap stopped at its first move and said why beside ready.json: the text ran.
    assert.ok(existsSync(join(dir, "swap-failed.txt")));
    assert.equal(readFileSync(victim, "utf8"), "keep me\n");
  } finally {
    for (const p of [process.pid, pid]) spawnSync("rm", ["-f", join(systemTmpdir(), `liner-update-${p}.sh`)]);
  }
});

test("The update swap still puts the new copy in place and drops ready.json", { skip: process.platform === "win32" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-swap-ok-"));
  const fresh = join(dir, "new.app");
  const dest = join(dir, "Apps", "Liner Code.app");
  mkdirSync(fresh, { recursive: true });
  mkdirSync(dest, { recursive: true });
  writeFileSync(join(fresh, "which"), "new");
  writeFileSync(join(dest, "which"), "old");
  const ready = join(dir, "ready.json");
  writeFileSync(ready, "{}");
  const r = spawnSync("/bin/bash", swapArgs(deadPid(), { path: fresh, bundle: dest, ready }, false, ["--env", "LINER_HOME=/x"]), { timeout: 30_000 });
  assert.equal(r.status, 0, String(r.stderr));
  assert.equal(readFileSync(join(dest, "which"), "utf8"), "new");
  assert.equal(existsSync(ready), false);
  assert.equal(existsSync(fresh), false);
});

test("A sign-in script is made in the app's own folder and never through a link already there", { skip: process.platform === "win32" }, () => {
  const base = mkdtempSync(join(tmpdir(), "lc-run-"));
  const run = join(base, "run");
  const file = writeScript(run, "liner-abcdef01.command", "echo hi\n");
  assert.equal(file, join(run, "liner-abcdef01.command"));
  assert.equal(readFileSync(file, "utf8"), "echo hi\n");
  assert.equal(statSync(run).mode & 0o777, 0o700, "only you can write in the folder");
  assert.equal(statSync(file).mode & 0o777, 0o700);
  const victim = join(base, "victim.txt");
  writeFileSync(victim, "keep me\n");
  symlinkSync(victim, join(run, "liner-12345678.command"));
  assert.throws(() => writeScript(run, "liner-12345678.command", "rm -rf ~\n"), /EEXIST/);
  assert.equal(readFileSync(victim, "utf8"), "keep me\n");
  assert.ok(lstatSync(join(run, "liner-12345678.command")).isSymbolicLink());
});

// The two tests above try the helpers; this one holds the places that use them (update.ts and main.ts import Electron,
// so they are read as text), so a return to a script or a report in the temporary folder fails here.
function tempLeaks(update: string, main: string) {
  const leaks: string[] = [];
  if (/\btmpdir\b/.test(update) || /writeFileSync/.test(update)) leaks.push("update.ts writes a file or names the temporary folder");
  if (!/spawn\("\/bin\/bash", swapArgs\(/.test(update)) leaks.push("update.ts doesn't run the swap as bash -c from swapArgs");
  if (/\btmpdir\b/.test(main)) leaks.push("main.ts names the temporary folder");
  const run = main.slice(main.indexOf("async function runInTerminal"), main.indexOf("async function runInTerminal") + 2000);
  if ((run.match(/writeScript\(runDir\(\),/g) ?? []).length < 2 || /writeFileSync/.test(run)) leaks.push("runInTerminal doesn't write both scripts with writeScript in runDir()");
  if (!/oldScripts\(runDir\(\)\)/.test(main)) leaks.push("oldScripts doesn't sweep runDir()");
  if (!/const runDir = \(\) => join\(app\.getPath\("userData"\), "run"\)/.test(main)) leaks.push("runDir isn't under userData");
  if (!/mkdtempSync\(join\(app\.getPath\("userData"\), "report-"\)\)/.test(main)) leaks.push("the problem report isn't built in a new folder under userData");
  return leaks;
}

test("The update swap, a sign-in script and a problem report are never written into the temporary folder", () => {
  const read = (f: string) => readFileSync(join(import.meta.dirname, "../src", f), "utf8");
  assert.deepEqual(tempLeaks(read("update.ts"), read("main.ts")), []);
});

test("A liner-code link refused for its .. is never opened as a command-line folder", () => {
  const anyDir = () => true;
  assert.equal(extractLaunchTarget(["Liner Code.exe", "liner-code:../../../../../../Users/v/Downloads/evil"], "/Users/v", anyDir, 1), null);
  assert.equal(extractLaunchTarget(["Liner Code.exe", "liner-code://../../../../Users/v/Downloads/evil"], "/Users/v", anyDir, 1), null);
  assert.equal(extractLaunchTarget(["Liner Code.exe", "LINER-CODE://x/../../evil"], "/workspace", anyDir, 1), null);
  // A folder you typed still opens as one.
  assert.deepEqual(extractLaunchTarget(["Liner Code.exe", "project-a"], "/workspace", anyDir, 1), { kind: "project", path: "/workspace/project-a" });
});

test("Only a packaged copy that isn't a test copy claims liner-code links", () => {
  assert.equal(claimsScheme({ packaged: false }), false, "npm run app:dev would hand links to bare Electron");
  assert.equal(claimsScheme({ packaged: true, home: "/tmp/lc-test" }), false, "a copy under LINER_HOME");
  assert.equal(claimsScheme({ packaged: true }), true);
  assert.equal(claimsScheme({ packaged: true, home: "" }), true);
});

test("The Windows uninstaller gives liner-code links back, so none points at a Liner Code that's gone", () => {
  const nsi = readFileSync(new URL("../../scripts/windows/liner-code.nsi", import.meta.url), "utf8");
  const uninstall = nsi.slice(nsi.indexOf('Section "Uninstall"'), nsi.indexOf("SectionEnd", nsi.indexOf('Section "Uninstall"')));
  assert.ok(uninstall.includes('DeleteRegKey HKCU "Software\\Classes\\liner-code"'), uninstall);
});

test("The shell reads the releases repository and a Team ID by the same rules as the engine", async () => {
  const { repoName, teamIn } = await import("../../contracts/src/index.ts");
  // The engine always took github:o/n; the shell's own parser left Help's GitHub item off for it.
  assert.equal(repoName("github:o/n"), "o/n");
  assert.equal(repoName("o/n"), "o/n");
  assert.equal(repoName({ url: "git+https://github.com/o/n.git" }), "o/n");
  assert.equal(repoName("https://gitlab.com/o/n"), undefined);
  assert.equal(teamIn("TeamIdentifier=AB12CD34EF\n"), "AB12CD34EF");
  assert.equal(teamIn("TeamIdentifier=not set\n"), undefined);
  // One copy of each, in contracts: the shell keeps none of its own.
  const shell = ["signed.ts", "main.ts"].map((f) => readFileSync(join(import.meta.dirname, "../src", f), "utf8")).join("\n");
  assert.doesNotMatch(shell, /function teamIn|github\\\.com\[:\/\]/);
});

test("An engine refused because another holds its folder is not started again, and the shell says why", { timeout: 20_000 }, async () => {
  const home = mkdtempSync(join(tmpdir(), "lc-held-"));
  process.env.LINER_HOME = home;
  const { Engine } = await import("../src/engine.ts");
  const { HOME_HELD } = await import("../../contracts/src/index.ts");
  const script = join(home, "engine.mjs");
  const starts = join(home, "starts");
  writeFileSync(script, `import { appendFileSync } from "node:fs"; appendFileSync(${JSON.stringify(starts)}, "x"); console.error("[engine] Another Liner Code engine (pid 42) is using /x. Quit it, or set LINER_HOME."); process.exit(${HOME_HELD});\n`);
  const e = new Engine();
  const said = await new Promise<string>((resolve) => {
    e.onFail = resolve;
    e.start({ engine: script, ui: home }, { PATH: process.env.PATH }, {});
  });
  assert.equal(said, "Another Liner Code engine (pid 42) is using /x. Quit it, or set LINER_HOME.");
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(readFileSync(starts, "utf8"), "x", "started once, not again");
  void e.stop();
});

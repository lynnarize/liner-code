/*
  A tool installed while the app runs, on a computer that had none: the engine's PATH holds the folder its installer makes before
  that folder is there, the Install command needs no Node, and the Terminal it runs in says it is done only when it is. Run with
  `npm test -w desktop`.
*/
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "../../engine/test/temp.ts";
import { join } from "node:path";
import { test } from "node:test";
import { which } from "../../engine/src/exec.ts";
import { loginEnvironment } from "../src/engine.ts";
import { cmdScript, shellScript } from "../src/terminal-script.ts";

const mac = { skip: process.platform === "win32" ? "a shell's rc files aren't Windows'" : false };

test("A folder a tool's installer will make is on the PATH before it exists, so the tool is found without quitting the app", mac, async () => {
  const home = mkdtempSync(join(tmpdir(), "lc-path-"));
  const before = { ...process.env };
  Object.assign(process.env, { HOME: home, ZDOTDIR: home, SHELL: "/bin/zsh", PATH: "/usr/bin:/bin" });
  try {
    const env = await loginEnvironment();
    const path = env.PATH!.split(":");
    for (const dir of [".local/bin", ".opencode/bin", ".grok/bin"]) {
      assert.ok(path.includes(join(home, dir)), `${dir} is left out because it isn't there yet`);
      // After the person's own folders, so their copy of a tool is the one that runs.
      assert.ok(path.indexOf(join(home, dir)) > path.indexOf("/usr/bin"));
    }
    assert.equal(which("cursor-agent", env), null);
    mkdirSync(join(home, ".local/bin"), { recursive: true });
    writeFileSync(join(home, ".local/bin/cursor-agent"), "#!/bin/sh\n", { mode: 0o755 });
    assert.equal(which("cursor-agent", env), join(home, ".local/bin/cursor-agent"));
  } finally {
    for (const k of ["HOME", "ZDOTDIR", "SHELL", "PATH"]) if (before[k] === undefined) delete process.env[k];
      else process.env[k] = before[k];
  }
});

/** What the Terminal shows of a command, the script run by the shell that opens it, without anyone's rc files. */
const terminal = (command: string, home = mkdtempSync(join(tmpdir(), "lc-term-"))) => {
  const r = spawnSync("/bin/zsh", ["-f", "-c", shellScript(command).replace(/^clear$/m, "")], { encoding: "utf8", env: { HOME: home, ZDOTDIR: home, PATH: "/usr/bin:/bin" } });
  return `${r.stdout}${r.stderr}`;
};
const DONE = /Done\. You can close this window/;
const STOPPED = /That stopped before it was done\. The lines above say why\./;

test("A command that fails in the Terminal is never said to be done, nor is a download that never came", { skip: mac.skip || spawnSync("/bin/zsh", ["-c", "true"]).status !== 0 }, () => {
  for (const bad of ["false", "npm-that-is-not-here install -g x && x login", "false | cat"]) {
    const said = terminal(bad);
    assert.match(said, STOPPED, `${bad} is said to be done`);
    assert.doesNotMatch(said, DONE);
  }
  const said = terminal(`printf "%s" "it's in" | cat`);
  assert.match(said, DONE);
  assert.doesNotMatch(said, STOPPED);
  assert.match(said, /Liner Code runs:.* printf "%s" "it's in" \| cat/, "what it runs isn't shown as it is");
});

test("On Windows the last line goes by how the command ended", () => {
  const s = cmdScript("npm install -g @openai/codex && codex login").split("\r\n");
  const at = s.indexOf('cmd /d /s /c "npm install -g @openai/codex && codex login"');
  // Read at once: any line between would leave its own.
  assert.equal(s[at + 1], 'set "r=%errorlevel%"');
  assert.ok(s.some((l) => l.startsWith('if "%r%"=="0" echo Done.')) && s.some((l) => l.startsWith('if not "%r%"=="0" echo That stopped')));
  assert.ok(s.includes("echo Liner Code runs: npm install -g @openai/codex ^&^& codex login"));
});

test("The sign-in after an install finds the tool in the folder its script just made", { skip: mac.skip || spawnSync("/bin/zsh", ["-c", "true"]).status !== 0 }, () => {
  const home = mkdtempSync(join(tmpdir(), "lc-term-"));
  const make = "mkdir -p $HOME/.local/bin && printf '#!/bin/sh\\necho signed in $1' > $HOME/.local/bin/newtool && chmod +x $HOME/.local/bin/newtool";
  assert.match(terminal(`${make} && PATH="$PATH:$HOME/.local/bin" newtool now`, home), /signed in now[\s\S]*Done\./);
});

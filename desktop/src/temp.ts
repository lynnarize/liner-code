/*
  The sign-in scripts runInTerminal writes (main.ts), which can't remove themselves before Terminal has read them: where
  they go and how they are taken away again. They used to go in the temporary folder, which any agent may write (Codex's
  sandbox keeps it open, and Auto lets temp work go ahead), so one could swap its own commands into a script in the gap
  before Terminal read it. Now they go in a folder of the app's own that only you can write.
*/
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** A sign-in script's name, as runInTerminal makes it: liner-<8 hex>.command (.cmd on Windows). */
const SCRIPT = /^liner-[0-9a-f]{8}\.(command|cmd)$/;

/** Writes a new script `name` in `dir` (made only you can use it), never through anything already at that name. */
export function writeScript(dir: string, name: string, text: string) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, name);
  writeFileSync(file, text, { flag: "wx", mode: 0o700 });
  return file;
}

/** Sign-in scripts in `dir` a day old or more: Terminal read them long ago. Nothing else there is touched. */
export function oldScripts(dir: string, now = Date.now()) {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const n of names) {
    if (!SCRIPT.test(n)) continue;
    const f = join(dir, n);
    try {
      if (now - statSync(f).mtimeMs > 86_400_000) rmSync(f, { force: true });
    } catch {
      // gone already
    }
  }
}

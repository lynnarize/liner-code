/*
  Where `liner` is, and a launcher for a computer that has a desktop.

  A global npm prefix is often not on the PATH a desktop's terminal starts with, so `liner start` and `liner status` say the
  full path liner runs from and, when this shell's PATH doesn't reach it, the one line that fixes that.

  `liner desktop` writes a freedesktop launcher (~/.local/share/applications/liner.desktop, the Liner mark beside it) that
  opens `liner status --watch` in a terminal, and a copy on ~/Desktop when there is one, marked trusted where the desktop
  asks for that (gio) and runnable. It doesn't pin anything to a panel: no panel has a way to add a launcher from a script
  that is safe and documented (xfce4-panel's --add asks which panel in a dialog and then needs its config edited), so it
  says to drag Liner from the menu instead. `liner desktop --remove` takes away only what it wrote (marked X-Liner-Headless).
*/
import { execFile } from "node:child_process";
import { accessSync, chmodSync, constants, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";

/** A program on this PATH, or undefined. */
export function onPath(cmd: string, env: NodeJS.ProcessEnv): string | undefined {
  for (const dir of (env.PATH ?? "").split(delimiter)) {
    if (!dir) continue;
    const p = join(dir, cmd);
    try {
      accessSync(p, constants.X_OK);
      if (statSync(p).isFile()) return p;
    } catch {
      // not here
    }
  }
  return undefined;
}

const real = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};

/**
  Where this `liner` is (`self`, the script the shell started), and whether `liner` on this PATH is this one. `fix` is the
  line that puts its folder on PATH, when it isn't; none for a run from the source (a .ts), which has no `liner` to reach.
*/
export function whereLiner(self: string, env: NodeJS.ProcessEnv): { path: string; onPath: boolean; fix?: string } {
  const found = onPath("liner", env);
  const same = Boolean(found && real(found) === real(self));
  if (same || self.endsWith(".ts")) return { path: self, onPath: same };
  return { path: self, onPath: false, fix: `export PATH="${dirname(self)}:$PATH"` };
}

/** The lines `start` and `status` say about it. */
export function whereLines(w: { path: string; onPath: boolean; fix?: string }): string[] {
  if (!w.fix) return [`liner is at ${w.path}.`];
  return [`liner is at ${w.path}, which this shell's PATH doesn't reach. Fix it with:`, `  ${w.fix}`, "(add that line to ~/.bashrc to keep it for every new terminal)"];
}

/** The Liner mark: two slanted strokes on a 16-unit grid, the second in red. */
export const MARK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="128" height="128" fill="none" stroke-linecap="round" stroke-width="2">
  <path d="M3.45 13.05 7.05 2.95" stroke="#1f1f1f"/>
  <path d="M8.95 13.05 12.55 2.95" stroke="#dc3b2f"/>
</svg>
`;

/** A value for Exec=, quoted as the Desktop Entry spec says: in double quotes, with ", `, $ and \ escaped, and % doubled. */
export function execArg(s: string) {
  const quoted = /[\s"'\\`$<>~|&;*?#()]/.test(s) ? `"${s.replace(/(["`$\\])/g, "\\$1")}"` : s;
  return quoted.replace(/%/g, "%%");
}

export function desktopEntry(liner: string, icon: string) {
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Version=1.0",
    "Name=Liner",
    "Comment=Is Liner running?",
    `Exec=${execArg(liner)} status --watch`,
    `Icon=${icon}`,
    "Terminal=true",
    "Categories=Development;",
    "X-Liner-Headless=true",
    "",
  ].join("\n");
}

const where = (env: NodeJS.ProcessEnv) => {
  const home = env.HOME ?? "";
  const apps = join(env.XDG_DATA_HOME || join(home, ".local", "share"), "applications");
  return { apps, entry: join(apps, "liner.desktop"), icon: join(apps, "liner.svg"), desk: join(home, "Desktop"), copy: join(home, "Desktop", "liner.desktop") };
};

/** Whether the launcher is there already. */
export const launcherThere = (env: NodeJS.ProcessEnv) => existsSync(where(env).entry);

const ours = (file: string) => {
  try {
    return readFileSync(file, "utf8").includes("X-Liner-Headless=true");
  } catch {
    return false;
  }
};

const runQuiet = (cmd: string, args: string[], env: NodeJS.ProcessEnv) =>
  new Promise<boolean>((resolve) => execFile(cmd, args, { env, timeout: 10_000 }, (err) => resolve(!err)));

/** Writes the launcher (and the Desktop copy); returns what it did, in sentences. */
export async function addLauncher(liner: string, env: NodeJS.ProcessEnv): Promise<{ files: string[]; said: string[] }> {
  const w = where(env);
  mkdirSync(w.apps, { recursive: true });
  writeFileSync(w.icon, MARK_SVG);
  writeFileSync(w.entry, desktopEntry(liner, w.icon));
  chmodSync(w.entry, 0o755);
  const files = [w.entry, w.icon];
  const said = [`Added Liner to the applications menu (${w.entry}).`];
  const db = onPath("update-desktop-database", env);
  if (db) await runQuiet(db, [w.apps], env);
  if (existsSync(w.desk) && statSync(w.desk).isDirectory()) {
    writeFileSync(w.copy, desktopEntry(liner, w.icon));
    chmodSync(w.copy, 0o755);
    files.push(w.copy);
    const gio = onPath("gio", env);
    const trusted = gio ? await runQuiet(gio, ["set", w.copy, "metadata::trusted", "true"], env) : false;
    said.push(`Put a Liner launcher on the desktop (${w.copy})${trusted ? ", marked trusted" : gio ? "; marking it trusted didn't work, so the desktop may ask once before it runs it" : ""}.`);
  } else said.push("There's no ~/Desktop folder, so nothing was put on the desktop.");
  said.push("Nothing was pinned to a panel: drag Liner from the menu to your panel.");
  return { files, said };
}

/** Takes away what addLauncher wrote, and only that. */
export function removeLauncher(env: NodeJS.ProcessEnv): { files: string[]; said: string[] } {
  const w = where(env);
  const files: string[] = [];
  for (const f of [w.entry, w.copy]) if (ours(f)) (rmSync(f, { force: true }), files.push(f));
  if (existsSync(w.icon) && readFileSync(w.icon, "utf8") === MARK_SVG) (rmSync(w.icon, { force: true }), files.push(w.icon));
  return { files, said: [files.length ? `Removed ${files.join(", ")}.` : "There was no Liner launcher to remove."] };
}

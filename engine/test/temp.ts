/*
  The temporary folder of the tests. Hundreds of files make homes, projects and repositories, and what they left behind filled a disk
  (295,000 folders, 18 GB, in three days), so a test takes `tmpdir` from here, not from node:os: a folder of its process's own, inside
  the computer's temporary folder, which goes with everything in it when the process ends, however its tests went. One cut off by
  Ctrl+C or a time limit removes it too, and what a SIGKILL or a crash leaves is removed by a later run, a day on.
*/
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmdirSync, rmSync, statSync } from "node:fs";
import { tmpdir as systemTmpdir } from "node:os";
import { join } from "node:path";

/** The computer's own temporary folder, for a test of what the app itself does there. Whoever makes something in it removes it. */
export { systemTmpdir };

const DAY = 24 * 60 * 60_000;
/** The folders made here, each with the folder that holds every test process's. */
const made: { dir: string; all: string }[] = [];

const running = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // Another person's process says EPERM: it runs.
    return (e as NodeJS.ErrnoException).code !== "ESRCH";
  }
};

function remove(dir: string) {
  const gone = () => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  try {
    gone();
  } catch {
    try {
      // A folder a test locked on purpose is opened first. -P and no -L: a link in it is never followed out of it.
      if (process.platform !== "win32") spawnSync("/bin/chmod", ["-R", "-P", "u+rwx", dir], { stdio: "ignore" });
      gone();
    } catch {
      // What still can't be removed is no fault of what was tested; the sweep tries again.
    }
  }
}

/** What test processes that died hard left: a folder is named for its process, and one that still runs, or ended today, keeps its own. */
function sweep(all: string) {
  for (const name of readdirSync(all)) {
    const pid = Number(/^(\d+)-/.exec(name)?.[1]);
    if (!pid || running(pid)) continue;
    const dir = join(all, name);
    try {
      if (Date.now() - statSync(dir).mtimeMs > DAY) remove(dir);
    } catch {
      // Another test process removed it first.
    }
  }
}

function own(parent: string) {
  // One folder holds them all, so the sweep never lists a temporary folder with thousands of other things in it.
  const all = join(parent, "lc-tests");
  for (let tries = 0; ; tries++) {
    try {
      mkdirSync(all, { recursive: true });
      const dir = mkdtempSync(join(all, `${process.pid}-`));
      made.push({ dir, all });
      sweep(all);
      return dir;
    } catch (e) {
      // The last process to end removed `all` between the two lines.
      if ((e as NodeJS.ErrnoException).code !== "ENOENT" || tries >= 20) throw e;
    }
  }
}

function clean() {
  for (const { dir, all } of made) {
    remove(dir);
    try {
      rmdirSync(all);
    } catch {
      // Other test processes still have theirs in it.
    }
  }
}
process.on("exit", clean);
// Last of all that runs as the process ends: the app saves some files then (an add-on's storage), which would make a folder again.
process.on("newListener", (event, listener) => {
  if (event !== "exit" || listener === clean) return;
  // Told before the other is added, so ours moves behind it just after, and is never away in between.
  queueMicrotask(() => process.off("exit", clean).on("exit", clean));
});
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
  process.once(signal, () => {
    clean();
    // A listener takes away the signal's own end, so it is sent again, unless someone else here (node:test) ends the process on it.
    if (process.listenerCount(signal) === 0) process.kill(process.pid, signal);
  });

let usual: string | undefined;
let short: string | undefined;
/** This test process's own temporary folder. */
export const tmpdir = () => (usual ??= own(systemTmpdir()));
/** The same under /tmp where there is one: a socket's path has to stay short, and macOS's own temporary folder is long. */
export const shortTmpdir = () => (short ??= own(existsSync("/tmp") ? "/tmp" : systemTmpdir()));

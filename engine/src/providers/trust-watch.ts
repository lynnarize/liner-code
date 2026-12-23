/*
  Watches the files a folder's trust covers (claude-trust.ts) while a process that loaded them runs. Claude Code watches its settings
  files itself: about a second after one is written it takes up the new hooks, and runs the ConfigChange one among them at once
  (2.1.354, seen), with no message sent and nobody asked. A watch here says so in some twenty milliseconds, so what the change brings
  can be switched off before that. It only says that something changed: whether it matters is claude-trust.ts's to tell.

  A file that is a link, or lies in a folder that is one, changes where it leads, which a watch on the link says nothing of: each place
  a link leads to is watched too, and each link on the way there.
*/
import { existsSync, lstatSync, readdirSync, readlinkSync, watch, type FSWatcher } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { trustPlaces } from "./claude-trust.ts";

/** Once more this long after the last sign of a change: a file is written in steps, and the last may come with no word of its own. */
const SETTLE_MS = 120;
/** How often it looks by itself where the system can't watch a folder (too many watches, a network disk). */
const LOOK_MS = 400;
/** The most names looked at for links in one go: past it a watch by the clock covers the rest. */
const NAMES_MAX = 5000;

/** Calls `changed` at each sign that a file `cwd`'s trust covers changed, a few more times than there were changes. Ends with what it returns. */
export function watchTrust(cwd: string, dirs: string[], changed: () => void): () => void {
  /** By folder: whether what lies deeper in it counts too, and the names in it that matter, all of them when none are said. */
  type Want = { deep: boolean; names?: Set<string> };
  const on = new Map<string, { w: FSWatcher; deep: boolean }>();
  let want = new Map<string, Want>();
  let over = false;
  let later: NodeJS.Timeout | undefined;
  let look: NodeJS.Timeout | undefined;
  const byClock = () => {
    look ??= setInterval(() => !over && changed(), LOOK_MS);
    look.unref();
  };
  const say = () => {
    if (over) return;
    changed();
    clearTimeout(later);
    later = setTimeout(() => !over && (arm(), changed()), SETTLE_MS);
    later.unref();
  };
  const add = (dir: string, deep: boolean, names?: string[]) => {
    const had = want.get(dir);
    const all = (had && !had.names) || !names;
    want.set(dir, { deep: deep || Boolean(had?.deep), ...(all ? {} : { names: new Set([...(had?.names ?? []), ...names!]) }) });
  };
  let left = 0;
  /** `path` where it is a link: each step of the way is watched by its name, and the end of it. Its end, or undefined for no link. */
  const follow = (path: string): string | undefined => {
    let at = path;
    for (let i = 0; i < 40; i++) {
      let to: string;
      try {
        if (!lstatSync(at).isSymbolicLink()) break;
        to = readlinkSync(at);
      } catch {
        // Nothing there yet: its coming is seen by its name.
        break;
      }
      at = resolve(dirname(at), to);
      add(dirname(at), false, [basename(at)]);
    }
    return at === path ? undefined : at;
  };
  /** Everything under a folder, links followed, for the links in it: a watch goes as deep as the folder does and no further. */
  const walk = (dir: string, seen: Set<string>) => {
    if (seen.has(dir) || seen.size > 200) return;
    seen.add(dir);
    let list;
    try {
      list = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of list) {
      if (--left < 0) return byClock();
      const at = join(dir, d.name);
      if (d.isDirectory()) walk(at, seen);
      if (!d.isSymbolicLink()) continue;
      const end = follow(at);
      if (end && isFolder(end)) (add(end, true), walk(end, seen));
    }
  };
  // The folders themselves for .claude and .mcp.json coming and going, .claude for its settings, and what it keeps by the folder. Not
  // all of .claude in one: Claude Code's worktrees are in there, each a checkout of its own.
  const { folders, names } = trustPlaces(cwd, dirs);
  function arm() {
    if (over) return;
    want = new Map();
    left = NAMES_MAX;
    for (const f of folders) {
      add(f, false, names);
      const own = join(f, ".claude");
      follow(join(f, ".mcp.json"));
      const at = follow(own) ?? own;
      add(at, false);
      for (const n of ["settings.json", "settings.local.json"]) follow(join(at, n));
      for (const n of ["skills", "commands", "agents"]) {
        const sub = follow(join(at, n)) ?? join(at, n);
        add(sub, true);
        walk(sub, new Set());
      }
    }
    for (const [dir, x] of on) if (!want.has(dir) || !existsSync(dir) || (want.get(dir)!.deep && !x.deep)) (x.w.close(), on.delete(dir));
    for (const [dir, { deep }] of want) {
      if (on.has(dir) || !existsSync(dir)) continue;
      try {
        const w = watch(dir, { recursive: deep, persistent: false }, (_, name) => {
          // A folder gone and made again (a checkout does that) is another one: what is watched is looked at anew.
          const only = want.get(dir)?.names;
          if (only && name !== null && !only.has(String(name).split(/[\\/]/)[0])) return;
          arm();
          say();
        });
        w.on("error", () => {
          w.close();
          if (on.get(dir)?.w === w) on.delete(dir);
          byClock();
          say();
        });
        on.set(dir, { w, deep });
      } catch {
        byClock();
      }
    }
  }
  arm();
  return () => {
    over = true;
    clearTimeout(later);
    clearInterval(look);
    for (const x of on.values()) x.w.close();
    on.clear();
  };
}

const isFolder = (p: string) => {
  try {
    return lstatSync(p).isDirectory();
  } catch {
    return false;
  }
};

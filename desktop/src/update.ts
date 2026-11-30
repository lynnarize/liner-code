/*
  Puts a downloaded Liner Code in place of this one. The engine downloads and checks a release
  into <home>/updates and writes ready.json; this checks it again (where it is, its bundle id, that
  it's newer, and that its signature still holds: signed.ts; one that doesn't check out is dropped there, for the engine to
  say so), then hands the swap to a small script (swap.ts) that waits for this app to quit, moves the
  old copy aside, moves the new one in (putting the old one back if that fails, and leaving why
  for the engine to show) and, for a restart, opens it. An app can't replace its own bundle while
  it runs, so the script outlives it.
*/
import { spawn } from "node:child_process";
import { dirname } from "node:path";
import { app } from "electron";
import { waiting } from "./signed.ts";
import { swapArgs } from "./swap.ts";

/** This app's bundle ("/Applications/Liner Code.app"), or null when it runs from the repo. */
export function bundlePath() {
  if (!app.isPackaged || process.platform !== "darwin") return null;
  const b = dirname(dirname(dirname(app.getPath("exe"))));
  return b.endsWith(".app") ? b : null;
}

/** The update waiting in `home`: one to put in, why one waiting didn't check out (it's dropped: signed.ts waiting), or nothing. */
export function staged(home: string) {
  const bundle = bundlePath();
  if (!bundle || !home) return null;
  const w = waiting(home, bundle, app.getVersion());
  return w && "path" in w ? { ...w, bundle } : w;
}

/** Starts the swap ("started"; the caller quits the app right after), or says there was none, or one that didn't check out. */
export function install(home: string, reopen: boolean): "started" | "refused" | "none" {
  const s = staged(home);
  if (!s) return "none";
  if ("refused" in s) return "refused";
  const env = Object.entries(process.env).flatMap(([k, v]) => (k.startsWith("LINER_") && v ? ["--env", `${k}=${v}`] : []));
  spawn("/bin/bash", swapArgs(process.pid, s, reopen, env), { detached: true, stdio: "ignore" }).unref();
  return "started";
}

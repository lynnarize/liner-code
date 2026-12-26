/*
  A watch's check, run (bot-wakes.ts): the person's command, with no shell, in the project it is about. It never does more there than
  the bot's own work may: work changes files only in a copy of its own, so on a Mac the check runs where it can't write in the
  project's folder or in Liner's own (the system's sandbox holds it, and what it starts too). Elsewhere there is no such hold, and
  the command does what it says.

  Test now is the same run, once, on the person's press: it says what it printed and whether that would wake the bot, and nothing
  is noted, counted or woken.
*/
import { existsSync, realpathSync } from "node:fs";
import type { CheckTest } from "../../contracts/src/index.ts";
import { sandboxed } from "./dsh-hosts.ts";
import { runBounded, type RunResult } from "./exec.ts";

export type CheckRun = (cmd: string, args: string[], o: { cwd?: string; env?: NodeJS.ProcessEnv; timeout: number; maxBuffer?: number; /** Folders the check may read and not write, and the one in them that is its bot's own, which it may. */ keep?: string[]; own?: string }) => Promise<RunResult>;

const quoted = (s: string) => `"${s.replace(/(["\\])/g, "\\$1")}"`;
/** The sandbox's rules: everything as the person could, but no write under these folders, by the path they really have. */
export function keepProfile(folders: string[], own?: string) {
  const paths = (list: string[]) => list.flatMap((f) => {
    if (!existsSync(f)) return [];
    try {
      return [...new Set([f, realpathSync(f)])];
    } catch {
      return [f];
    }
  });
  const under = (list: string[]) => list.map((f) => `(subpath ${quoted(f)})`).join(" ");
  const real = paths(folders);
  const mine = own ? paths([own]) : [];
  // The last rule that fits is the one that holds.
  return real.length ? `(version 1)\n(allow default)\n(deny file-write* ${under(real)})${mine.length ? `\n(allow file-write* ${under(mine)})` : ""}` : undefined;
}

/** Runs a check's command, held to reading in `keep` where this computer can hold it. */
export const runCheck: CheckRun = (cmd, args, { keep, own, ...o }) => {
  const profile = keep?.length && sandboxed() ? keepProfile(keep, own) : undefined;
  return profile ? runBounded("/usr/bin/sandbox-exec", ["-p", profile, cmd, ...args], o) : runBounded(cmd, args, o);
};

/** Whether a check failed as it tried to write where it may only read, by the system's own words. Only where the hold is. */
export const cantWrite = (r: Pick<RunResult, "code" | "stdout" | "stderr">, held = sandboxed()) => held && r.code !== 0 && /operation not permitted|read-only file system|permission denied|cannot lock ref|unable to create/i.test(`${r.stderr}\n${r.stdout}`);
export const CANT_WRITE = "A check can read the project and not change it: use git ls-remote in place of git fetch.";

/** Test now, in words: what the check printed, or how it failed. */
export function testOf(r: RunResult, seconds: number, nothing: (out: string) => boolean, max = 600): CheckTest {
  const cut = (s: string) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
  if (r.code !== 0) return { ok: false, said: cut([(r.stderr || r.stdout).trim() || `It ended with exit code ${r.code}.`, cantWrite(r) ? CANT_WRITE : ""].filter(Boolean).join(" ")), wakes: false, seconds };
  const out = r.stdout.trim();
  return { ok: true, said: cut(out), wakes: !nothing(out), seconds };
}

/** How long a watch that ends at its first report waits before its next look, after `looks` of them: its minutes, then doubled each time, to four hours. */
export const watchWait = (minutes: number, looks: number) => Math.min(Math.max(240, minutes), minutes * 2 ** Math.min(Math.max(0, looks - 1), 10));

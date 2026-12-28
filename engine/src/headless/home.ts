/*
  Where Liner headless keeps its files: ~/.liner-headless unless LINER_HOME says otherwise, so a desktop Liner Code on the
  same computer (~/.liner-code) is never touched. Everything here that holds a key is written readable by its owner alone.
    pairing.json   the Mac it reports to: its door's address, this computer's id and key
    config.json    what the Mac last said it may use, without the keys
    keys.json      the endpoints' keys, unless the Mac turned "Keep keys on that computer" off (plain, not encrypted)
    headless.json  the daemon's port, local token and pid, for the CLI
    outbox.jsonl   events not yet kept by the Mac; reporter.json the last seq it kept and the commands already run
    runners/       the agent tools fetched on demand (OpenCode, Claude Code's own binary)
    refused.json   which keys their services turned away (go.ts keepRefusals), each as a hash
    go.json        the Go model the person last picked for a session here
    jobs/          scripts run step by step, each step's end written down (jobs.ts)
    daemon.log     what the daemon says
*/
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const homeOf = (env: NodeJS.ProcessEnv = process.env) => env.LINER_HOME || join(homedir(), ".liner-headless");

export const filesOf = (home: string) => ({
  pairing: join(home, "pairing.json"),
  config: join(home, "config.json"),
  keys: join(home, "keys.json"),
  daemon: join(home, "headless.json"),
  outbox: join(home, "outbox.jsonl"),
  reporter: join(home, "reporter.json"),
  runners: join(home, "runners"),
  log: join(home, "daemon.log"),
  refused: join(home, "refused.json"),
  goFirst: join(home, "go.json"),
  /** The package `liner update` (or Update in Liner Code, over SSH) last installed: its version and SHA-256. */
  installed: join(home, "installed.json"),
  /** OpenCode's own sign-ins (the Go key), in its data folder under the runners (runners.ts opencodeAuth). */
  goAuth: join(home, "runners", "opencode-home", "data", "opencode", "auth.json"),
});

/** The Mac this computer reports to. `unpaired`: the Mac turned the key away (401), with when and why. */
export type Pairing = { to: string; computerId: string; key: string; name: string; pairedAt: number; unpaired?: string };
/** What the CLI needs to reach the daemon. */
export type DaemonFile = { port: number; token: string; pid: number; startedAt: number };

/**
  The home, made (or set) readable by its owner alone. The agents here run as the same user and can still read it: this keeps
  other users of the computer out, not them (docs/HEADLESS.md says so).
*/
export function privateHome(home: string) {
  mkdirSync(home, { recursive: true, mode: 0o700 });
  chmodSync(home, 0o700);
  return home;
}

/** Writes a file whole, readable by its owner alone, from the first byte: a key never sits in a file others may read. */
export function writePrivate(file: string, text: string) {
  privateHome(join(file, ".."));
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, text, { mode: 0o600 });
  // A file left by an earlier run keeps its mode through writeFileSync: set again.
  chmodSync(tmp, 0o600);
  renameSync(tmp, file);
}

export function readJson<T>(file: string): T | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return undefined;
  }
}

export const writeJson = (file: string, value: unknown) => writePrivate(file, `${JSON.stringify(value, null, 2)}\n`);

export const readPairing = (home: string) => {
  const p = readJson<Pairing>(filesOf(home).pairing);
  return p && typeof p.to === "string" && typeof p.key === "string" && typeof p.computerId === "string" ? p : undefined;
};

/** Forgets the Mac: its pairing, the keys it gave, and the events it would have been sent. Sessions stay. */
export function forgetPairing(home: string) {
  const f = filesOf(home);
  for (const file of [f.pairing, f.keys, f.config, f.outbox, f.reporter, f.goAuth, f.refused, f.goFirst]) rmSync(file, { force: true });
}

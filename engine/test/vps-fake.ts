/*
  A stand-in for `ssh` and `ssh-keyscan` and the server they reach, for the tests of a server added with its password (vps.test.ts). Not a
  test file itself. It writes down every call with its arguments and the names in its environment, asks for the password through SSH_ASKPASS
  as a real ssh does, takes a key that is in that account's authorized_keys here, and runs what the accounts may run with `sh`, in a home of
  their own. What is for root's shell (scripts.ts) is never run: it is answered from `cfg.root`, by what the script is for.
*/
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type Cfg = {
  passwords: Record<string, string>;
  /** What the server asks with, before each password; the last is said again. */
  prompts?: string[];
  /** What it says and fails with, for every sign-in. */
  says?: string;
  keysOnly?: boolean;
  /** Accounts it lets nobody in as. */
  barred?: string[];
  uid?: string;
  sudo?: "free" | "asks";
  /** The key it shows, and whether it shows any. */
  hostKey?: string;
  /** Answers for root's shell, by a word of the script. */
  root?: Record<string, string>;
  /** Each connection with this word in its script drops. */
  drops?: string;
  /** What the account's shell runs whatever it is told, for one that is let in and may do nothing. */
  shell?: string;
  /** What of Git and the like it has none of. */
  missing?: string;
  /** What the account's own `sh` finds first on its PATH. */
  bin?: string;
};
export const HOST_KEY = "AAAAC3NzaC1lZDI1NTE5AAAAIB4zGzVzAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

export function fakeVps(root: string, first: Cfg) {
  const bin = join(root, "fake-bin");
  const dir = join(root, "fake-server");
  for (const d of [bin, dir]) mkdirSync(d, { recursive: true });
  const node = process.execPath;
  writeFileSync(
    join(bin, "ssh"),
    `#!${node}
const fs = require("fs"), path = require("path"), { spawnSync } = require("child_process");
const dir = ${JSON.stringify(dir)};
const cfg = JSON.parse(fs.readFileSync(path.join(dir, "cfg.json"), "utf8"));
const args = process.argv.slice(2);
const dd = args.indexOf("--"), opts = args.slice(0, dd), target = args[dd + 1], remote = args.slice(dd + 2);
const user = target.split("@")[0], home = path.join(dir, user);
fs.mkdirSync(home, { recursive: true, mode: 0o700 });
const opt = (k) => { for (let i = 0; i < opts.length; i++) if (opts[i] === "-o" && opts[i + 1].startsWith(k + "=")) return opts[i + 1].slice(k.length + 1); };
const note = (x) => fs.appendFileSync(path.join(dir, "calls.jsonl"), JSON.stringify({ args, env: process.env, ...x }) + "\\n");
const fail = (text) => { note({ failed: text }); process.stderr.write(text + "\\n"); process.exit(255); };
if (cfg.says) fail(cfg.says);
const ways = cfg.keysOnly ? "publickey" : "publickey,password";
const conf = fs.readFileSync(opts[opts.indexOf("-F") + 1], "utf8");
if (opt("PubkeyAuthentication") === "no") {
  if (cfg.keysOnly || opt("BatchMode") !== "no") fail(target + ": Permission denied (" + ways + ").");
  const prompts = cfg.prompts || [target + "'s password: "];
  const answers = prompts.map((p) => spawnSync(process.env.SSH_ASKPASS, [p], { encoding: "utf8" }).stdout.replace(/\\n$/, ""));
  if (answers.at(-1) !== cfg.passwords[user]) fail(target + ": Permission denied (" + ways + ").");
} else {
  const key = fs.readFileSync(/IdentityFile "(.*)"/.exec(conf)[1] + ".pub", "utf8").trim();
  let keys = ""; try { keys = fs.readFileSync(path.join(home, ".ssh", "authorized_keys"), "utf8"); } catch {}
  if ((cfg.barred || []).includes(user) || !keys.split("\\n").some((l) => l.startsWith(key))) fail(target + ": Permission denied (" + ways + ").");
}
const input = fs.readFileSync(0, "latin1");
if (cfg.drops && input.includes(cfg.drops)) fail("Connection to host closed by remote host.");
note({ remote, input });
if (cfg.shell) process.exit(spawnSync("sh", ["-c", cfg.shell], { stdio: "inherit" }).status);
const line = remote.join(" ");
if (line.startsWith("env LC_ALL=C sudo")) { const ok = cfg.sudo === "asks" && input === Buffer.from(cfg.passwords[user] + "\\n").toString("latin1"); if (!ok) process.stderr.write("Sorry, try again.\\n"); process.exit(ok ? 0 : 1); }
if (input.includes("work() {")) {
  for (const [word, says] of Object.entries(cfg.root || {})) if (input.includes(word)) { if (says.includes("account=")) { const n = /account=(\\S+)/.exec(says)[1]; fs.mkdirSync(path.join(dir, n, ".ssh"), { recursive: true, mode: 0o700 }); fs.writeFileSync(path.join(dir, n, ".ssh", "authorized_keys"), fs.readFileSync(path.join(home, ".ssh", "authorized_keys"))); } process.stdout.write(says + "\\n"); process.exit(0); }
  process.exit(3);
}
const r = spawnSync("sh", ["-s"], { input: Buffer.from(input, "latin1"), env: { HOME: home, PATH: (cfg.bin ? cfg.bin + ":" : "") + "/usr/bin:/bin" } });
let out = r.stdout.toString("latin1").replace(/LINER uid=.*/, "LINER uid=" + (user === "root" ? "0" : cfg.uid || "1000")).replace(/LINER sudo=.*\\n/, "").replace(/LINER useradd=.*\\n/, "").replace(/LINER os=.*/, "LINER os=Linux").replace(/LINER missing=.*/, "LINER missing=" + (cfg.missing || ""));
if (/LINER uid=/.test(out)) out = "LINER useradd=1\\n" + (cfg.sudo ? "LINER sudo=" + cfg.sudo + "\\n" : "") + out;
process.stdout.write(out);
process.stderr.write(r.stderr);
process.exit(r.status == null ? 1 : r.status);
`,
    { mode: 0o755 },
  );
  writeFileSync(
    join(bin, "ssh-keyscan"),
    `#!${node}
const fs = require("fs"), path = require("path");
fs.appendFileSync(${JSON.stringify(join(dir, "scans.jsonl"))}, JSON.stringify(process.argv.slice(2)) + "\\n");
const { hostKey } = JSON.parse(fs.readFileSync(${JSON.stringify(join(dir, "cfg.json"))}, "utf8"));
if (hostKey) console.log("host " + hostKey);
`,
    { mode: 0o755 },
  );
  const cfg: Cfg = { hostKey: `ssh-ed25519 ${HOST_KEY}`, ...first };
  const write = () => writeFileSync(join(dir, "cfg.json"), JSON.stringify(cfg));
  write();
  writeFileSync(join(dir, "calls.jsonl"), "");
  const lines = <T>(f: string): T[] => {
    try {
      return readFileSync(join(dir, f), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as T);
    } catch {
      return [];
    }
  };
  return { bin, dir, set: (c: Partial<Cfg>) => (Object.assign(cfg, c), write()), calls: () => lines<{ args: string[]; env: Record<string, string>; remote?: string[]; input?: string; failed?: string }>("calls.jsonl"), scans: () => lines<string[]>("scans.jsonl") };
}

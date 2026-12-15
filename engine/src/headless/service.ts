/*
  `liner service install|remove`: Liner headless brought back after the computer restarts, by the computer's own way of
  starting a person's programs, never as root and never with sudo. Liner Code on a Mac runs it when it adds an environment
  over SSH (engine/src/ssh-env.ts); a person may run it too.
    Linux, where `systemctl --user` answers: a user service (~/.config/systemd/user/liner-headless.service), enabled, not
    started (the daemon `liner start` started runs now). It starts at boot only with lingering on for the user, so
    `loginctl enable-linger` is tried, which many systems allow without sudo; without it, the service starts when the
    person signs in there.
    macOS: a LaunchAgent (~/Library/LaunchAgents/dev.linercode.headless.plist), run when the person signs in.
    Anything else: nothing, and it says so.
  It starts `liner __daemon` with this Node and this liner, LINER_HOME set, its output appended to daemon.log, as `liner start`
  does. `remove` takes away only what `install` wrote.
*/
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { filesOf } from "./home.ts";

export const UNIT = "liner-headless.service";
export const AGENT = "dev.linercode.headless";

/** How the service came out: `kind` none when this system has no way Liner uses; `linger` whether a Linux one starts at boot. */
export type ServiceResult = { kind: "systemd" | "launchd" | "none"; linger?: boolean; files: string[]; said: string };

export type ServiceIo = {
  env: NodeJS.ProcessEnv;
  /** The `liner` script (process.argv[1]) and the Node that runs it. */
  self: string;
  node?: string;
  platform?: NodeJS.Platform;
  /** How systemctl and loginctl are run; a test stands one in. */
  run?: (cmd: string, args: string[]) => Promise<{ code: number; stdout: string }>;
};

const realRun = (env: NodeJS.ProcessEnv) => (cmd: string, args: string[]) => new Promise<{ code: number; stdout: string }>((resolve) => execFile(cmd, args, { env, timeout: 20_000 }, (err, out) => resolve({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, stdout: String(out ?? "") })));
const real = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};
const homeDir = (env: NodeJS.ProcessEnv) => env.HOME || homedir();
/** A value inside systemd's double quotes: its backslashes and quotes escaped, and no line break that would end the line. */
const sdq = (s: string) => `"${s.replace(/[\r\n]/g, " ").replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function unitPath(env: NodeJS.ProcessEnv) {
  return join(env.XDG_CONFIG_HOME || join(homeDir(env), ".config"), "systemd", "user", UNIT);
}
export function agentPath(env: NodeJS.ProcessEnv) {
  return join(homeDir(env), "Library", "LaunchAgents", `${AGENT}.plist`);
}

/** The PATH the service starts with: this Node's folder first, so npm and a `#!/usr/bin/env node` find it, then the shell's. */
const pathFor = (node: string, env: NodeJS.ProcessEnv) => [dirname(node), ...(env.PATH ?? "/usr/local/bin:/usr/bin:/bin").split(":").filter(Boolean)].filter((d, i, a) => a.indexOf(d) === i).join(":");

export function unitText(o: { node: string; liner: string; home: string; path: string }) {
  return [
    "# Written by liner service install (Liner Code headless). liner service remove takes it away.",
    "[Unit]",
    "Description=Liner Code headless",
    "After=network-online.target",
    "",
    "[Service]",
    "Type=simple",
    `ExecStart=${sdq(o.node)} ${sdq(o.liner)} __daemon`,
    `Environment=${sdq(`LINER_HOME=${o.home}`)}`,
    `Environment=${sdq(`PATH=${o.path}`)}`,
    `StandardOutput=append:${filesOf(o.home).log}`,
    `StandardError=append:${filesOf(o.home).log}`,
    "Restart=on-failure",
    "RestartSec=10",
    // Exit 3 is the daemon's "not paired" (or turned away): starting it again every 10 s can't pair it, so it stays down.
    "RestartPreventExitStatus=3",
    "",
    "[Install]",
    "WantedBy=default.target",
    "",
  ].join("\n");
}

export function agentText(o: { node: string; liner: string; home: string; path: string }) {
  const s = (v: string) => `<string>${xml(v)}</string>`;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    "<dict>",
    `  <key>Label</key>${s(AGENT)}`,
    `  <key>ProgramArguments</key><array>${s(o.node)}${s(o.liner)}${s("__daemon")}</array>`,
    `  <key>EnvironmentVariables</key><dict><key>LINER_HOME</key>${s(o.home)}<key>PATH</key>${s(o.path)}</dict>`,
    // Started at sign-in only, with no KeepAlive: a daemon that ended (not paired, exit 3, or quit) isn't started again.
    "  <key>RunAtLoad</key><true/>",
    `  <key>StandardOutPath</key>${s(filesOf(o.home).log)}`,
    `  <key>StandardErrorPath</key>${s(filesOf(o.home).log)}`,
    "</dict>",
    "</plist>",
    "",
  ].join("\n");
}

export async function installService(home: string, io: ServiceIo): Promise<ServiceResult> {
  const platform = io.platform ?? process.platform;
  const run = io.run ?? realRun(io.env);
  const node = real(io.node ?? process.execPath);
  const o = { node, liner: real(io.self), home, path: pathFor(node, io.env) };
  if (platform === "linux" && (await run("systemctl", ["--user", "show-environment"])).code === 0) {
    const file = unitPath(io.env);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, unitText(o), { mode: 0o644 });
    await run("systemctl", ["--user", "daemon-reload"]);
    const enabled = await run("systemctl", ["--user", "enable", UNIT]);
    if (enabled.code !== 0) {
      rmSync(file, { force: true });
      return { kind: "none", files: [], said: "systemctl --user wouldn't enable the service, so Liner headless won't come back by itself after a restart." };
    }
    // Asked without sudo: many systems let a person turn it on for themselves, some don't, and then it starts at sign-in.
    const user = io.env.USER || io.env.LOGNAME || "";
    if (!(await lingers(run, user))) await run("loginctl", ["enable-linger", ...(user ? [user] : [])]);
    const linger = await lingers(run, user);
    return { kind: "systemd", linger, files: [file], said: linger ? "A user service: Liner headless comes back after a restart." : "A user service: Liner headless comes back when you sign in here (lingering is off, so not at boot)." };
  }
  if (platform === "darwin") {
    const file = agentPath(io.env);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, agentText(o), { mode: 0o644 });
    return { kind: "launchd", files: [file], said: "A launch agent: Liner headless comes back when you sign in here." };
  }
  return { kind: "none", files: [], said: "This computer has no user services Liner knows, so Liner headless won't come back by itself after a restart: run liner start." };
}

async function lingers(run: NonNullable<ServiceIo["run"]>, user: string) {
  const r = await run("loginctl", ["show-user", ...(user ? [user] : []), "--property=Linger"]);
  return r.code === 0 && /Linger=yes/.test(r.stdout);
}

export async function removeService(io: ServiceIo): Promise<ServiceResult> {
  const platform = io.platform ?? process.platform;
  const run = io.run ?? realRun(io.env);
  const files: string[] = [];
  const unit = unitPath(io.env);
  if (existsSync(unit)) {
    if (platform === "linux") await run("systemctl", ["--user", "disable", UNIT]);
    rmSync(unit, { force: true });
    if (platform === "linux") await run("systemctl", ["--user", "daemon-reload"]);
    files.push(unit);
  }
  const agent = agentPath(io.env);
  if (existsSync(agent)) {
    rmSync(agent, { force: true });
    files.push(agent);
  }
  return { kind: "none", files, said: files.length ? "Liner headless won't start by itself any more." : "There was no Liner service here." };
}

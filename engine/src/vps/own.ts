/*
  How Liner Code reaches the servers that were added with an address and a password (vps.ts): one SSH key of its own, made once on this
  computer, and for each server a config (`-F`) and the host key the person said yes to. Nothing of ~/.ssh is read or written for them: not the
  person's keys, their agent, their known hosts nor their settings.

  All of it is in <home>/vps, a folder only this account may enter (0700, each file 0600): liner_ed25519 with its .pub, known_hosts, a config
  for each server, and list.json, which says what each is. ssh-env.ts and servers.ts ask `args` for what to put in front of a target, from the
  moment the engine starts, so a line comes back after a restart as any other's. A password is never here.

  Where list.json is there and can't be read, nobody knows any more which targets are ours: it is put aside, nothing is swept, and a target that
  looks like one of ours is refused with why (`lost`), never handed to the person's own SSH config.
*/
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { isIP, isIPv6 } from "node:net";
import { join } from "node:path";
import { newKey } from "../instabox/ssh.ts";
import type { OwnWay } from "../ssh-env.ts";

/** One server: how it is reached, and who looks after it there. */
export type OwnServer = {
  /** What ssh, the computers and the servers call it: the account Liner Code runs as there, and the host. */
  target: string;
  host: string;
  port: number;
  /** The account the person gave, which may change the system there where `root` says so. */
  admin: string;
  root?: "root" | "sudo";
  /** The person pressed Done with their bots to live there, which waits (vps.ts done). */
  bots?: true;
  /** The run that added it: a press on Done finds it by this once the run itself is no longer kept. */
  run?: string;
};
export type HostKey = { type: string; key: string };

/** What a list that couldn't be read is called from then on. */
const ASIDE = "list.unreadable.json";
/** A user name ssh and a server can be given. */
export const okUser = (u: unknown): u is string => typeof u === "string" && /^[A-Za-z_][A-Za-z0-9_.-]{0,31}$/.test(u);

/** A server's name or address as the person typed it, with a port where one is (`host:2222`, `[2001:db8::1]:2222`); undefined for anything else. */
export function addressOf(x: unknown): { host: string; port: number } | undefined {
  if (typeof x !== "string" || x.length > 300) return undefined;
  const s = x.trim();
  const port = (p: string | undefined) => (p === undefined ? 22 : /^\d{1,5}$/.test(p) && Number(p) > 0 && Number(p) < 65_536 ? Number(p) : undefined);
  const six = /^\[([0-9A-Fa-f:.]+)\](?::(\d+))?$/.exec(s) ?? (isIPv6(s) ? [s, s, undefined] : null);
  if (six) {
    const p = port(six[2] as string | undefined);
    // An address of one network card (fe80::1%eth0) is nobody's server.
    if (!isIPv6(six[1]!) || six[1]!.includes("%") || p === undefined) return undefined;
    // One spelling for each, so the same server isn't taken for two.
    return { host: new URL(`http://[${six[1]}]`).hostname.slice(1, -1), port: p };
  }
  const m = /^([^:]+)(?::(\d+))?$/.exec(s);
  const p = port(m?.[2]);
  if (!m || p === undefined) return undefined;
  const host = m[1].toLowerCase().replace(/\.$/, "");
  if (host.length > 253 || !/^[a-z0-9]([a-z0-9_-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9_-]{0,61}[a-z0-9])?)*$/.test(host)) return undefined;
  // Numbers alone are an address, whole or not at all: 10.0.0 or 1234 is read by ssh as another one than it looks.
  if (/^(\d+|0x[0-9a-f]*)$/.test(host.split(".").at(-1)!) && !isIP(host)) return undefined;
  return { host, port: p };
}
/** The host in what ssh is given ("user@host", or an alias). */
export const hostOf = (target: string) => target.slice(target.lastIndexOf("@") + 1).replace(/^\[(.*)\]$/, "$1").toLowerCase();
/** As a person writes it. */
export const shown = (host: string, port: number) => (port === 22 ? host : isIPv6(host) ? `[${host}]:${port}` : `${host}:${port}`);

/** The host keys ssh-keyscan printed, one of each type. */
export function scanned(stdout: string): HostKey[] {
  const out: HostKey[] = [];
  for (const line of stdout.split("\n")) {
    const m = /^\S+ (ssh-ed25519|ecdsa-sha2-nistp(?:256|384|521)|ssh-rsa) ([A-Za-z0-9+/]{40,4000}={0,2})\s*$/.exec(line);
    if (m && !out.some((k) => k.type === m[1])) out.push({ type: m[1], key: m[2] });
  }
  return out;
}
/** The strongest first: ed25519, ecdsa, rsa. */
export const best = (keys: HostKey[]) => [/^ssh-ed25519$/, /^ecdsa-/, /^ssh-rsa$/].map((t) => keys.find((k) => t.test(k.type))).find(Boolean);
/** As ssh shows it: `SHA256:` and the digest without its padding. */
export const fingerprint = (k: HostKey) => `SHA256:${createHash("sha256").update(Buffer.from(k.key, "base64")).digest("base64").replace(/=+$/, "")}`;

/** A path as ssh's config reads one: in quotes, its own signs doubled. */
function quoted(path: string) {
  if (/["\\\n\r]|\$\{/.test(path)) throw new Error("Liner Code's folder has a character in its name that ssh can't be given.");
  return `"${path.replace(/%/g, "%%")}"`;
}

export class OwnSsh implements OwnWay {
  readonly dir: string;
  private servers: OwnServer[] = [];
  /** Configs written since this engine started: its folder may have moved since the last. */
  private written = new Map<string, { file: string; place: string }>();

  /** The list, or some of it, couldn't be read, and something in use may have been in what was lost. */
  private broken = false;

  constructor(home: string) {
    this.dir = join(home, "vps");
    this.broken = existsSync(join(this.dir, ASIDE));
    let text: string;
    try {
      text = readFileSync(join(this.dir, "list.json"), "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") this.broken = true;
      return;
    }
    const ok = (s: OwnServer | undefined) => Boolean(s && typeof s.target === "string" && typeof s.host === "string" && Number.isInteger(s.port) && okUser(s.admin) && okUser(s.target.slice(0, s.target.lastIndexOf("@"))));
    let all: OwnServer[] | undefined;
    try {
      const j = JSON.parse(text) as { servers?: unknown } | null;
      if (Array.isArray(j?.servers)) all = j.servers as OwnServer[];
    } catch {
      // half of it, or none
    }
    this.servers = (all ?? []).filter(ok);
    if (!all || this.servers.length !== all.length) this.broken = true;
  }

  /** Why a server of ours can't be reached: how to was in a list that can't be read. Told by its host key, or by the account's name. */
  lost(target: string): string | undefined {
    if (!this.broken || this.of(target)) return undefined;
    const host = hostOf(target);
    const ours = /^liner[2-9]?@/.test(target) || this.lines().some((l) => l.startsWith(`${host} `) || l.startsWith(`[${host}]:`));
    return ours ? `Liner Code can't read how it reaches ${host}: its list of your servers, in ${this.dir}, is damaged. Forget ${host} here, then add it again.` : undefined;
  }

  folder() {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    chmodSync(this.dir, 0o700);
    return this.dir;
  }
  private put(name: string, text: string) {
    this.folder();
    const file = join(this.dir, name);
    const tmp = `${file}.${randomBytes(4).toString("hex")}.tmp`;
    try {
      // On the disk before it takes the other's place: a power cut leaves one of the two, never half.
      const fd = openSync(tmp, "wx", 0o600);
      try {
        writeFileSync(fd, text);
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      renameSync(tmp, file);
    } finally {
      rmSync(tmp, { force: true });
    }
    return file;
  }

  /** Our public key, made the first time. */
  key(): string {
    const secret = join(this.dir, "liner_ed25519");
    try {
      const had = readFileSync(`${secret}.pub`, "utf8").trim();
      if (existsSync(secret) && /^ssh-ed25519 [A-Za-z0-9+/=]{60,80}$/.test(had)) {
        this.folder();
        chmodSync(secret, 0o600);
        return had;
      }
    } catch {
      // none yet
    }
    const k = newKey();
    this.put("liner_ed25519", k.secret);
    this.put("liner_ed25519.pub", `${k.open}\n`);
    return k.open;
  }

  /** Told as a computer or a server of ours is forgotten (vps.ts). */
  heard?: (target: string) => void;
  left(target: string) {
    this.heard?.(target);
  }

  /* ---------------------------------------------------------------- the hosts the person said yes to */

  private place(host: string, port: number) {
    return port === 22 ? host : `[${host}]:${port}`;
  }
  private lines(): string[] {
    try {
      return readFileSync(join(this.dir, "known_hosts"), "utf8").split("\n").filter(Boolean);
    } catch {
      return [];
    }
  }
  /** The host key kept for a server. */
  known(host: string, port: number): HostKey | undefined {
    const at = `${this.place(host, port)} `;
    const [type, key] = this.lines().find((l) => l.startsWith(at))?.slice(at.length).split(" ") ?? [];
    return type && key ? { type, key } : undefined;
  }
  /** The person's yes to it. */
  accept(host: string, port: number, k: HostKey) {
    const at = `${this.place(host, port)} `;
    this.put("known_hosts", `${[...this.lines().filter((l) => !l.startsWith(at)), `${at}${k.type} ${k.key}`].join("\n")}\n`);
  }

  /* ---------------------------------------------------------------- what ssh is given */

  /** ssh's arguments for one account on a server, up to the destination. */
  way(user: string, host: string, port: number): string[] {
    if (!okUser(user)) throw new Error("That isn't a user name Liner Code can give ssh.");
    this.key();
    const name = `${createHash("sha256").update(`${user}@${this.place(host, port)}`).digest("hex").slice(0, 20)}.conf`;
    const had = this.written.get(name);
    if (had && existsSync(had.file)) return ["-F", had.file];
    const file = this.put(
      name,
      [
        "# Written by Liner Code for one server of yours. Yours in ~/.ssh is not read for it.",
        "Host *",
        `HostName ${host}`,
        `Port ${port}`,
        `User ${user}`,
        `IdentityFile ${quoted(join(this.dir, "liner_ed25519"))}`,
        "IdentitiesOnly yes",
        "IdentityAgent none",
        "AddKeysToAgent no",
        `UserKnownHostsFile ${quoted(join(this.dir, "known_hosts"))}`,
        "GlobalKnownHostsFile /dev/null",
        "StrictHostKeyChecking yes",
        "CheckHostIP no",
        "UpdateHostKeys no",
        "PreferredAuthentications publickey",
        "PasswordAuthentication no",
        "KbdInteractiveAuthentication no",
        "ForwardAgent no",
        "ForwardX11 no",
        "Tunnel no",
        "PermitLocalCommand no",
        "ProxyCommand none",
        "ProxyJump none",
        "ControlMaster no",
        "ControlPath none",
        "CanonicalizeHostname no",
        "ServerAliveInterval 15",
        "ServerAliveCountMax 3",
        "",
      ].join("\n"),
    );
    this.written.set(name, { file, place: this.place(host, port) });
    return ["-F", file];
  }

  args(target: string): string[] | undefined {
    const s = this.of(target);
    return s ? this.way(target.slice(0, target.lastIndexOf("@")), s.host, s.port) : undefined;
  }

  /* ---------------------------------------------------------------- the list */

  of(target: string): OwnServer | undefined {
    return this.servers.find((s) => s.target === target);
  }
  all(): OwnServer[] {
    return this.servers.map((s) => ({ ...s }));
  }
  /** One added, or what is known of it changed. */
  keep(s: OwnServer) {
    this.servers = [...this.servers.filter((x) => x.target !== s.target), s];
    this.save();
  }
  /** Everything kept to reach one place gone: its entries, their configs and the host key. Adding it again asks about its fingerprint anew. */
  drop(host: string, port: number) {
    const place = this.place(host, port);
    const stay = this.servers.filter((s) => this.place(s.host, s.port) !== place);
    if (stay.length !== this.servers.length) {
      this.servers = stay;
      this.save();
    }
    for (const [name, w] of this.written) if (w.place === place) rmSync(w.file, { force: true }), this.written.delete(name);
    const lines = this.lines();
    const kept = lines.filter((l) => !l.startsWith(`${place} `));
    if (kept.length !== lines.length) this.put("known_hosts", kept.length ? `${kept.join("\n")}\n` : "");
  }
  private save() {
    if (this.broken && !existsSync(join(this.dir, ASIDE)) && existsSync(join(this.dir, "list.json"))) renameSync(join(this.dir, "list.json"), join(this.dir, ASIDE));
    this.put("list.json", `${JSON.stringify({ v: 1, servers: this.servers }, null, 2)}\n`);
  }

  /** Nothing in use was in what was lost, or all of that was added again since: the list counts as whole. */
  mend(targets: string[]) {
    if (!this.broken || targets.some((t) => this.lost(t))) return;
    this.broken = false;
    this.save();
    rmSync(join(this.dir, ASIDE), { force: true });
  }

  /** As the engine starts: servers nothing here uses any more go, with their configs and their host keys, and so does what a run that was cut off left. */
  sweep(used: (target: string) => boolean) {
    if (!existsSync(this.dir)) return;
    for (const f of readdirSync(this.dir)) if (f.startsWith("ask-") || f.endsWith(".tmp")) rmSync(join(this.dir, f), { recursive: true, force: true });
    if (this.broken) return;
    const stay = this.servers.filter((s) => used(s.target));
    if (stay.length !== this.servers.length) {
      this.servers = stay;
      this.save();
    }
    const places = new Set(stay.map((s) => this.place(s.host, s.port)));
    const lines = this.lines();
    const kept = lines.filter((l) => places.has(l.split(" ")[0]));
    if (kept.length !== lines.length) this.put("known_hosts", kept.length ? `${kept.join("\n")}\n` : "");
    for (const f of readdirSync(this.dir)) if (f.endsWith(".conf")) rmSync(join(this.dir, f), { force: true });
    this.written.clear();
  }
}

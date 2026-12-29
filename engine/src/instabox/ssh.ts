/*
  How Liner Code reaches an Instabox computer over SSH: a key of its own, made once in Liner's home, and a certificate for it that
  Instabox signs for one computer and an hour at most. ssh is given a config of our own for each (`-F`), so nothing of the person's
  ~/.ssh is read or written: their keys, their agent, their known hosts and their settings stay out of it, and the gateway is known by the
  authority Instabox names, never by a yes.

  What Instabox answers is checked before any of it goes into that file: a host, a user and a port of plain characters, a certificate
  that is one, for our own key. Nothing of an answer is ever on a command line. The folder is this account's alone (0700), each file 0600.
*/
import { createPublicKey, generateKeyPairSync, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { shq } from "../ssh-env.ts";
import { asRecord, BoxError, timeOf } from "./client.ts";

/** Instabox's id of a computer, the one thing of it that names files here and goes into an address. */
export const okId = (x: unknown): x is string => typeof x === "string" && /^m_[a-z2-7]{26}$/.test(x);

const ODD = "Instabox's answer on how to reach the computer isn't one Liner Code can use, so it wasn't.";
const str = (b: Buffer) => Buffer.concat([u32(b.length), b]);
const u32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};
/** The strings an SSH key or certificate starts with, in its own encoding. */
function strings(blob: Buffer, n: number): Buffer[] {
  const out: Buffer[] = [];
  for (let at = 0; out.length < n; ) {
    if (at + 4 > blob.length) throw new Error();
    const size = blob.readUInt32BE(at);
    if (size > 16_384 || at + 4 + size > blob.length) throw new Error();
    out.push(blob.subarray(at + 4, at + 4 + size));
    at += 4 + size;
  }
  return out;
}

/** A new ed25519 key as ssh keeps one, and its public half. Also for the servers added with a password (vps/own.ts). */
export function newKey(): { secret: string; open: string } {
  const { privateKey } = generateKeyPairSync("ed25519");
  const jwk = privateKey.export({ format: "jwk" }) as { d: string };
  const seed = Buffer.from(jwk.d, "base64url");
  const pub = Buffer.from((createPublicKey(privateKey).export({ format: "jwk" }) as { x: string }).x, "base64url");
  const type = Buffer.from("ssh-ed25519");
  const open = Buffer.concat([str(type), str(pub)]);
  const check = randomBytes(4);
  let inner = Buffer.concat([check, check, str(type), str(pub), str(Buffer.concat([seed, pub])), str(Buffer.from("liner-code"))]);
  for (let i = 1; inner.length % 8; i++) inner = Buffer.concat([inner, Buffer.from([i])]);
  const none = str(Buffer.from("none"));
  const file = Buffer.concat([Buffer.from("openssh-key-v1\0"), none, none, u32(0), u32(1), str(open), str(inner)]).toString("base64");
  return { secret: `-----BEGIN OPENSSH PRIVATE KEY-----\n${file.replace(/(.{70})/g, "$1\n")}\n-----END OPENSSH PRIVATE KEY-----\n`.replace(/\n\n/g, "\n"), open: `ssh-ed25519 ${open.toString("base64")}` };
}

/** What a connection takes, each part checked; undefined when any of it isn't what it should be. */
export type Way = { host: string; port: number; user: string; certificate: string; authority: string; until: number };
export function wayOf(raw: unknown, publicKey: string, now: number): Way | undefined {
  const r = asRecord(raw);
  const trust = asRecord(r?.hostTrust);
  const host = r?.host;
  const port = r?.port;
  const user = r?.username;
  if (typeof host !== "string" || host.length > 253 || !/^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/.test(host)) return undefined;
  if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65_535) return undefined;
  if (typeof user !== "string" || !/^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$/.test(user)) return undefined;
  const key = (x: unknown, types: RegExp) => {
    if (typeof x !== "string" || x.length > 32_000) return undefined;
    const m = /^([a-z0-9@.-]{1,60}) ([A-Za-z0-9+/]+={0,2})(?: [\x20-\x7e]*)?\n?$/.exec(x);
    if (!m || !types.test(m[1])) return undefined;
    try {
      const blob = Buffer.from(m[2], "base64");
      return strings(blob, 1)[0].toString("latin1") === m[1] ? { text: `${m[1]} ${m[2]}`, blob } : undefined;
    } catch {
      return undefined;
    }
  };
  const cert = key(r?.certificate, /^ssh-ed25519-cert-v01@openssh\.com$/);
  const ca = trust?.type === "ca" ? key(trust.publicKey, /^(ssh-ed25519|ecdsa-sha2-nistp(256|384|521)|ssh-rsa)$/) : undefined;
  if (!cert || !ca) return undefined;
  try {
    // For our key and no other: type, nonce, public key.
    if (!strings(cert.blob, 3)[2].equals(strings(Buffer.from(publicKey.split(" ")[1], "base64"), 2)[1])) return undefined;
  } catch {
    return undefined;
  }
  return { host, port, user, certificate: cert.text, authority: ca.text, until: Math.min(timeOf(r?.expiresAt) ?? now + 60_000, now + 86_400_000) };
}

/** A path as ssh's config reads one: in quotes, its own signs doubled. One it can't be told is refused. */
function quoted(path: string) {
  if (/["\\\n\r]|\$\{/.test(path)) throw new BoxError("other", "Liner Code's folder has a character in its name that ssh can't be given.");
  return `"${path.replace(/%/g, "%%")}"`;
}

export class Ssh {
  private dir: string;
  constructor(home: string) {
    this.dir = join(home, "instabox", "ssh");
  }

  private folder() {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    chmodSync(join(this.dir, ".."), 0o700);
    chmodSync(this.dir, 0o700);
  }
  private put(name: string, text: string) {
    const file = join(this.dir, name);
    const tmp = `${file}.${randomBytes(4).toString("hex")}.tmp`;
    writeFileSync(tmp, text, { mode: 0o600, flag: "wx" });
    renameSync(tmp, file);
    return file;
  }

  /** Our public key, made the first time. */
  key(): string {
    this.folder();
    const secret = join(this.dir, "liner_ed25519");
    const open = `${secret}.pub`;
    try {
      const had = readFileSync(open, "utf8").trim();
      if (existsSync(secret) && /^ssh-ed25519 [A-Za-z0-9+/=]{60,80}$/.test(had)) {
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

  /** The files for one way in, and ssh's arguments up to and including the destination. `as`: a second set beside the first, for the person's own Terminal. */
  take(id: string, raw: unknown, now: number, as: "" | "-terminal" = ""): { args: string[]; until: number } {
    if (!okId(id)) throw new BoxError("other", ODD);
    const way = wayOf(raw, this.key(), now);
    if (!way) throw new BoxError("other", ODD);
    const cert = this.put(`${id}${as}-cert.pub`, `${way.certificate}\n`);
    const hosts = this.put(`${id}${as}.hosts`, `@cert-authority ${way.port === 22 ? way.host : `[${way.host}]:${way.port}`} ${way.authority}\n`);
    const conf = this.put(
      `${id}${as}.conf`,
      [
        "# Written by Liner Code for one connection to an Instabox computer. Yours in ~/.ssh is not read.",
        "Host *",
        `HostName ${way.host}`,
        `Port ${way.port}`,
        `User ${way.user}`,
        `IdentityFile ${quoted(join(this.dir, "liner_ed25519"))}`,
        `CertificateFile ${quoted(cert)}`,
        "IdentitiesOnly yes",
        "IdentityAgent none",
        `UserKnownHostsFile ${quoted(hosts)}`,
        "GlobalKnownHostsFile /dev/null",
        "StrictHostKeyChecking yes",
        "UpdateHostKeys no",
        "PreferredAuthentications publickey",
        "PasswordAuthentication no",
        "KbdInteractiveAuthentication no",
        "ForwardAgent no",
        "ForwardX11 no",
        "ClearAllForwardings yes",
        "PermitLocalCommand no",
        "ProxyCommand none",
        "ControlMaster no",
        "ControlPath none",
        "CanonicalizeHostname no",
        "ServerAliveInterval 15",
        "ServerAliveCountMax 3",
        "",
      ].join("\n"),
    );
    return { args: ["-F", conf, "--", id], until: way.until };
  }

  /** The same as a line for the person's shell, with a terminal there. */
  static line(args: string[]) {
    return ["ssh", "-t", ...args].map((a) => (/^[A-Za-z0-9_./-]+$/.test(a) ? a : shq(a))).join(" ");
  }

  /** What is kept of one computer, gone. */
  drop(id: string) {
    if (!okId(id)) return;
    for (const as of ["", "-terminal"]) for (const f of [`${as}-cert.pub`, `${as}.hosts`, `${as}.conf`]) rmSync(join(this.dir, `${id}${f}`), { force: true });
  }
}

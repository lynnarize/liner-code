/*
  A stand-in for Instabox, for the tests of engine/src/instabox. Not a test file itself.

  `fakeInstabox()` is its API on 127.0.0.1, written from its public description (https://instabox.sh/docs): the account, making, looking at,
  waking, pausing, resizing and deleting a machine, certificates, leases, desktop links and the sign-in. It keeps what matters here as it
  is there: an Idempotency-Key makes a change once, reads wake nothing, a certificate, an exec and a lease wake a machine that paused by
  itself (each such wake is written down in `woken`), and one the person paused comes back by `resume` alone. Every request is kept whole,
  so a test can look for the key in it, and `next` lets a test answer one call another way. A port that is published has an address
  (`ports`), and `visit` asks it as a browser or the Mac does: with no token it is turned away and wakes nothing, with it the machine wakes. `there` puts a machine in the account that
  nobody asked for here, as one made on Instabox's own page is.

  `instaboxRig()` is that API with a machine behind it: this Mac's Servers, SshEnv, Computers and Instabox as main.ts joins them, and an `ssh`
  that takes our config (`-F`), checks that the certificate, the key and the known hosts are there, and runs the remote command here in the
  machine's home, only while the machine runs; it ends as the machine pauses, as Instabox's gateway ends its connections.
*/
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";
import type { EngineEvent, InstaboxState } from "../../contracts/src/index.ts";
import { Computers } from "../src/computers.ts";
import { Instabox, type InstaboxOptions } from "../src/instabox/boxes.ts";
import { Servers } from "../src/servers.ts";
import { SshEnv } from "../src/ssh-env.ts";
import { Store } from "../src/store.ts";
import { VERSION } from "../src/version.ts";
import { fakeSsh, tarball } from "./ssh-env-fake.ts";
import { fakeServerSsh, Owner, standInPackage, until } from "./servers-fake.ts";

export const KEY = "ibk_test_0123456789abcdefSECRET";
/** A second key of the first account's. */
export const SAME_KEY = "ibk_same_0123456789abcdefSECRET";
/** Another account's key: its workspace is another, and sees none of the first one's machines. */
export const OTHER_KEY = "ibk_other_0123456789abcdefSECRET";
const str = (b: Buffer | string) => {
  const x = Buffer.from(b as string);
  const n = Buffer.alloc(4);
  n.writeUInt32BE(x.length);
  return Buffer.concat([n, x]);
};
const pubOf = () => Buffer.from((generateKeyPairSync("ed25519").publicKey.export({ format: "jwk" }) as { x: string }).x, "base64url");
const CA = `ssh-ed25519 ${Buffer.concat([str("ssh-ed25519"), str(pubOf())]).toString("base64")}`;
/** A certificate in shape only: its type, a nonce, the key it is for, and nothing signed. */
export const certFor = (publicKey: string) => {
  const b = Buffer.from(publicKey.split(" ")[1], "base64");
  const pk = b.subarray(4 + 11 + 4);
  return `ssh-ed25519-cert-v01@openssh.com ${Buffer.concat([str("ssh-ed25519-cert-v01@openssh.com"), str(randomBytes(32)), str(pk), Buffer.alloc(40)]).toString("base64")} fake`;
};

export type Machine = { id: string; name: string; state: string; vcpus: number; memMiB: number; autoSuspendAfterSeconds: number | null; metadata: Record<string, string>; cooldownUntil: string | null; auto?: boolean; leases: Set<string>; /** The workspace it is in (org_1, the first key's, where unset). */ org?: string; /** How many looks it takes until it is ready for a connection once it runs. */ slow?: number; /** Why a check of Instabox's own locked it, with cooldownUntil. */ cooldownReason?: string; /** Its published ports, each with its access and its token. */ ports?: Map<number, { name: string; access: string; token?: string }>; createdAt: string; /** What else its answer says: a template, a CI job, a Mac's lease. */ more?: Record<string, unknown> };
export type Call = { method: string; path: string; headers: IncomingMessage["headers"]; body: string; at: number };
type Answer = { status?: number; body?: unknown; headers?: Record<string, string>; raw?: string; /** The call is done and its answer never comes. */ drop?: "before" | "after"; hang?: true; /** Its answer comes this much later (ms). */ late?: number };

export async function fakeInstabox(o: { tier?: string; /** Where it listens, for one an app started by hand asks (LINER_INSTABOX_URL); any free port where unset. */ port?: number; onState?: (m: Machine) => void; /** How a machine is really reached, for a real ssh (instabox-real-ssh.test.ts). */ connect?: (m: Machine, publicKey: string) => Record<string, unknown> } = {}) {
  const machines = new Map<string, Machine>();
  const calls: Call[] = [];
  const done = new Map<string, { status: number; body: unknown }>();
  const next: { match: (c: Call) => boolean; answer: Answer | ((c: Call) => Answer) }[] = [];
  const woken: string[] = [];
  const signIn = { codes: new Map<string, { challenge: string; redirect: string }>(), access: "", refresh: "", n: 0 };
  const me = { tier: o.tier ?? "pro", cardRequired: false, max: 500 as number, month: 1.84, /** A key may change a size. */ resizes: true, /** The key may only read. */ readOnly: false, /** What kind of workspace it is, and the most machines one page of its list has. */ kind: "personal", page: 100 };
  let made = 0;
  let theirs = 0;
  const set = (m: Machine, state: string) => {
    m.state = state;
    if (state !== "running") m.leases.clear();
    o.onState?.(m);
  };
  const shape = (m: Machine) => ({ id: m.id, orgId: m.org ?? "org_1", name: m.name, state: m.state, desiredState: m.state, spec: { vcpus: m.vcpus, memMiB: m.memMiB, persistentDiskGiB: 20 }, autoSuspendAfterSeconds: m.autoSuspendAfterSeconds, metadata: m.metadata, cooldownUntil: m.cooldownUntil, ...(m.cooldownReason ? { cooldownReason: m.cooldownReason } : {}), createdAt: m.createdAt, template: { id: "agent-browser", version: "1", digest: "sha256:0" }, runtime: { ready: m.state === "running" && !((m.slow ?? 0) > 0 && m.slow!--) }, revision: 1, ...(m.auto ? { autoSuspendedAt: new Date().toISOString() } : {}), ...m.more });
  const rests = (m: Machine) => err(409, "machine_cooldown", { retryAfterSeconds: 600, ...(m.cooldownReason ? { reason: m.cooldownReason } : {}) });
  const err = (status: number, code: string, more: Record<string, unknown> = {}) => ({ status, body: { error: { code, message: `${code} said the server`, requestId: "r", retryable: false, operationId: null, ...more } } });
  /** Changes take this long where a test says, queued and then running as they do there, and the next one ends as `fails` says. */
  const pace = { ms: 0, fails: undefined as undefined | { code: string; message?: string; retryAfterSeconds?: number } };
  const ops = new Map<string, { began: number; ms: number; machineId: string; type: string; error: unknown }>();
  const opOf = (id: string) => {
    const x = ops.get(id)!;
    const t = Date.now() - x.began;
    const state = t >= x.ms ? (x.error ? "failed" : "succeeded") : t < x.ms / 3 ? "queued" : "running";
    return { id, machineId: x.machineId, type: x.type, state, error: state === "failed" ? x.error : null };
  };
  /** A change of a machine to a state, by way of the one it is in meanwhile. */
  const op = (m: Machine, type: string, to?: string, by?: string) => {
    const id = `op_${randomBytes(6).toString("hex")}`;
    const error = pace.fails;
    pace.fails = undefined;
    ops.set(id, { began: Date.now(), ms: pace.ms, machineId: m.id, type, error });
    const was = m.state;
    const end = () => (error ? set(m, type === "create" ? "deleted" : was) : to && set(m, to), m.state === "deleted" && machines.delete(m.id));
    if (!pace.ms) end();
    else {
      if (by) set(m, by);
      setTimeout(end, pace.ms);
    }
    return { status: 202, body: opOf(id) };
  };
  const sizes = () => (me.tier === "free" ? [[4, 8192]] : [[4, 8192], [2, 4096], [8, 16384]]).map(([vcpus, memMiB]) => ({ vcpus, memMiB, persistentDiskGiB: 20 }));
  /** What uses a machine: wakes one that paused by itself, refuses one that is off or paused by hand. */
  const use = (m: Machine, by: string) => {
    if (m.state === "running") return undefined;
    if (m.cooldownUntil && Date.parse(m.cooldownUntil) > Date.now()) return rests(m);
    if (m.state !== "suspended" || !m.auto) return err(409, "machine_not_running");
    woken.push(by);
    m.auto = false;
    set(m, "running");
    return undefined;
  };
  const act = (c: Call): { status: number; body?: unknown } => {
    const url = new URL(c.path, "http://x");
    const p = url.pathname;
    if (p === "/oauth/token") {
      const f = new URLSearchParams(c.body);
      const pair = () => ({ status: 200, body: { access_token: (signIn.access = `iboa_${++signIn.n}_access`), refresh_token: (signIn.refresh = `ibor_${signIn.n}_refresh`), token_type: "Bearer", expires_in: 3600, scope: "profile" } });
      if (f.get("grant_type") === "refresh_token") return f.get("refresh_token") === signIn.refresh ? pair() : { status: 400, body: { error: "invalid_grant" } };
      const code = signIn.codes.get(f.get("code") ?? "");
      signIn.codes.delete(f.get("code") ?? "");
      return code && code.redirect === f.get("redirect_uri") && code.challenge === createHash("sha256").update(f.get("code_verifier") ?? "").digest("base64url") ? pair() : { status: 400, body: { error: "invalid_grant" } };
    }
    if (p === "/oauth/revoke") return { status: 200 };
    const signed = c.headers.authorization === `Bearer ${signIn.access}` && signIn.access;
    if (![KEY, SAME_KEY, OTHER_KEY].includes(String(c.headers["x-api-key"])) && !signed) return err(401, "invalid_key");
    const org = c.headers["x-api-key"] === OTHER_KEY ? "org_2" : "org_1";
    const mine = [...machines.values()].filter((m) => (m.org ?? "org_1") === org);
    if (p === "/v1/me") return { status: 200, body: { login: "ana", name: "Ana", userId: 1, org: { id: org, kind: me.kind, name: "Ana", tier: me.tier }, alwaysOnAllowed: me.tier !== "free", allowedSpecs: sizes(), ...(me.cardRequired ? { cardRequired: true } : {}) } };
    if (p === "/v1/usage") return { status: 200, body: { machines: mine.length, limits: { maxMachines: me.tier === "free" ? 1 : me.max, unlimited: [] }, cost: { costUSD: me.month } } };
    if (p.startsWith("/v1/operations/")) return ops.has(p.split("/")[3]) ? { status: 200, body: opOf(p.split("/")[3]) } : err(404, "not_found");
    if (p === "/v1/machines" && c.method === "GET") {
      const [k, ...v] = (url.searchParams.get("metadata") ?? "").split(":");
      const from = Number(url.searchParams.get("cursor") ?? 0);
      const to = from + Math.min(me.page, Number(url.searchParams.get("limit") ?? 50));
      const all = mine.filter((m) => !k || m.metadata[k] === v.join(":"));
      return { status: 200, body: { machines: all.slice(from, to).map(shape), nextCursor: to < all.length ? String(to) : null } };
    }
    if (me.readOnly && c.method !== "GET") return err(403, "missing_scope");
    const key = c.headers["idempotency-key"] as string | undefined;
    if (p === "/v1/machines" && c.method === "POST") {
      if (!key) return err(400, "bad_request");
      const b = JSON.parse(c.body) as Record<string, never>;
      if (me.cardRequired) return err(403, "card_required");
      if (mine.some((m) => m.name === b.name)) return err(409, "operation_conflict");
      const m: Machine = { id: `m_${"abcdefghijklmnopqrstuvwxyz".slice(0, 25)}${"abcdefghijkl"[made++]}`, name: b.name, state: "running", vcpus: b.vcpus, memMiB: b.memMiB, autoSuspendAfterSeconds: b.autoSuspendAfterSeconds || null, metadata: b.metadata, cooldownUntil: null, leases: new Set(), org, createdAt: new Date().toISOString() };
      machines.set(m.id, m);
      set(m, "creating");
      return op(m, "create", "running");
    }
    const [, , , id, what, sub] = p.split("/");
    const m = mine.find((x) => x.id === id || x.name === id);
    if (!m) return err(404, "not_found");
    if (c.method === "GET" && !what) return { status: 200, body: shape(m) };
    if (what === "activity-leases") {
      if (c.method === "DELETE") return m.leases.delete(sub), { status: 204 };
      const no = use(m, "lease");
      if (no) return no;
      m.leases.add(sub);
      return { status: 200, body: { id: sub, machineId: m.id, expiresAt: new Date(Date.now() + 300_000).toISOString() } };
    }
    if (what === "wake") return use(m, "wake") ?? { status: 200, body: shape(m) };
    if (what === "desktop") return sub ? { status: 200, body: { url: `https://dashboard.instabox.sh/desktop/${m.id}#token=abc`, expiresAt: "" } } : { status: 200, body: { installed: true, running: true } };
    if (!key) return err(400, "bad_request");
    if (what === "ports") {
      const ports = (m.ports ??= new Map());
      const url = (n: number) => `https://${n}-${m.id.slice(2)}.box.test`;
      if (c.method === "DELETE") return ports.delete(Number(sub)) ? { status: 204 } : err(404, "not_found");
      const b = JSON.parse(c.body) as { port: number; name?: string; protocol?: string; access?: string; rotateToken?: boolean };
      if (Object.keys(b).some((k) => !["port", "name", "protocol", "access", "rotateToken"].includes(k))) return err(400, "unknown_field");
      if (!Number.isInteger(b.port) || b.port < 1024 || b.port > 65_535 || [5901, 6768].includes(b.port)) return err(400, "bad_request");
      const had = ports.get(b.port);
      if (!had && ports.size >= 16) return err(429, "port_limit");
      const access = b.access ?? had?.access ?? "public";
      // The token is said by the publish that makes it alone.
      const fresh = access === "private" && (!had?.token || b.rotateToken) ? `ibp_${randomBytes(18).toString("base64url")}` : undefined;
      ports.set(b.port, { name: b.name ?? had?.name ?? `Port ${b.port}`, access, ...(access === "private" ? { token: fresh ?? had!.token } : {}) });
      return { status: had ? 200 : 201, body: { id: `pub_${randomBytes(4).toString("hex")}`, machineId: m.id, port: b.port, name: ports.get(b.port)!.name, protocol: "http", url: url(b.port), access, createdAt: new Date().toISOString(), expiresAt: null, ...(fresh ? { token: fresh, tokenUrl: `${url(b.port)}/?_token=${fresh}` } : {}) } };
    }
    if (what === "connections") {
      const no = use(m, "certificate");
      if (no) return no;
      if (m.slow) return err(503, "host_unavailable");
      const { publicKey, ttlSeconds } = JSON.parse(c.body) as { publicKey: string; ttlSeconds: number };
      return { status: 201, body: { id: "cn_1", machineId: m.id, transport: "ssh", host: "ssh.instabox.test", port: 2222, username: m.id, certificate: certFor(publicKey), expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(), hostTrust: { type: "ca", publicKey: CA, principals: ["ssh.instabox.test"] }, ...o.connect?.(m, publicKey) } };
    }
    if (c.method === "DELETE") {
      if (c.headers["x-confirm-delete"] !== m.id) return err(409, "delete_confirmation_required");
      return op(m, "delete", "deleted", "deleting");
    }
    if (c.method === "PATCH") {
      const b = JSON.parse(c.body) as Partial<Machine> & { apply?: string };
      if (b.autoSuspendAfterSeconds !== undefined) m.autoSuspendAfterSeconds = b.autoSuspendAfterSeconds || null;
      if (b.vcpus && !me.resizes) return err(400, "spec_not_allowed");
      if (b.vcpus) (m.vcpus = b.vcpus), (m.memMiB = b.memMiB!);
      if (b.apply === "restart") return set(m, "stopped"), op(m, "resize", "running", "starting");
      return { status: 200, body: shape(m) };
    }
    if (what === "resume" || what === "start") {
      if (m.cooldownUntil && Date.parse(m.cooldownUntil) > Date.now()) return rests(m);
      m.auto = false;
      return op(m, what, "running", what === "resume" ? "resuming" : "starting");
    }
    if (what === "suspend") return (m.auto = false), op(m, what, "suspended", "suspending");
    if (what === "stop") return op(m, what, "stopped", "stopping");
    return err(404, "not_found");
  };
  const net = { away: false };
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    // No internet: nothing arrives, so nothing is counted as asked either.
    if (net.away) return void req.socket.destroy();
    // Nobody's call to Instabox: the Browser of a Liner Code open beside the tests asks every port on this Mac for a page (surfaces.ts servesPage).
    if (req.method === "GET" && req.url === "/" && !req.headers["x-api-key"] && !req.headers.authorization) return void res.writeHead(404).end();
    const got: Buffer[] = [];
    req.on("data", (b: Buffer) => got.push(b));
    req.on("end", () => {
      const c: Call = { method: req.method!, path: req.url!, headers: req.headers, body: Buffer.concat(got).toString("utf8"), at: Date.now() };
      calls.push(c);
      const i = next.findIndex((n) => n.match(c));
      const n = i < 0 ? undefined : next.splice(i, 1)[0].answer;
      const other = typeof n === "function" ? n(c) : n;
      if (other?.hang) return;
      if (other?.drop === "before") return void req.socket.destroy();
      if (other?.late) return void setTimeout(() => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(act(c).body)), other.late);
      const send = (r: { status: number; body?: unknown }, h: Record<string, string> = {}, raw?: string) => res.writeHead(r.status, { "content-type": "application/json", ...h }).end(raw ?? (r.body === undefined ? "" : JSON.stringify(r.body)));
      if (other && !other.drop) return void send({ status: other.status ?? 200, body: other.body }, other.headers, other.raw);
      const key = c.headers["idempotency-key"] as string | undefined;
      const same = key ? `${key} ${c.method} ${c.path} ${c.body}` : "";
      const r = (same && done.get(same)) || act(c);
      if (same && r.status < 500) done.set(same, r as { status: number; body: unknown });
      if (other?.drop === "after") return void req.socket.destroy();
      send(r);
    });
  });
  await new Promise<void>((ok) => server.listen(o.port ?? 0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return {
    url,
    machines,
    calls,
    woken,
    me,
    pace,
    signIn,
    /** Instabox can't be reached at all, for as long as this is set. */
    set away(on: boolean) { net.away = on; },
    /** The next call that matches is answered so. */
    answer: (match: (c: Call) => boolean, answer: Answer | ((c: Call) => Answer)) => void next.push({ match, answer }),
    /** The machine pauses by itself, as it does with nothing going on. */
    idle: (m: Machine) => ((m.auto = true), set(m, "suspended")),
    set,
    /** A machine of the account's own, from before: made on Instabox's page, not here. */
    there: (as: Partial<Machine> = {}) => {
      const m: Machine = { id: `m_${"theirstheirstheirstheirst".slice(0, 25)}${"abcdefghijklmnopqrstuvwxyz"[theirs++]}`, name: "mine", state: "running", vcpus: 4, memMiB: 8192, autoSuspendAfterSeconds: 1800, metadata: {}, cooldownUntil: null, leases: new Set(), createdAt: new Date(Date.now() - 86_400_000 + theirs * 1000).toISOString(), ...as };
      machines.set(m.id, m);
      o.onState?.(m);
      return m;
    },
    /**
      A visit to a published port's address: which port of which machine it is let through to, or how it is turned away. The token comes as
      a script sends it, or in the address and then as the cookie that page leaves.
    */
    visit: (url: string, headers: Record<string, string> = {}): { status: number; location?: string; cookie?: string } | { machine: Machine; port: number } => {
      const u = new URL(url);
      const [, port, id] = /^(\d+)-([a-z0-9]+)\.box\.test$/.exec(u.host) ?? [];
      const m = machines.get(`m_${id}`);
      const p = m?.ports?.get(Number(port));
      if (!m || !p) return { status: 404 };
      const asked = u.searchParams.get("_token");
      if (p.access === "private") {
        if (asked !== null) {
          if (asked !== p.token) return { status: 403 };
          u.searchParams.delete("_token");
          return { status: 302, location: u.pathname + u.search, cookie: `__Host-instabox_port_auth=${p.token}` };
        }
        if (headers.authorization !== `Bearer ${p.token}` && !headers.cookie?.includes(`__Host-instabox_port_auth=${p.token}`)) return { status: 401 };
      }
      return use(m, "visit") ? { status: 502 } : { machine: m, port: Number(port) };
    },
    of: (method: string, re: RegExp) => calls.filter((c) => c.method === method && re.test(c.path)),
    close: () => (server.closeAllConnections(), server.close()),
  };
}
export type FakeInstabox = Awaited<ReturnType<typeof fakeInstabox>>;

export async function instaboxRig(o: { tier?: string; waits?: InstaboxOptions["waits"]; key?: boolean; livesOn?: () => number; now?: () => number; packs?: boolean; /** How often a line asks how its server is. */ pingMs?: number; platform?: NodeJS.Platform } = {}) {
  const f = fakeServerSsh();
  const h = fakeSsh();
  const stateFile = join(f.dir, "machines.json");
  const states: Record<string, string> = {};
  writeFileSync(stateFile, "{}");
  const api = await fakeInstabox({
    tier: o.tier,
    onState: (m) => {
      states[m.id] = m.state;
      writeFileSync(stateFile, JSON.stringify(states));
    },
  });
  // Our own ssh: only what our config names, only for a machine that runs, and gone as it stops running.
  writeFileSync(
    join(f.bin, "ssh"),
    `#!${process.execPath}
const fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const dir = process.env.FAKE_SSH_DIR, args = process.argv.slice(2);
fs.appendFileSync(path.join(dir, "calls.jsonl"), JSON.stringify({ args, env: process.env }) + "\\n");
const fail = (t) => { process.stderr.write(t + "\\n"); process.exit(255); };
if (args[0] !== "-F") fail("Not our config");
const conf = Object.fromEntries(fs.readFileSync(args[1], "utf8").split("\\n").filter((l) => /^[A-Z]/.test(l)).map((l) => [l.split(" ")[0], l.slice(l.indexOf(" ") + 1).replace(/^"|"$/g, "")]));
for (const f of [conf.IdentityFile, conf.CertificateFile, conf.UserKnownHostsFile]) if (!fs.existsSync(f)) fail("Permission denied (publickey).");
const id = args[args.indexOf("--") + 1], remote = args.slice(args.indexOf("--") + 2);
const runs = () => JSON.parse(fs.readFileSync(path.join(dir, "machines.json"), "utf8") || "{}")[id] === "running";
if (conf.User !== id || !runs()) fail("Connection closed by 10.0.0.1 port 2222");
const child = spawn("sh", ["-c", remote.join(" ")], { stdio: "inherit", env: { HOME: ${JSON.stringify(f.remoteHome)}, PATH: ${JSON.stringify(`${f.remoteBin}:/usr/bin:/bin`)}, USER: process.env.USER || "me", LINER_OPENCODE_RELEASES: "http://127.0.0.1:9" } });
child.on("close", (code) => process.exit(code == null ? 1 : code));
setInterval(() => { try { if (runs()) return; } catch { return; } child.kill("SIGKILL"); fail("Connection to 10.0.0.1 closed by remote host."); }, 50);
process.on("SIGTERM", () => { child.kill("SIGTERM"); process.exit(0); });
`,
    { mode: 0o755 },
  );
  // Its npm is the server's for the server's package and the headless's for the other.
  const both = `#!/bin/sh\ncase "$*" in *--prefix*) exec ${JSON.stringify(process.execPath)} ${JSON.stringify(join(h.remoteBin, "npm"))} "$@";; esac\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(join(f.remoteBin, "npm-server"))} "$@"\n`;
  writeFileSync(join(f.remoteBin, "npm-server"), readFileSync(join(f.remoteBin, "npm")));
  writeFileSync(join(f.remoteBin, "npm"), both, { mode: 0o755 });
  const home = realpathSync(mkdtempSync(join(f.root, "liner home-")));
  const store = new Store(home);
  const events: EngineEvent[] = [];
  store.on((e) => void events.push(e));
  const logs: string[] = [];
  const log = (l: string) => void logs.push(l);
  const env: NodeJS.ProcessEnv = { ...f.env, LINER_INSTABOX_URL: api.url };
  const keys = new Map<string, string>(o.key === false ? [] : [["instabox", KEY]]);
  let boxes: Instabox;
  let working = false;
  let unfinished = false;
  let paused = false;
  const computers = new Computers({ store, key: (n) => keys.get(n), door: () => ({ on: false, port: 0 }), env: { HOME: home }, pack: tarball(home, VERSION), inboxWaitMs: 500, waits: (id) => boxes.waitsFor(id) });
  const environments = new SshEnv({ computers, store, env, log, get route() { return boxes?.route; } });
  const mac = new Owner(join(f.root, "mac-owner.json"), "this Mac");
  const pkg = standInPackage(f.root, "0.0.1");
  mkdirSync(join(f.liner), { recursive: true, mode: 0o700 });
  writeFileSync(join(f.liner, "tools.json"), JSON.stringify([{ id: "claude", label: "Claude Code", installed: true }, { id: "codex", label: "Codex", installed: true }]));
  const servers = new Servers({ home, env, move: mac, emit: (e) => store.emit(e), zone: "UTC", package: async () => pkg, log, waits: { rpcMs: 3000, upMs: 8000, pollMs: 100, pingMs: o.pingMs ?? 200 }, ...(o.platform ? { platform: o.platform } : {}), get route() { return boxes?.route; } });
  const make = () => new Instabox({ home, env, keys, emit: (e) => store.emit(e), servers: () => servers, environments: () => environments, computers: () => computers, working: () => working, unfinished: () => working || unfinished, livesOn: () => o.livesOn?.() ?? 0, given: (id) => (computers.list().find((c) => c.id === id)?.endpoints ?? []).map((e) => store.settings.endpoints?.find((x) => x.id === e)?.label ?? e), paused: () => paused, packs: async () => o.packs !== false, log, now: o.now, waits: { tickMs: 100, lookMs: 200, restMs: 200, useMs: 1000, lingerMs: 500, leadMs: 500, againMs: 50, upMs: 6000, ...o.waits } });
  boxes = make();
  const cleanup = () => {
    boxes.stop();
    environments.stop();
    servers.stop();
    api.close();
    try {
      process.kill((JSON.parse(readFileSync(join(f.remoteHome, ".liner-headless", "headless.json"), "utf8")) as { pid: number }).pid, "SIGKILL");
    } catch {
      // never started
    }
    f.cleanup();
    rmSync(join(h.bin, ".."), { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  };
  const state = (): InstaboxState => boxes.state();
  return {
    f, api, store, events, logs, env, keys, home, mac, computers, environments, servers, cleanup, state,
    get boxes() { return boxes; },
    /** The engine started again on the same home. */
    again: () => (boxes.stop(), (boxes = make())),
    setWorking: (on: boolean) => void (working = on),
    setUnfinished: (on: boolean) => void (unfinished = on),
    setPaused: (on: boolean) => void (paused = on),
    sshCalls: () => f.calls() as unknown as { args: string[]; env: Record<string, string> }[],
    /** One made and set up, or the problem it ended with. */
    made: async (p: Parameters<Instabox["make"]>[0] = { name: "cloud", size: "medium", staysOn: false }) => {
      await boxes.make(p);
      return until(() => ((r) => (r?.done || r?.problem ? r : undefined))(state().run), 60_000, "the run to end");
    },
  };
}

/** Another Mac of the person's, or of someone in their workspace, against the same API and the same machine: a home, lists and lines of its own. */
export function secondMac(r: Awaited<ReturnType<typeof instaboxRig>>) {
  const home = realpathSync(mkdtempSync(join(r.f.root, "second-")));
  const store = new Store(home);
  const logs: string[] = [];
  const log = (l: string) => void logs.push(l);
  let boxes: Instabox;
  const computers = new Computers({ store, key: () => undefined, door: () => ({ on: false, port: 0 }), env: { HOME: home }, pack: tarball(home, VERSION), inboxWaitMs: 500, waits: (id) => boxes.waitsFor(id) });
  const environments = new SshEnv({ computers, store, env: r.env, log, get route() { return boxes?.route; } });
  const pkg = standInPackage(home, "0.0.1");
  const servers = new Servers({ home, env: r.env, move: new Owner(join(home, "owner.json"), "the other Mac"), emit: (e) => store.emit(e), zone: "UTC", package: async () => pkg, log, waits: { rpcMs: 3000, upMs: 8000, pollMs: 100, pingMs: 200 }, get route() { return boxes?.route; } });
  boxes = new Instabox({ home, env: r.env, keys: new Map([["instabox", KEY]]), emit: (e) => store.emit(e), servers: () => servers, environments: () => environments, computers: () => computers, working: () => false, livesOn: () => 0, packs: async () => true, log, waits: { tickMs: 100, lookMs: 200, restMs: 200, useMs: 60_000, lingerMs: 500, leadMs: 500, againMs: 50, upMs: 6000 } });
  return { boxes, computers, environments, servers, store, logs, state: () => boxes.state(), stop: () => (boxes.stop(), environments.stop(), servers.stop()) };
}

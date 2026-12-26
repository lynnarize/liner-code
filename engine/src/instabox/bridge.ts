/*
  Connections carried over one plain ssh command, both ways, for a computer whose SSH gateway forwards no socket (instabox/): a small
  program run there by Liner's own Node speaks with this side over the command's stdin and stdout. "to": connections made to a Unix
  socket here go to one there (your server's engine). "from": connections made to a Unix socket there come to a port of this Mac's
  127.0.0.1 (the door of environments, ssh-env.ts). Each end opens only the one address it was started with, whatever the other end
  says, so a computer that isn't what it was reaches nothing else here. No TCP port is opened on either end, and both sockets are in
  0700 folders, as with ssh's own forwards.

  What goes over it: a kind (1 byte: 1 a connection made, 2 bytes of it, 3 its sender is done, 4 it is shut, 5 how many bytes of it were
  taken), the connection's number (4) and a length (4), then that many bytes. Each connection holds back its
  own sender once WINDOW bytes of it are still to be taken by the other end, so one nobody reads (a hidden page's events) stops neither
  the others nor fills the memory. What a login prints before the program starts is read past: it begins at the word READY.
*/
import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, rmSync } from "node:fs";
import { connect, createServer, type Server, type Socket } from "node:net";
import { shq } from "../ssh-env.ts";

/** The most of one connection that is on its way and not yet taken at the other end. */
const WINDOW = 1024 * 1024;
/** The largest piece either end sends, and takes: a longer one is no piece of ours, and more of one connection than WINDOW and one of these untaken ends the bridge. */
const PIECE = 64 * 1024;
/** Connections at once: the window's own streams and calls are a few. */
const MOST = 128;
const READY = "LINER-BRIDGE-1\n";
/** What may come before READY (a login's greeting). */
const NOISE = 64 * 1024;

/**
  The two ends are the same: this is run here as it stands, and there as its own text (ends.toString()), so it uses nothing from outside
  itself but what it is handed. `out` writes to the other end; what comes from it goes into the function given back.
*/
function ends(o: { out: (b: Buffer) => void; dial?: () => Socket; from: number; window: number; piece: number; most: number }) {
  type One = { s: Socket; sent: number; held: number };
  const all = new Map<number, One>();
  let next = o.from;
  let had: Buffer = Buffer.alloc(0);
  const put = (kind: number, id: number, body?: Buffer) => {
    const h = Buffer.alloc(9);
    h.writeUInt8(kind, 0);
    h.writeUInt32BE(id, 1);
    h.writeUInt32BE(body ? body.length : 0, 5);
    o.out(body ? Buffer.concat([h, body]) : h);
  };
  const take = (id: number, s: Socket) => {
    const one: One = { s, sent: 0, held: 0 };
    all.set(id, one);
    s.on("data", (b: Buffer) => {
      if (all.get(id) !== one) return;
      for (let i = 0; i < b.length; i += o.piece) put(2, id, b.subarray(i, i + o.piece));
      one.sent += b.length;
      if (one.sent >= o.window) s.pause();
    });
    s.on("end", () => all.get(id) === one && put(3, id));
    s.on("error", () => {});
    s.on("close", () => {
      if (all.get(id) !== one) return;
      all.delete(id);
      put(4, id);
    });
  };
  return {
    /** A connection made at this end. */
    made(s: Socket) {
      if (all.size >= o.most) return void s.destroy();
      const id = next;
      next += 2;
      put(1, id);
      take(id, s);
    },
    /** What came from the other end. False: it isn't what the other end of ours says, and nothing more of it is to be read. */
    came(b: Buffer): boolean {
      had = had.length ? Buffer.concat([had, b]) : b;
      while (had.length >= 9) {
        const kind = had.readUInt8(0);
        const id = had.readUInt32BE(1);
        const size = had.readUInt32BE(5);
        if (kind < 1 || kind > 5 || size > o.piece) return false;
        if (had.length < 9 + size) break;
        const body = had.subarray(9, 9 + size);
        had = had.subarray(9 + size);
        const one = all.get(id);
        if (kind === 1) {
          // Only the end that was given somewhere to go opens what the other asks for, and never a number it has.
          if (!o.dial) return false;
          if (one || id % 2 === o.from % 2 || all.size >= o.most) put(4, id);
          else take(id, o.dial());
        } else if (!one) continue;
        else if (kind === 2) {
          // The other end of ours stops at the window by itself: one that doesn't would fill the memory here with what nobody reads.
          one.held += size;
          if (one.held > o.window + o.piece) return false;
          one.s.write(Buffer.from(body), (e) => void ((one.held -= size), e || (size && ack(id, one, size))));
        }
        else if (kind === 3) one.s.end();
        else if (kind === 4) {
          // What came before it still goes out: closed at once, the end of an answer would be cut.
          all.delete(id);
          one.s.destroySoon();
          one.s.resume();
        } else if (kind === 5 && size === 4) {
          one.sent = Math.max(0, one.sent - body.readUInt32BE(0));
          if (one.sent < o.window) one.s.resume();
        }
      }
      return true;
    },
    shut() {
      for (const one of all.values()) one.s.destroy();
      all.clear();
    },
  };
  function ack(id: number, one: One, n: number) {
    if (all.get(id) !== one) return;
    const b = Buffer.alloc(4);
    b.writeUInt32BE(n, 0);
    put(5, id, b);
  }
}

/** `ends` as plain JavaScript for the other computer's Node: Node here strips the types as it loads this file (and the packaged engine's build does), so its text has none. */
const THERE = [
  "const net = require(\"node:net\"), fs = require(\"node:fs\");",
  "const [way, path] = process.argv.slice(1);",
  // Ended by a signal, not by an exit: an exit takes the socket's file away by its name, and by then it may be the next one's (a computer that slept goes on here).
  "const over = () => process.kill(process.pid, \"SIGKILL\");",
  `const e = (${ends.toString()})({ out: (b) => process.stdout.write(b), dial: way === "to" ? () => net.connect({ path, allowHalfOpen: true }) : undefined, from: 2, window: ${WINDOW}, piece: ${PIECE}, most: ${MOST} });`,
  "process.stdin.on(\"data\", (b) => { if (!e.came(b)) over(); });",
  "process.stdin.on(\"end\", over); process.stdin.on(\"error\", over); process.stdout.on(\"error\", over);",
  `const ready = () => process.stdout.write(${JSON.stringify(READY)});`,
  "if (way === \"to\") ready();",
  "else { process.umask(0o177); fs.rmSync(path, { force: true }); const s = net.createServer({ allowHalfOpen: true }, (c) => e.made(c)); s.on(\"error\", (x) => { process.stderr.write(\"bridge: \" + x.message + \"\\n\"); over(); }); s.listen(path, () => { fs.chmodSync(path, 0o600); ready(); }); }",
].join("\n");

/** A socket's path there as either module checked it (servers.ts farSocketOf, ssh-env.ts socketOf): plain characters alone. */
const okPath = (p: string) => /^\/[A-Za-z0-9._\/-]{1,100}$/.test(p) && !/(^|\/)\.\.?(\/|$)/.test(p);

/** The one remote command: Liner's own Node there, from either of its folders, else the computer's; the program and the path are its arguments, quoted. */
export function bridgeCommand(way: "to" | "from", path: string) {
  if (!okPath(path)) throw new Error("That socket can't be named safely.");
  const pick = 'for n in "$HOME/.liner-server/node/bin/node" "$HOME/.liner-headless/node/bin/node" "$(command -v node)"; do if [ -x "$n" ]; then exec "$n" -e "$0" "$1" "$2"; fi; done; echo "bridge: no Node there" >&2; exit 3';
  return `sh -c ${shq(pick)} ${shq(THERE)} ${shq(way)} ${shq(path)}`;
}

/**
  The bridge as the ssh that carries it. "to": a socket at `here`, made only once the other end is ready, so whoever waits for the file
  finds it working. "from": nothing listens here; what comes goes to `here`, a port of 127.0.0.1. Whoever ends the ssh ends all of it.
*/
export function bridge(o: { ssh: string; args: string[]; env: NodeJS.ProcessEnv; way: "to"; here: string; far: string } | { ssh: string; args: string[]; env: NodeJS.ProcessEnv; way: "from"; here: number; far: string }): ChildProcess {
  const child = spawn(o.ssh, [...o.args, bridgeCommand(o.way, o.far)], { env: o.env, stdio: ["pipe", "pipe", "pipe"] });
  let server: Server | undefined;
  let ready = false;
  let before = Buffer.alloc(0);
  const e = ends({ out: (b) => void (child.stdin!.writable && (child.stdin!.writableLength > MOST * (WINDOW + PIECE) ? child.kill("SIGTERM") : child.stdin!.write(b))), dial: o.way === "from" ? () => connect({ host: "127.0.0.1", port: o.here, allowHalfOpen: true }) : undefined, from: 1, window: WINDOW, piece: PIECE, most: MOST });
  const over = () => {
    server?.close();
    server = undefined;
    e.shut();
  };
  const begin = () => {
    if (o.way !== "to") return;
    const path = o.here;
    server = createServer({ allowHalfOpen: true }, (c) => e.made(c));
    server.on("error", () => child.kill("SIGTERM"));
    server.listen(path, () => {
      try {
        chmodSync(path, 0o600);
      } catch {
        // gone again: the ssh ended meanwhile
      }
    });
  };
  child.stdin!.on("error", () => {});
  child.stdout!.on("data", (b: Buffer) => {
    if (ready) return void (e.came(b) || child.kill("SIGTERM"));
    before = Buffer.concat([before, b]);
    const at = before.indexOf(READY);
    if (at < 0) return void (before.length > NOISE && child.kill("SIGTERM"));
    ready = true;
    const rest = before.subarray(at + READY.length);
    before = Buffer.alloc(0);
    begin();
    if (rest.length && !e.came(rest)) child.kill("SIGTERM");
  });
  child.on("error", over);
  child.on("exit", over);
  child.on("close", () => (over(), o.way === "to" && rmSync(o.here, { force: true })));
  return child;
}

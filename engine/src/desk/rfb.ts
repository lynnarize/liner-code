/*
  A server's desktop over the screen's own protocol (VNC, RFC 6143), as the engine speaks it itself: a picture of the screen for the bot, its
  mouse and its keys. And what of the person's own stream may pass (`Gate`): the app shows the screen with the same protocol, and until
  they took control nothing of theirs moves the mouse, whatever their window sends.
*/
import type { Duplex, Readable, Writable } from "node:stream";
import { deflateSync } from "node:zlib";
import type { Press } from "./keys.ts";
import { keysymOf } from "./keys.ts";

const VERSION = "RFB 003.008\n";
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (b: Buffer) => {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (name: string, data: Buffer) => {
  const b = Buffer.alloc(data.length + 12);
  b.writeUInt32BE(data.length, 0);
  b.write(name, 4, "latin1");
  data.copy(b, 8);
  b.writeUInt32BE(crc(b.subarray(4, data.length + 8)), data.length + 8);
  return b;
};
/** Four bytes a dot (blue, green, red, nothing), as a PNG. */
export function png(px: Buffer, w: number, h: number): Buffer {
  const rows = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0, o = 0, i = 0; y < h; y++) {
    // Each row told as what differs from the one over it, which a desktop's flat grounds make small.
    rows[o++] = y ? 2 : 0;
    for (let x = 0; x < w; x++, i += 4) {
      const up = i - w * 4;
      for (let c = 2; c >= 0; c--) rows[o++] = y ? px[i + c] - px[up + c] : px[i + c];
    }
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(rows, { level: 5 })), chunk("IEND", Buffer.alloc(0))]);
}

/** Reads a stream by the byte, however it comes in. */
class Bytes {
  private parts: Buffer[] = [];
  private have = 0;
  private wants?: { n: number; ok(b: Buffer): void; no(e: Error): void };
  private over = false;
  constructor(from: Readable) {
    from.on("data", (b: Buffer) => (this.parts.push(b), (this.have += b.length), this.give()));
    const end = () => ((this.over = true), this.wants?.no(new Error("The screen closed.")), (this.wants = undefined));
    from.on("end", end);
    from.on("close", end);
    from.on("error", end);
  }
  private give() {
    const w = this.wants;
    if (!w || this.have < w.n) return;
    this.wants = undefined;
    const all = this.parts.length === 1 ? this.parts[0] : Buffer.concat(this.parts);
    this.parts = all.length > w.n ? [all.subarray(w.n)] : [];
    this.have = all.length - w.n;
    w.ok(all.subarray(0, w.n));
  }
  take(n: number): Promise<Buffer> {
    if (this.over && this.have < n) return Promise.reject(new Error("The screen closed."));
    return new Promise((ok, no) => ((this.wants = { n, ok, no }), this.give()));
  }
}

export class Screen {
  private out: Writable;
  private in: Bytes;
  private px: Buffer = Buffer.alloc(0);
  private waits: (() => void)[] = [];
  private buttons = 0;
  private at = { x: 0, y: 0 };
  width = 0;
  height = 0;
  over = false;

  constructor(s: { from: Readable; to: Writable } | Duplex) {
    const { from, to } = "from" in s ? s : { from: s, to: s };
    this.in = new Bytes(from);
    this.out = to;
    to.on("error", () => (this.over = true));
  }

  async start() {
    await this.in.take(12);
    this.out.write(VERSION);
    const kinds = await this.in.take((await this.in.take(1))[0]);
    if (!kinds.includes(1)) throw new Error("The screen asks for a password.");
    this.out.write(Buffer.from([1]));
    if ((await this.in.take(4)).readUInt32BE(0)) throw new Error("The screen refused.");
    this.out.write(Buffer.from([1]));
    const head = await this.in.take(24);
    this.width = head.readUInt16BE(0);
    this.height = head.readUInt16BE(2);
    await this.in.take(head.readUInt32BE(20));
    this.px = Buffer.alloc(this.width * this.height * 4);
    // Four bytes a dot, blue first; whole pictures only, as they come over a socket of this very computer.
    this.out.write(Buffer.from([0, 0, 0, 0, 32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0]));
    this.out.write(Buffer.from([2, 0, 0, 1, 0, 0, 0, 0]));
    void this.hears().catch(() => (this.over = true));
  }

  private async hears() {
    for (;;) {
      const kind = (await this.in.take(1))[0];
      if (kind === 0) {
        const n = (await this.in.take(3)).readUInt16BE(1);
        for (let i = 0; i < n; i++) {
          const r = await this.in.take(12);
          const [x, y, w, h] = [0, 2, 4, 6].map((o) => r.readUInt16BE(o));
          if (r.readInt32BE(8) !== 0 || x + w > this.width || y + h > this.height) throw new Error("not asked for");
          const d = await this.in.take(w * h * 4);
          for (let k = 0; k < h; k++) d.copy(this.px, ((y + k) * this.width + x) * 4, k * w * 4, (k + 1) * w * 4);
        }
        for (const f of this.waits.splice(0)) f();
      } else if (kind === 1) await this.in.take((await this.in.take(5)).readUInt16BE(3) * 6);
      else if (kind === 3) await this.in.take((await this.in.take(7)).readUInt32BE(3));
      else if (kind !== 2) throw new Error("not known");
    }
  }

  /** The screen as it is now. */
  async picture(): Promise<Buffer> {
    if (this.over) throw new Error("The screen closed.");
    const got = new Promise<void>((ok) => this.waits.push(ok));
    const ask = Buffer.alloc(10);
    ask[0] = 3;
    ask.writeUInt16BE(this.width, 6);
    ask.writeUInt16BE(this.height, 8);
    this.out.write(ask);
    await Promise.race([got, pause(8000).then(() => Promise.reject(new Error("The screen didn't answer in time.")))]);
    return png(this.px, this.width, this.height);
  }

  private point(x: number, y: number) {
    this.at = { x: Math.max(0, Math.min(this.width - 1, Math.round(x))), y: Math.max(0, Math.min(this.height - 1, Math.round(y))) };
    const b = Buffer.alloc(6);
    b[0] = 5;
    b[1] = this.buttons;
    b.writeUInt16BE(this.at.x, 2);
    b.writeUInt16BE(this.at.y, 4);
    this.out.write(b);
  }
  async click(x: number, y: number, o: { button?: "left" | "right"; twice?: boolean } = {}) {
    this.point(x, y);
    await pause(40);
    for (let i = 0; i < (o.twice ? 2 : 1); i++) {
      this.buttons = o.button === "right" ? 4 : 1;
      this.point(x, y);
      await pause(40);
      this.buttons = 0;
      this.point(x, y);
      await pause(60);
    }
  }
  async wheel(x: number, y: number, down: number) {
    this.point(x, y);
    for (let i = 0; i < Math.min(30, Math.abs(down)); i++) {
      this.buttons = down > 0 ? 16 : 8;
      this.point(x, y);
      this.buttons = 0;
      this.point(x, y);
      await pause(15);
    }
  }
  private key(sym: number, down: boolean) {
    const b = Buffer.alloc(8);
    b[0] = 4;
    b[1] = down ? 1 : 0;
    b.writeUInt32BE(sym, 4);
    this.out.write(b);
  }
  async type(text: string) {
    for (const ch of text.replace(/\r\n/g, "\n")) {
      this.key(keysymOf(ch), true);
      this.key(keysymOf(ch), false);
      await pause(8);
    }
  }
  async press(p: Press) {
    for (const h of p.held) this.key(h.x, true);
    this.key(p.key.x, true);
    await pause(30);
    this.key(p.key.x, false);
    for (const h of p.held.toReversed()) this.key(h.x, false);
  }
}

/**
  What the person's window says to the screen, let through message by message. The mouse, the keys and what they copied pass only while
  they hold control; anything that isn't a message of this protocol ends the line. No size is taken from it for more than it may be.
*/
export class Gate {
  private had: Buffer = Buffer.alloc(0);
  private hello = 0;
  private may: () => boolean;
  constructor(may: () => boolean) {
    this.may = may;
  }
  pass(b: Buffer): Buffer {
    this.had = this.had.length ? Buffer.concat([this.had, b]) : b;
    const out: Buffer[] = [];
    for (;;) {
      const h = this.had;
      let n: number;
      let acts = false;
      if (this.hello < 3) {
        // Its version, its kind of sign-in, and that others may look on too.
        n = this.hello === 0 ? 12 : 1;
        if (h.length < n) break;
        this.hello++;
      } else {
        if (!h.length) break;
        if (h[0] === 0) n = 20;
        else if (h[0] === 2) n = h.length < 4 ? Infinity : 4 + 4 * h.readUInt16BE(2);
        else if (h[0] === 3) n = 10;
        else if (h[0] === 4) (n = 8), (acts = true);
        // A mouse with more buttons says so in its first bit, and sends one byte more.
        else if (h[0] === 5) (n = h.length < 2 ? Infinity : h[1] & 128 ? 7 : 6), (acts = true);
        else if (h[0] === 6) {
          // A negative length is the longer form of the same.
          n = h.length < 8 ? Infinity : 8 + Math.abs(h.readInt32BE(4));
          acts = true;
          if (n !== Infinity && n > 4 * 1024 * 1024) throw new Error("That is too much to paste.");
        } else if (h[0] === 150) n = 10;
        else if (h[0] === 248) n = h.length < 9 ? Infinity : 9 + h[8];
        else if (h[0] === 255) (n = 12), (acts = true);
        else throw new Error("That isn't the screen's protocol.");
        if (h.length < n) break;
      }
      if (!acts || this.may()) out.push(h.subarray(0, n));
      this.had = h.subarray(n);
    }
    return Buffer.concat(out);
  }
}

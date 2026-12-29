/*
  What Chrome is told and answers (its DevTools protocol) over a pair of pipes, one JSON message after another with a zero byte between.
  No port is opened for it, so no other program on the computer can drive the browser.
*/
import type { Readable, Writable } from "node:stream";

type Told = { id?: number; method?: string; params?: Record<string, any>; sessionId?: string; result?: Record<string, any>; error?: { message?: string } };
type Waits = { ok(r: Record<string, any>): void; no(e: Error): void; timer: NodeJS.Timeout };
/** A message bigger than this isn't one of ours: a picture of a page is a few megabytes at most. */
const MOST = 64 * 1024 * 1024;

export class Cdp {
  private out: Writable;
  private n = 0;
  private waits = new Map<number, Waits>();
  private parts: Buffer[] = [];
  private size = 0;
  private hears = new Set<(method: string, params: Record<string, any>, session?: string) => void>();
  private overs = new Set<() => void>();
  over = false;

  constructor(from: Readable, to: Writable) {
    this.out = to;
    from.on("data", (b: Buffer) => this.take(b));
    from.on("end", () => this.end());
    from.on("error", () => this.end());
    to.on("error", () => this.end());
  }

  private take(b: Buffer) {
    let at = 0;
    for (let i = b.indexOf(0); i >= 0; i = b.indexOf(0, at)) {
      this.parts.push(b.subarray(at, i));
      const whole = this.parts.length === 1 ? this.parts[0] : Buffer.concat(this.parts);
      this.parts = [];
      this.size = 0;
      at = i + 1;
      this.heard(whole.toString("utf8"));
    }
    if (at >= b.length) return;
    this.parts.push(b.subarray(at));
    this.size += b.length - at;
    if (this.size > MOST) this.end();
  }

  private heard(s: string) {
    let m: Told;
    try {
      m = JSON.parse(s) as Told;
    } catch {
      return;
    }
    if (typeof m.id === "number") {
      const w = this.waits.get(m.id);
      if (!w) return;
      this.waits.delete(m.id);
      clearTimeout(w.timer);
      if (m.error) w.no(new Error(String(m.error.message ?? "The browser refused that.")));
      else w.ok(m.result ?? {});
    } else if (m.method) for (const h of this.hears) h(m.method, m.params ?? {}, m.sessionId);
  }

  on(h: (method: string, params: Record<string, any>, session?: string) => void) {
    this.hears.add(h);
    return () => void this.hears.delete(h);
  }
  onEnd(f: () => void) {
    if (this.over) f();
    else this.overs.add(f);
  }

  send(method: string, params: Record<string, unknown> = {}, session?: string, ms = 20_000): Promise<Record<string, any>> {
    if (this.over) return Promise.reject(new Error("The browser is closed."));
    const id = ++this.n;
    return new Promise((ok, no) => {
      const timer = setTimeout(() => (this.waits.delete(id), no(new Error("The page didn't answer in time."))), ms);
      timer.unref();
      this.waits.set(id, { ok, no, timer });
      this.out.write(`${JSON.stringify({ id, method, params, ...(session ? { sessionId: session } : {}) })}\0`);
    });
  }

  private end() {
    if (this.over) return;
    this.over = true;
    for (const w of this.waits.values()) (clearTimeout(w.timer), w.no(new Error("The browser closed.")));
    this.waits.clear();
    for (const f of this.overs) f();
  }
}

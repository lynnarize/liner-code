/*
  The two ways between a window and a bot's computer (engine/src/desk/service.ts): what its screen shows comes as one long answer, and what
  the person's hand does goes in short calls, one after the other and in order, with what gathered meanwhile in the next. Plain requests, so
  they pass where every other request of a server's page does.
*/
import type { DeskHand } from "@contracts";
import { deskHand, deskStream } from "../../engine";

/** Calls in order: `join` makes one of what waits. */
function inOrder<T>(send: (waiting: T[]) => Promise<Response>, failed: () => void) {
  let waiting: T[] = [];
  let busy = false;
  const go = async () => {
    busy = true;
    while (waiting.length) {
      const now = waiting;
      waiting = [];
      const ok = await send(now).then((r) => r.ok, () => false);
      if (!ok) (failed(), (waiting = []));
    }
    busy = false;
  };
  return { add: (x: T, over?: (last: T) => boolean) => (over && waiting.length && over(waiting.at(-1)!) ? (waiting[waiting.length - 1] = x) : waiting.push(x), void (!busy && go())) };
}

/** What the screen's own protocol talks through, in the shape of a WebSocket, which is what @novnc/novnc takes. */
export class DeskChannel {
  binaryType = "arraybuffer";
  protocol = "";
  readyState: "connecting" | "open" | "closed" = "connecting";
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: ArrayBuffer }) => void) | null = null;
  onclose: ((e: object) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  private off = new AbortController();
  private out: ReturnType<typeof inOrder<Uint8Array<ArrayBuffer>>>;

  constructor(botId: string, view: string) {
    this.out = inOrder((parts) => deskHand(botId, view, new Blob(parts)), () => this.close());
    void this.read(botId, view);
  }
  private async read(botId: string, view: string) {
    try {
      const res = await deskStream(botId, view, this.off.signal);
      if (!res.ok || !res.body) throw new Error("closed");
      this.readyState = "open";
      this.onopen?.();
      for (const r = res.body.getReader(); ; ) {
        const { value, done } = await r.read();
        if (done) break;
        this.onmessage?.({ data: value.slice().buffer as ArrayBuffer });
      }
    } catch {
      // Closed here, or the line was lost: either way it is over, and the view says so.
    }
    this.ended();
  }
  send(b: Uint8Array) {
    // The bytes are the caller's own and are written over by its next words.
    this.out.add(b.slice() as Uint8Array<ArrayBuffer>);
  }
  close() {
    this.off.abort();
    this.ended();
  }
  private ended() {
    if (this.readyState === "closed") return;
    this.readyState = "closed";
    // As a socket does, a moment after it was asked to: what closes it isn't done with its own part yet.
    setTimeout(() => this.onclose?.({ code: 1000, reason: "", wasClean: true }), 0);
  }
}

/** A browser's pictures, one after another, each after its length in four bytes. Gives the way to stop. */
export function pictures(botId: string, view: string, show: (jpeg: Blob) => void, over: () => void): () => void {
  const off = new AbortController();
  void (async () => {
    try {
      const res = await deskStream(botId, view, off.signal);
      if (!res.ok || !res.body) throw new Error("closed");
      let had = new Uint8Array(0);
      for (const r = res.body.getReader(); ; ) {
        const { value, done } = await r.read();
        if (done) break;
        const all = new Uint8Array(had.length + value.length);
        (all.set(had), all.set(value, had.length));
        let at = 0;
        let last: Uint8Array | undefined;
        while (all.length - at >= 4) {
          const n = new DataView(all.buffer, at, 4).getUint32(0);
          if (all.length - at - 4 < n) break;
          last = all.slice(at + 4, at + 4 + n);
          at += 4 + n;
        }
        had = all.slice(at);
        // Only the newest: one that came with it is out of date already.
        if (last) show(new Blob([last as Uint8Array<ArrayBuffer>], { type: "image/jpeg" }));
      }
    } catch {
      // As above.
    }
    if (!off.signal.aborted) over();
  })();
  return () => off.abort();
}

/** The person's hand in a browser's view. Where the pointer went between two calls isn't told, only where it is. */
export function handOf(botId: string, view: string, failed: () => void) {
  const out = inOrder<DeskHand>((hands) => deskHand(botId, view, JSON.stringify(hands)), failed);
  return (h: DeskHand) => out.add(h, h.t === "move" ? (last) => last.t === "move" : undefined);
}

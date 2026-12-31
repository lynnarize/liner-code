/*
  The languages speech is written down in (contracts/src/voice.ts), kept in <home>/voice. A pack is downloaded once, when the person
  asks for that language, and put in place only when its size and SHA-256 are the ones this version knows. The window reads it from
  here (server.ts /voice) and does the listening itself: no sound ever comes to the engine.
*/
import { createHash } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebStream } from "node:stream/web";
import { VOICE_EAR, VOICE_FROM, VOICE_PACKS, voiceFile, type VoicePack, type VoiceState } from "../../contracts/src/index.ts";

type Part = { id: string; bytes: number; sha256: string };
/** How long a download may go without a byte before it is given up on. */
const STALL_MS = 30_000;

export class Voice {
  private dir: string;
  private from: string;
  private packs: VoicePack[];
  private ear: Part;
  private stall: number;
  private going: { pack: string; done: number; total: number; cut: AbortController; end: Promise<void> } | null = null;
  private failed: VoiceState["failed"];

  constructor(home: string, o: { from?: string; packs?: VoicePack[]; ear?: Part; stall?: number } = {}) {
    this.dir = join(home, "voice");
    this.from = o.from ?? VOICE_FROM;
    this.packs = o.packs ?? VOICE_PACKS;
    this.ear = o.ear ?? VOICE_EAR;
    this.stall = o.stall ?? STALL_MS;
  }

  state(): VoiceState {
    const g = this.going;
    return { have: this.here(this.ear) ? this.packs.filter((p) => this.here(p)).map((p) => p.id) : [], ...(g ? { getting: { pack: g.pack, done: g.done, total: g.total } } : {}), ...(this.failed ? { failed: this.failed } : {}) };
  }

  /** Starts a pack's download and answers at once: how it goes is in the state. One at a time, the one asked for last. */
  async get(id: string): Promise<VoiceState> {
    const pack = this.packs.find((p) => p.id === id);
    if (!pack) throw new Error("Liner Code doesn't know that language.");
    if (this.going?.pack === id) return this.state();
    await this.cancel();
    // Another call may have begun one while this waited for the last to end.
    if (this.going) return this.state();
    this.failed = undefined;
    const need = [this.ear, pack].filter((p) => !this.here(p));
    if (!need.length) return this.state();
    const going = { pack: id, done: 0, total: need.reduce((n, p) => n + p.bytes, 0), cut: new AbortController(), end: Promise.resolve() };
    this.going = going;
    going.end = (async () => {
      try {
        mkdirSync(this.dir, { recursive: true });
        for (const p of need) await this.fetch(p, going);
      } catch (e) {
        if (!going.cut.signal.aborted) this.failed = { pack: id, why: e instanceof Wrong ? e.message : "It couldn't be downloaded. Check your connection, then try again." };
      } finally {
        if (this.going === going) this.going = null;
      }
    })();
    return this.state();
  }

  async cancel(): Promise<VoiceState> {
    const g = this.going;
    g?.cut.abort();
    await g?.end;
    return this.state();
  }

  async remove(id: string): Promise<VoiceState> {
    if (this.going?.pack === id) await this.cancel();
    const pack = this.packs.find((p) => p.id === id);
    if (pack) rmSync(this.file(pack), { force: true });
    return this.state();
  }

  /** The file the window asks for by its name, only one of these and only once it is whole. */
  path(name: string): string | undefined {
    const part = [this.ear, ...this.packs].find((p) => voiceFile(p.id) === name);
    return part && this.here(part) ? this.file(part) : undefined;
  }

  private file = (p: Part) => join(this.dir, voiceFile(p.id));
  /** Its bytes were checked as it was put there, so its size is enough to know a whole one. */
  private here = (p: Part) => existsSync(this.file(p)) && statSync(this.file(p)).size === p.bytes;

  private async fetch(p: Part, going: { done: number; cut: AbortController }) {
    const tmp = `${this.file(p)}.part`;
    const quiet = new AbortController();
    const signal = AbortSignal.any([quiet.signal, going.cut.signal]);
    let timer: NodeJS.Timeout | undefined;
    const heard = () => (clearTimeout(timer), (timer = setTimeout(() => quiet.abort(), this.stall)));
    heard();
    try {
      const res = await fetch(`${this.from}/${voiceFile(p.id)}`, { headers: { "user-agent": "Liner Code" }, signal });
      if (!res.ok || !res.body) throw new Error(`${res.status}`);
      const hash = createHash("sha256");
      let size = 0;
      await pipeline(
        Readable.fromWeb(res.body as unknown as WebStream),
        async function* (chunks: AsyncIterable<Uint8Array>) {
          for await (const c of chunks) {
            heard();
            size += c.byteLength;
            // More than it weighs is something else, however much more would come.
            if (size > p.bytes) throw new Wrong();
            going.done += c.byteLength;
            hash.update(c);
            yield c;
          }
        },
        createWriteStream(tmp),
        { signal },
      );
      if (size !== p.bytes || hash.digest("hex") !== p.sha256) throw new Wrong();
      renameSync(tmp, this.file(p));
    } finally {
      clearTimeout(timer);
      rmSync(tmp, { force: true });
    }
  }
}

class Wrong extends Error {
  constructor() {
    super("What came isn't the file Liner Code expects, so it wasn't kept. Try again later.");
  }
}

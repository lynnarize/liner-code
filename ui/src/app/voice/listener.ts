/*
  The recognizer, in a thread of its own so the window never waits for it: TinyASR as WebAssembly (tinyasr.wasm, Apache-2.0), one
  language's pack, and one hearing at a time. It is told where the pack is, then given sound, and says what it hears (rules.ts
  HeardEvent). What is said to it is done in order, so sound that comes while the pack still loads waits its turn.
  No words of the app's in here: what went wrong is said by listen.ts.
*/
import type { HeardEvent } from "./rules.ts";

export type ToListener =
  | { type: "load"; wasm: string; pack: string; ear: string; token: string }
  | { type: "begin"; id: number; lang: string }
  | { type: "sound"; id: number; sound: Float32Array }
  | { type: "finish"; id: number }
  | { type: "drop"; id: number };
export type FromListener = { type: "heard"; id: number; events: HeardEvent[]; done?: true } | { type: "failed"; why: string };

type Asr = {
  memory: WebAssembly.Memory;
  tinyasr_alloc(n: number): number;
  tinyasr_dealloc(p: number, n: number): void;
  tinyasr_clock(): number;
  tinyasr_load(asr: number, n: number, ear: number, m: number, err: number, len: number): number;
  tinyasr_session_new(models: number, lang: number, clock: number, beam: number, user: number, err: number, len: number): number;
  tinyasr_session_push(s: number, sound: number, n: number): number;
  tinyasr_session_finish(s: number): number;
  tinyasr_session_free(s: number): void;
};
const page = self as unknown as { postMessage(m: FromListener): void; onmessage: ((e: MessageEvent<ToListener>) => void) | null };

let asr: Asr;
let models = 0;
let session = 0;
let hearing = 0;
/** Greedy: the wider search is about a fifth slower here and hardly better. */
const BEAM = 1;

const memory = () => new Uint8Array(asr.memory.buffer);
const put = (b: Uint8Array): [number, number] => {
  const p = asr.tinyasr_alloc(b.length);
  memory().set(b, p);
  return [p, b.length];
};
const read = (p: number) => {
  const m = memory();
  return new TextDecoder().decode(m.slice(p, m.indexOf(0, p)));
};
const events = (p: number) => JSON.parse(read(p)) as HeardEvent[];
/** Calls with room for what it says when it can't, and says that. */
const orSay = (make: (err: number, len: number) => number) => {
  const err = asr.tinyasr_alloc(512);
  memory()[err] = 0;
  const p = make(err, 512);
  const why = p ? "" : read(err);
  asr.tinyasr_dealloc(err, 512);
  if (!p) throw new Error(why);
  return p;
};

async function bytes(url: string, token: string): Promise<Uint8Array> {
  const r = await fetch(url, { headers: { "x-liner-token": token } });
  if (!r.ok || !r.body) throw new Error(`${r.status}`);
  return new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
}

async function load(m: Extract<ToListener, { type: "load" }>) {
  const [program, pack, ear] = await Promise.all([fetch(m.wasm).then((r) => r.arrayBuffer()), bytes(m.pack, m.token), bytes(m.ear, m.token)]);
  asr = (await WebAssembly.instantiate(program, { env: { now: () => performance.now() / 1000 } })).instance.exports as unknown as Asr;
  const a = put(pack);
  const e = put(ear);
  models = orSay((err, len) => asr.tinyasr_load(...a, ...e, err, len));
  asr.tinyasr_dealloc(...a);
  asr.tinyasr_dealloc(...e);
}

function end() {
  if (session) asr.tinyasr_session_free(session);
  session = hearing = 0;
}

async function take(m: ToListener) {
  if (m.type === "load") return load(m);
  if (m.type === "begin") {
    end();
    const lang = put(new TextEncoder().encode(`${m.lang}\0`));
    session = orSay((err, len) => asr.tinyasr_session_new(models, lang[0], asr.tinyasr_clock(), BEAM, 0, err, len));
    asr.tinyasr_dealloc(...lang);
    hearing = m.id;
    return;
  }
  // Sound or an end for a hearing that is over already.
  if (m.id !== hearing) return;
  if (m.type === "sound") {
    const n = m.sound.length;
    const p = asr.tinyasr_alloc(n * 4);
    new Float32Array(asr.memory.buffer, p, n).set(m.sound);
    const heard = events(asr.tinyasr_session_push(session, p, n));
    asr.tinyasr_dealloc(p, n * 4);
    if (heard.length) page.postMessage({ type: "heard", id: m.id, events: heard });
  } else {
    if (m.type === "finish") page.postMessage({ type: "heard", id: m.id, events: events(asr.tinyasr_session_finish(session)), done: true });
    end();
  }
}

let last: Promise<unknown> = Promise.resolve();
page.onmessage = ({ data }) => void (last = last.then(() => take(data)).catch((e: unknown) => page.postMessage({ type: "failed", why: String(e) })));

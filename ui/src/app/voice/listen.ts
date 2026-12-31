/*
  One hearing, from the microphone to words: the browser gives the sound (mic.js), the recognizer's thread gives the words
  (listener.ts), and whoever asked gets both as they come. Only one runs in a window at a time; a new one ends the last, keeping its
  words. The sound is held in this window's memory for as long as it takes to hear it, and is never saved or sent anywhere.
*/
import { packOf, VOICE_EAR, voiceFile } from "@contracts";
import { voiceAt } from "../engine";
import type { FromListener, ToListener } from "./listener.ts";
import { hear, meter, NOTHING, type Heard } from "./rules.ts";

/** `off`: the system or the person said no to the microphone. `none`: there is no microphone. `broke`: anything else. */
export type MicTrouble = "off" | "none" | "broke";
export type Listening = {
  /** Stops listening, and gives what was heard once the last of it is settled. */ keep: () => Promise<Heard>;
  /** Stops at once. */ drop: () => void;
};
type Wants = {
  lang: string;
  mic: string;
  onHeard: (h: Heard) => void;
  onLevel?: (loud: number) => void;
  /** It ended by itself: the microphone went, it broke, nobody spoke, or another hearing began. */ onEnd: (why?: MicTrouble) => void;
};

/** Files of their own beside the app's: a server's page runs nothing that isn't one (vite.config.ts keeps the small one out of the script). */
const MIC = () => new URL("./mic.js", import.meta.url).href;
const PROGRAM = () => new URL("./tinyasr.wasm", import.meta.url).href;

/** A microphone nobody speaks into is let go after this long. */
const QUIET_MS = 90_000;
/** The recognizer takes some 200 MB, so it goes when it wasn't needed for this long. */
const IDLE_MS = 120_000;
/** The last words are settled well within this. */
const LAST_MS = 8_000;

let thread: { pack: string; worker: Worker } | null = null;
let idle: number | undefined;
let count = 0;
let current: { cut: () => void } | null = null;

const tell = (w: Worker, m: ToListener, move: Transferable[] = []) => w.postMessage(m, move);
const letGo = () => {
  window.clearTimeout(idle);
  thread?.worker.terminate();
  thread = null;
};

/** The recognizer with this language's pack, the one there if it has it. */
function recognizer(lang: string): Worker {
  const pack = packOf(lang)!.id;
  window.clearTimeout(idle);
  if (thread?.pack === pack) return thread.worker;
  letGo();
  const worker = new Worker(new URL("./listener.ts", import.meta.url), { type: "module" });
  thread = { pack, worker };
  const model = voiceAt(voiceFile(pack));
  tell(worker, { type: "load", wasm: PROGRAM(), pack: model.url, ear: voiceAt(voiceFile(VOICE_EAR.id)).url, token: model.token });
  return worker;
}

const troubleOf = (e: unknown): MicTrouble => {
  const name = (e as { name?: string } | null)?.name;
  return name === "NotAllowedError" || name === "SecurityError" ? "off" : name === "NotFoundError" || name === "OverconstrainedError" ? "none" : "broke";
};

/** Asks for the microphone and listens. Rejects with a MicTrouble when it can't. */
export async function listen(want: Wants): Promise<Listening> {
  current?.cut();
  const id = ++count;
  let stream: MediaStream | undefined;
  let audio: AudioContext | undefined;
  const shutMic = () => {
    for (const t of stream?.getTracks() ?? []) t.stop();
    void audio?.close().catch(() => {});
    stream = audio = undefined;
  };
  try {
    // As the microphone hears it: the recognizer was taught on plain sound. An id that is gone gives the system's own choice.
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, ...(want.mic && { deviceId: { ideal: want.mic } }) } });
    audio = new AudioContext();
    await audio.audioWorklet.addModule(MIC());
    if (audio.state === "suspended") await audio.resume();
  } catch (e) {
    shutMic();
    throw troubleOf(e);
  }
  // Two asked while the system's question was up: the last one listens.
  if (id !== count) {
    shutMic();
    throw "broke" satisfies MicTrouble;
  }

  const worker = recognizer(want.lang);
  let heard = NOTHING;
  let over = false;
  let quiet: number | undefined;
  let settled: ((h: Heard) => void) | undefined;
  const heardNow = () => {
    window.clearTimeout(quiet);
    quiet = window.setTimeout(() => stop(), QUIET_MS);
  };
  const close = () => {
    if (over) return;
    over = true;
    window.clearTimeout(quiet);
    shutMic();
    if (current === me) current = null;
  };
  /** Nothing more comes from the recognizer for this hearing. */
  const leave = () => {
    worker.removeEventListener("message", onSay);
    worker.removeEventListener("error", onBreak);
    window.clearTimeout(idle);
    // Its last words can come once another hearing has begun: that one needs the recognizer.
    if (!current) idle = window.setTimeout(letGo, IDLE_MS);
  };
  const stop = (why?: MicTrouble) => {
    if (over) return;
    close();
    tell(worker, { type: "drop", id });
    leave();
    want.onEnd(why);
  };
  const onBreak = () => {
    // Whatever it was at is lost: the next hearing starts a new one.
    letGo();
    if (settled) (leave(), settled(heard));
    else stop("broke");
  };
  const onSay = ({ data }: MessageEvent<FromListener>) => {
    if (data.type === "failed") return onBreak();
    if (data.id !== id) return;
    heard = hear(heard, data.events);
    if (data.done) return void (leave(), settled?.(heard));
    if (over) return;
    heardNow();
    want.onHeard(heard);
  };
  const me = { cut: () => stop() };
  current = me;
  worker.addEventListener("message", onSay);
  worker.addEventListener("error", onBreak);
  tell(worker, { type: "begin", id, lang: want.lang });

  const loud = meter();
  const node = new AudioWorkletNode(audio, "liner-mic");
  node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
    if (over) return;
    want.onLevel?.(loud(data));
    tell(worker, { type: "sound", id, sound: data }, [data.buffer]);
  };
  audio.createMediaStreamSource(stream).connect(node);
  // Unplugged, or taken back in the system's settings.
  for (const t of stream.getTracks()) t.addEventListener("ended", () => stop("none"));
  heardNow();

  return {
    keep: () =>
      new Promise((done) => {
        if (over) return done(heard);
        close();
        const late = window.setTimeout(() => (leave(), done(heard)), LAST_MS);
        settled = (h) => (window.clearTimeout(late), done(h));
        tell(worker, { type: "finish", id });
      }),
    drop: () => {
      if (over) return;
      close();
      tell(worker, { type: "drop", id });
      leave();
    },
  };
}

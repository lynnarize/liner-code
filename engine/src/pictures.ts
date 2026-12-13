/*
  Liner Design's AI pictures (pictures a model generates from words, never the person's own files),
  optional, from one of two kinds of maker: an OpenAI-Images-compatible endpoint set up in Settings ›
  Agent tools ("AI pictures": settings.pictures, its key in the keychain as pictureKey(id)), or
  ChatGPT through the Codex CLI the person is signed in to (pictures-codex.ts: offered when the
  runtime found Codex signed in, listed after the endpoints, id CODEX_PICTURES, no key, no setting).
  A picture is saved under the design file's assets/; the lean's colours go with every ask, so
  pictures keep to them, unless the ask says lean: false. The design file names its maker
  (pictures.model: an endpoint's id or CODEX_PICTURES, or null for no one, which refuses at once and
  asks nobody); unset, or one that isn't there any more, is Settings' first, else Codex.

  An ask makes up to four takes, all saved; one may go into a layer and the rest stay known as takes
  of the same ask, so pictures.place can put another in as one undoable step. Every picture made or
  added is recorded in the engine's own home (design-prefs.ts), where the agent can't forge who made
  it; pictures.list reads assets/ against that record. pictures.change makes a new picture from one
  in assets/ (cut out, extend, sharpen, recolour to the lean, a matching set), through Codex with the
  picture attached or an endpoint's /images/edits. pictures.add puts a picture file of the person's
  own into assets/ the same way. drawOne asks an endpoint for one picture for the dots behind Home
  (wallpaper.draw). Every picture path handed to a pictures.* call must lie inside the design's assets/.

  Before an agent's picture the person is asked on a card on the timeline (the runtime's askLiner,
  as an add-on's install is): before the session's first one, before each, or never, as the design
  file's `pictures.ask` says ("first" when it says nothing). The person's own press in the
  inspector is their yes already. The key goes only in the request's header: never in a result,
  an error or a log, and never after a redirect. Tested only against a local fake.
*/
import { createHash } from "node:crypto";
import { closeSync, lstatSync, openSync, readdirSync, readFileSync, readSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { DesignFile, PictureChange, PictureEndpoint, PictureInfo, PictureLayer, PictureLook, PictureModel, ProviderInfo } from "../../contracts/src/index.ts";
import type { FrameOp } from "../../contracts/src/design.ts";
import { CODEX_PICTURES, pictureKey } from "../../contracts/src/index.ts";
import type { McpResult } from "./agent-tools.ts";
import { LOOPBACK, addressesOf, normalIp, privateIp } from "./ip.ts";
import { applyFrame, designDir, designFor, drawNow, linkFree, frameOf, readFile, readFrame, writeFrame, type DesignCall, type DesignCtx, type DesignRpc } from "./canvas.ts";
import { applyOps, attr, byId, elements, parse, stamp } from "./canvas-html.ts";
import { pictureRecord, recordPictures, type PictureRecord } from "./design-prefs.ts";
import { atomic, readLean } from "./lean.ts";
import { codexBin, codexPictures } from "./pictures-codex.ts";
import { keepsKeys } from "./providers/codex-keys.ts";
import { uid } from "./store.ts";

export { TOOLS } from "./pictures-tools.ts";

export type PicturesMethod = "pictures.models" | "pictures.make" | "pictures.add" | "pictures.list" | "pictures.place" | "pictures.change" | "pictures.stop";

/** A picture model's answer takes this long at most. */
const WAIT = 180_000;
const MAX_COUNT = 4;

/**
  Where the Codex maker learns whether Codex is there and signed in, and the environment it runs in: the runtime's own look at
  the tools (providerInfo) and envFor("codex"), handed over by api.ts per store, so the lookup lives in codex.ts alone.
*/
export type CodexSource = { info: () => ProviderInfo | undefined; env: () => NodeJS.ProcessEnv; /** Whether Codex's sandbox here can close places to reading (codex-keys.ts keepsKeys, the default). */ profiles?: () => boolean };
const codexSources = new WeakMap<object, CodexSource>();
export function useCodex(store: object, src: CodexSource) {
  codexSources.set(store, src);
}

/** The maker's name for Codex, as the picker and data-by say it. */
export const CODEX_NAME = "ChatGPT, via Codex";
const ALL_CHANGES: PictureChange[] = ["cutout", "extend", "sharpen", "recolour", "set"];
/**
  What an endpoint can change, through /images/edits: OpenAI's gpt-image models take a picture and a clear background; extend
  would need a mask on a larger canvas, which Liner doesn't draw. Other models' edits aren't dependable, so none.
*/
const endpointCan = (e: PictureEndpoint): PictureChange[] => (/^gpt-image/i.test(e.model) ? ["cutout", "sharpen", "recolour", "set"] : []);

/** A maker of pictures: an endpoint of Settings, or Codex as the runtime found it. */
type Maker = { kind: "openai-images"; id: string; name: string; e: PictureEndpoint } | { kind: "codex"; id: string; name: string; bin: string; env: NodeJS.ProcessEnv; profiled: boolean };

const endpointMaker = (e: PictureEndpoint): Maker => ({ kind: "openai-images", id: e.id, name: e.label || e.model, e });
/** Codex, when the runtime's look found it installed and signed in (an unknown sign-in doesn't count). */
function codexMaker(ctx: Pick<DesignCtx, "store">): Maker | undefined {
  const src = codexSources.get(ctx.store);
  const info = src?.info();
  if (!src || !info?.available || info.signedIn !== true) return undefined;
  const env = src.env();
  const bin = codexBin(env);
  return bin ? { kind: "codex", id: CODEX_PICTURES, name: CODEX_NAME, bin, env, profiled: src.profiles ? src.profiles() : keepsKeys() } : undefined;
}
const canOf = (m: Maker) => (m.kind === "codex" ? ALL_CHANGES : endpointCan(m.e));

/** Who makes pictures, as the app lists them: Settings' endpoints (no url, no key), then Codex when it's there and signed in. */
export function models(ctx: Pick<DesignCtx, "store">): PictureModel[] {
  const own: PictureModel[] = (ctx.store.settings.pictures ?? []).map((e) => ({ id: e.id, name: e.label || e.model, kind: "openai-images", model: e.model, label: e.label || e.model, via: "your endpoint", paid: "your key", can: endpointCan(e) }));
  // "your ChatGPT plan" even when Codex is signed in with an OpenAI key: ProviderInfo (codex.ts detect) keeps only signedIn, not which sign-in.
  return codexMaker(ctx) ? [...own, { id: CODEX_PICTURES, name: CODEX_NAME, kind: "codex", label: "ChatGPT pictures", via: "via Codex", paid: "your ChatGPT plan", can: ALL_CHANGES }] : own;
}

/** A maker by its id: an endpoint's, or CODEX_PICTURES. */
function makerById(ctx: Pick<DesignCtx, "store">, id: string): Maker | undefined {
  if (id === CODEX_PICTURES) return codexMaker(ctx);
  const e = endpointOf(ctx, id);
  return e && endpointMaker(e);
}
/** The first maker there is: Settings' first endpoint, else Codex. */
function firstMaker(ctx: Pick<DesignCtx, "store">): Maker | undefined {
  const e = endpointOf(ctx);
  return e ? endpointMaker(e) : codexMaker(ctx);
}
/** What an ask that named a maker that isn't there is told. */
const gone = (id: string) => (id === CODEX_PICTURES ? "ChatGPT via Codex isn't available now: Codex isn't installed here, or isn't signed in (run codex login)." : "That AI pictures model isn't in Settings any more.");

const endpointOf = (ctx: Pick<DesignCtx, "store">, id?: string): PictureEndpoint | undefined => {
  const all = ctx.store.settings.pictures ?? [];
  return id ? all.find((e) => e.id === id) : all[0];
};

/** An answer, or a picture fetched by its link, is read up to this much and refused beyond it. */
export const ANSWER_MAX = 40 * 1024 * 1024;

// Kept here too for what imported them from pictures.ts before Ping an app (then Tell an app) needed them.
export { LOOPBACK, normalIp, privateIp };

/**
  A picture model's base address: https, or http only on this Mac (localhost, 127.0.0.1, [::1]), so
  its key never crosses the network in clear. Checked where the endpoint is saved and where it's used.
*/
export function checkEndpointUrl(url: unknown) {
  let u: URL;
  try {
    u = new URL(String(url ?? "").trim());
  } catch {
    throw new Error("An AI pictures model's address must be a full URL, starting https://.");
  }
  if (u.protocol === "https:" || (u.protocol === "http:" && LOOPBACK(u.hostname))) return u;
  throw new Error("An AI pictures model's address must start https:// (http:// only for one on this Mac), so its key never goes across the network in clear.");
}

/** A response's body, up to max bytes: refused beyond, by its stated length or as it comes. */
async function readCapped(r: Response, max: number, what: string): Promise<Buffer> {
  const said = Number(r.headers.get("content-length") ?? NaN);
  if (said > max) throw new Error(`${what} was over ${Math.round(max / 1024 / 1024)} MB, so it wasn't read.`);
  const chunks: Buffer[] = [];
  let got = 0;
  if (!r.body) return Buffer.alloc(0);
  for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) {
    got += c.length;
    if (got > max) {
      await r.body.cancel().catch(() => {});
      throw new Error(`${what} was over ${Math.round(max / 1024 / 1024)} MB, so it wasn't read.`);
    }
    chunks.push(Buffer.from(c));
  }
  return Buffer.concat(chunks);
}

/**
  A picture an endpoint answered with a link to: over https; on this Mac (http or https) only when
  the endpoint itself is on this Mac; never from a private network unless the endpoint itself is on
  that host; no redirects; capped; without the key.
  (The name is looked up once here and again by fetch; a name that changes its address between the
  two is not caught.)
*/
export async function fetchLinked(link: string, endpoint: URL, signal: AbortSignal): Promise<Buffer> {
  let u: URL;
  try {
    u = new URL(link);
  } catch {
    throw new Error("The AI pictures model answered with a link that isn't one.");
  }
  const host = normalIp(u.hostname);
  if (!(u.protocol === "https:" || (u.protocol === "http:" && LOOPBACK(u.hostname)))) throw new Error("The AI pictures model answered with a link that isn't https, so it wasn't fetched.");
  // A remote endpoint never gets a request sent to a service on this Mac on its behalf.
  if (LOOPBACK(u.hostname) && !LOOPBACK(endpoint.hostname)) throw new Error("The AI pictures model answered with a link to this Mac, which only an AI pictures model on this Mac may do, so it wasn't fetched.");
  if (!LOOPBACK(u.hostname) && u.hostname !== endpoint.hostname) {
    const ips = await addressesOf(host);
    if (!ips.length || ips.some(privateIp)) throw new Error("The AI pictures model answered with a link into a private network, so it wasn't fetched.");
  }
  const r = await fetch(u, { signal, redirect: "error" });
  if (!r.ok) throw new Error(`The picture's link answered ${r.status}.`);
  return readCapped(r, ANSWER_MAX, "The picture");
}

/** What a design file with AI pictures off (its model null) is answered: one sentence an agent can act on. */
export const NO_ONE = "AI pictures are off for this design file, so no picture was made and nothing was charged. Leave a labelled empty box where the picture goes (say in it what it would show) and carry on; don't ask for AI pictures again in this file. The person's own image files always work: they can drop one on the box.";
/** What design_picture answers when no AI pictures model is set up at all: the same, and never a nudge to add one. */
export const NO_MODEL = "There's no AI pictures model, so no picture was made and nothing was charged. Leave a labelled empty box where the picture goes (say in it what it would show) and carry on. The person's own image files always work: they can drop one on the box.";

/** The maker a design file uses: its own choice, null for no one; unset, or one that isn't there any more, is Settings' first, else Codex. */
function modelFor(ctx: Pick<DesignCtx, "store">, file: DesignFile): Maker | null | undefined {
  const want = file.pictures?.model;
  if (want === null) return null;
  return (want ? makerById(ctx, want) : undefined) ?? firstMaker(ctx);
}

/** The sizes OpenAI's image models draw: the nearest by shape. Other endpoints take them too. */
export const sizeFor = (w: number, h: number) => (w / h > 1.2 ? "1536x1024" : h / w > 1.2 ? "1024x1536" : "1024x1024");

/** A message with the key taken out, wherever it is. */
const scrub = (s: string, key?: string) => (key ? s.split(key).join("…") : s).replace(/(Bearer\s+)[\w.~+/=-]{6,}/gi, "$1…").replace(/\b(sk-[\w-]{4})[\w-]{8,}/g, "$1…");

/** Words for a file name from the prompt: "a-harbour-at-dusk". */
const stem = (prompt: string) => prompt.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").split("-").slice(0, 6).join("-") || "picture";

/** The lean's colours as words ("Deep #F7F8F5, Mark #C4127A"), or "" when it has none. Its colours and nothing else of it go to a maker. */
function paletteOf(cwd: string, file: DesignFile) {
  let tokens;
  try {
    tokens = readLean(cwd, file).tokens;
  } catch {
    // a lean that leads out of the folder: none of it goes to the endpoint
    return "";
  }
  return tokens.colours.filter((x) => !/\(/.test(x.name)).slice(0, 8).map((x) => `${x.name} ${x.value}`).join(", ");
}

/** The lean's colours, said to the model with the ask. */
function withLean(cwd: string, file: DesignFile, prompt: string) {
  const c = paletteOf(cwd, file);
  return c ? `${prompt.trim()}\n\nKeep to this palette: ${c}.` : prompt.trim();
}

/** The words a look (the box's kind chips) puts before the ask. */
const LOOKS: Record<PictureLook, string> = {
  photo: "A photograph.",
  illustration: "An illustration.",
  icon: "A simple icon on a plain background.",
  texture: "A seamless texture that tiles.",
  cutout: "The subject alone on a fully transparent background.",
};
const looked = (look: PictureLook | undefined, prompt: string) => (look && LOOKS[look] ? `${LOOKS[look]} ${prompt}` : prompt);

export type Made = { paths: string[]; cost?: number; ms: number; model: string; ask: string };

/** What a picture model is asked: the words as sent, how many, and an OpenAI size ("1536x1024"); with `edit`, a picture to change (/images/edits). */
type Ask = { prompt: string; n: number; size: string; signal?: AbortSignal; progress?: (done: number, error?: string) => void; transparent?: boolean; edit?: { bytes: Buffer; kind: string } };

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", webp: "image/webp", gif: "image/gif", avif: "image/avif" };

/**
  One request to an AI pictures endpoint and its answer, shared by make and drawOne so both keep
  the same safety: the address checked, no redirects, the answer capped, a linked picture fetched
  on fetchLinked's terms, bytes kept only when they are a picture, the key only in the header and
  scrubbed from every error. Each picture goes to `save` (`i` of `of`); it says how many were kept.
*/
async function ask(e: PictureEndpoint, key: string | undefined, o: Ask, save: (bytes: Buffer, kind: string, i: number, of: number) => void | Promise<void>): Promise<{ saved: number; cost?: number }> {
  const progress = o.progress ?? (() => {});
  const base = checkEndpointUrl(e.url);
  const url = `${e.url.trim().replace(/\/+$/, "")}/images/${o.edit ? "edits" : "generations"}`;
  const gpt = /^gpt-image/i.test(e.model);
  const body = { model: e.model, prompt: o.prompt, n: o.n, size: o.size, ...(gpt ? {} : { response_format: "b64_json" }), ...(gpt && o.transparent ? { background: "transparent" } : {}) };
  let answer: { data?: { b64_json?: string; url?: string }[]; usage?: { cost?: number }; cost?: number; error?: { message?: string } };
  try {
    const signal = o.signal ? AbortSignal.any([o.signal, AbortSignal.timeout(WAIT)]) : AbortSignal.timeout(WAIT);
    // A picture to change goes as a form, the picture as its file, as the edits route takes it; fetch writes the form's boundary.
    let sent: string | FormData = JSON.stringify(body);
    if (o.edit) {
      const form = new FormData();
      for (const [k, v] of Object.entries(body)) form.append(k, String(v));
      form.append("image", new Blob([new Uint8Array(o.edit.bytes)], { type: MIME[o.edit.kind] ?? "image/png" }), `picture.${o.edit.kind}`);
      sent = form;
    }
    const r = await fetch(url, { method: "POST", headers: { ...(o.edit ? {} : { "content-type": "application/json" }), ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: sent, signal, redirect: "error" });
    const raw = (await readCapped(r, ANSWER_MAX, `${e.label || "The AI pictures model"}'s answer`)).toString("utf8");
    try {
      answer = JSON.parse(raw);
    } catch {
      answer = {};
    }
    if (o.edit && (r.status === 404 || r.status === 405)) throw new Error(`${e.label || "The AI pictures model"} can't change a picture: its address has no /images/edits.`);
    if (!r.ok) throw new Error(`${e.label || "The AI pictures model"} answered ${r.status}${answer.error?.message ? `: ${String(answer.error.message).slice(0, 300)}` : ""}.`);
  } catch (err) {
    // Stopped by the asker: said as a stop, not as the endpoint failing (produce says it once).
    if (o.signal?.aborted) throw new Error(STOPPED);
    const why = err instanceof Error ? (err.name === "TimeoutError" ? `${e.label || "The AI pictures model"} took too long to answer.` : /fetch failed|ECONNREFUSED|ENOTFOUND/i.test(err.message + String((err as { cause?: unknown }).cause ?? "")) ? `${e.label || "The AI pictures model"} didn't answer at ${new URL(url).host}.` : err.message) : String(err);
    const said = scrub(why, key);
    progress(0, said);
    throw new Error(said);
  }
  const pictures = (answer.data ?? []).slice(0, o.n);
  if (!pictures.length) {
    progress(0, "No picture came back.");
    throw new Error(`${e.label || "The AI pictures model"} sent no picture back.`);
  }
  let saved = 0;
  let refused = "";
  for (const [i, p] of pictures.entries()) {
    let bytes: Buffer | null = p.b64_json ? Buffer.from(p.b64_json, "base64") : null;
    // An endpoint that answers with a link to the picture: fetched once, without the key, on the terms above.
    if (!bytes && p.url) {
      try {
        bytes = await fetchLinked(p.url, base, o.signal ? AbortSignal.any([o.signal, AbortSignal.timeout(WAIT)]) : AbortSignal.timeout(WAIT));
      } catch (err) {
        refused = err instanceof Error ? err.message : String(err);
        continue;
      }
    }
    if (!bytes?.length) continue;
    // Saved as what its bytes are, and only if they're a picture.
    const kind = kindOf(bytes);
    if (!kind) {
      refused = `${e.label || "The AI pictures model"} sent something that isn't a picture, so it wasn't saved.`;
      continue;
    }
    await save(bytes, kind, i, pictures.length);
    progress(++saved);
  }
  if (!saved) {
    const why = refused || `${e.label || "The AI pictures model"} sent nothing that could be saved as a picture.`;
    progress(0, why);
    throw new Error(why);
  }
  const cost = typeof answer.cost === "number" ? answer.cost : typeof answer.usage?.cost === "number" ? answer.usage.cost : undefined;
  return { saved, ...(cost !== undefined ? { cost } : {}) };
}

/**
  One ask of a maker, its pictures saved under the design's assets/ and recorded (design-prefs.ts) as takes of one ask: their
  paths from the design's folder ("assets/harbour-1.png"). `sent` is the words as the maker gets them (with the lean's colours
  and the look), `words` as the record keeps them. Throws a plain sentence when the maker fails; a key is never in it.
*/
/**
  The runs going now, by their call (the asker's own name for the ask, else the engine's), each with what stops it: pictures.stop
  stops one, and the engine's quit (ctx.close) stops them all, so no Codex outlives the engine.
*/
const runs = (ctx: Pick<DesignCtx, "keep" | "onClose">) =>
  ctx.keep("pictures.runs", () => {
    const going = new Map<string, AbortController>();
    ctx.onClose(() => {
      for (const c of going.values()) c.abort();
      going.clear();
    });
    return going;
  });

/** Stops the run its asker named `call`; one that isn't running is left be. Its make or change rejects with STOPPED. */
export function stop(ctx: DesignCtx, call: string) {
  runs(ctx).get(String(call ?? ""))?.abort();
}

/** What a stopped make or change rejects with. */
export const STOPPED = "Stopped: no picture was made.";

async function produce(ctx: DesignCtx, o: { threadId?: string; call?: string; cwd: string; slug: string; maker: Maker; sent: string; words: string; n: number; size: string; look?: PictureLook; lean?: boolean; transparent?: boolean; signal?: AbortSignal; edit?: { bytes: Buffer; kind: string; how: PictureChange; from: string }; /** The caller says the change itself (design_picture). */ quiet?: boolean }): Promise<Made> {
  // The asker's own name for it, when it gave one (the inspector's Make), so its progress events find their row and pictures.stop finds it.
  const call = o.call ?? uid("pic");
  const going = runs(ctx);
  if (going.has(call)) throw new Error("A picture is already being made under that name.");
  const stopper = new AbortController();
  going.set(call, stopper);
  const signal = o.signal ? AbortSignal.any([o.signal, stopper.signal]) : stopper.signal;
  try {
    return await producing(ctx, { ...o, signal }, call);
  } finally {
    going.delete(call);
  }
}

async function producing(ctx: DesignCtx, o: Parameters<typeof produce>[1] & { signal: AbortSignal }, call: string): Promise<Made> {
  const m = o.maker;
  const started = Date.now();
  const progress = (done: number, error?: string) => o.threadId && ctx.emit({ type: "pictures.progress", threadId: o.threadId, call, done, count: o.n, at: Date.now(), ...(error ? { error } : {}) });
  progress(0);
  const saved: { rel: string; abs: string; bytes: Buffer }[] = [];
  let named = "";
  const save = (bytes: Buffer, kind: string, i: number, of: number) => {
    named ||= `${stem(o.edit ? `${o.edit.from.split("/").pop()!.replace(/\.\w+$/, "")} ${o.edit.how}` : o.words)}-${Date.now().toString(36)}`;
    const rel = `assets/${named}${of > 1 ? `-${i + 1}` : ""}.${kind}`;
    saved.push({ rel, abs: assetWrite(o.cwd, o.slug, rel, bytes), bytes });
  };
  let cost: number | undefined;
  try {
    if (m.kind === "openai-images") {
      cost = (await ask(m.e, ctx.keys.get(pictureKey(m.e.id)), { prompt: o.sent, n: o.n, size: o.size, signal: o.signal, progress, transparent: o.transparent, ...(o.edit ? { edit: o.edit } : {}) }, save)).cost;
    } else {
      let got;
      try {
        got = await codexPictures({ bin: m.bin, env: m.env, prompt: o.sent, n: o.n, size: o.size, signal: o.signal, max: ANSWER_MAX, profile: m.profiled, ...(o.edit ? { attach: o.edit } : {}) });
      } catch (err) {
        const why = err instanceof Error ? err.message : String(err);
        progress(0, why);
        throw new Error(why);
      }
      for (const [i, p] of got.entries()) {
        save(p.bytes, p.kind, i, got.length);
        progress(i + 1);
      }
    }
    if (o.signal.aborted) throw new Error(STOPPED);
  } catch (err) {
    // Nothing half-made stays: pictures saved before a stop or a failure go, and none of them was recorded yet.
    for (const p of saved) rmSync(p.abs, { force: true });
    if (o.signal.aborted) {
      progress(0, STOPPED);
      throw new Error(STOPPED);
    }
    throw err;
  }
  const ms = Date.now() - started;
  const askId = uid("ask");
  const at = Date.now();
  recordPictures(
    ctx.store.home,
    saved.map((p, i) => ({
      abs: p.abs,
      bytes: p.bytes,
      rec: { maker: { kind: m.kind, id: m.id, name: m.name }, words: o.words, ...(o.look ? { look: o.look } : {}), ...(o.lean === false ? { lean: false as const } : {}), at, ms, ...(cost !== undefined && i === 0 ? { cost } : {}), ask: askId, take: i + 1, of: saved.length, ...(o.edit ? { from: o.edit.from, how: o.edit.how } : {}) },
    })),
  );
  // New pictures in assets/ are a change to the design (the Library's count, the Pictures tab), said as pictures.add says it.
  if (!o.quiet) ctx.emit({ type: "canvas.changed", cwd: o.cwd, file: o.slug, by: "you", ...(o.threadId ? { threadId: o.threadId } : {}), at: Date.now() });
  return { paths: saved.map((p) => p.rel), ms, model: m.name, ask: askId, ...(cost !== undefined ? { cost } : {}) };
}

/** The maker an ask uses: the one it named, else the file's own (null: no one), else the first there is; refused in a plain sentence when there's none. */
function makerFor(ctx: DesignCtx, file: DesignFile, model?: string): Maker {
  const chosen = model ? makerById(ctx, model) : modelFor(ctx, file);
  if (chosen === null) throw new Error(NO_ONE);
  if (!chosen) throw new Error(model ? gone(model) : "There's no AI pictures model. Your own image files always work: drop one on a frame, or use the Picture tool.");
  return chosen;
}

/** The drawn frame and element a picture is to go into, checked before anything is made or charged for. */
function intoOf(ctx: DesignCtx, cwd: string, slug: string, file: DesignFile, into: PictureLayer | undefined) {
  if (!into) return undefined;
  const target = frameOf(file, into.frame);
  if (target.kind === "live") throw new Error(`${target.name} is a live frame: put the picture in the project's own files instead.`);
  if (!byId(parse(stamp(readFrame(ctx, cwd, slug, target.id)).html), String(into.id ?? ""))) throw new Error(`There's no element ${String(into.id ?? "").slice(0, 40)} in ${target.name}, so no picture was made.`);
  return target;
}

/**
  Asks the picture maker for `count` takes and saves them under the design's assets/; with `into`, the first goes into that
  element by the person's hand, as one undoable step (`placed`, canvas.frame.apply's answer). Throws a plain sentence when
  there's no maker, or it fails; a key is never in it.
*/
export async function make(ctx: DesignCtx, o: { threadId?: string; call?: string; cwd: string; slug: string; prompt: string; size: { w: number; h: number }; count?: number; model?: string; lean?: boolean; look?: PictureLook; into?: PictureLayer; signal?: AbortSignal; quiet?: boolean }): Promise<Made & { placed?: ReturnType<typeof applyFrame> }> {
  const file = readFile(ctx, o.cwd, o.slug);
  // A model named in the ask wins; else the file's own (null: no one), else Settings' first, else Codex.
  const maker = makerFor(ctx, file, o.model);
  const prompt = String(o.prompt ?? "").trim();
  if (!prompt) throw new Error("Say what the picture shows.");
  const look = o.look && LOOKS[o.look] ? o.look : undefined;
  const target = intoOf(ctx, o.cwd, o.slug, file, o.into);
  const n = Math.max(1, Math.min(MAX_COUNT, Math.floor(o.count ?? 1)));
  const sent = looked(look, o.lean === false ? prompt : withLean(o.cwd, file, prompt));
  const made = await produce(ctx, { ...(o.threadId ? { threadId: o.threadId } : {}), ...(o.call ? { call: o.call } : {}), cwd: o.cwd, slug: o.slug, maker, sent, words: prompt, n, size: sizeFor(o.size.w, o.size.h), look, lean: o.lean, transparent: look === "cutout", signal: o.signal, quiet: o.quiet });
  if (!target || !o.into) return made;
  return { ...made, placed: place(ctx, o.cwd, o.slug, target.id, String(o.into.id), made.paths[0], { by: "you", ...(o.threadId ? { threadId: o.threadId } : {}) }) };
}

/** What each change asks the maker, the picture attached. */
function changeWords(how: PictureChange, o: { n: number; size: string; palette: string; words?: string }) {
  const also = o.words?.trim() ? ` Also: ${o.words.trim()}` : "";
  switch (how) {
    case "cutout":
      return `Cut the subject of the attached picture out of its background: keep the subject exactly as it is, on a fully transparent background.${also}`;
    case "extend":
      return `Extend the attached picture outward to fill a ${o.size} picture: keep everything already in it exactly as it is, and carry the scene on naturally at the edges.${also}`;
    case "sharpen":
      return `Make the attached picture sharper and more detailed, at twice its size where your tool can: the same picture and framing, nothing added or taken away.${also}`;
    case "recolour":
      return `Recolour the attached picture to this palette, keeping its subject, light and framing: ${o.palette}.${also}`;
    case "set":
      return `Make ${o.n} more pictures that match the attached one in style, light and palette, each of a different subject that sits well beside it.${also}`;
  }
}
/** A change by its name in a sentence. */
const CHANGE_SAID: Record<PictureChange, string> = { cutout: "cut out a picture's background", extend: "extend a picture", sharpen: "sharpen a picture", recolour: "recolour a picture", set: "make a matching set" };

/**
  A new picture (a matching set: `count` of them, 3 when left out) made from one in the design's assets/: cut out, extended,
  sharpened, recoloured to the lean's colours, or matched. Through Codex the picture is attached; through an endpoint it goes
  to /images/edits. A maker that can't do it (models' `can`) is refused in one sentence before anything is sent.
*/
export async function change(ctx: DesignCtx, o: { threadId?: string; call?: string; cwd: string; slug: string; path: string; how: PictureChange; words?: string; count?: number; model?: string; into?: PictureLayer; signal?: AbortSignal }): Promise<Made & { placed?: ReturnType<typeof applyFrame> }> {
  const file = readFile(ctx, o.cwd, o.slug);
  if (!ALL_CHANGES.includes(o.how)) throw new Error("A picture can be cut out, extended, sharpened, recoloured or matched with a set.");
  const maker = makerFor(ctx, file, o.model);
  if (!canOf(maker).includes(o.how)) throw new Error(`${maker.name} can't ${CHANGE_SAID[o.how]}, so nothing was made.`);
  const src = assetPath(o.cwd, o.slug, o.path);
  const bytes = readFileSync(src.abs);
  if (bytes.length > ANSWER_MAX) throw new Error("That picture is over 40 MB, so it wasn't sent.");
  const kind = kindOf(bytes);
  if (!kind || !["png", "jpg", "webp"].includes(kind)) throw new Error("Only a PNG, JPEG or WebP picture can be changed.");
  const palette = paletteOf(o.cwd, file);
  if (o.how === "recolour" && !palette) throw new Error("The lean has no colours yet, so there's nothing to recolour to.");
  const target = intoOf(ctx, o.cwd, o.slug, file, o.into);
  const rec = pictureRecord(ctx.store.home, src.abs, () => bytes);
  const dims = dimsOf(bytes);
  const size = dims ? sizeFor(dims.w, dims.h) : "1024x1024";
  const n = o.how === "set" ? Math.max(1, Math.min(MAX_COUNT, Math.floor(o.count ?? 3))) : 1;
  const sent = changeWords(o.how, { n, size, palette, words: o.words });
  const words = rec?.words ?? o.words?.trim() ?? "";
  const made = await produce(ctx, { ...(o.threadId ? { threadId: o.threadId } : {}), ...(o.call ? { call: o.call } : {}), cwd: o.cwd, slug: o.slug, maker, sent, words, n, size, transparent: o.how === "cutout", signal: o.signal, edit: { bytes, kind, how: o.how, from: src.rel } });
  if (!target || !o.into) return made;
  return { ...made, placed: place(ctx, o.cwd, o.slug, target.id, String(o.into.id), made.paths[0], { by: "you", ...(o.threadId ? { threadId: o.threadId } : {}) }) };
}

/**
  A picture path from a pictures.* call, which must name a file directly in the design's assets/ ("assets/x.png", or
  "../assets/x.png" as a frame writes it), reached through no link: its path from the design's folder and its own.
*/
export function assetPath(cwd: string, slug: string, path: string) {
  const rel = String(path ?? "").replace(/\\/g, "/").replace(/^(?:\.\.\/)+/, "").replace(/^\.\//, "");
  const name = rel.slice("assets/".length);
  if (!rel.startsWith("assets/") || !name || name.includes("/") || name === "." || name === "..") throw new Error("That picture isn't in the design's assets folder.");
  const abs = linkFree(designDir(cwd, slug), rel);
  if (!lstatSync(abs, { throwIfNoEntry: false })?.isFile()) throw new Error("That picture isn't in the design's assets folder any more.");
  return { rel, abs };
}

/**
  Puts a picture of the design's assets/ into an element of a drawn frame, by canvas.frame.apply's way (one undoable step, the
  same answer), marked with who made it and its words when the record knows them.
*/
export function place(ctx: DesignCtx, cwd: string, slug: string, frame: string, id: string, path: string, by: { by: "you" | "agent"; threadId?: string; base?: string }) {
  const target = frameOf(readFile(ctx, cwd, slug), frame);
  if (target.kind === "live") throw new Error(`${target.name} is a live frame: put the picture in the project's own files instead.`);
  const src = assetPath(cwd, slug, path);
  const rec = pictureRecord(ctx.store.home, src.abs, () => readFileSync(src.abs));
  const ops = placeOps(readFrame(ctx, cwd, slug, target.id), id, `../${src.rel}`, rec && rec.maker.kind !== "you" ? rec.maker.name : null, { prompt: rec?.words, lean: rec?.lean });
  return applyFrame(ctx, cwd, slug, target.id, ops, by);
}

/** The first bytes of a file, enough for its kind and size. */
function head(abs: string, n = 256 * 1024) {
  const fd = openSync(abs, "r");
  try {
    const b = Buffer.alloc(n);
    return b.subarray(0, readSync(fd, b, 0, n, 0));
  } finally {
    closeSync(fd);
  }
}

/** A picture's width and height from its header (PNG, GIF, WebP, JPEG); undefined when it doesn't say within its first bytes. */
export function dimsOf(b: Buffer): { w: number; h: number } | undefined {
  const k = kindOf(b);
  try {
    if (k === "png" && b.length >= 24) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
    if (k === "gif" && b.length >= 10) return { w: b.readUInt16LE(6), h: b.readUInt16LE(8) };
    if (k === "webp" && b.length >= 30) {
      const chunk = b.subarray(12, 16).toString("latin1");
      if (chunk === "VP8 ") return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
      if (chunk === "VP8L") return { w: 1 + (((b[22] & 0x3f) << 8) | b[21]), h: 1 + (((b[24] & 0x0f) << 10) | (b[23] << 2) | ((b[22] & 0xc0) >> 6)) };
      if (chunk === "VP8X") return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    }
    if (k === "jpg") {
      for (let i = 2; i + 9 < b.length; ) {
        if (b[i] !== 0xff) return undefined;
        const m = b[i + 1];
        if (m === 0xff) {
          i++;
          continue;
        }
        if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
          i += 2;
          continue;
        }
        if ((m >= 0xc0 && m <= 0xcf) && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
        i += 2 + b.readUInt16BE(i + 2);
      }
    }
  } catch {
    // a header cut short: no size
  }
  return undefined;
}

/**
  Every picture in the design's assets/ for the Pictures tab, newest first: its size and dimensions read from the file, who made
  it from the engine's record (only while the file is still the one recorded), and where it sits in the drawn frames now.
*/
export function list(ctx: DesignCtx, cwd: string, slug: string): { dir: string; pictures: PictureInfo[] } {
  const file = readFile(ctx, cwd, slug);
  const dir = linkFree(designDir(cwd, slug), "assets");
  if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return { dir, pictures: [] };
  const where = new Map<string, PictureLayer[]>();
  for (const f of file.frames) {
    if (f.kind !== "drawn") continue;
    let html: string;
    try {
      html = readFrame(ctx, cwd, slug, f.id);
    } catch {
      continue;
    }
    if (!html.includes("assets/")) continue;
    for (const el of elements(parse(html))) {
      const id = attr(el, "data-l")?.value;
      if (!id) continue;
      const said = `${attr(el, "src")?.value ?? ""} ${attr(el, "style")?.value ?? ""}`;
      for (const m of said.matchAll(/assets\/([^)"'\s?#&]+)/g)) {
        const at = where.get(m[1]) ?? [];
        if (!at.some((l) => l.frame === f.id && l.id === id)) at.push({ frame: f.id, id });
        where.set(m[1], at);
      }
    }
  }
  const pictures: PictureInfo[] = [];
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    // A link is never listed or read through.
    if (!d.isFile()) continue;
    const abs = join(dir, d.name);
    const top = head(abs);
    if (!kindOf(top)) continue;
    const st = lstatSync(abs);
    const rec: PictureRecord | undefined = pictureRecord(ctx.store.home, abs, () => readFileSync(abs));
    const dims = dimsOf(top);
    const { sha: _sha, size: _size, ...facts } = rec ?? ({} as PictureRecord);
    pictures.push({ path: `assets/${d.name}`, bytes: st.size, ...(dims ? dims : {}), ...(rec ? facts : { maker: { kind: "file", name: "A file in the folder" }, at: Math.round(st.mtimeMs) }), layers: where.get(d.name) ?? [] });
  }
  return { dir, pictures: pictures.sort((a, b) => b.at - a.at || a.path.localeCompare(b.path)) };
}

/** What drawOne says when Settings has no AI pictures model. */
export const NO_DRAW = "There's no AI pictures model, so nothing was drawn and nothing was charged. Add one in Settings › Agent tools, or use a picture of your own.";

/**
  One picture from the words, for the dots behind Home (wallpaper.draw): not a design's, so no lean
  and no assets/; the caller keeps the bytes. The person's press is their yes, as in the inspector.
*/
export async function drawOne(ctx: Pick<DesignCtx, "store" | "keys">, o: { prompt: string; model?: string; size?: string; signal?: AbortSignal }): Promise<{ bytes: Buffer; kind: string; model: string; ms: number; cost?: number }> {
  const e = endpointOf(ctx, o.model);
  if (!e) throw new Error(o.model && (ctx.store.settings.pictures ?? []).length ? "That AI pictures model isn't in Settings any more." : NO_DRAW);
  const prompt = String(o.prompt ?? "").trim();
  if (!prompt) throw new Error("Say what the picture shows.");
  const started = Date.now();
  const got: { bytes: Buffer; kind: string }[] = [];
  const r = await ask(e, ctx.keys.get(pictureKey(e.id)), { prompt, n: 1, size: o.size ?? "1536x1024", signal: o.signal }, (bytes, kind) => void got.push({ bytes, kind }));
  return { ...got[0], model: e.label || e.model, ms: Date.now() - started, ...(r.cost !== undefined ? { cost: r.cost } : {}) };
}

/**
  Puts a picture into an element of a frame by its data-l: an img's src, anything else's background. It keeps who made it, the
  words, and data-lean="0" when the lean's colours were left out, for "Make again". Through canvas-html's applyOps, as the
  inspector's Picture pane does (Pictures.tsx placeIn): the real parser finds the id however it's quoted, a style is split
  where CSS splits it (a data: URL's ';' stays inside its url()), and each value is written for its attribute's own quotes.
*/
export function placeInto(html: string, id: string, src: string, by: string, made: { prompt?: string; lean?: boolean } = {}): string {
  return applyOps(html, placeOps(html, id, src, by, made)).html;
}

/** The FrameOps placeInto applies, for a caller that applies them itself (pictures.place, through canvas.frame.apply). `by` null: no maker mark. */
export function placeOps(html: string, id: string, src: string, by: string | null, made: { prompt?: string; lean?: boolean } = {}): FrameOp[] {
  const el = byId(parse(stamp(html).html), id);
  if (!el) throw new Error(`There's no element ${id} in that frame. design_tree lists them.`);
  const marks = { "data-by": by, "data-prompt": made.prompt ? made.prompt.slice(0, 2000) : null, "data-lean": made.lean === false ? "0" : null };
  return el.tag === "img" ? [{ id, attr: { src, ...marks } }] : [{ id, style: { background: null, "background-image": `url(${src})`, "background-size": "cover", "background-position": "center" } }, { id, attr: marks }];
}

/** The picture files a person may add, by their first bytes: never by the name or a claimed type. SVG (script) is not among them. */
const KINDS: { ext: string; is: (b: Buffer) => boolean }[] = [
  { ext: "png", is: (b) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: "jpg", is: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: "gif", is: (b) => b.length > 6 && /^GIF8[79]a$/.test(b.subarray(0, 6).toString("latin1")) },
  { ext: "webp", is: (b) => b.length > 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP" },
  { ext: "avif", is: (b) => b.length > 12 && b.subarray(4, 8).toString("latin1") === "ftyp" && /^avi[fs]$/.test(b.subarray(8, 12).toString("latin1")) },
];
/** What a picture's bytes are, as an extension; null for anything else. */
export const kindOf = (b: Buffer) => KINDS.find((k) => k.is(b))?.ext ?? null;

/** A picture into the design's assets/, refused when any part of the way there is a link (canvas.ts linkFree). */
function assetWrite(cwd: string, slug: string, rel: string, bytes: Buffer) {
  const abs = linkFree(designDir(cwd, slug), rel);
  atomic(abs, bytes);
  return abs;
}

/** A picture file of the person's own is at most this. */
export const ADD_MAX = 8 * 1024 * 1024;

/**
  A picture file of the person's own ("From a file") into the design's assets/, as a made one is:
  its path from the design's folder ("assets/harbour-3f9a1c2b.png"). Its kind is read from its
  bytes; the stored name is a slug of `name` and a short hash of the bytes, so no part of a path in
  `name` survives and two files never meet.
*/
export function addPicture(ctx: DesignCtx, cwd: string, slug: string, name: string, data: string): string {
  readFile(ctx, cwd, slug);
  const raw = String(data ?? "").replace(/^data:[^,]*,/, "");
  if (raw.length > Math.ceil((ADD_MAX * 4) / 3) + 8) throw new Error("That picture is over 8 MB. Make it smaller, then add it again.");
  const bytes = Buffer.from(raw, "base64");
  if (!bytes.length) throw new Error("That file is empty.");
  if (bytes.length > ADD_MAX) throw new Error("That picture is over 8 MB. Make it smaller, then add it again.");
  const kind = KINDS.find((k) => k.is(bytes));
  if (!kind) throw new Error("That isn't a picture Liner Design takes: add a PNG, JPEG, WebP, GIF or AVIF file (not SVG).");
  const base = String(name ?? "").split(/[\\/]/).pop()!.replace(/\.[a-z0-9]{1,5}$/i, "");
  const rel = `assets/${stem(base).slice(0, 48)}-${createHash("sha256").update(bytes).digest("hex").slice(0, 8)}.${kind.ext}`;
  const abs = assetWrite(cwd, slug, rel, bytes);
  recordPictures(ctx.store.home, [{ abs, bytes, rec: { maker: { kind: "you", name: "You" }, at: Date.now() } }]);
  ctx.emit({ type: "canvas.changed", cwd, file: slug, by: "you", at: Date.now() });
  return rel;
}

/** Sessions that said yes to a picture already ("first" asks only once). */
const asked = (ctx: Pick<DesignCtx, "keep" | "store">) =>
  ctx.keep("pictures.asked", () => {
    const yes = new Set<string>();
    // A session that goes takes its yes with it, so the set holds the sessions there are, not every one that ever asked.
    ctx.store.on((e) => void (e.type === "thread.removed" && yes.delete(e.id)));
    return yes;
  });

// The module's face.

/** The picture model's RPC handlers, for api.ts. pictures.make is the person's own press: it doesn't ask. */
export function rpc(x: () => DesignCtx): DesignRpc<PicturesMethod> {
  return {
    "pictures.models": () => models(x()),
    "pictures.make": async ({ threadId, call, cwd, file, prompt, size, count, model, lean, look, into }) => {
      const c = x();
      const r = await make(c, { threadId, ...(call ? { call } : {}), cwd: c.folder(cwd), slug: file, prompt, size, count, model, lean, look, into });
      return { paths: r.paths, ms: r.ms, ask: r.ask, model: r.model, ...(r.cost !== undefined ? { cost: r.cost } : {}), ...(r.placed ? { placed: { at: r.placed.at, rev: r.placed.rev, from: r.placed.from, undo: r.placed.undo, ids: r.placed.ids } } : {}) };
    },
    "pictures.change": async ({ threadId, call, cwd, file, path, how, words, count, model, into }) => {
      const c = x();
      const r = await change(c, { threadId, ...(call ? { call } : {}), cwd: c.folder(cwd), slug: file, path, how, words, count, model, into });
      return { paths: r.paths, ms: r.ms, ask: r.ask, model: r.model, ...(r.cost !== undefined ? { cost: r.cost } : {}), ...(r.placed ? { placed: { at: r.placed.at, rev: r.placed.rev, from: r.placed.from, undo: r.placed.undo, ids: r.placed.ids } } : {}) };
    },
    "pictures.stop": ({ call }) => (stop(x(), call), null),
    "pictures.list": ({ cwd, file }) => {
      const c = x();
      return list(c, c.folder(cwd), file);
    },
    "pictures.place": ({ cwd, file, frame, id, path, base, threadId }) => {
      const c = x();
      if (threadId) c.store.thread(threadId);
      const r = place(c, c.folder(cwd), file, frame, id, path, { by: "you", ...(threadId ? { threadId } : {}), ...(base !== undefined ? { base: String(base) } : {}) });
      return { at: r.at, rev: r.rev, from: r.from, undo: r.undo, ids: r.ids };
    },
    "pictures.add": ({ cwd, file, name, data }) => {
      const c = x();
      return { path: addPicture(c, c.folder(cwd), file, name, data) };
    },
  };
}

const text = (t: string): McpResult => ({ content: [{ type: "text", text: t }] });

/** design_picture, for agent-tools.ts. */
export async function call(name: string, args: Record<string, unknown>, at: DesignCall): Promise<McpResult> {
  if (name !== "design_picture") throw new Error(`${name} isn't one of the picture tools.`);
  const cwd = at.cwdOf(at.threadId);
  const slug = designFor(at, cwd, args.design, false);
  const file = readFile(at, cwd, slug);
  // "No one" for this file: refused at once, nobody asked, the endpoint never called.
  const chosen = modelFor(at, file);
  if (chosen === null) return text(NO_ONE);
  if (!chosen) return text(NO_MODEL);
  if (at.readOnly(at.threadId)) throw new Error("This session is at Read only now (or it's a side chat), so it doesn't make pictures.");
  const lean = args.lean !== false;
  const prompt = String(args.prompt ?? "").trim();
  if (!prompt) throw new Error("prompt is what the picture shows, in a few sentences.");
  const w = Math.max(16, Math.min(4096, Number(args.width) || 1024));
  const h = Math.max(16, Math.min(4096, Number(args.height) || 1024));
  const into = args.into && typeof args.into === "object" ? (args.into as { frame?: unknown; id?: unknown }) : null;
  const target = into ? frameOf(file, into.frame) : null;
  if (target?.kind === "live") throw new Error(`${target.name} is a live frame: put the picture in the project's own files instead.`);
  // A wrong id is refused now, before the person is asked and the picture is made and charged for.
  if (target && !byId(parse(stamp(readFrame(at, cwd, slug, target.id)).html), String(into?.id ?? ""))) throw new Error(`There's no element ${String(into?.id ?? "").slice(0, 40)} in ${target.name}, so no picture was made. design_tree lists them.`);
  const e = chosen;
  // One take unless the agent asks for more (the box asks for four).
  const count = Math.max(1, Math.min(MAX_COUNT, Math.floor(Number(args.count) || 1)));
  // Where Codex's commands can't be kept from reading the disk (no profile), an agent's words go to it only on the person's yes to that very ask.
  const open = e.kind === "codex" && !e.profiled;
  const when = open ? "always" : (file.pictures?.ask ?? "first");
  // A picture lands in the design's assets/: the session draws, and its files' "as it was" copies are taken first (canvas.ts).
  await drawNow(at, at.threadId);
  const yes = asked(at);
  if (when === "always" || (when === "first" && !yes.has(at.threadId))) {
    if (!at.ask) throw new Error("Liner Code can't ask the person here, so no picture was made.");
    const { answer } = at.ask(at.threadId, {
      tool: "design_picture",
      title: "Make an AI picture",
      description: `${at.whoIs(at.threadId, at.sidekick)} asks ${e.name} for ${count > 1 ? `${count} AI pictures` : "an AI picture"}, ${e.kind === "codex" ? "which counts against your ChatGPT plan" : "which your AI pictures model's account is charged for"}.${open ? " Codex here can read your files while it works, so you're asked each time: check the words below are only a picture's." : when === "first" ? " A yes covers the rest of this session's AI pictures." : ""}`,
      risk: "medium",
      fields: [
        { label: "Picture", value: prompt.slice(0, 2000) },
        { label: "Size", value: `${w} × ${h}` },
        ...(count > 1 ? [{ label: "Takes", value: String(count) }] : []),
        ...(target ? [{ label: "Goes into", value: `${target.name} › ${String(into?.id ?? "")}` }] : []),
      ],
    });
    const r = await answer;
    if (!r.allow) return text(`denied: the person said no to this picture${r.reason ? `, and said: “${r.reason}”` : ""}. Nothing was made.`);
    if (when === "first") yes.add(at.threadId);
  }
  const made = await make(at, { threadId: at.threadId, cwd, slug, prompt, size: { w, h }, count, model: e.id, lean, signal: at.gone, quiet: true });
  const path = made.paths[0];
  // Into a frame through the canvas's own writer: stamped, remembered as the engine's, and said (canvas.changed).
  if (target && into) writeFrame(at, cwd, slug, target.id, placeInto(readFrame(at, cwd, slug, target.id), String(into.id ?? ""), `../${path}`, made.model, { prompt, lean }), { by: "agent", threadId: at.threadId });
  else at.emit({ type: "canvas.changed", cwd, file: slug, by: "agent", threadId: at.threadId, at: Date.now() });
  const cost = made.cost !== undefined ? `, $${made.cost.toFixed(3)}` : e.kind === "codex" ? ", from the person's ChatGPT plan" : "";
  const more = made.paths.slice(1);
  const takes = more.length ? ` The other takes are ${more.join(", ")}: the person can swap one in.` : "";
  return text(`made: ${path} (from the design's folder, .liner/designs/${slug}/; from a frame's HTML it's ../${path}), by ${made.model} in ${(made.ms / 1000).toFixed(1)} s${cost}.${target ? ` It's in ${target.name} now, in ${String(into?.id)}.` : " Put it in a frame with an img or a background-image."}${takes}`);
}

/** A row's title on the timeline for design_picture; undefined for a tool that isn't its own. */
export function titleOf(tool: string, input: Record<string, unknown>): string | undefined {
  const s = (v: unknown) => String(v ?? "").slice(0, 60);
  return tool === "design_picture" ? `Make an AI picture${s(input.prompt) ? ` of “${s(input.prompt)}”` : ""}` : undefined;
}

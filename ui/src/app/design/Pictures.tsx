/*
  AI pictures: a third role beside the lead and its sidekick. The lead designs; when a frame needs a
  picture it asks a picture maker through Liner's design_picture tool, the way it asks its sidekick,
  and only when one is there and you allow it (the design file's `pictures.ask`: before the first,
  before each, or never). The makers are what the engine's pictures.models lists: the endpoints of
  Settings › Agent tools › AI pictures (anything that speaks OpenAI's Images API), then ChatGPT through
  the Codex the person is signed in to, which needs no setup.

  Here (board Pictures):
  - PictureAsk, the message box while one picture box is picked (the dock mounts it in Composer's
    place): the takes of the box's last ask as small pictures, the one in the frame marked (a press puts
    another in, one step to undo), the kind chips, the words, and a tray of + (your own), the maker, the
    size, the lean's colours and Send, which asks for four takes and puts the first in. While they are
    made the strip holds soft places with one moving mark, the box shimmers, and Stop stands for Send.
  - The stores the panel's Pictures tab (panel/Pictures.tsx) reads too: the makers, every picture of
    the design (pictures.list), what is being made, and the asks behind change and stop.
  - A picture layer's one row at the top of Style (who made it, its takes; it opens the Pictures tab),
    the shimmer and the maker's tag on a picture being made, the dock's row while one is, the rail's
    Picture tool, the AI pictures panel of the box's + menu, and the Settings section.
  Who made a picture comes from the engine's record of it (pictures.list); the element is marked too
  (data-by, data-prompt, data-lean), as design_picture marks it.
*/
import { useEffect, useMemo, useState, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import type { DesignFile, DesignFrame, Item, PictureChange, PictureEndpoint, PictureInfo, PictureLook, PictureModel, Project, Rect, Thread } from "@contracts";
import { CODEX_PICTURES, pictureKey } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { ArrowsOutIcon, CropIcon, MagnifyingGlassPlusIcon, PaletteIcon, ScissorsIcon, SquaresFourIcon, type Icon as PhosphorIcon } from "@phosphor-icons/react";
import { bridge } from "../bridge";
import { getState, onStream, rpc, useEngine, useItems } from "../engine";
import { pairOf } from "../Crew";
import type { DesignTab } from "../face";
import { I, ModelMark, StateMark, WEIGHT, type MarkKind } from "../icons";
import { agentOf, duration, money } from "../model";
import * as os from "../os";
import { Pop, Row, SendButton, Unfold } from "../ui";
import { PaneRow } from "../Pane";
import { frames } from "./bridge";
import { cssUrl } from "./inspect/values";
import { STYLE_TOP, showInspectorTab as openPanelTab } from "./inspect/slots";
import type { Target } from "./inspect/target";
import { D, insert } from "./Rail";
import { design, getDesign, onCanvasEvent, useDesign, type DesignState } from "./store";
import "./pictures.css";

/** The picture parts' own glyphs, from the app's one icon family at its one weight, as the rail's are. */
const g = (Glyph: PhosphorIcon) => {
  const Icon = ({ size = 16 }: { size?: number }) => <Glyph size={size} weight={WEIGHT} aria-hidden focusable={false} />;
  return Icon;
};
export const P = { cutout: g(ScissorsIcon), extend: g(ArrowsOutIcon), sharpen: g(MagnifyingGlassPlusIcon), recolour: g(PaletteIcon), set: g(SquaresFourIcon), size: g(CropIcon) };

// ---------- Who makes pictures: the engine's list (pictures.models), asked again when Settings' endpoints or Codex change

let models: PictureModel[] = [];
let modelsFor: string | undefined;
const modelFns = new Set<() => void>();
const subModels = (f: () => void) => (modelFns.add(f), () => void modelFns.delete(f));
function askModels(key: string) {
  if (key === modelsFor) return;
  modelsFor = key;
  void rpc("pictures.models", {}).then(
    (m) => {
      if (modelsFor !== key) return;
      models = m;
      modelFns.forEach((f) => f());
    },
    () => {},
  );
}
/** Every maker there is now: Settings' endpoints first, then ChatGPT via Codex when Codex is there and signed in. */
export function usePictureModels(): PictureModel[] {
  const ends = useEngine((s) => s.settings.pictures);
  const codex = useEngine((s) => s.providers.find((p) => p.id === "codex"));
  const key = JSON.stringify([(ends ?? []).map((e) => [e.id, e.label, e.model]), codex?.available, codex?.signedIn]);
  useEffect(() => askModels(key), [key]);
  return useSyncExternalStore(subModels, () => models);
}
/** The maker's mark: OpenAI's for ChatGPT (Codex, or an endpoint of OpenAI's models), a plain cube for any other. */
export const markOfModel = (m?: Pick<PictureModel, "kind" | "model"> | null): MarkKind => (m && (m.kind === "codex" || /^(gpt-image|dall-e|chatgpt)/i.test(m.model ?? "")) ? "openai" : "other");
/** A picture's maker's mark, from its record: the maker as listed now when it still is, else by its name. */
export function markOfPicture(p: PictureInfo, list: PictureModel[]): MarkKind | undefined {
  if (p.maker.kind === "you" || p.maker.kind === "file") return undefined;
  if (p.maker.kind === "codex") return "openai";
  const m = list.find((x) => x.id === p.maker.id);
  return m ? markOfModel(m) : /chatgpt|openai|gpt/i.test(p.maker.name) ? "openai" : "other";
}
/** A maker's short name, as the box says it: "ChatGPT pictures". */
export const nameOf = (m: PictureModel) => m.label || m.name;

/** The maker this design file uses: its own choice (pictures.model), else the first there is; null for "No one". */
let mockPick: string | null | undefined;
export function modelFor(file: DesignFile | undefined, list: PictureModel[]): PictureModel | null {
  const want = getDesign().mock && mockPick !== undefined ? mockPick : file?.pictures?.model;
  if (want === null) return null;
  return list.find((m) => m.id === want) ?? list[0] ?? null;
}
const useModelNow = () => {
  const list = usePictureModels();
  const file = useDesign((s) => s.file);
  return modelFor(file, list);
};
/** The design file's pictures, saved (canvas.save), and the canvas reads the file again. */
function savePictures(pictures: NonNullable<DesignFile["pictures"]>, redraw?: () => void) {
  if (shownOld()) return;
  const s = getDesign();
  if (s.mock) return ((mockPick = pictures.model), redraw?.());
  if (!s.file || !s.cwd) return;
  const { cwd, file } = { cwd: s.cwd, file: s.file.id };
  void rpc("canvas.save", { cwd, file, patch: { pictures } })
    .then(() => onCanvasEvent({ type: "canvas.changed", cwd, file, by: "you", at: Date.now() }))
    .catch((err: Error) => toast.error(err.message));
}
const pickModel = (model: string | null, redraw?: () => void) => savePictures({ ask: getDesign().file?.pictures?.ask ?? "first", model }, redraw);
const openSettings = () => window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: "pictures" }));

/** An old turn is shown (Versions): nothing is written until you go back to now. */
const shownOld = () => {
  if (getDesign().scrub === undefined) return false;
  toast("An old turn is shown", { description: "Go back to now to change the design." });
  return true;
};

/** Who leads this session, and its sidekick, by name. */
function whoOf(threadId?: string) {
  const e = getState();
  const t = threadId ? e.threads.find((x) => x.id === threadId) : undefined;
  if (!t) return { lead: getDesign().mock ? "Claude" : "The agent", side: undefined as string | undefined };
  const pair = pairOf(t, e.agents, e.providers);
  return { lead: pair?.lead ?? agentOf(t.agent, e.agents, e.providers).name, side: pair?.side };
}

// ---------- Every picture of the design (pictures.list), read again as its frames change and after each ask

type Listed = { key: string; dir?: string; pictures: PictureInfo[]; ready: boolean };
let listed: Listed = { key: "", pictures: [], ready: false };
let listAsk = 0;
let listWant = "";
let listTimer: ReturnType<typeof setTimeout> | undefined;
const listFns = new Set<() => void>();
const subList = (f: () => void) => (listFns.add(f), () => void listFns.delete(f));
const putList = (l: Listed) => ((listed = l), listFns.forEach((f) => f()));
const listKey = (s: Pick<DesignState, "cwd" | "file" | "mock">) => (s.cwd && s.file && !s.mock ? `${s.cwd}\n${s.file.id}` : "");
/** Reads the design's pictures again; resolves once the newest read has landed. */
export async function reloadPictures() {
  const s = getDesign();
  const key = listKey(s);
  if (!key) return putList({ key, pictures: [], ready: true });
  const n = ++listAsk;
  try {
    const r = await rpc("pictures.list", { cwd: s.cwd!, file: s.file!.id });
    if (n === listAsk) putList({ key, dir: r.dir, pictures: r.pictures, ready: true });
  } catch {
    if (n === listAsk) putList({ key, pictures: [], ready: true });
  }
}
export function usePictureList(): Listed {
  const key = useDesign(listKey);
  // A frame written (by you, an agent or undo) may have put a picture in or taken one out: where each sits is read again.
  const revs = useDesign((s) => `${Object.values(s.revs ?? {}).join(",")}|${Object.values(s.rev ?? {}).join(",")}`);
  useEffect(() => {
    const want = `${key}|${revs}`;
    if (want === listWant) return;
    listWant = want;
    if (listed.key !== key) putList({ key, pictures: [], ready: false });
    // One timer for every reader, kept when the reader that set it goes: a burst of writes is read once, after it.
    clearTimeout(listTimer);
    listTimer = setTimeout(() => void reloadPictures(), listed.ready ? 250 : 0);
  }, [key, revs]);
  const l = useSyncExternalStore(subList, () => listed);
  return l.key === key ? l : { key, pictures: [], ready: false };
}
/** A picture's address for an <img> here: the design's folder as the canvas serves it, then its path. */
export const srcFor = (base: string | undefined, path: string) => `${(base ?? "").replace(/\/?$/, "/")}${path}`;

// ---------- What is being made, and the asks of each picture box

type Making = { key: string; /** The design it is for: another design open meanwhile shows none of it. */ cwd: string; file: string; frame: string; node?: string; rect?: Rect; maker: string; asker: string; done: number; count: number; how?: PictureChange; path?: string };
let making: Record<string, Making> = {};
/** The last ask of a picture box (by "frame:node"), so its takes stay in the strip after another of them is pressed in. */
let lastAsk: Record<string, string> = {};
const fns = new Set<() => void>();
const ping = () => fns.forEach((f) => f());
const sub = (f: () => void) => (fns.add(f), () => void fns.delete(f));
export const useMaking = () => useSyncExternalStore(sub, () => making);
const useLastAsk = () => useSyncExternalStore(sub, () => lastAsk);

/*
  The engine says how an ask of this window's is coming along: makeFor names the call (pictures.make's `call`), and the
  engine's progress for it carries that name back. An agent's design_picture shows from its running tool item instead
  (useAgentMaking), and makeFor's finally takes the entry away, so only the count is moved here.
*/
let heard = false;
function hearProgress() {
  if (heard) return;
  heard = true;
  onStream((e) => {
    if (e.type !== "pictures.progress") return;
    const was = making[e.call];
    if (!was || e.error) return;
    making = { ...making, [e.call]: { ...was, done: Math.min(e.done, e.count), count: e.count } };
    ping();
  });
}
/** Stops an ask of this window's: the engine ends it and keeps nothing half-made, and the ask says so once (below). */
export const stopMaking = (key: string) => void rpc("pictures.stop", { call: key }).catch(() => {});
/** The engine's own words for a stopped ask: said quietly, never as a failure. */
const STOPPED = "Stopped: no picture was made.";
const said = (err: unknown) => {
  const m = err instanceof Error ? err.message : String(err);
  if (m === STOPPED) toast(m);
  else toast.error(m);
};

/** A path from the design's folder, from what an element shows: "../assets/x.png" is "assets/x.png". */
export const pathOf = (src?: string) => src?.replace(/^\.\.\//, "").replace(/^\.\//, "").split(/[?#]/)[0];
const attrOf = (html: string, name: string) => new RegExp(`^<[^>]*\\s${name}="([^"]*)"`, "i").exec(html)?.[1];
export function srcOf(html: string) {
  return attrOf(html, "src") ?? /background-image:\s*url\(["']?([^"')]+)/i.exec(attrOf(html, "style") ?? "")?.[1];
}
/** A picture box: an <img>, or a box whose picture is its background. */
export const isPictureNode = (n?: { kind: string; html: string }) => Boolean(n && (n.kind === "image" || /background-image:\s*url\(/i.test(attrOf(n.html, "style") ?? "")));
/** The one picture box picked, when exactly one is: the dock shows PictureAsk for it in place of the message box. */
export function usePictureLayer(): { frame: string; node: string } | undefined {
  const one = useDesign((s) => (s.sel.length === 1 && s.sel[0].node && s.node?.id === s.sel[0].node && isPictureNode(s.node) ? `${s.sel[0].frame}\n${s.sel[0].node}` : ""));
  return useMemo(() => (one ? { frame: one.split("\n")[0], node: one.split("\n")[1] } : undefined), [one]);
}

/** The words a look adds, so the box's kind goes with what is sent even where the engine has no word for it. */
export const LOOKS: { id: PictureLook; label: string }[] = [
  { id: "photo", label: "Photo" },
  { id: "illustration", label: "Illustration" },
  { id: "icon", label: "Icon" },
  { id: "texture", label: "Texture" },
  { id: "cutout", label: "Cut-out" },
];
/** The sizes the box can ask for: the box's own shape, or one of the three a maker makes. */
const SIZES = [
  { id: "box", label: "Fits the box", note: (r?: Rect) => (r ? `${Math.round(r.w)} × ${Math.round(r.h)}` : "") },
  { id: "square", label: "Square", note: () => "1:1", w: 1024, h: 1024 },
  { id: "wide", label: "Wide", note: () => "3:2", w: 1536, h: 1024 },
  { id: "tall", label: "Tall", note: () => "2:3", w: 1024, h: 1536 },
] as const;
type SizeId = (typeof SIZES)[number]["id"];

/** How the strip's line names a changed picture in the box: "The cut-out of take 2 is in the hero". */
const CHANGED: Record<PictureChange, string> = { cutout: "cut-out", extend: "extended take", sharpen: "sharpened take", recolour: "recoloured take", set: "matching picture" };
const changedWords = (how: PictureChange, take?: number) => (how === "cutout" ? `The cut-out${take ? ` of take ${take}` : ""}` : `The ${CHANGED[how]}${take ? ` ${take}` : ""}`);

type Node = { id: string; tag: string; rect: Rect };
type Ask = { count?: number; lean?: boolean; look?: PictureLook; size?: SizeId; place?: boolean };

/**
  Asks the maker for `count` takes for a picture box (four from the box; the agent's tool asks for one), the size of its box
  or the one picked. With `place`, the first goes in as one step to undo (design.apply, so ⌘Z takes it back); the rest wait in
  the strip. The call carries this window's own name, so its progress moves the count and Stop can name it.
*/
async function makeFor(frame: string, node: Node, prompt: string, o: Ask = {}) {
  const s = getDesign();
  if (shownOld()) return;
  const e = modelFor(s.file, models);
  if (!e) return void toast("No AI pictures for this design", { description: "Pick a maker in the message box's maker menu, or add one in Settings › Agent tools › AI pictures. Your own picture files always work." });
  if (!prompt.trim()) return void toast("Say what the picture shows first");
  if (s.mock || !s.cwd || !s.file) return void toast("AI pictures need a design file", { description: "The sample canvas can't ask a maker for one." });
  // A design with no session yet gets its session here, as its first ask would.
  const threadId = s.threadId ?? (await design.session().catch(() => undefined));
  if (!threadId) return void toast("AI pictures need the design's session", { description: "Say something in the message box first." });
  const count = o.count ?? 4;
  const lean = o.lean ?? true;
  const pick = SIZES.find((x) => x.id === (o.size ?? "box"))!;
  const size = "w" in pick ? { w: pick.w, h: pick.h } : { w: Math.max(16, Math.round(node.rect.w)), h: Math.max(16, Math.round(node.rect.h)) };
  const key = `you:${frame}:${node.id}:${Date.now()}`;
  const title = s.file.title;
  const at = { cwd: s.cwd, file: s.file.id };
  making = { ...making, [key]: { key, ...at, frame, node: node.id, rect: node.rect, maker: nameOf(e), asker: "you", done: 0, count } };
  ping();
  try {
    const r = await rpc("pictures.make", { threadId, call: key, cwd: s.cwd, file: s.file.id, prompt: prompt.trim(), size, count, model: e.id, ...(lean ? {} : { lean: false }), ...(o.look ? { look: o.look } : {}) });
    lastAsk = { ...lastAsk, [askKey(at, frame, node.id)]: r.ask };
    // A run takes a while: put in only while its design is still the one open, else its frame is another design's.
    if (o.place !== false && stillOpen(at, title)) await placeIn(frame, node, r.paths[0], e.name, prompt.trim(), lean);
    await reloadPictures();
  } catch (err) {
    said(err);
  } finally {
    const { [key]: _gone, ...rest } = making;
    making = rest;
    ping();
  }
}

/** Which design an ask was for, and the key of its box's last ask in it. */
type At = { cwd: string; file: string };
const askKey = (at: At, frame: string, node: string) => `${at.cwd}\n${at.file}\n${frame}:${node}`;
const isAt = (m: At) => getDesign().cwd === m.cwd && getDesign().file?.id === m.file;
/**
  Whether the design an ask was for is still open: its pictures are put in through the canvas (design.apply, one step for ⌘Z),
  which writes the design on screen. Another one open by now: nothing is put in, and the pictures wait in that design's tab.
*/
function stillOpen(at: At, title: string) {
  if (isAt(at)) return true;
  toast(`The new pictures are in ${title}`, { description: "Another design was opened meanwhile, so nothing was put in. They wait in its Pictures tab." });
  return false;
}
/** What is being made for the design open now. */
export const makingHere = (all: Record<string, Making>) => Object.values(all).filter(isAt);

/** Puts a picture in: an img's src, anything else's background, marked with who made it and the words. */
async function placeIn(frame: string, node: { id: string; tag: string }, src: string, by?: string, prompt?: string, lean = true) {
  if (shownOld()) return;
  const url = /^(data:|https?:|\.\.\/|\/)/.test(src) ? src : `../${src}`;
  // The same marks design_picture writes: who, the words, and data-lean="0" only when the lean's colours were left out.
  const marks = { "data-by": by ?? null, "data-prompt": prompt ?? null, "data-lean": by && !lean ? "0" : null };
  await design.apply(
    frame,
    node.tag.toLowerCase() === "img"
      ? [{ id: node.id, attr: { src: url, ...marks } }]
      : [{ id: node.id, style: { "background-image": cssUrl(url), "background-size": "cover", "background-position": "center" } }, { id: node.id, attr: marks }],
  );
}
/** A picture of the list into a box, marked as its record says (a file of your own carries no maker mark). */
export const placePicture = (frame: string, node: { id: string; tag: string }, p: PictureInfo) => placeIn(frame, node, p.path, p.maker.kind === "you" || p.maker.kind === "file" ? undefined : p.maker.name, p.words, p.lean !== false);

/** The picture box picked now, as makeFor and placeIn take it: its frame, id, tag and box. */
function pickedNode() {
  const s = getDesign();
  const at = s.sel[0];
  if (s.sel.length !== 1 || !at?.node || s.node?.id !== at.node) return undefined;
  return { frame: at.frame, node: { id: s.node.id, tag: s.node.tag, rect: s.node.rect } };
}

/** "3 more like this" on a picture: four more takes of the same words, offered in the strip; what is in the box stays. */
export function moreTakes() {
  const at = pickedNode();
  const s = getDesign();
  if (!at || !s.node) return;
  const inBox = listed.pictures.find((p) => p.path === pathOf(srcOf(s.node!.html)));
  const words = inBox?.words || attrOf(s.node.html, "data-prompt") || "";
  if (!words.trim()) return void (focusAsk(), toast("Say what the picture shows first", { description: "Then Send makes four takes of it." }));
  void makeFor(at.frame, at.node, words, { count: 4, look: inBox?.look, lean: inBox?.lean !== false, place: false });
}

/**
  A new picture made from one of the design's (pictures.change): cut out, extended, sharpened, recoloured to the lean, or a
  matching set. Changed in a box (`into`), the new one goes in its place as one step to undo; a set waits in the grid.
*/
export async function changePicture(p: PictureInfo, how: PictureChange, into?: { frame: string; node: { id: string; tag: string } }): Promise<string[] | undefined> {
  const s = getDesign();
  if (shownOld()) return undefined;
  const e = modelFor(s.file, models);
  if (!e || s.mock || !s.cwd || !s.file) return undefined;
  const threadId = s.threadId ?? (await design.session().catch(() => undefined));
  if (!threadId) return void toast("AI pictures need the design's session", { description: "Say something in the message box first." });
  const key = `change:${how}:${p.path}:${Date.now()}`;
  const at = { cwd: s.cwd, file: s.file.id };
  const title = s.file.title;
  making = { ...making, [key]: { key, ...at, frame: into?.frame ?? "", node: into?.node.id, maker: nameOf(e), asker: "you", done: 0, count: how === "set" ? 3 : 1, how, path: p.path } };
  ping();
  try {
    const r = await rpc("pictures.change", { threadId, call: key, cwd: s.cwd, file: s.file.id, path: p.path, how, model: e.id });
    if (how !== "set" && into && stillOpen(at, title)) await placeIn(into.frame, into.node, r.paths[0], e.name, p.words, how === "recolour" || p.lean !== false);
    await reloadPictures();
    if (how === "set") toast(`${r.paths.length} matching pictures are in the grid`, { description: "Pick a box, then put one in from This picture." });
    return r.paths;
  } catch (err) {
    said(err);
    return undefined;
  } finally {
    const { [key]: _gone, ...rest } = making;
    making = rest;
    ping();
  }
}

// ---------- Your own: a file, or a picture of the project's

/** A picture from a file on this Mac: added to the design's assets (pictures.add), which says no to what isn't a picture; into a box when one is given. */
export function fromFile(frame?: string, node?: { id: string; tag: string }) {
  if (shownOld()) return;
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*";
  input.onchange = () => {
    const f = input.files?.[0];
    if (!f) return;
    const s = getDesign();
    if (s.mock || !s.cwd || !s.file) return void toast("Pictures need a design file", { description: "The sample canvas can't keep one." });
    const { cwd, file } = { cwd: s.cwd, file: s.file.id };
    const r = new FileReader();
    r.onload = () =>
      void rpc("pictures.add", { cwd, file, name: f.name, data: String(r.result) })
        .then((a) => (frame && node ? placeIn(frame, node, a.path) : undefined))
        .then(() => reloadPictures())
        .catch((e: Error) => toast.error(e.message));
    r.readAsDataURL(f);
  };
  input.click();
}

/** The project's pictures, to pick one: its path from the frame goes in (frames/ is four folders down). */
export function ProjectPictures({ onPick }: { onPick: (path: string) => void }) {
  const cwd = useDesign((s) => s.cwd);
  const threadId = useDesign((s) => s.threadId);
  const project = useEngine((s) => s.projects.find((p) => p.path === cwd) ?? s.projects.find((p) => s.threads.some((t) => t.id === threadId && t.projectId === p.id)));
  const [q, setQ] = useState("");
  const [list, setList] = useState<string[] | null>(null);
  useEffect(() => {
    if (!project) return setList([]);
    let live = true;
    const t = setTimeout(() => {
      void rpc("fs.files", { projectId: project.id, threadId, query: q || undefined, limit: 400 })
        .then((r) => live && setList(r.map((x) => x.path).filter((p) => /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(p) && !p.startsWith(".liner/")).slice(0, 40)))
        .catch(() => live && setList([]));
    }, 120);
    return () => ((live = false), clearTimeout(t));
  }, [project?.id, q]);
  return (
    <>
      <label className="lc-mp-find lc-who-find">
        <I.search size={14} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a picture" aria-label="Find a picture in the project" spellCheck={false} autoFocus />
      </label>
      <div className="ld-pic-list">
        {list === null && <p className="ld-note l-shimmer">Looking in the project</p>}
        {list?.length === 0 && <p className="ld-note">No pictures in the project{q ? " match that" : ""}.</p>}
        {list?.map((p) => <Row key={p} title={p.split("/").pop()} which={p} whichPath onPick={() => onPick(p)} />)}
      </div>
    </>
  );
}
export const fromProject = (frame: string, node: { id: string; tag: string }, path: string) => placeIn(frame, node, `../../../../${path}`);

// ---------- The message box while a picture box is picked (board Pictures)

/** The words box of PictureAsk takes the caret: the rail's "Ask for an AI picture", and "3 more like this" with no words yet. */
const focusAsk = () => requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>(".ld-pic-field")?.focus());

/**
  The message box for the one picture box picked: the dock (Dock.tsx) shows it in Composer's place, with the dock's own rows
  (`top`: an agent's ask, the chat's row) over it as Composer has them. Send asks the maker for four takes (count 4) and puts
  the first in; each Send costs money, so Enter is a new line and only ⌘Enter sends.
*/
export function PictureAsk({ thread, project, tab, top }: { thread?: Thread; project: Project; tab: DesignTab; top?: ReactNode }) {
  // The dock hands down what Composer gets; the asks read the design's own session and folder from the store.
  void thread;
  void project;
  void tab;
  hearProgress();
  const at = usePictureLayer();
  const node = useDesign((s) => (at && s.node?.id === at.node ? s.node : undefined));
  const base = useDesign((s) => s.base);
  const mock = useDesign((s) => s.mock);
  const list = usePictureModels();
  const model = useModelNow();
  const { pictures } = usePictureList();
  const asks = useLastAsk();
  const busy = makingHere(useMaking()).find((m) => at && m.frame === at.frame && m.node === at.node && !m.how);
  const [, redraw] = useState(0);
  const inBox = node ? pathOf(srcOf(node.html)) : undefined;
  const now = pictures.find((p) => p.path === inBox);
  // A changed picture (cut out, sharpened) is an ask of its own: the strip keeps the takes it was changed from, with it first.
  const from = now?.from ? pictures.find((p) => p.path === now.from) : undefined;
  const cwd = useDesign((s) => s.cwd);
  const fileId = useDesign((s) => s.file?.id);
  const ask = at && cwd && fileId ? (asks[askKey({ cwd, file: fileId }, at.frame, at.node)] ?? from?.ask ?? now?.ask) : undefined;
  const asked4 = ask ? pictures.filter((p) => p.ask === ask).sort((a, b) => (a.take ?? 0) - (b.take ?? 0)) : [];
  const takes = now && asked4.length && !asked4.includes(now) ? [now, ...asked4].slice(0, 5) : asked4;
  const asked = now?.words || (node ? attrOf(node.html, "data-prompt") : "") || "";
  const [words, setWords] = useState(asked);
  const [look, setLook] = useState<PictureLook>(now?.look ?? "photo");
  const [size, setSize] = useState<SizeId>("box");
  const [lean, setLean] = useState(true);
  const [own, setOwn] = useState(false);
  // A box picked anew starts from what made its picture: its words, its kind, and whether it kept to the lean's colours.
  useEffect(() => {
    setWords(asked);
    setLook(now?.look ?? "photo");
    setLean(now ? now.lean !== false : !node || attrOf(node.html, "data-lean") !== "0");
    setSize("box");
  }, [at?.frame, at?.node, asked, now?.path]);
  useEffect(() => {
    if (wantAsk) focusAsk();
    wantAsk = false;
  }, [at?.node]);
  if (!at || !node) return null;
  const box = { id: node.id, tag: node.tag, rect: node.rect };
  const send = () => void makeFor(at.frame, box, words, { count: 4, look, lean, size });
  const ready = Boolean(model && words.trim() && !busy && !mock);
  const shownAt = takes.findIndex((p) => p.path === inBox);
  // Which take of the ask is in the box; none when it holds a changed picture or one from before "4 more".
  const inAsk = asked4.findIndex((p) => p.path === inBox);
  const first = takes[0];
  const maker = first && list.find((m) => m.id === first.maker.id);
  const facts = first ? [first.ms ? duration(first.ms / 1000) : "", first.cost !== undefined ? money(first.cost * takes.length) : maker?.paid ? `from ${maker.paid}` : ""].filter(Boolean).join(" · ") : "";
  const name = node.name || "the box";
  // With no maker at all, the box's one line offers the two ways on: set one up, or a picture of your own.
  const noneWays = (
    <>
      <button type="button" className="ld-pic-more l-focus" onClick={openSettings}>
        Set one up
      </button>
      <button type="button" className="ld-pic-more l-focus" onClick={() => fromFile(at.frame, box)}>
        Use your own
      </button>
    </>
  );
  return (
    <div className="lc-composer ld-pic-box" data-variant="session">
      <div className="lc-tray" data-variant="session">
        {top && <div className="lc-tray-head">{top}</div>}
        <div className="lc-card">
          {busy ? (
            <div className="ld-pic-takes" aria-busy>
              <div className="ld-pic-strip">
                {Array.from({ length: busy.count }, (_, i) => (
                  <span key={i} className="ld-pic-take ld-pic-soon" data-done={i < busy.done || undefined} />
                ))}
              </div>
              <div className="ld-pic-line" role="status">
                <StateMark state="working" size={12} label="Making the takes" />
                <span className="ld-ell">
                  {busy.maker} is making {busy.count === 1 ? "a take" : `${busy.count} takes`}
                </span>
                {busy.count > 1 && busy.done > 0 && <span className="ld-pic-facts">{busy.done} of {busy.count}</span>}
              </div>
            </div>
          ) : takes.length > 0 ? (
            <div className="ld-pic-takes">
              <div className="ld-pic-strip" role="group" aria-label="Takes" style={takes.length > 4 ? { gridTemplateColumns: `repeat(${takes.length}, minmax(0, 1fr))` } : undefined}>
                {takes.map((p, i) => (
                  <button key={p.path} type="button" className="ld-pic-take l-focus" aria-pressed={p.path === inBox} aria-label={`Take ${i + 1}${p.path === inBox ? `, in ${name}` : ""}`} title={p.path === inBox ? `In ${name}` : `Put take ${i + 1} in ${name}`} onClick={() => p.path !== inBox && void placePicture(at.frame, box, p)}>
                    <img src={srcFor(base, p.path)} alt="" />
                    {p.path === inBox && (
                      <span className="ld-pic-ck">
                        <I.check size={10} />
                      </span>
                    )}
                  </button>
                ))}
              </div>
              {!list.length ? (
                <div className="ld-pic-line">
                  <span className="ld-ell">No one makes AI pictures here yet.</span>
                  <span className="lc-grow" />
                  {noneWays}
                </div>
              ) : (
                <div className="ld-pic-line">
                  <span className="ld-ell">{inAsk >= 0 ? `Take ${inAsk + 1} of ${asked4.length} is in ${name}` : now?.how && shownAt === 0 ? `${changedWords(now.how, from?.take)} is in ${name}` : `${asked4.length} new ${asked4.length === 1 ? "take" : "takes"}: press one to put it in`}</span>
                  {facts && <span className="ld-pic-facts ld-ell">{facts}</span>}
                  <span className="lc-grow" />
                  <button type="button" className="ld-pic-more l-focus" disabled={!ready} title={model ? `Four more takes of these words by ${nameOf(model)}` : "No one makes AI pictures here"} onClick={() => void makeFor(at.frame, box, words, { count: 4, look, lean, size, place: false })}>
                    4 more
                    <I.refresh size={12} />
                  </button>
                </div>
              )}
            </div>
          ) : !list.length ? (
            <div className="ld-pic-line ld-pic-none">
              <span className="ld-ell">No one makes AI pictures here yet.</span>
              <span className="lc-grow" />
              {noneWays}
            </div>
          ) : null}
          <div className="ld-pic-kinds">
            <span className="ld-chip">
              <D.picture size={14} />
              <span className="ld-ell">{name}</span>
              <button type="button" className="l-focus" aria-label={`Leave ${name} out`} onClick={() => design.select([])}>
                <I.close size={12} />
              </button>
            </span>
            <span className="ld-pic-sep" aria-hidden />
            <span className="ld-pic-looks" role="radiogroup" aria-label="What kind of picture">
              {LOOKS.map((l) => (
                <button key={l.id} type="button" role="radio" className="ld-pic-kind l-focus" aria-checked={look === l.id} onClick={() => setLook(l.id)}>
                  {l.label}
                </button>
              ))}
            </span>
          </div>
          <div className="lc-field-box">
            <textarea
              className="lc-field ld-pic-field"
              rows={1}
              value={words}
              aria-label="What the picture shows"
              placeholder={model ? "What the picture shows, its light and its style" : list.length ? "AI pictures are off for this design" : "What the picture shows"}
              onChange={(e) => setWords(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                // Each Send costs money: a plain Enter is a new line, and only ⌘Enter (Ctrl+Enter off the Mac) sends.
                if (e.key === "Enter" && (os.macKeys ? e.metaKey : e.ctrlKey)) {
                  e.preventDefault();
                  if (ready) send();
                } else if (e.key === "Escape") e.currentTarget.blur();
              }}
            />
          </div>
          <div className="lc-card-row">
            <Pop label="Your own picture: a file, or one of the project's" side="top" width={300} out={8} triggerClass="lc-plus-b" tip="Your own picture" trigger={<I.plus size={16} />} onOpenChange={(o) => !o && setOwn(false)}>
              {(close) =>
                own ? (
                  <div className="ld-pic-pop">
                    <ProjectPictures onPick={(p) => (close(), void fromProject(at.frame, box, p))} />
                  </div>
                ) : (
                  <div className="ld-pic-pop">
                    <Row title="From a file" note="On this Mac" icon={<I.file size={16} />} onPick={() => (close(), fromFile(at.frame, box))} />
                    <Row title="From the project" note="A picture it already has" icon={<I.folder size={16} />} opens="list" onPick={() => setOwn(true)} />
                    <Row title="Every picture in this design" note="The Pictures tab" icon={<D.picture size={16} />} onPick={() => (close(), openPanelTab("pictures"))} />
                  </div>
                )
              }
            </Pop>
            <Pop label={`Who makes the picture: ${model ? nameOf(model) : "no one"}. Change it`} side="top" width={300} triggerClass="lc-seg-b ld-pic-tb" trigger={<>{model ? <ModelMark kind={markOfModel(model)} size={14} /> : <D.picture size={14} />}<span className="lc-chip-name">{model ? nameOf(model) : "No one"}</span></>}>
              {(close) => <MakerMenu list={list} on={model} close={close} redraw={() => redraw((n) => n + 1)} />}
            </Pop>
            <Pop label={`Size: ${SIZES.find((x) => x.id === size)!.label}. Change it`} side="top" width={240} menu triggerClass="lc-seg-b ld-pic-tb" trigger={<><P.size size={14} /><span className="lc-chip-name">{SIZES.find((x) => x.id === size)!.label}</span></>}>
              {(close) => SIZES.map((x) => <Row key={x.id} title={x.label} note={x.note(node.rect)} keepNote on={size === x.id} onPick={() => (close(), setSize(x.id))} />)}
            </Pop>
            <button type="button" className="lc-seg-b ld-pic-tb ld-pic-lean l-focus" aria-pressed={lean} title={lean ? "The lean's colours go with the ask" : "The next ask goes without the lean's colours"} onClick={() => setLean(!lean)}>
              <P.recolour size={14} />
              <span className="lc-chip-name">Lean colours</span>
            </button>
            <span className="lc-grow" />
            <SendButton ready={ready} disabled={!ready} stop={busy ? { onStop: () => stopMaking(busy.key), title: "Stop: no picture is kept" } : undefined} label="Make four takes" title={`Make four takes (${os.mod}Enter)`} onSend={send} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** The maker menu: every maker there is, with where it runs and how it is paid, then No one; a way to set one up when there is none. */
function MakerMenu({ list, on, close, redraw }: { list: PictureModel[]; on: PictureModel | null; close: () => void; redraw: () => void }) {
  return (
    <div className="ld-pic-pop">
      {list.length > 0 && (
        <div className="lc-who-scroll" role="group" aria-label="Who makes AI pictures for this design">
          {list.map((m) => (
            <button key={m.id} type="button" className="lc-who-row l-focus" data-on={on?.id === m.id || undefined} aria-pressed={on?.id === m.id} onClick={() => (pickModel(m.id, redraw), close())}>
              <ModelMark kind={markOfModel(m)} size={14} />
              <span className="lc-who-row-t">{nameOf(m)}</span>
              <span className="lc-who-row-n">{[m.via, m.paid].filter(Boolean).join(" · ")}</span>
              {on?.id === m.id && <I.check size={16} className="lc-who-tick" />}
            </button>
          ))}
          <button type="button" className="lc-who-row l-focus" data-on={!on || undefined} aria-pressed={!on} onClick={() => (pickModel(null, redraw), close())}>
            <span className="lc-who-row-t">No one</span>
            <span className="lc-who-row-n">No AI pictures</span>
            {!on && <I.check size={16} className="lc-who-tick" />}
          </button>
        </div>
      )}
      {!list.length && <p className="ld-note">No one makes AI pictures here yet. ChatGPT through Codex needs no setup once Codex is signed in; any endpoint that speaks OpenAI's Images API works too.</p>}
      <button type="button" className="ld-pic-add l-focus" onClick={() => (close(), openSettings())}>
        <I.settings size={14} />
        {list.length ? "AI pictures in Settings" : "Set one up in Settings"}
      </button>
    </div>
  );
}

// ---------- A picture layer's Style: one row, who made it, that opens the Pictures tab

function MadeBy({ t }: { t: Target }) {
  const { pictures } = usePictureList();
  const list = usePictureModels();
  const path = pathOf(srcOf(t.node.html));
  const p = pictures.find((x) => x.path === path);
  const takes = p?.ask ? pictures.filter((x) => x.ask === p.ask).length : 0;
  const mark = p ? markOfPicture(p, list) : undefined;
  // Who made it comes only from the engine's record: the element's data-by is anyone's to write, an agent's too.
  const words = p ? (p.maker.kind === "you" ? "Your own picture" : p.maker.kind === "file" ? "A file in the folder" : `Made by ${p.maker.name}`) : path ? "Not made here" : "No picture yet";
  return (
    <div className="ld-pic-made">
      <PaneRow icon={mark ? <ModelMark kind={mark} size={14} /> : <D.picture size={14} />} value={takes > 1 ? `${takes} takes` : "Pictures"} quiet opens onClick={() => openPanelTab("pictures")}>
        {words}
      </PaneRow>
    </div>
  );
}
// Put in once: a reload of this module in development puts the new one in the old one's place, not beside it.
const MADE_BY = { id: "made-by", kinds: ["image" as const], render: (t: Target) => <MadeBy t={t} /> };
const madeAt = STYLE_TOP.findIndex((x) => x.id === MADE_BY.id);
if (madeAt >= 0) STYLE_TOP[madeAt] = MADE_BY;
else STYLE_TOP.push(MADE_BY);

// ---------- The rail's Picture tool

let wantAsk = false;
/** Into what's picked: an empty picture box, then the words for the maker in the message box, a file, or one of the project's. */
export function PictureTool() {
  const list = usePictureModels();
  const model = useModelNow();
  const add = async (then: (frame: string, node: { id: string; tag: string }) => void) => {
    await insert("picture");
    const s = getDesign();
    const at = s.sel[0];
    if (at?.node) then(at.frame, { id: at.node, tag: "img" });
  };
  return (
    <Pop label="Picture: into what's picked" side="right" align="start" width={260} triggerClass="lc-tb" triggerAttrs={{ title: "Picture: into what's picked" }} trigger={<D.picture />} menu>
      {(close) => (
        <>
          {model && <Row title="Ask for an AI picture" note={nameOf(model)} icon={<I.sparkle size={16} />} onPick={() => (close(), (wantAsk = true), void add(() => focusAsk()))} />}
          <Row title="From a file" note="On this Mac" icon={<I.file size={16} />} onPick={() => (close(), void add((f, n) => fromFile(f, n)))} />
          <Row title="From the project" note="A picture it already has" icon={<I.folder size={16} />} onPick={() => (close(), void add(() => openPanelTab("pictures")))} />
          {!list.length && <Row title="Set up AI pictures" note="Settings › Agent tools › AI pictures" icon={<I.plus size={16} />} onPick={() => (close(), openSettings())} />}
        </>
      )}
    </Pop>
  );
}

// ---------- On the canvas: a picture being made shimmers, with its maker's tag

type BoxOf = (f: DesignFrame, r?: Rect) => { left: number; top: number; width: number; height: number };

/** An agent's design_picture calls running now that say where the picture goes. */
function useAgentMaking(threadId?: string) {
  const items = useItems(threadId);
  const list = usePictureModels();
  const [rects, setRects] = useState<Record<string, Rect>>({});
  const running = useMemo(() => items.filter((it): it is Extract<Item, { kind: "tool" }> => it.kind === "tool" && it.status === "running" && /design_picture$/.test(it.tool)), [items]);
  const file = useDesign((s) => s.file);
  const on = modelFor(file, list);
  const maker = on ? nameOf(on) : "The picture maker";
  const found = running.flatMap((it) => {
    try {
      const into = (JSON.parse(it.input ?? "{}") as { into?: { frame?: string; id?: string } }).into;
      const f = into?.frame ? file?.frames.find((x) => x.id === into.frame || x.name.toLowerCase() === String(into.frame).toLowerCase()) : undefined;
      return [{ key: it.id, frame: f?.id, node: into?.id, maker }];
    } catch {
      return [{ key: it.id, frame: undefined, node: undefined, maker }];
    }
  });
  const want = found.map((x) => `${x.frame}:${x.node}`).join(",");
  useEffect(() => {
    for (const x of found) {
      if (!x.frame || !x.node || rects[`${x.frame}:${x.node}`]) continue;
      void frames.read(x.frame, x.node).then((n) => n && setRects((r) => ({ ...r, [`${x.frame}:${x.node}`]: n.rect })), () => {});
    }
  }, [want]);
  return found.map((x) => ({ ...x, rect: x.frame && x.node ? rects[`${x.frame}:${x.node}`] : undefined }));
}

export function PictureOver({ frames: onPage, boxOf }: { frames: DesignFrame[]; boxOf: BoxOf }) {
  hearProgress();
  const mine = useMaking();
  const threadId = useDesign((s) => s.threadId);
  const agent = useAgentMaking(threadId);
  const all = [...makingHere(mine).map((m) => ({ key: m.key, frame: m.frame, rect: m.rect, maker: m.maker })), ...agent];
  return (
    <>
      {all.map((m) => {
        const f = onPage.find((x) => x.id === m.frame);
        if (!f || !m.rect) return null;
        const b = boxOf(f, m.rect);
        return (
          <div key={m.key} className="ld-pic-making" style={b}>
            <span className="ld-ptag">{m.maker}</span>
          </div>
        );
      })}
    </>
  );
}

/** The dock's row while a picture is being made for the agent: who for whom, how far. The box's own asks show in its strip. */
export function PicturesRow() {
  hearProgress();
  const mine = useMaking();
  const threadId = useDesign((s) => s.threadId);
  const agent = useAgentMaking(threadId);
  const shown = usePictureLayer();
  const who = whoOf(threadId);
  // An ask of the picture box picked shows in PictureAsk's strip; this row is for the others.
  const list = makingHere(mine).filter((m) => !(shown && m.frame === shown.frame && m.node === shown.node && !m.how));
  if (!list.length && !agent.length) return null;
  const one = list[0];
  const maker = one?.maker ?? agent[0].maker;
  const forWhom = one ? (one.asker === "you" ? "you" : one.asker) : who.lead;
  return (
    <div className="lc-trow ld-pic-row" role="status">
      <StateMark state="working" />
      <span className="lc-trow-t">
        <b>{maker}</b> is making {one && one.count > 1 ? `${one.count} pictures` : "a picture"} for {forWhom}
        {one && one.count > 1 && <span className="ld-q"> {one.done} of {one.count}</span>}
      </span>
      {one && (
        <button type="button" className="lc-trow-lk l-focus" onClick={() => stopMaking(one.key)}>
          Stop
        </button>
      )}
    </div>
  );
}

// ---------- AI pictures: a row of the box's + menu, and a chip after the + once it isn't the default

/**
  The AI pictures where you are, for the + menu's row: the maker's name ("No one" for none), and
  whether this design file's choice differs from the default (the first maker there is, asking before
  the first picture), which is when the box shows it as a chip too. Design Home has no file yet, so
  it never differs there.
*/
export function usePicturesNow(home?: boolean): { name: string; own: boolean } {
  const list = usePictureModels();
  const file = useDesign((s) => s.file);
  useDesign((s) => s.mock);
  const on = modelFor(home ? undefined : file, list);
  const ask = file?.pictures?.ask ?? "first";
  return { name: on ? nameOf(on) : "No one", own: !home && ((on?.id ?? null) !== (list[0]?.id ?? null) || (Boolean(on) && ask !== "first")) };
}

/** The chip after the +, shown while this design file's AI pictures aren't the default: it opens their panel. */
export function PicturesChip({ threadId, lead }: { threadId?: string; lead?: string }) {
  const { name: model } = usePicturesNow();
  const on = model !== "No one";
  const name = on ? `AI pictures: ${model}` : "No AI pictures";
  return (
    <Pop label={`${name}. Change it`} side="top" width={320} triggerClass="lc-seg-b ld-pic-chip" trigger={<><D.picture size={14} /><span className="lc-chip-name">{name}</span></>}>
      {() => <PicturesPanel threadId={threadId} lead={lead} />}
    </Pop>
  );
}

/**
  Who makes AI pictures for this design file, picked from rows as the who panel's are (the lead and
  its sidekick are picked in who works, not here), and whether it asks you first. `lead`: who will
  lead, for a design with no session yet, named in the words. `home`: Design Home's, before there's
  a design file to pick for.
*/
export function PicturesPanel({ threadId, lead, home }: { threadId?: string; lead?: string; home?: boolean }) {
  const list = usePictureModels();
  const file = useDesign((s) => s.file);
  useEngine((s) => s.providers);
  const said = whoOf(threadId);
  const who = threadId || !lead ? said : { ...said, lead };
  const [, redraw] = useState(0);
  // The maker this file will really use: its own pick, else the first there is; null when it's No one.
  const on = modelFor(home ? undefined : file, list);
  const ask = file?.pictures?.ask ?? "first";
  const setAsk = (v: "first" | "always" | "never") => savePictures({ ask: v, model: file?.pictures?.model }, () => redraw((n) => n + 1));
  return (
    <div className="ld-pic-pop">
      {list.length > 0 && !home ? (
        <div className="lc-who-scroll" role="group" aria-label="AI pictures for this design from">
          {list.map((m) => (
            <button key={m.id} type="button" className="lc-who-row l-focus" data-on={on?.id === m.id || undefined} aria-pressed={on?.id === m.id} onClick={() => pickModel(m.id, () => redraw((n) => n + 1))}>
              <ModelMark kind={markOfModel(m)} size={14} />
              <span className="lc-who-row-t">{nameOf(m)}</span>
              <span className="lc-who-row-n">{[m.via, m.paid].filter(Boolean).join(" · ")}</span>
              {on?.id === m.id && <I.check size={16} className="lc-who-tick" />}
            </button>
          ))}
          <button type="button" className="lc-who-row l-focus" data-on={!on || undefined} aria-pressed={!on} onClick={() => pickModel(null, () => redraw((n) => n + 1))}>
            <span className="lc-who-row-t">No one</span>
            <span className="lc-who-row-n">No AI pictures</span>
            {!on && <I.check size={16} className="lc-who-tick" />}
          </button>
        </div>
      ) : (
        <div className="lc-who-row" aria-disabled>
          {on ? <ModelMark kind={markOfModel(on)} size={14} /> : <D.picture size={14} />}
          <span className="lc-who-row-t">{on ? nameOf(on) : "No one"}</span>
          <span className="lc-who-row-n">{on ? [on.via, on.paid].filter(Boolean).join(" · ") : "optional"}</span>
        </div>
      )}
      <p className="ld-note ld-pic-note">This is only for pictures an AI makes from words. Your own picture files always work: drop them on a frame or use the Picture tool.</p>
      {on ? (
        <>
          <p className="ld-note ld-pic-note">
            {who.lead} designs but doesn't make pictures, so it asks {nameOf(on)} through Liner, the way it asks a sidekick.
          </p>
          <div className="lc-team-lab">Before a picture</div>
          <div className="lc-who-scroll" role="group" aria-label="Before a picture">
            {(
              [
                ["first", "Ask me first", "Before the first one"],
                ["always", "Ask me each time", "Before each one"],
                ["never", "Don't ask", "It goes ahead"],
              ] as const
            ).map(([v, title, note]) => (
              <button key={v} type="button" className="lc-who-row l-focus" data-on={ask === v || undefined} aria-pressed={ask === v} onClick={() => setAsk(v)}>
                <span className="lc-who-row-t">{title}</span>
                <span className="lc-who-row-n">{note}</span>
                {ask === v && <I.check size={16} className="lc-who-tick" />}
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <p className="ld-note ld-pic-note">With no one here, {who.lead} leaves a labelled empty box where it would have asked for a picture, and nothing is charged.</p>
          {!list.length && (
            <button type="button" className="ld-pic-add l-focus" onClick={openSettings}>
              <I.plus size={14} />
              Set up AI pictures
            </button>
          )}
        </>
      )}
    </div>
  );
}

// ---------- Settings › Agent tools › AI pictures

type GroupT = ComponentType<{ title: string; note?: ReactNode; end?: ReactNode; children: ReactNode }>;
type FieldT = ComponentType<{ title: ReactNode; note?: ReactNode; children?: ReactNode; lead?: ReactNode }>;
const slugOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
const host = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/**
  The picture makers: the endpoints you added (an address, a key and a model, removable), and ChatGPT through Codex beside them
  when the engine finds Codex here and signed in (pictures.models), which needs no setup. Settings.tsx passes its own Group and Field.
*/
export function PicturesSettings({ Group, Field }: { Group: GroupT; Field: FieldT }) {
  const ends = useEngine((s) => s.settings.pictures) ?? NONE;
  const list = usePictureModels();
  const codex = list.find((m) => m.id === CODEX_PICTURES);
  const [adding, setAdding] = useState(false);
  const remove = (e: PictureEndpoint) => {
    void rpc("settings.save", { pictures: ends.filter((x) => x.id !== e.id) }).catch((err: Error) => toast.error(err.message));
    void bridge.keychainSet(`key:${pictureKey(e.id)}`, null).catch(() => {});
    void rpc("keys.set", { provider: pictureKey(e.id), key: null }).catch(() => {});
  };
  return (
    <Group
      title="AI pictures"
      note="Optional. A maker of pictures from words, for Liner Design: the lead designs and asks it for the pictures a frame needs, as it asks a sidekick, and you can ask it yourself from a picture box. ChatGPT through Codex needs no setup once Codex is signed in; any endpoint that speaks OpenAI's Images API can be added. Your own picture files always work without one."
      end={
        !adding && (
          <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => setAdding(true)}>
            <I.plus size={12} />
            Add an endpoint
          </button>
        )
      }
    >
      <Unfold open={adding} className="lc-st-unfold">
        <PictureForm taken={ends} onDone={() => setAdding(false)} />
      </Unfold>
      {ends.map((e, i) => (
        <Field key={e.id} lead={<span className="lc-st-mark"><ModelMark kind={markOfModel({ kind: "openai-images", model: e.model })} size={16} /></span>} title={<>{e.label || e.model}{i === 0 && ends.length + (codex ? 1 : 0) > 1 && <span className="ld-q"> · used first</span>}</>} note={`${e.model} · ${host(e.url)} · your key`}>
          <button type="button" className="lc-ib l-focus" aria-label={`Remove ${e.label || e.model}`} title="Remove" onClick={() => remove(e)}>
            <I.trash size={16} />
          </button>
        </Field>
      ))}
      {codex && <Field lead={<span className="lc-st-mark"><ModelMark kind="openai" size={16} /></span>} title={<>{codex.name}{!ends.length && <span className="ld-q"> · used first</span>}</>} note={`Needs no setup: Codex is here and signed in. Paid from ${codex.paid ?? "your ChatGPT plan"}.`} />}
      {!adding && !ends.length && !codex && <p className="lc-st-none lc-quiet">None yet. Sign in to Codex and ChatGPT makes them with no setup, or add an endpoint. With none, the lead leaves a labelled empty box where it would have asked for a picture, and nothing is charged. Your own picture files always work.</p>}
    </Group>
  );
}
const NONE: PictureEndpoint[] = [];

function PictureForm({ taken, onDone }: { taken: PictureEndpoint[]; onDone: () => void }) {
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("https://api.openai.com/v1");
  const [key, setKey] = useState("");
  const [model, setModel] = useState("gpt-image-1");
  const [busy, setBusy] = useState(false);
  const id = `pic-${slugOf(label || model)}`;
  const clash = taken.some((e) => e.id === id);
  const ok = Boolean(slugOf(label || model)) && !clash && /^https?:\/\//.test(url.trim()) && model.trim().length > 0;
  const add = async () => {
    if (!ok) return;
    setBusy(true);
    try {
      if (key.trim()) {
        await bridge.keychainSet(`key:${pictureKey(id)}`, key.trim());
        await rpc("keys.set", { provider: pictureKey(id), key: key.trim() });
      }
      await rpc("settings.save", { pictures: [...taken, { id, label: label.trim() || model.trim(), url: url.trim(), model: model.trim() }] });
      toast.success(`Added ${label.trim() || model.trim()}`, { description: "The lead can ask it for AI pictures in Liner Design." });
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="lc-st-form">
      <div className="lc-st-form-g">
        <label>
          <span>Name</span>
          <input className="lc-input" autoFocus value={label} onChange={(e) => setLabel(e.target.value)} placeholder="ChatGPT" aria-invalid={clash || undefined} />
        </label>
        <label>
          <span>Model</span>
          <input className="lc-input lc-mono" value={model} onChange={(e) => setModel(e.target.value)} placeholder="gpt-image-1" spellCheck={false} />
        </label>
        <label className="lc-st-form-w">
          <span>Address</span>
          <input className="lc-input lc-mono" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://api.openai.com/v1" spellCheck={false} />
        </label>
        <label className="lc-st-form-w">
          <span>Key</span>
          <input className="lc-input lc-mono" type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Kept in the keychain" autoComplete="off" />
        </label>
      </div>
      <p className="lc-quiet lc-st-form-n">{clash ? "There's already a maker of AI pictures by that name." : "Liner asks <address>/images/generations. The key goes only in that request's header, never to an agent."}</p>
      <div className="lc-st-form-f">
        <span className="lc-grow" />
        <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={onDone}>
          Cancel
        </button>
        {/* The form's one action is ink, as every form's is; accent is Send's alone. */}
        <button type="button" className="lc-btn" data-kind="accent" data-size="sm" disabled={!ok || busy} onClick={() => void add()}>
          Add the endpoint
        </button>
      </div>
    </div>
  );
}

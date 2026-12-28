/*
  The faces on the page and how each is drawn, always the way that costs least and always the same dots:
  - a sign too small to read as a face, a bot that sleeps, waits for you or is glad, and every face with "Faces move" off (Settings,
    Appearance) or reduced motion, is an image, drawn once for all that look alike;
  - an awake face is still until it blinks, and a blink is ready pictures of its lids (face-strip.ts) that the graphics process moves by;
  - a bot at work is drawn about 30 times a second while its loop is made ready beside it, and then goes on from those pictures alone;
  - whatever else a face does (a look, a hop, from one state to another) is drawn as it happens, and takes over from the ready ones at the
    moment they are at.
  No face asks the page for its size: one observer tells them all, in the screen's own dots and before the page is painted, so none is
  ever blank or soft.
*/
import type { FaceState, FaceStyle } from "./faces.ts";
import { faceColours } from "./faces.ts";
import { BLINK_MS, blinkIn } from "./blink.ts";
import { onSurface, paintFaces, rest, type FacePaint } from "./face-paint.ts";
import { loops, playFace, stillFrame, type FacePlay } from "./face-play.ts";
import { across, BLINK_STEPS, bytesOf, LID_FRAMES, lid, lidCut, loopOf, planLoop, type Cut, type LoopPlan } from "./face-strip.ts";

/** What a face looks like now. `moves`: it blinks, blends and turns its eyes. `sign`: too small for that, unless its bot works. `who`: whose moment to blink it keeps. */
export type FaceNow = { shape: string | undefined; tint: string | undefined; state: FaceState; style: FaceStyle; dark: boolean; moves: boolean; sign?: boolean; who: string };
/** Between two frames of a working face: this and the wait for the screen's next one come to about 30 a second. */
const LOOP_MS = 25;
/** A loop is made ready once the bot has worked this long (most turns of a quick answer end before), so many ms of it a frame. */
const LOOP_AFTER_MS = 1000;
const MAKE_MS = 4;
/**
  The most one face's ready pictures may take, and all of them, in bytes. A face past it is drawn as it goes, which has a price too: one
  that is, all the time, costs the graphics process about 37 MB, and the page ten times the work.
*/
const STRIP_MAX = 10 * 1024 * 1024;
const STRIPS_MAX = 48 * 1024 * 1024;
let kept = 0;
const fits = (bytes: number) => bytes <= STRIP_MAX && kept + bytes <= STRIPS_MAX;

/**
  Pictures of faces that stand still, each drawn once for all that look alike, as images: every canvas, however small, is a layer the
  graphics process holds and puts together again each frame, and an image is painted with the page. The oldest goes when there are this many.
*/
const STILLS = 120;
const stills = new Map<string, string>();
let paper: HTMLCanvasElement | undefined;
function stillOf(key: string, px: number, p: () => FacePaint) {
  let made = stills.get(key);
  if (made) stills.delete(key);
  else {
    paper ??= document.createElement("canvas");
    paper.width = paper.height = px;
    const picture = paintFaces([p()]);
    paper.getContext("2d", { willReadFrequently: true })!.drawImage(picture, 0, 0);
    picture.close();
    made = paper.toDataURL();
    if (stills.size >= STILLS) stills.delete(stills.keys().next().value!);
  }
  stills.set(key, made);
  return made;
}

/** Ready pictures a face shows now, `n` on one sheet. `from`: when the round it is on began, by the page's clock, in ms. */
type Strip = { n: number; bytes: number; loop: boolean; from: number; run?: Animation };

class LiveFace {
  private now: FaceNow;
  onScreen = true;
  /** A hole the size of what shows, with an image behind it, or a canvas with one picture or a sheet of them that is moved past the hole. */
  private hole = document.createElement("span");
  private shown: HTMLImageElement | HTMLCanvasElement | undefined;
  private out: ImageBitmapRenderingContext | undefined;
  /** Where the hole is and how large what is behind it, in dots, and how many dots one px of the page is. */
  private cut: Cut = { x: 0, y: 0, w: 0, h: 0 };
  private laid = "";
  private dots = 1;
  private play: FacePlay | undefined;
  private strip: Strip | undefined;
  /** Its loop as it is made ready: looked through, then as it will be drawn. */
  private planning: Generator<void, LoopPlan> | undefined;
  private plan: LoopPlan | undefined;
  /** Its loop would be too large to keep. */
  private tooLarge = false;
  /** What was drawn last is what it comes to rest as. */
  private atRest = false;
  private px = 0;
  private size = 0;
  /** The sticker's light at `litAt`: it goes on while the bot works, and stands where it was once the work is done. */
  private lit = 0;
  private litAt = 0;
  private blinks = 0;
  constructor(box: HTMLElement, now: FaceNow) {
    this.now = now;
    box.append(this.hole);
  }
  sized(px: number, size: number) {
    if (!px || (px === this.px && size === this.size)) return;
    const at = performance.now();
    this.takeOver(at);
    [this.px, this.size] = [px, size];
    this.live(at);
  }
  wear(now: FaceNow) {
    const at = performance.now();
    this.takeOver(at);
    this.lit = this.lightAt(at);
    this.litAt = at;
    const was = this.now;
    this.now = now;
    if (!now.moves) this.play = undefined;
    else if (this.play) this.play.be(now, at / 1000);
    else if (!now.sign || loops(now.state)) {
      // A sign whose bot starts to work goes to it from how it stood.
      this.play = playFace(was, at / 1000);
      this.play.be(now, at / 1000);
    }
    clearTimeout(this.blinks);
    if (now.moves && now.state === "awake" && !now.sign) this.nextBlink();
    this.live(at);
  }
  look(to: { x: number; y: number } | undefined) {
    if (!this.play) return;
    const at = performance.now();
    this.takeOver(at);
    this.play.look(to);
    if (this.play.quick(at / 1000)) this.strip ? this.live(at) : ask(this);
  }
  hop() {
    if (!this.play) return;
    const at = performance.now();
    this.takeOver(at);
    this.play.hop(at / 1000);
    this.live(at);
  }
  /** A blink that is under way in ready pictures goes on as one that is drawn. A loop needs nothing: what a face does goes by the clock. */
  private takeOver(at: number) {
    const { strip } = this;
    if (strip && !strip.loop && at - strip.from < BLINK_MS) this.play?.blink(strip.from / 1000);
  }
  private lightAt(at: number) {
    const { state, style } = this.now;
    return this.play && loops(state) ? this.lit + ((at - this.litAt) / 1000) * loopOf(state, style).light : this.lit;
  }

  private nextBlink() {
    this.blinks = window.setTimeout(() => {
      if (this.onScreen && document.visibilityState === "visible") this.blink(performance.now());
      this.nextBlink();
    }, blinkIn(this.now.who, performance.now()));
  }
  private blink(at: number) {
    if (!this.play || !this.px || this.play.moving(at / 1000)) return;
    // Eyes that are on the pointer blink where they are, drawn as it happens.
    const strip = this.play.ahead() ? (this.strip ?? this.makeLids()) : undefined;
    if (!strip) {
      if (this.play.blink(at / 1000)) ask(this);
      return;
    }
    strip.from = at;
    if (strip.run) strip.run.play();
    else strip.run = this.shown!.animate([...BLINK_STEPS, 0].map((i) => ({ transform: this.cell(i, strip.n), easing: "steps(1, end)" })), BLINK_MS);
  }
  /** Its open eyes and the lids ever more shut on one sheet, made once, as it first blinks. */
  private makeLids(): Strip | undefined {
    const { shape, tint, style, dark } = this.now;
    const { px, size } = this;
    const cut = lidCut(shape, style, px, size);
    const bytes = bytesOf(LID_FRAMES, cut);
    if (!fits(bytes)) return;
    const colours = faceColours(tint, style, dark);
    const lids = Array.from({ length: LID_FRAMES }, (_, i): FacePaint => ({ frame: lid(shape, i, size), colours, style, px, size, clock: this.lit }));
    this.show(paintFaces(lids, across(LID_FRAMES), cut), cut, { n: LID_FRAMES, bytes, loop: false, from: 0 });
    if (!due.size) rest();
    return this.strip;
  }

  /** Whether it is time to make its loop ready, or to go on with that. */
  canMake(at: number) {
    return !!this.play && loops(this.now.state) && this.onScreen && this.px > 0 && !this.tooLarge && !this.play.quick(at / 1000) && at - this.play.began() * 1000 >= LOOP_AFTER_MS;
  }
  /** Its loop was looked through, and only its pictures are to be drawn. */
  get planned() {
    return this.plan !== undefined;
  }
  /** Looks through its loop until `until`, and the next time draws the pictures of it and goes on from them. Says whether that is now. */
  make(until: number): boolean {
    const { shape, tint, state, style, dark } = this.now;
    const { px, size } = this;
    const from = this.play!.began() * 1000;
    const light = (t: number) => this.lightAt(from + t * 1000);
    if (!this.plan) {
      this.planning ??= planLoop({ shape, state, style, px, size, light });
      do {
        const { done, value } = this.planning.next();
        if (done) return ((this.plan = value), (this.planning = undefined), false);
      } while (performance.now() < until);
      return false;
    }
    const { seconds, pictures, cut } = this.plan;
    this.plan = undefined;
    const n = pictures.length;
    const bytes = bytesOf(n, cut);
    this.tooLarge = !fits(bytes);
    if (this.tooLarge) return false;
    const colours = faceColours(tint, style, dark);
    this.show(paintFaces(pictures.map(({ frame, at }) => ({ frame, colours, style, px, size, clock: light(at) })), across(n), cut), cut, { n, bytes, loop: true, from });
    const steps = pictures.map(({ shows }, i) => ({ offset: shows, transform: this.cell(i, n), easing: "steps(1, end)" }));
    this.strip!.run = this.shown!.animate([...steps, { offset: 1, transform: this.cell(n - 1, n) }], { duration: seconds * 1000, iterations: Infinity });
    this.run();
    return true;
  }
  /** Runs its loop from when it began, by the page's clock, which is an animation's too; half a picture on, so that each stands around its own moment. */
  private run() {
    const { run, from } = this.strip!;
    run!.play();
    run!.startTime = from - 1000 / 60;
  }
  seen(on: boolean) {
    if (this.onScreen === on) return;
    this.onScreen = on;
    if (!this.strip?.loop) on && this.play && ask(this);
    else if (on) this.run();
    else this.strip.run!.pause();
  }
  /** Where the sheet stands for its cell `i` of `n` to be behind the hole. */
  private cell(i: number, n: number) {
    const { w, h } = this.cut;
    const row = across(n);
    return `translate(${-((i % row) * w) / this.dots}px, ${-(Math.floor(i / row) * h) / this.dots}px)`;
  }

  /** Draws it as it is now, and on for as long as it moves. What was ready, or being made, was for how it was. */
  live(at: number) {
    this.planning = this.plan = undefined;
    this.tooLarge = false;
    this.draw(at);
    if (this.play) ask(this);
  }
  /** Whether it has more to draw, and whether at the screen's own pace or at a working face's. */
  left(at: number): "quick" | "loop" | undefined {
    if (this.strip || !this.play?.moving(at / 1000)) return;
    return this.play.quick(at / 1000) ? "quick" : "loop";
  }
  /** Its last picture, once it moves no more. */
  settle(at: number) {
    if (!this.atRest) this.draw(at);
  }
  draw(at: number) {
    if (!this.px) return;
    const { shape, tint, state, style, dark, sign } = this.now;
    const { px, size } = this;
    this.atRest = !this.play?.moving(at / 1000);
    const colours = faceColours(tint, style, dark);
    const whole = { x: 0, y: 0, w: px, h: px };
    // An image only where its light stands at the start: one whose light went on while its bot worked keeps it where it is.
    if (!this.play || (this.atRest && (sign || state !== "awake") && !(style === "sticker" && this.lit)))
      this.show(stillOf([shape, tint, state, style, dark, px, size].join(), px, () => ({ frame: stillFrame(shape, state, size), colours, style, px, size, clock: 0 })), whole);
    else this.show(paintFaces([{ frame: this.play.frame(at / 1000, size), colours, style, px, size, clock: this.lightAt(at) }]), whole);
  }
  /** Puts an image, a picture or a sheet of pictures behind the hole. */
  private show(picture: string | ImageBitmap, cut: Cut, strip?: Strip) {
    this.strip?.run?.cancel();
    kept += (strip?.bytes ?? 0) - (this.strip?.bytes ?? 0);
    this.strip = strip;
    const image = typeof picture === "string";
    const [width, height] = image ? [cut.w, cut.h] : [picture.width, picture.height];
    if (!this.shown || image !== !this.out) {
      this.out?.transferFromImageBitmap(null);
      this.shown?.remove();
      const canvas = image ? undefined : document.createElement("canvas");
      this.shown = canvas ?? document.createElement("img");
      this.out = canvas?.getContext("bitmaprenderer") ?? undefined;
      this.hole.append(this.shown);
      this.laid = "";
    }
    const { shown } = this;
    const laid = [cut.x, cut.y, cut.w, cut.h, width, height, devicePixelRatio].join();
    // Only what changed is told to the page, and nothing asked of it: either costs a layout.
    if (this.laid !== laid) {
      [this.laid, this.cut, this.dots] = [laid, cut, devicePixelRatio];
      const d = devicePixelRatio;
      Object.assign(this.hole.style, { left: `${cut.x / d}px`, top: `${cut.y / d}px`, width: `${cut.w / d}px`, height: `${cut.h / d}px` });
      Object.assign(shown.style, { width: `${width / d}px`, height: `${height / d}px` });
      [shown.width, shown.height] = [width, height];
    }
    if (typeof picture !== "string") return this.out!.transferFromImageBitmap(picture);
    // Ready in the very frame it is put there: an image is otherwise shown once it has been read, a frame or two late.
    (shown as HTMLImageElement).decoding = "sync";
    (shown as HTMLImageElement).src = picture;
  }
  end() {
    clearTimeout(this.blinks);
    this.strip?.run?.cancel();
    kept -= this.strip?.bytes ?? 0;
    this.out?.transferFromImageBitmap(null);
    this.hole.remove();
  }
}

const faces = new Map<Element, LiveFace>();
/** The faces with a frame to draw. Each is asked once more after its last move ends, so it comes to rest exactly. */
const due = new Set<LiveFace>();
let frame = 0;
let timer = 0;
let loopedAt = 0;
function ask(face: LiveFace) {
  due.add(face);
  if (!frame) frame = requestAnimationFrame(tick);
}
function tick(at: number) {
  frame = 0;
  clearTimeout(timer);
  timer = 0;
  // A frame's time is a little behind the clock the faces were told by.
  const now = Math.max(at, performance.now());
  const loop = now - loopedAt >= LOOP_MS;
  for (const face of due) {
    const left = face.left(now);
    if (!left) (face.settle(now), due.delete(face));
    else if (left === "quick" || (loop && face.onScreen)) face.draw(now);
    // Off screen a working face waits: it is asked again as it comes on screen.
    else if (!face.onScreen) due.delete(face);
  }
  if (loop) loopedAt = now;
  // One loop at a time, and only a little of it a frame, so that no frame waits for it. Its pictures are drawn in a frame with no other
  // working face: a change of the surface's size waits for all that was asked of the graphics process before it.
  const next = [...due].find((f) => f.canMake(now));
  if (next && loop !== next.planned && next.make(performance.now() + MAKE_MS)) due.delete(next);
  if (!due.size) rest();
  else if (next?.planned || [...due].some((f) => f.left(now) === "quick")) frame = requestAnimationFrame(tick);
  else timer = window.setTimeout(() => (frame = requestAnimationFrame(tick)), LOOP_MS);
}

/** How many dots a face's box is across: as the screen lays it, except where a browser only plays a sharper screen (as the site's pictures are taken) and counts its own dots. */
export const dotsOf = (laid: number, width: number, ratio: number) => (Math.abs(laid - width * ratio) > 1 ? Math.round(width * ratio) : Math.round(laid));

const page = typeof window !== "undefined";
const sizes = page
  ? new ResizeObserver((list) => {
      for (const e of list) faces.get(e.target)?.sized(dotsOf(e.devicePixelContentBoxSize[0].inlineSize, e.contentRect.width, devicePixelRatio), e.contentRect.width);
      if (!due.size) rest();
    })
  : undefined;
const sights = page
  ? new IntersectionObserver((list) => {
      for (const e of list) faces.get(e.target)?.seen(e.isIntersecting);
    })
  : undefined;
// The surface went, and every picture on it, or it is back.
onSurface(() => {
  stills.clear();
  for (const f of faces.values()) f.live(performance.now());
});

/** Puts a face in a box, which it has for as long as it is on the page. It is drawn as soon as the box has a size. */
export function openFace(box: HTMLElement, now: FaceNow): { wear: (now: FaceNow) => void; end: () => void } {
  const face = new LiveFace(box, now);
  faces.set(box, face);
  face.wear(now);
  sizes?.observe(box, { box: "device-pixel-content-box" });
  sights?.observe(box);
  return {
    wear: (next) => face.wear(next),
    end: () => {
      sizes?.unobserve(box);
      sights?.unobserve(box);
      faces.delete(box);
      due.delete(face);
      face.end();
      if (!faces.size) (stills.clear(), (paper = undefined));
    },
  };
}
/** The face drawn in this .lc-face, for what the pointer and New bot do to it (face-greet.ts). */
export const faceIn = (el: Element) => faces.get(el.querySelector(".lc-face-pic")!);

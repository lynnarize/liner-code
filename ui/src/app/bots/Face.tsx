/*
  A bot's face, shown as pictures one over the next (face-draw.ts says why and draws them): a panel or a sticker in the body's
  shape, whose eyes say how it stands. Always decorative: the bot's name is beside it wherever it shows, and how it stands is said
  in words there, so a screen reader hears those, not the drawing.
*/
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import type { Bot, BotFace as Face } from "@contracts";
import { ColourMark } from "../colour-logos";
import type { MarkKind } from "../icons";
import { toolMarkOn } from "../model";
import { eyeLine, facePictures, ringPicture, TINY_UNDER, type FacePicture } from "./face-draw";
import { shutsFirst, sleptUntil } from "./blink";
import { blink, useFaceLook } from "./face-look";
import { TINT_GLOW, tintOf, type FaceState, type FaceStyle } from "./faces";
import type { groupFaceList } from "./groups";
import "./face-greet";
import "./bots.css";

/** The pictures the browser has ready, kept so that a face can change to them in one frame. */
const ready = new Map<string, HTMLImageElement>();
const fetchAll = (list: readonly FacePicture[]) =>
  Promise.all(
    list.map(({ src }) => {
      if (ready.has(src)) return;
      const img = new Image();
      img.src = src;
      // One that can't be made ready is shown all the same: the face must never stay on its old state.
      return img.decode().catch(() => {}).then(() => void ready.set(src, img));
    }),
  );
/**
  The pictures to show: the wanted ones, or, while a new one is still being made ready, those shown until now, so a face goes
  from one state to the next without a frame with no eyes.
*/
function useReady(want: readonly FacePicture[]): readonly FacePicture[] {
  const [, setShown] = useState(want);
  const last = useRef(want);
  const now = want === last.current || want.every((p) => ready.has(p.src)) ? want : last.current;
  useLayoutEffect(() => {
    last.current = now;
  }, [now]);
  useEffect(() => {
    let on = true;
    void fetchAll(want).then(() => on && setShown(want));
    return () => void (on = false);
  }, [want]);
  return now;
}

/** The eyes close before a face falls asleep, and open once it has woken: ms, half a blink each way. */
const CLOSE_MS = 110;
const OPEN_MS = 160;
/**
  The state a face draws while it goes to another. Awake to asleep (Pause) and back (Turn on, Wake it up) are the person's own
  presses, so the eyes close and open rather than change in one frame: awake holds until they are shut. Every other change is at once,
  as most come from the bot's turns, and the newest state always wins. `shut` is what the sleeping face is drawn with, made ready
  meanwhile. Nothing on a face's first frame, nor where its eyes are no picture of their own (small, or with faces that don't move).
*/
function useLids(state: FaceState, eyes: RefObject<HTMLImageElement | null>, canClose: boolean, shut: readonly FacePicture[]): FaceState {
  const [shown, setShown] = useState(state);
  const closing = shutsFirst(shown, state, canClose);
  if (shown !== state && !closing) setShown(state);
  useEffect(() => {
    if (!closing) return;
    const lids = eyes.current?.animate([{ transform: "scaleY(1)" }, { transform: "scaleY(.12)" }], { duration: CLOSE_MS, easing: "ease-in", fill: "forwards" });
    let on = true;
    void Promise.all([lids?.finished.catch(() => {}), fetchAll(shut)]).then(() => on && setShown("asleep"));
    return () => ((on = false), lids?.cancel());
  }, [closing]);
  return closing ? "awake" : state;
}
/** The other half: eyes that come into the picture on a face that slept until now open, on their own line. */
function useWaking(awake: boolean, state: FaceState, eyes: RefObject<HTMLImageElement | null>) {
  const slept = useRef(false);
  useLayoutEffect(() => {
    if (awake && slept.current) eyes.current?.animate([{ transform: "scaleY(.12)" }, { transform: "scaleY(1)" }], { duration: OPEN_MS, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
    // Its new pictures may come a moment after its state: until they do it still sleeps.
    slept.current = sleptUntil(awake, state, slept.current);
  }, [awake, state]);
}

/**
  `who` is the bot's id, for its own moment to blink; without it bots with one face blink together. `drawn` draws it one way
  whatever Settings says (Settings' own pictures of the two). `ring` puts a thin ring of paper round it (GroupFaces).
  With Border around faces on (Settings, Appearance) a face larger than BARE stands in a rounded square of its bot's colour, the
  same face a little smaller, in the room it had; a sign at a row's end, a name pill and a group's faces stay bare.
*/
const BARE = 20;
export function BotFace({ face, state = "awake", size = 26, who, drawn, ring }: { face: Face | undefined; state?: FaceState; size?: number; who?: string; drawn?: FaceStyle; ring?: boolean }) {
  const look = useFaceLook();
  const style = drawn ?? look.style;
  const eyes = useRef<HTMLImageElement>(null);
  const tiny = size < TINY_UNDER;
  const drawnAs = (st: FaceState) => facePictures({ face, state: st, style, dark: look.dark, tiny }, look.moves);
  const pictures = useReady(drawnAs(useLids(state, eyes, look.moves && !tiny, drawnAs("asleep"))));
  const blinks = pictures.some((p) => p.k === "eyes");
  useWaking(blinks, state, eyes);
  const moment = who ?? `${face?.shape}:${face?.tint}`;
  useEffect(() => (blinks && eyes.current ? blink(eyes.current, moment) : undefined), [blinks, moment]);
  return (
    <span className="lc-face" data-s={state} data-drawn={style} data-box={(!drawn && !ring && size > BARE) || undefined} aria-hidden="true" style={{ width: size, height: size, "--lc-face-n": size, "--lc-face-c": boxOf(face?.tint) } as CSSProperties}>
      {/* A sticker has a white edge of its own. */}
      {ring && style === "matrix" && <i style={{ maskImage: ringPicture(face?.shape), WebkitMaskImage: ringPicture(face?.shape) }} />}
      {pictures.map((p) => (
        <img key={p.k} ref={p.k === "eyes" ? eyes : undefined} data-k={p.k} src={p.src} alt="" draggable={false} decoding="sync" style={p.k === "eyes" ? { transformOrigin: `50% ${eyeLine(face?.shape)}%` } : undefined} />
      ))}
    </span>
  );
}

/** The colour of the square round a face: its eyes' light, and lavender for the black and white one, whose light is white. */
const boxOf = (tint: string | undefined) => (tintOf(tint) === "ink" ? TINT_GLOW.lavender : TINT_GLOW[tintOf(tint)]);

/** Where each face of a trio sits, in a 26 by 26 box for faces of 15 (the drawing's numbers), by how many there are. */
const TRIO: Record<number, [number, number][]> = { 1: [[5.5, 5.5]], 2: [[0, 2], [11, 11]], 3: [[5.5, -1], [-1, 11], [12, 11]] };

/**
  A group's faces, up to three (groups.ts groupFaceList): its bots' faces, then the helper's tool logo in its maker's colours on
  a small paper disc (a helper is a plain session, with no face of its own). `trio` sets them in a row's icon slot, one over two
  as the drawing's group row has them (the Bots list, a bot's page); `row` overlaps them side by side (the name pill). Each has
  a thin ring of paper so they read apart. Decorative too: the group's name is beside them.
*/
export function GroupFaces({ faces, helper, size = 15, shape = "trio" }: { faces: ReturnType<typeof groupFaceList>; helper: MarkKind; size?: number; shape?: "trio" | "row" }) {
  const u = size / 15;
  const at = TRIO[Math.max(1, Math.min(3, faces.length))];
  return (
    <span className="lc-gf" data-shape={shape} aria-hidden="true" style={{ "--lc-gf": `${size}px` } as CSSProperties}>
      {faces.map((f, i) => {
        const style = shape === "trio" ? { left: at[i][0] * u, top: at[i][1] * u } : undefined;
        return f.kind === "helper" ? (
          <span key="helper" className="lc-gf-h" style={style}>
            <ColourMark kind={helper} size={Math.round(size * 0.72)} />
          </span>
        ) : (
          <span key={f.id} className="lc-gf-f" style={style}>
            <BotFace face={f.bot?.face} who={f.id} ring size={size} state={f.bot?.paused ? "asleep" : "awake"} />
          </span>
        );
      })}
    </span>
  );
}

/** The helper's logo: it runs on its lead's model, so it is that tool's mark (an API endpoint's, its service's). */
export const helperMark = (lead: Pick<Bot, "agent"> | undefined): MarkKind => (lead ? toolMarkOn(lead.agent.replace(/^@/, "")) : "other");

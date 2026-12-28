/*
  A bot's face, in a box of its own that face-live.ts draws in, with bloub's code: a panel, a sticker or one flat colour in
  the body's shape, whose eyes say how it stands. Always decorative: the bot's name is beside it wherever it shows, and how it stands
  is said in words there, so a screen reader hears those, not the drawing.
*/
import { useLayoutEffect, useRef, type CSSProperties } from "react";
import type { Bot, BotFace as Face } from "@contracts";
import { ColourMark } from "../colour-logos";
import type { MarkKind } from "../icons";
import { toolMarkOn } from "../model";
import { ringPicture } from "./face-bodies";
import { openFace, type FaceNow } from "./face-live";
import { useFaceLook } from "./face-look";
import { GREETS_FROM } from "./glance";
import { TINT_GLOW, tintOf, type FaceState, type FaceStyle } from "./faces";
import type { groupFaceList } from "./groups";
import "./face-greet";
import "./bots.css";

/**
  `who` is the bot's id, for its own moment to blink; without it bots with one face blink together. `drawn` draws it one way
  whatever Settings says (Settings' own pictures of the three). `ring` puts a thin ring of paper round it (GroupFaces).
  With Border around faces on (Settings, Appearance) a face larger than BARE stands in a rounded square of its bot's colour, the
  same face a little smaller, in the room it had; a sign at a row's end, a name pill and a group's faces stay bare.
*/
const BARE = 20;
export function BotFace({ face, state = "awake", size = 26, who, drawn, ring }: { face: Face | undefined; state?: FaceState; size?: number; who?: string; drawn?: FaceStyle; ring?: boolean }) {
  const look = useFaceLook();
  const style = drawn ?? look.style;
  const box = useRef<HTMLSpanElement>(null);
  const drawnOn = useRef<ReturnType<typeof openFace>>(undefined);
  const now: FaceNow = { shape: face?.shape, tint: face?.tint, state, style, dark: look.dark, moves: look.moves, sign: size < GREETS_FROM, who: who ?? `${face?.shape}:${face?.tint}` };
  useLayoutEffect(() => {
    if (drawnOn.current) drawnOn.current.wear(now);
    else drawnOn.current = openFace(box.current!, now);
  }, [now.shape, now.tint, now.state, now.style, now.dark, now.moves, now.sign, now.who]);
  useLayoutEffect(
    () => () => {
      drawnOn.current?.end();
      drawnOn.current = undefined;
    },
    [],
  );
  return (
    <span className="lc-face" data-s={state} data-drawn={style} data-box={(!drawn && !ring && size > BARE) || undefined} aria-hidden="true" style={{ width: size, height: size, "--lc-face-n": size, "--lc-face-c": boxOf(face?.tint) } as CSSProperties}>
      {/* A sticker has a white edge of its own. */}
      {ring && style !== "sticker" && <i style={{ maskImage: ringPicture(face?.shape), WebkitMaskImage: ringPicture(face?.shape) }} />}
      <span ref={box} className="lc-face-pic" />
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

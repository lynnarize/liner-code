/*
  A bot's face: its body in its tint and the two strokes of Liner's mark as eyes, which say how it stands (faces.ts). Always
  decorative: the bot's name is beside it wherever it shows, so a screen reader hears the name, not the drawing.
*/
import type { CSSProperties } from "react";
import type { Bot, BotFace as Face } from "@contracts";
import { ColourMark } from "../colour-logos";
import type { MarkKind } from "../icons";
import { toolMarkOn } from "../model";
import { EYE_PATH, SHAPE_PATH, shapeOf, tintColour, type FaceState } from "./faces";
import type { groupFaceList } from "./groups";
import "./bots.css";

export function BotFace({ face, state = "awake", size = 26, className }: { face: Face | undefined; state?: FaceState; size?: number; className?: string }) {
  return (
    <svg className={className ? `lc-face ${className}` : "lc-face"} data-s={state} width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <path className="lc-face-bd" d={SHAPE_PATH[shapeOf(face?.shape)]} style={{ fill: tintColour(face?.tint) }} />
      <path className="lc-face-ey" d={EYE_PATH[state]} />
    </svg>
  );
}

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
            <BotFace face={f.bot?.face} size={size} state={f.bot?.paused ? "asleep" : "awake"} />
          </span>
        );
      })}
    </span>
  );
}

/** The helper's logo: it runs on its lead's model, so it is that tool's mark (an API endpoint's, its service's). */
export const helperMark = (lead: Pick<Bot, "agent"> | undefined): MarkKind => (lead ? toolMarkOn(lead.agent.replace(/^@/, "")) : "other");

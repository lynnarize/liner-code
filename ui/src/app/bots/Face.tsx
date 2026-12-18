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
import "./bots.css";

export function BotFace({ face, state = "awake", size = 26, className }: { face: Face | undefined; state?: FaceState; size?: number; className?: string }) {
  return (
    <svg className={className ? `lc-face ${className}` : "lc-face"} data-s={state} width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <path className="lc-face-bd" d={SHAPE_PATH[shapeOf(face?.shape)]} style={{ fill: tintColour(face?.tint) }} />
      <path className="lc-face-ey" d={EYE_PATH[state]} />
    </svg>
  );
}

/**
  A group's faces: its lead's face and the helper's tool logo in its maker's colours (a helper is a plain session, with no face
  of its own). `stack` sets them corner to corner in a row's icon slot (the Bots list); `row` overlaps them side by side (the
  name pill). Decorative too: the group's name is beside them.
*/
export function GroupFaces({ lead, helper, size = 15, shape = "stack" }: { lead: Face | undefined; helper: MarkKind; size?: number; shape?: "stack" | "row" }) {
  return (
    <span className="lc-gf" data-shape={shape} aria-hidden="true" style={{ "--lc-gf": `${size}px` } as CSSProperties}>
      <BotFace face={lead} size={size} className="lc-gf-l" />
      <span className="lc-gf-h">
        <ColourMark kind={helper} size={Math.round(size * 0.72)} />
      </span>
    </span>
  );
}

/** The helper's logo: it runs on its lead's model, so it is that tool's mark (an API endpoint's, its service's). */
export const helperMark = (lead: Pick<Bot, "agent"> | undefined): MarkKind => (lead ? toolMarkOn(lead.agent.replace(/^@/, "")) : "other");

/*
  A bot's face: its body in its tint and the two strokes of Liner's mark as eyes, which say how it stands (faces.ts). Always
  decorative: the bot's name is beside it wherever it shows, so a screen reader hears the name, not the drawing.
*/
import type { BotFace as Face } from "@contracts";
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

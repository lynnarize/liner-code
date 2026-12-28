import { createFace, eye, eyePair } from "../geometry/face.ts";
import type { Face, EyeShape, HeadGaze } from "../geometry/face.ts";
import { createLookup } from "./lookup.ts";

type ExpressionId = (typeof expressions)[number]["id"];

interface Expression extends Face {
  readonly id: ExpressionId;
}

/** Eye properties accepted by patches and compared when updating the resting face. */
const EYE_FIELDS = ["width", "height", "tilt", "open", "bend", "dy", "oval"] as const;

/** Resting gaze in degrees, center spacing and eye dimensions in reference radii. */
const expressions = [
  { id: "natural", ...createFace([12, 8, -4], 0.535, eyePair(0.216, 0.453)) },
  { id: "focus", ...createFace([0, -5, 0], 0.45, eyePair(0.245, 0.218, 0, 0, 0.005, 0.84)) },
  {
    id: "curious",
    ...createFace([11, 11, -7], 0.605, [
      eye(0.366, 0.51, 0, 0, 0, 0.66),
      eye(0.195, 0.245, 0, 0, -0.055, 0.78),
    ]),
  },
  {
    id: "unsure",
    ...createFace([-5, 0, 3], 0.584, [
      eye(0.397, 0.142, -18, 0, -0.109),
      eye(0.244, 0.382, 0, 0, 0.058, 0.25),
    ]),
  },
  { id: "smile", ...createFace([0, 3, 0], 0.674, eyePair(0.478, 0.134, 0, 0.108, -0.072)) },
  { id: "surprise", ...createFace([0, 3, 0], 0.762, eyePair(0.422, 0.422, 0, 0, 0.04, 1)) },
  { id: "concern", ...createFace([0, -12, 0], 0.588, eyePair(0.42, 0.15, -34, -0.022, 0.06)) },
  { id: "firm", ...createFace([0, 1, 0], 0.732, eyePair(0.422, 0.16, 33, 0, 0.03)) },
  { id: "drowsy", ...createFace([-5, -10, 5], 0.644, eyePair(0.42, 0.144, 0, -0.05, 0.115)) },
] as const;
/** Resting faces before view and size adjustments. */
const EXPRESSIONS: readonly Expression[] = expressions;
/** Resting expression when none is selected. */
const DEFAULT_EXPRESSION = "natural" satisfies ExpressionId;

/** Resolve a built-in expression by its catalog ID. */
const findExpression = createLookup(EXPRESSIONS);

/** Keep the style across view changes without treating a user-provided name as a preset. */
const STYLE = Symbol("expression");

type Blink = (eye: EyeShape, side: "left" | "right") => EyeShape;

interface Style {
  readonly durationScale?: number;
  readonly amplitude?: number;
  readonly preset: ExpressionId;
  readonly blink: Blink | undefined;
}

interface CustomExpression extends Face {
  readonly name: string;
  readonly [STYLE]: Style;
}

function styleOf(face: Face): Style | undefined {
  return STYLE in face ? (face as CustomExpression)[STYLE] : undefined;
}

function presetOf(face: Face): ExpressionId {
  const preset = "id" in face && typeof face.id === "string" ? findExpression(face.id) : undefined;
  return preset?.id ?? DEFAULT_EXPRESSION;
}

function sameGaze(a: HeadGaze, b: HeadGaze) {
  return a === b || (a.yaw === b.yaw && a.pitch === b.pitch && a.roll === b.roll);
}

function sameEye(a: EyeShape, b: EyeShape) {
  return a === b || EYE_FIELDS.every((key) => a[key] === b[key]);
}

/** A new view can supply fresh eye objects even when only the gaze changed. */
function sameExpression(a: Face, b: Face) {
  if (a === b) {
    return true;
  }
  const first = styleOf(a);
  const second = styleOf(b);
  return (
    a.gap === b.gap &&
    sameEye(a.eyes[0], b.eyes[0]) &&
    sameEye(a.eyes[1], b.eyes[1]) &&
    (first?.preset ?? presetOf(a)) === (second?.preset ?? presetOf(b)) &&
    first?.blink === second?.blink &&
    first?.amplitude === second?.amplitude &&
    first?.durationScale === second?.durationScale
  );
}

function validEye(e: EyeShape) {
  return (
    !!e &&
    Number.isFinite(e.width) &&
    e.width > 0 &&
    Number.isFinite(e.height) &&
    e.height > 0 &&
    Number.isFinite(e.open) &&
    e.open >= 0 &&
    e.open <= 1 &&
    Number.isFinite(e.tilt) &&
    (e.bend === undefined || Number.isFinite(e.bend)) &&
    (e.dy === undefined || Number.isFinite(e.dy)) &&
    (e.oval === undefined || (Number.isFinite(e.oval) && e.oval >= 0 && e.oval <= 1))
  );
}

export { findExpression, styleOf, presetOf, sameExpression, sameGaze, validEye };
export type { ExpressionId };

/*
  Liner's mark, Bend: a folded caret in four faces of one blue, and the app icon's four finishes, drawn from the brand's own files
  (docs/brand/bend; the paths are in bend-fold.ts, with how it folds). It stands at the foot of Settings, beside the version in About and upkeep, and in the icon picker.
*/
import { useId, type Ref } from "react";
import type { AppIcon } from "./app-icon";
import { ARM, BLUE, CARET, CREASE, FAR, ICE, type Ink } from "./bend-fold.ts";

/** The caret's folds over its one outline, which fills the hairlines between them. */
const Folds = ({ ink }: { ink: Ink }) => (
  <>
    <path d={CARET} fill={ink.main} />
    <path d={FAR} fill={ink.back} />
    <path d={ARM} fill={ink.main} />
    <path d={CREASE} fill={ink.crease} />
  </>
);
/** The three folds alone, from the back to the front, for what moves them (bend-fold.ts put). */
export const BendFolds = ({ ink, ref }: { ink: Ink; ref?: Ref<SVGGElement> }) => (
  <g ref={ref}>
    <path d={FAR} fill={ink.back} />
    <path d={ARM} fill={ink.main} />
    <path d={CREASE} fill={ink.crease} />
  </g>
);

/** The caret alone, in its own blue in both looks. */
export const BendMark = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 128 128" aria-hidden className="lc-bend">
    <Folds ink={BLUE} />
  </svg>
);

const TILE = "M294 0H730C845 0 900 13 948 58C1006 111 1024 170 1024 294V730C1024 854 1006 913 948 966C900 1011 845 1024 730 1024H294C179 1024 124 1011 76 966C18 913 0 854 0 730V294C0 170 18 111 76 58C124 13 179 0 294 0Z";
/** Each finish: its tile from top to bottom, and its caret in folds, or one flat colour. */
const FINISH: Record<AppIcon, { body: [string, string, string]; ink: Ink | string }> = {
  white: { body: ["#ffffff", "#f9fafd", "#eef1f6"], ink: BLUE },
  sky: { body: ["#97baf0", "#81abea", "#729fe6"], ink: "#fdfcf7" },
  cobalt: { body: ["#3386ff", "#126cfc", "#0054ed"], ink: "#fff" },
  dark: { body: ["#26282e", "#181a20", "#0b0c10"], ink: ICE },
};

/** The app icon in one finish, for a picker or beside the app's name. `bare`: its tile alone, for a mark that travels onto it (Setup.tsx). */
export function AppIconPicture({ finish, size = 44, bare }: { finish: AppIcon; size?: number; bare?: boolean }) {
  const id = useId();
  const f = FINISH[finish];
  return (
    <svg width={size} height={size} viewBox="0 0 1024 1024" aria-hidden className="lc-appicon">
      <defs>
        <linearGradient id={`${id}b`} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor={f.body[0]} />
          <stop offset=".6" stopColor={f.body[1]} />
          <stop offset="1" stopColor={f.body[2]} />
        </linearGradient>
      </defs>
      <path fill={`url(#${id}b)`} d={TILE} />
      {!bare && <g transform="translate(512 512) scale(5.75) translate(-64 -64)">{typeof f.ink === "string" ? <path d={CARET} fill={f.ink} /> : <Folds ink={f.ink} />}</g>}
    </svg>
  );
}

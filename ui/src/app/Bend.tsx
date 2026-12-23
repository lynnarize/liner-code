/*
  Liner's mark, Bend: a folded caret in four faces of one blue, and the app icon's four finishes, drawn from the brand's own files
  (docs/brand/bend). It stands at the foot of Settings, beside the version in About and upkeep, and in the icon picker.
*/
import { useId } from "react";
import type { AppIcon } from "./app-icon";

/** The caret's one outline, and its folds from the back to the front. */
const CARET = "M4 110V66L52 18H88L124 54V110L75 61L26 110Z";
const BLUE = ["#0067ff", "#81b4ff", "#0067ff", "#4391ff"];
const ICE = ["#ffffff", "#b3d4ff", "#ffffff", "#d7e9ff"];
const Folds = ({ ink }: { ink: string[] }) => (
  <>
    <path d={CARET} fill={ink[0]} />
    <path d="M52 18H88L124 54V110L75 61L70 56Z" fill={ink[1]} />
    <path d="M4 66L52 18H88L103 33L26 110H4Z" fill={ink[2]} />
    <path d="M52 18H88L70 36Z" fill={ink[3]} />
  </>
);

/** The caret alone, in its own blue in both looks. */
export const BendMark = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 128 128" aria-hidden className="lc-bend">
    <Folds ink={BLUE} />
  </svg>
);

const TILE = "M294 0H730C845 0 900 13 948 58C1006 111 1024 170 1024 294V730C1024 854 1006 913 948 966C900 1011 845 1024 730 1024H294C179 1024 124 1011 76 966C18 913 0 854 0 730V294C0 170 18 111 76 58C124 13 179 0 294 0Z";
/** Each finish: its tile from top to bottom, and its caret in folds, or one flat colour. */
const FINISH: Record<AppIcon, { body: [string, string, string]; ink: string[] | string }> = {
  white: { body: ["#ffffff", "#f9fafd", "#eef1f6"], ink: BLUE },
  sky: { body: ["#97baf0", "#81abea", "#729fe6"], ink: "#fdfcf7" },
  cobalt: { body: ["#3386ff", "#126cfc", "#0054ed"], ink: "#fff" },
  dark: { body: ["#26282e", "#181a20", "#0b0c10"], ink: ICE },
};

/** The app icon in one finish, for a picker or beside the app's name. */
export function AppIconPicture({ finish, size = 44 }: { finish: AppIcon; size?: number }) {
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
      <g transform="translate(512 512) scale(5.75) translate(-64 -64)">{typeof f.ink === "string" ? <path d={CARET} fill={f.ink} /> : <Folds ink={f.ink} />}</g>
    </svg>
  );
}

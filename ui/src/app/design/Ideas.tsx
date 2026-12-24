import { useEffect, useState } from "react";
import { prefersReducedMotion } from "@liner/lib/spring";
import { I } from "../icons";

/** How long an example stands before the next one comes. */
const NEXT_MS = 4000;
/**
  The examples, one at a time while the window is the one in use. By a timer and not an endless animation, which had the window drawn
  60 times a second for as long as this page was open, for a move of a quarter of a second in every four. With less motion the first stays.
*/
function Examples({ lines }: { lines: readonly string[] }) {
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (prefersReducedMotion()) return;
    const t = window.setInterval(() => !document.hidden && document.hasFocus() && setAt((n) => (n + 1) % lines.length), NEXT_MS);
    return () => window.clearInterval(t);
  }, [lines.length]);
  return <div className="ld-idea-examples" aria-hidden>{lines.map((line, i) => <span key={line} data-now={i === at || undefined} data-was={(i + 1) % lines.length === at || undefined}>{line}</span>)}</div>;
}

/** Hints sit beside the real field. None of these words are part of its draft or its markdown mirror. */
export function IdeaPrompt({ icons, clear }: { icons: boolean; clear: () => void }) {
  const lines = icons
    ? ["12 weather icons, 2px stroke, rounded corners", "6 travel icons with a sky blue accent", "Sun, moon, stars and clouds in a simple outline"]
    : ["What do you want to create?", "A booking page for a seaside hotel", "A music player for a long drive"];
  return <div className="ld-idea-prompt" key={icons ? "icons" : "home"}>
    {icons && <button type="button" className="ld-idea-mode l-focus" aria-label="Remove Icon set" title="Return to a design prompt" onClick={clear}>Icon set <I.close size={11} /></button>}
    <Examples lines={lines} />
  </div>;
}

/** Small illustrations for the starting points. All artwork is local and scales with the row. */
export function IdeaArt({ kind }: { kind: "capture" | "set" | "app" | "brand" | "picture" }) {
  return <svg aria-hidden viewBox="0 0 76 76" fill="none" strokeLinecap="round" strokeLinejoin="round">
    {kind === "capture" && <g stroke="currentColor" strokeWidth="2.25">
      <path d="M18 28v-7q0-3 3-3h7m20 0h7q3 0 3 3v7m0 20v7q0 3-3 3h-7m-20 0h-7q-3 0-3-3v-7"/>
      <rect x="24.5" y="28.5" width="27" height="19" rx="3.5"/><path d="M25 42l7-7 9 9m-3-3 4-4 9 9"/><circle cx="45" cy="34" r="1.8" fill="currentColor" stroke="none"/>
    </g>}
    {kind === "set" && <g stroke="currentColor" strokeWidth="2.7">
      <circle cx="28" cy="28" r="6.6"/><rect x="41" y="21.5" width="13.5" height="13" rx="3.2"/>
      <path d="M28 41l7.2 13H20.8ZM48 41v13m-6.5-6.5h13"/>
    </g>}
    {kind === "app" && <g transform="rotate(-7 38 38)">
      <rect x="12" y="19" width="52" height="42" rx="6" fill="#4467bf"/>
      <rect x="12" y="16" width="52" height="42" rx="6" fill="#9bbafc" stroke="#4467bf" strokeWidth="1.3"/>
      <rect x="16" y="26" width="44" height="28" rx="3" fill="#f7fbff"/>
      <path d="M18 21h.2m4 0h.2m4 0h.2" stroke="#294b9b" strokeWidth="2.4"/>
      <path d="M32 34l-6 6 6 6m12-12 6 6-6 6m-4-14-4 16" stroke="#3558a8" strokeWidth="2.6"/>
    </g>}
    {kind === "brand" && <g>
      <rect x="13" y="15" width="42" height="49" rx="4" fill="#ed9866" transform="rotate(-12 34 39)"/>
      <g transform="rotate(9 42 37)"><rect x="20" y="12" width="42" height="50" rx="4" fill="#124b3d"/>
        <path fill="#e8f5c7" d="M41 18q0 14 8-1-6 17 5 5-11 14 4 9-16 8 0 9-15 1-5 9-12-7-6 4-6-10-6 5 0-15-6-5 6-12-6-4 10-9-5-9 16-1 0-9 15 5 4-9 11 12 5-5 8 15 8 1Z"/>
        <circle cx="41" cy="37" r="6" fill="#124b3d"/>
      </g>
    </g>}
    {kind === "picture" && <g>
      <rect x="9" y="12" width="58" height="52" rx="9" fill="#a8d8eb"/>
      <circle cx="47" cy="31" r="12" fill="#fff3bd"/>
      <path fill="#8daeb9" d="M9 43l13-14 8 9 7-5 13 15 17-10v17H9Z"/>
      <path fill="#fdf4dd" d="M15 37l7-8 8 9-8-4Z"/>
      <path fill="#236965" d="M9 40q17 0 38 14l20-7v8q0 9-9 9H18q-9 0-9-9Z"/>
      <path fill="#e6a064" d="M11 61q17-10 37-13l19-3v10q0 9-9 9H18q-5 0-7-3Z"/>
      <path fill="#903f2e" d="M42 51v-8l7-5 7 5v8Z"/><path fill="#fff7da" d="M43 51v-8l5-4 5 4v8Z"/><path fill="#283e3b" d="M47 51v-5h3v5Z"/>
    </g>}
  </svg>;
}

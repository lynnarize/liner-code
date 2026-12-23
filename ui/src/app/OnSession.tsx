/*
  "On this session": what the panel holds, laid out at the page's right while the panel is shut, so its five main surfaces are one
  press away and named (PANEL_FIRST, the same five its head shows). Changes says how many files it has. The chat steps left of it
  as it does for the session details card, whose place it takes while that is away; in a page too narrow for both it isn't drawn
  (session-page.css), and the panel's button and its + still reach everything.
*/
import { I } from "./icons";
import { surfaceOf, type Tab } from "./Surfaces";
import { PANEL_FIRST } from "./surface-row";

/** `came`: it takes its place while you watch, so it fades in; there as the session opens, it is simply there. `closing`: on its way out, and takes no press. */
export function OnSession({ changes, onOpen, came, closing }: { changes: number; onOpen: (t: Tab) => void; came?: boolean; closing?: boolean }) {
  return (
    <nav className="lc-on" aria-label="On this session" data-came={came || undefined} data-closing={closing || undefined} inert={closing || undefined}>
      <div className="lc-on-h" aria-hidden>
        On this session
      </div>
      {PANEL_FIRST.map((id) => {
        const s = surfaceOf(id);
        const Icon = s?.icon ?? I.app;
        const n = id === "changes" && changes > 0 ? changes : undefined;
        return (
          <button key={id} type="button" className="lc-on-r l-focus" aria-label={n ? `${s?.label}, ${n} ${n === 1 ? "file" : "files"}` : s?.label} onClick={() => onOpen(id)}>
            <Icon size={16} />
            <span>{s?.label}</span>
            {n && <em className="l-num">{n}</em>}
          </button>
        );
      })}
    </nav>
  );
}

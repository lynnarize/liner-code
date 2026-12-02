/*
  Liner Design's inspector: the column at the right of the canvas, under the top row, drawn in the
  panel's own frame (Pane.tsx) so the two faces read as one app. It comes in only while something is
  picked or a tab is asked for (DesignFace.tsx decides; the top row's inspector button turns it off
  for good). Its head holds the tabs as the one thing it shows (inspect/tabs.ts: Style, HTML, and
  Checks while the checks are on; HTML, not "Code", which is the other face's name); then the selected
  layer's name and kind as a row, a body that scrolls, and the foot other parts fill (inspect/slots.ts),
  the one ink action of the tab that shows. Which tab is up is kept per window. Its head has no buttons of its own: the
  top row's inspector button is what hides it.
*/
import { useEffect, useState, type ReactNode } from "react";
import type { NodeRef } from "@contracts";
import { PaneHead, PaneRow } from "../Pane";
import { frameOf, useDesign } from "./store";
import { D } from "./Rail";
import { FOOT } from "./inspect/slots";
import { TABS } from "./inspect/tabs";
import { useChecksOn } from "./checks";
import "./inspector.css";

const TAB_KEY = "liner.ld.tab";
const tabAtStart = () => {
  try {
    return sessionStorage.getItem(TAB_KEY) ?? TABS[0].id;
  } catch {
    return TABS[0].id;
  }
};
/** Keeps `id` as the tab to show: the face calls it for a tab asked for while the column is away, so the column comes in on it. */
export function keepTab(id: string) {
  try {
    sessionStorage.setItem(TAB_KEY, id);
  } catch {
    // kept for this view only
  }
}

const KIND: Record<NodeRef["kind"], string> = { stack: "Stack", text: "Text", image: "Picture", box: "Box" };

/** The kind's glyph: the rail's own (Rail.tsx D), so a box, a text, a picture, a stack and a frame look one way in the rail, Layers and here. */
const Glyph = ({ kind }: { kind: NodeRef["kind"] | "frame" }) => (kind === "stack" ? <D.stack /> : kind === "text" ? <D.text /> : kind === "image" ? <D.picture /> : kind === "frame" ? <D.frame /> : <D.box />);

/** The selected layer's name and kind, or the frame's: a body's row, its kind as the value at the right end. */
function Head() {
  const node = useDesign((s) => s.node);
  const count = useDesign((s) => s.sel.filter((x) => x.node).length);
  const frame = useDesign((s) => (s.sel.length === 1 && !s.sel[0].node ? frameOf(s, s.sel[0].frame) : undefined));
  if (!node && !frame) return null;
  return (
    <div className="ld-ish">
      <PaneRow icon={<Glyph kind={node ? node.kind : "frame"} />} value={node ? KIND[node.kind] : "Frame"} quiet>
        {node ? (count > 1 ? `${node.name} and ${count - 1} more` : node.name) : frame!.name}
      </PaneRow>
    </div>
  );
}

export function Inspector() {
  const [tab, setTab] = useState(tabAtStart);
  // Checks is a tab only while the checks are on: off, nothing about them shows anywhere.
  const checksOn = useChecksOn();
  const tabs = checksOn ? TABS : TABS.filter((t) => t.shown !== "checks");
  // The tabs' counts as one string, so panning the canvas doesn't draw the column again.
  const counts = useDesign((s) => tabs.map((t) => t.count?.(s) ?? 0).join(" ")).split(" ").map(Number);
  // A tab kept from before that is not there now (Checks with the checks off, Build from before it went to the top row) shows Style.
  const on = tabs.find((t) => t.id === tab) ?? tabs[0];
  const pick = (id: string) => {
    setTab(id);
    keepTab(id);
  };
  // A tab asked for from elsewhere (the checks chip's Open Checks: slots.ts showInspectorTab).
  useEffect(() => {
    const hear = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (TABS.some((t) => t.id === id)) pick(id);
    };
    window.addEventListener("ld:insp-tab", hear);
    return () => window.removeEventListener("ld:insp-tab", hear);
  }, []);
  const onKey = (e: React.KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    const i = (tabs.indexOf(on) + step + tabs.length) % tabs.length;
    pick(tabs[i].id);
    (e.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")[i] as HTMLElement | undefined)?.focus();
  };
  // The head as a surface's in the panel: the tab that shows reads as the surface's name, the others quiet beside it, so a
  // press is still all it takes to change tab (a picker would hide Checks' count behind a menu).
  const strip = (
    <div className="ld-itabs" role="tablist" aria-label="Inspector" onKeyDown={onKey}>
      {tabs.map((t, i) => {
        const n = counts[i];
        const up = t === on;
        return (
          <button key={t.id} type="button" role="tab" id={`ld-tab-${t.id}`} aria-selected={up} aria-controls="ld-insp-pane" tabIndex={up ? 0 : -1} className="ld-itab l-focus" onClick={() => pick(t.id)}>
            {t.label}
            {n ? <span className="ld-itab-n">{n}</span> : null}
          </button>
        );
      })}
    </div>
  );
  return (
    <aside className="ld-insp" aria-label="Inspector">
      <PaneHead name={<span className="ld-sr">Inspector</span>} shows={strip} />
      <div className="ld-insp-pane" id="ld-insp-pane" role="tabpanel" aria-labelledby={`ld-tab-${on.id}`}>
        {on.head !== false && <Head />}
        {on.render()}
      </div>
      {/* Each slot draws its own PaneFoot, or nothing: the tab that shows decides which one has the foot (Checks' Fix all). */}
      {FOOT.map((f) => (
        <FootSlot key={f.id} render={f.render} tab={on.id} />
      ))}
    </aside>
  );
}

const FootSlot = ({ render, tab }: { render: (tab: string) => ReactNode; tab: string }) => <>{render(tab)}</>;

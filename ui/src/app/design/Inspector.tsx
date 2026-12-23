/*
  The panel's Design tab (board Picked): a "Layers" pane over a "Style" pane, each with a 34px head
  that names it, says what it is about in grey and keeps its few tools at the right end, as the panes
  of Code's panel do. Layers is the page's frames and the picked frame's outline (Layers.tsx); its head
  folds it away, and it scrolls on its own in about 40% of the height. Style is the picked layer's
  controls (inspect/Style.tsx): "From the lean" first, then its sections, and "In the code" at its
  foot (the file the frame was built as, and whether they are in step). Nothing picked, Style says how
  to pick. The panel round it (panel/Panel.tsx) holds the tabs and the foot.
*/
import { useLayoutEffect, useRef, useState } from "react";
import type { NodeRef } from "@contracts";
import { prefersReducedMotion } from "@liner/lib/spring";
import { I } from "../icons";
import { MOTION, SETTLE } from "../motion.ts";
import { PaneTool } from "../Pane";
import { LayerList } from "./Layers";
import { design, frameOf, useDesign } from "./store";
import { StyleTab } from "./inspect/Style";
import { useOpen } from "./inspect/controls";
import { openPanelTab } from "./panel/tabs";
import "./inspector.css";

const KIND: Record<NodeRef["kind"], string> = { stack: "stack", text: "text", image: "picture", box: "box" };
const FOLD_KEY = "liner.ld.layers";

/** What Style is about, after its name: the layer's name and its tag ("14:32 · h1"), the frame's name, or how many. */
function About() {
  const node = useDesign((s) => s.node);
  const count = useDesign((s) => s.sel.filter((x) => x.node).length);
  const frames = useDesign((s) => s.sel.filter((x) => !x.node).length);
  const frame = useDesign((s) => (s.sel.length === 1 && !s.sel[0].node ? frameOf(s, s.sel[0].frame)?.name : undefined));
  const text = node ? (count > 1 ? `${node.name} and ${count - 1} more` : `${node.name} · ${node.tag || KIND[node.kind]}`) : frame ? `${frame} · frame` : frames > 1 ? `${frames} frames` : "";
  return text ? <span className="ld-pn-about ld-ell">{text}</span> : null;
}

export function DesignTab() {
  const page = useDesign((s) => s.file?.pages.find((p) => p.id === (s.page ?? s.file?.pages[0]?.id))?.name);
  const pages = useDesign((s) => s.file?.pages.length ?? 0);
  const node = useDesign((s) => Boolean(s.node));
  const old = useDesign((s) => s.scrub !== undefined);
  const [folded, setFolded] = useState(() => {
    try {
      return sessionStorage.getItem(FOLD_KEY) === "1";
    } catch {
      return false;
    }
  });
  // The list goes and comes at once and Style, under it, glides to its new place: neither is laid out on every frame of the move.
  const style = useRef<HTMLElement>(null);
  const layers = useRef<HTMLDivElement>(null);
  const styleAt = useRef<number | null>(null);
  const run = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    const was = styleAt.current;
    styleAt.current = null;
    const el = style.current;
    if (was === null || !el || prefersReducedMotion()) return;
    run.current?.cancel();
    run.current = el.animate([{ translate: `0 ${was - el.getBoundingClientRect().top}px` }, { translate: "0 0" }], { duration: MOTION.fold, easing: SETTLE });
    layers.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay: 120, easing: "ease-out", fill: "backwards" });
  }, [folded]);
  const fold = () => {
    // As it is seen now, a glide under way counted.
    styleAt.current = style.current?.getBoundingClientRect().top ?? null;
    setFolded(!folded);
    try {
      sessionStorage.setItem(FOLD_KEY, folded ? "0" : "1");
    } catch {
      // kept for this view only
    }
  };
  // Style's sliders open every control of every section at once (each section keeps its own too).
  const [all, toggleAll] = useOpen("all");
  return (
    // While a kept copy is shown nothing here may change the file (Versions.tsx): the tab only looks.
    <div className="ld-pn-design" data-folded={folded || undefined} inert={old || undefined}>
      <section className="ld-pn-pane ld-pn-layers" aria-label="Layers">
        <div className="ld-pn-h">
          <button type="button" className="ld-pn-hb l-focus" aria-expanded={!folded} title={folded ? "Show the layers" : "Fold the layers away"} onClick={fold}>
            <span className="ld-pn-t">Layers</span>
            {page && <span className="ld-pn-about ld-ell">{page}</span>}
            <I.chevD size={12} />
          </button>
          <span className="lc-grow" />
          <PaneTool label={`Add a page (there ${pages === 1 ? "is 1" : `are ${pages}`})`} icon={<I.plus size={16} />} disabled={old} onClick={() => design.addPage(`Page ${pages + 1}`)} />
        </div>
        {!folded && (
          <div ref={layers} className="ld-pn-scroll">
            <LayerList />
          </div>
        )}
      </section>
      <section ref={style} className="ld-pn-pane ld-pn-style" aria-label="Style">
        <div className="ld-pn-h">
          <span className="ld-pn-t">Style</span>
          <About />
          <span className="lc-grow" />
          <PaneTool label={all ? "Fewer controls" : "Every control"} icon={<I.sliders size={16} />} pressed={all} onClick={toggleAll} />
          <PaneTool label="This layer as code" icon={<I.code size={16} />} disabled={!node} onClick={() => openPanelTab("code")} />
        </div>
        <StyleTab />
      </section>
    </div>
  );
}

/** The inspector as it was named before the panel: the Design tab (inspect/dev.tsx draws it on its test page). */
export const Inspector = DesignTab;

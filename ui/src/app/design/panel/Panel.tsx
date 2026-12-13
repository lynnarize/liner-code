/*
  The Design face's one right panel (board Picked): 340 wide at the sheet's right under the top row
  (520 while made wide), in the frame Code's panel uses. Its head row is Code's (dock.css .lc-ptabs,
  .lc-ptab, .lc-ptab-plus): the tabs Design, Chat and Pictures always, then any opened from + (Build,
  Checks, HTML, Lean, Versions) with their ×, then +. The + menu also holds Wider panel, and says the
  checks' count on its Checks row: a number beside + would read as that many more tabs. The row runs
  level with the canvas's top row (layout C: the panel is the sheet's full height) and ends in the
  panel's button, which hides it (as ⌥⌘I does); hidden, that button is at the canvas row's end.

  Each tab you open is mounted once and kept while the panel shows, so going to another never draws it
  anew; each is drawn in Code's PaneFrame (so a surface's PaneHead is a bar under the tabs) and in its
  own FaceBoundary. The foot is the slots' (inspect/slots.ts FOOT: Checks' Fix all), for the tab that
  shows. Which tab shows, and the API the rest of the face calls, are panel/tabs.ts's.
*/
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { I } from "../../icons";
import { PaneFrame } from "../../Pane";
import { Pop, Row, Sep } from "../../ui";
import { fadeOf, scrollToShow } from "../../surface-row";
import { FaceBoundary, PanelButton } from "../DesignFace";
import { setChecksOn, useChecks, useChecksOn } from "../checks";
import { checksCount } from "../ChecksTab";
import { atIn, rowOf } from "./at";
import { useDesign } from "../store";
import { FOOT } from "../inspect/slots";
import { PANEL_TABS, closePanelTab, setPanelWide, showPanelTab, usePanel } from "./tabs";
import "../../dock.css";
import "./panel.css";

/** Whether the tab a part is drawn in shows: a tab out of sight stays mounted, and what it shows on the canvas (Checks' marks) goes. */
const Shown = createContext(true);
export const useTabShown = () => useContext(Shown);

export function DesignPanel() {
  const { at, extra, wide } = usePanel();
  const checksOn = useChecksOn();
  // The row: the fixed tabs, then those from + in the order they came; Checks only while the checks are on.
  const row = rowOf(PANEL_TABS, extra, checksOn);
  const on = row.find((t) => t.id === atIn(at, row))!;
  // A tab that left the row while it showed (Checks, as the checks are turned off) hands `at` to the one shown, so the face
  // stops keeping the panel up for it.
  useLayoutEffect(() => void (on.id !== at && showPanelTab(on.id)), [on.id, at]);
  // The counts as one string, so panning the canvas doesn't draw the panel again; read again as the checks find something.
  useChecks((s) => s.byFrame);
  const counts = useDesign((s) => row.map((t) => t.count?.(s) ?? 0).join(" ")).split(" ").map(Number);
  const checks = useDesign(() => checksCount());
  const [mounted, setMounted] = useState<Set<string>>(() => new Set([on.id]));
  useLayoutEffect(() => setMounted((m) => (m.has(on.id) ? m : new Set([...m, on.id]))), [on.id]);
  useEffect(() => setMounted((m) => new Set([...m].filter((id) => row.some((t) => t.id === id)))), [row.map((t) => t.id).join()]);
  const onKey = (e: KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    const i = (row.indexOf(on) + step + row.length) % row.length;
    showPanelTab(row[i].id);
    e.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")[i]?.focus();
  };
  const checksOpen = row.some((t) => t.id === "checks");
  /*
    Too many tabs for 340: the row scrolls, faded at each end that has more, and the tab that shows is scrolled whole into
    view whenever it changes, as Code's head row does (Switcher.tsx); a tab keeps its name, never shrinks to its icon.
  */
  const list = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState<ReturnType<typeof fadeOf>>(undefined);
  const rowKey = row.map((t) => t.id).join("|");
  useLayoutEffect(() => {
    const el = list.current;
    const tab = el?.querySelector<HTMLElement>(":scope > .lc-ptab[data-on]");
    if (!el) return;
    if (tab) el.scrollLeft = scrollToShow(tab.offsetLeft - el.offsetLeft, tab.offsetWidth, el.scrollLeft, el.clientWidth);
    setFade(fadeOf(el.scrollLeft, el.scrollWidth, el.clientWidth));
  }, [on.id, rowKey, wide]);
  return (
    <aside className="lc-panel ld-panel" aria-label="Panel" data-tab={on.id} data-wide={wide || undefined}>
      <div className="lc-ptabs ld-ptabs" data-drag>
        <div ref={list} className="lc-ptabs-list" role="tablist" aria-label="The panel's tabs" data-fade={fade} onKeyDown={onKey} onScroll={(e) => setFade(fadeOf(e.currentTarget.scrollLeft, e.currentTarget.scrollWidth, e.currentTarget.clientWidth))}>
          {row.map((t, i) => {
            const shows = t === on;
            const n = counts[i];
            /*
              With a tab from + open, the fixed tabs not in front give way to their icons (their name in the title and the
              label) before the row scrolls, so Design, Chat, Pictures and one opened tab all show whole at 340. Only the
              fixed ones: they have no ×, so a bare icon is never a × target (a tab with a × keeps its name, as in Code).
            */
            const bare = row.length > PANEL_TABS.filter((x) => x.fixed).length && t.fixed && !shows;
            return (
              <span key={t.id} className="lc-ptab" data-tab={t.id} data-on={shows || undefined} data-bare={bare || undefined}>
                <button type="button" role="tab" id={`ld-tab-${t.id}`} className="lc-ptab-b l-focus" aria-selected={shows} aria-controls={`ld-pn-${t.id}`} aria-label={t.label} tabIndex={shows ? 0 : -1} title={t.label} onClick={() => showPanelTab(t.id)}>
                  <t.icon size={14} />
                  <span className="lc-ptab-n">{t.label}</span>
                  {n ? <span className="lc-ptab-ct l-num">{n}</span> : null}
                </button>
                {!t.fixed && (
                  <button type="button" className="lc-ptab-x l-focus" aria-label={`Close ${t.label}`} title={`Close ${t.label}`} onClick={() => closePanelTab(t.id)}>
                    <I.close size={12} />
                  </button>
                )}
              </span>
            );
          })}
        </div>
        <Pop
          label="Open another tab"
          menu
          align="start"
          width={300}
          triggerClass="lc-ptab-plus ld-ptab-plus"
          triggerAttrs={{ title: checks && !checksOpen ? `Open another tab: checks found ${checks} to fix` : "Open another tab" }}
          trigger={<I.plus size={16} />}
        >
          {(close) => (
            <>
              {PANEL_TABS.filter((t) => !t.fixed).map((t) =>
                t.shown === "checks" && !checksOn ? (
                  <Row key={t.id} title={t.label} note="Off: turn them on, checked on this Mac with no agent" icon={<t.icon size={16} />} onPick={() => (close(), setChecksOn(true), showPanelTab(t.id))} />
                ) : (
                  <Row key={t.id} title={t.label} note={t.note} icon={<t.icon size={16} />} on={row.includes(t)} end={t.id === "checks" && checks ? checks : undefined} onPick={() => (close(), showPanelTab(t.id))} />
                ),
              )}
              <Sep />
              <Row title={wide ? "Narrower panel" : "Wider panel"} icon={wide ? <I.shrink size={16} /> : <I.expand size={16} />} on={wide} onPick={() => (close(), setPanelWide(!wide))} />
            </>
          )}
        </Pop>
        <span className="lc-grow" />
        {/* The face decides what hiding means (its button turned off): it hears the press as the top row's button. */}
        <PanelButton inspShown inspOff={false} onToggle={() => window.dispatchEvent(new Event("ld:panel-toggle"))} />
      </div>
      {row.map((t) => {
        if (!mounted.has(t.id)) return null;
        const shows = t === on;
        return (
          <div key={t.id} id={`ld-pn-${t.id}`} className="lc-surface ld-pn-surface" role="tabpanel" aria-labelledby={`ld-tab-${t.id}`} hidden={!shows}>
            <Shown.Provider value={shows}>
              <PaneFrame name={t.label} full={false}>
                <FaceBoundary what={t.label === "HTML" ? "HTML tab" : `${t.label.toLowerCase()} tab`}>{t.render()}</FaceBoundary>
              </PaneFrame>
            </Shown.Provider>
          </div>
        );
      })}
      {/* Each slot draws its own PaneFoot, or nothing: the tab that shows decides which one has the foot (Checks' Fix all). */}
      {FOOT.map((f) => (
        <FootSlot key={f.id} render={f.render} tab={on.id} />
      ))}
    </aside>
  );
}

const FootSlot = ({ render, tab }: { render: (tab: string) => ReactNode; tab: string }) => <>{render(tab)}</>;

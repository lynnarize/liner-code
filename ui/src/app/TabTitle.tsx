/*
  The title on top of each list beside the rail: its name on the rows' own edge, level with the rail's first icon, and at its end
  what the list has: + for the place's own new thing (Sessions has a row for that under it), View (ViewMenu.tsx) and ··· with its
  actions. While a put-away list is open the title says which, with the way back before it.
  Liner Design's and Liner Security's lists load the first time each is opened (design/Drawer.tsx, security/Side.tsx), so Sidebar.tsx
  draws their title at once (TitledList) and they put their View and ··· on it from inside (TitleEnds).
  Styles: tab-title.css (class prefix lc-lt).
*/
import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { I, N } from "./icons";
import { shortcutOf } from "./keymap";
import * as os from "./os";
import { NEW_NAME, type RailPlace } from "./rail-rules.ts";
import { Pop } from "./ui";
import "./tab-title.css";

const TITLE: Record<RailPlace, string> = { code: "Sessions", bots: "Bots", design: "Design", security: "Security" };

/** A list open in this one's place: its name and how many it holds, what its way back says, and the way back. */
export type Away = { name: string; count?: number; back: string; onBack: () => void };
/** The place's own new thing. `on`: its page is the one on screen. */
export type Make = { on: boolean; onClick: () => void };
type TitleProps = { place: RailPlace; away?: Away | null; make?: Make; /** Where a list that loads by itself puts its View and ···. */ endsRef?: (el: HTMLElement | null) => void; children?: ReactNode };

/** What New does and its keys, for its tip: the row's in Sessions and the +'s in the others. */
export const newTip = (place: RailPlace) => `${NEW_NAME[place]} (${os.keys(shortcutOf("new") ?? "mod+n")})`;

export function TabTitle({ place, away, make, endsRef, children }: TitleProps) {
  return (
    <header className="lc-lt">
      {away && (
        <button type="button" className="lc-ib lc-lt-b lc-lt-back l-focus" aria-label={away.back} title={away.back} onClick={away.onBack}>
          <I.chevL size={18} />
        </button>
      )}
      <h2 className="lc-lt-n">
        {away ? away.name : TITLE[place]}
        {away?.count !== undefined && <em>{away.count}</em>}
      </h2>
      {make && (
        <button type="button" className="lc-ib lc-lt-b lc-lt-new l-focus" data-hint="new" aria-label={NEW_NAME[place]} aria-current={make.on ? "page" : undefined} title={newTip(place)} onClick={make.onClick}>
          <N.plus size={18} />
        </button>
      )}
      {endsRef ? <span ref={endsRef} className="lc-lt-ends" /> : children}
    </header>
  );
}

/** The ··· at a title's end: what can be done with the list, never how it is shown. */
export function TitleMenu({ label, tip, children }: { label: string; tip: string; children: (close: () => void) => ReactNode }) {
  return (
    <Pop label={label} menu align="end" triggerClass="lc-ib lc-lt-b lc-lt-more" triggerAttrs={{ title: tip }} trigger={<N.more size={18} />}>
      {(close) => <div className="lc-sb-menu lc-sl-menu">{children(close)}</div>}
    </Pop>
  );
}

const Host = createContext<{ ends: HTMLElement | null; say: (away: Away | null) => void } | null>(null);

/** A title over a list that loads by itself: its name and + are there at once, and the list adds the rest (TitleEnds). */
export function TitledList({ place, make, children }: { place: RailPlace; make: Make; children: ReactNode }) {
  const [ends, setEnds] = useState<HTMLElement | null>(null);
  const [away, say] = useState<Away | null>(null);
  const host = useMemo(() => ({ ends, say }), [ends]);
  return (
    <Host.Provider value={host}>
      <TabTitle place={place} away={away} make={make} endsRef={setEnds} />
      {children}
    </Host.Provider>
  );
}

/** Rendered by such a list: its View and ··· on the title, and the put-away list that is open, if one is. */
export function TitleEnds({ away, children }: { away?: Away | null; children: ReactNode }) {
  const host = useContext(Host);
  // The way back is reached through a ref, so a list drawn again tells the title nothing new.
  const back = useRef(away?.onBack);
  back.current = away?.onBack;
  useLayoutEffect(() => {
    host?.say(away ? { ...away, onBack: () => back.current?.() } : null);
    return () => host?.say(null);
  }, [host, away?.name, away?.count, away?.back]);
  return host?.ends ? createPortal(children, host.ends) : null;
}

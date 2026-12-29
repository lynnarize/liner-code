/*
  View, the one menu of how a list is shown, at the end of each list's title (TabTitle.tsx): what its order is, which of its rows
  are listed, how they are grouped, what stands on a row, and the switches under them. Each choice opens beside its row and says the
  one in use at the row's end; the menu stands beside the list, a pick applies at once and leaves the menu open, so several can be set in one visit. Each list gives the
  rows that mean something there (Sidebar.tsx, bots, design/Drawer.tsx, security/Side.tsx); what stands on a row, Compact and Same in
  every tab are here, as every list has them (view-settings.ts keeps them).
*/
import { useSyncExternalStore, type ReactNode } from "react";
import { I } from "./icons";
import type { RailPlace } from "./rail-rules.ts";
import { PanelHead, Pop, Row, Sep, SubMenu } from "./ui";
import { partsOf, rowLooks, shows, type Part, type RowLook } from "./view-settings.ts";

export const looks = rowLooks(() => localStorage);
/** How this list's rows are drawn now. */
export const useRowLook = (place: RailPlace): RowLook => useSyncExternalStore(looks.on, () => looks.get(place));

/** What each part of a row is called in each list: a design changes, a bot writes. Written as titles, which the words of the app are found by (ui/lang). */
const MOVED = { id: "when", title: "When it last moved" }, DOES = { id: "doing", title: "What it is doing" }, WHOSE = { id: "maker", title: "Whose model" };
const PART_WORDS: Record<RailPlace, readonly { id: string; title: string }[]> = {
  code: [MOVED, DOES, WHOSE],
  bots: [{ id: "when", title: "When it last wrote" }, DOES],
  design: [{ id: "when", title: "When it last changed" }, DOES, WHOSE],
  security: [MOVED, { id: "doing", title: "How it stands" }, WHOSE],
};
const partWord = (place: RailPlace, part: Part) => PART_WORDS[place].find((p) => p.id === part)?.title;

/** A choice of one among a few, its list beside its row. */
export function PickRow<T extends string>({ title, icon, on, options, onPick }: { title: string; icon: ReactNode; on: T; options: readonly { id: T; title: string; count?: number }[]; onPick: (id: T) => void }) {
  return (
    <SubMenu title={title} icon={icon} value={options.find((o) => o.id === on)?.title} label={title}>
      {() => (
        <div className="lc-sb-menu lc-sl-menu">
          {options.map((o) => (
            <Row key={o.id} title={o.title} end={o.count || undefined} on={o.id === on} onPick={() => onPick(o.id)} />
          ))}
        </div>
      )}
    </SubMenu>
  );
}

/** The one list that is mounted, beside the rail or as a pop-up over the page (Sidebar.tsx). */
const listOnScreen = () => document.querySelector<HTMLElement>(".lc-list");

/** The keyboard on to View, for a filter it opened that goes with the keyboard in it. */
export const toView = () => document.querySelector<HTMLElement>(".lc-lt-view")?.focus({ preventScroll: true });

/** `rows`: the list's own choices. `onRow`: more of what stands on a row, under its parts. `switches`: its own, after Compact. `last`: what stands alone at the end. */
export function ViewMenu({ place, label, rows, onRow, switches, last }: { place: RailPlace; /** Its spoken name, which starts with the word. */ label: string; rows: (close: () => void) => ReactNode; onRow?: ReactNode; switches?: ReactNode; last?: (close: () => void) => ReactNode }) {
  const look = useRowLook(place);
  const same = useSyncExternalStore(looks.on, looks.same);
  const parts = partsOf(place, look);
  return (
    // Beside the list and not over it, so a pick is seen in the rows as it is made.
    <Pop label={label} menu side="right" within={listOnScreen} triggerClass="lc-ib lc-lt-b lc-lt-view" triggerAttrs={{ title: "View" }} trigger={<I.sliders size={18} />}>
      {(close) => (
        <div className="lc-sb-menu lc-sl-menu">
          <PanelHead>View</PanelHead>
          {rows(close)}
          <SubMenu title="Shown on a row" icon={<I.eye size={16} />} value={String(parts.filter((p) => shows(look, p)).length)} label="Shown on a row">
            {() => (
              <div className="lc-sb-menu lc-sl-menu">
                {parts.map((p) => (
                  <Row key={p} title={partWord(place, p)} on={shows(look, p)} onPick={() => looks.set(place, { hid: shows(look, p) ? [...look.hid, p] : look.hid.filter((x) => x !== p) })} />
                ))}
                {onRow}
              </div>
            )}
          </SubMenu>
          <Sep />
          <Row title="Compact" icon={<I.shrink size={16} />} sw={look.compact} onPick={() => looks.set(place, { compact: !look.compact })} />
          {switches}
          <Sep />
          <Row title="Same in every tab" note="Compact and what is shown on a row" icon={<I.tab size={16} />} sw={same} onPick={() => looks.setSame(place, !same)} />
          {last && (
            <>
              <Sep />
              {last(close)}
            </>
          )}
        </div>
      )}
    </Pop>
  );
}

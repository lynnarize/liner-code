/*
  Bringing in the sessions of your other agent tools: the offer at the foot of New session, and the card it opens, which the Imported
  row's menu (Imported.tsx), the menu over the sessions and ⌘K open too, so closing the offer is no last word. What it brings waits in Imported, adds no folder and moves nothing in
  the list. Which tools have any is asked of the engine; what is offered and when is import-words.ts. Styles: folders.css.
*/
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { IMPORT_NAMES, type ImportSource } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { BendMark } from "./Bend";
import { useEngine } from "./engine";
import { I, ModelMark } from "./icons";
import { cardRows, IMPORT_MARK, offerOf, pressOf, standAfter, type Offer } from "./import-words.ts";
import { askImport, bring, lookSources, offered, useImports } from "./imported-store";
import { andList } from "./list-words";
import { plural } from "./model";
import { MOTION } from "./motion";
import { closeSheet, openSheet, useSheetParting } from "./sheet";
import { usePresence } from "./ui";
import "./folders.css";

/** The tools' marks on their way to this app's: tiles that overlap a little, a plain line, the app's own mark. One tool alone in the card has the room for a large one. */
function Tiles({ from, size }: { from: ImportSource[]; size: "offer" | "card" | "one" }) {
  const mark = { offer: 17, card: 19, one: 28 }[size];
  return (
    <span className="lc-im-tiles" data-size={size} aria-hidden>
      {from.map((s) => (
        <span key={s} className="lc-im-tile">
          <ModelMark kind={IMPORT_MARK[s]} size={mark} />
        </span>
      ))}
      {/* With no tool ticked nothing is on its way, so there is no line. */}
      {from.length > 0 && <i className="lc-im-line" />}
      <span className="lc-im-tile">
        <BendMark size={mark + 3} />
      </span>
    </span>
  );
}

/** Where the keyboard goes as the offer goes: from it, or from nowhere, to the message box; it stays where it is otherwise. */
const toBox = () =>
  requestAnimationFrame(() => {
    const at = document.activeElement;
    if (!at || at === document.body || at.closest(".lc-im-offer")) document.querySelector<HTMLElement>(".lc-home-compose textarea.lc-field")?.focus({ preventScroll: true });
  });

/** The offer: which tools have sessions here, one press to see them, and a way to say not now. Asked for once the app has been still a moment after it comes up. */
export function HomeImport() {
  const { found, sources, read, seen, coming } = useImports();
  const connected = useEngine((s) => s.connected);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!connected || found) return;
    let idle = 0;
    const go = () => void lookSources().catch(() => {});
    const t = window.setTimeout(() => (typeof requestIdleCallback === "function" ? (idle = requestIdleCallback(go, { timeout: 3000 })) : go()), 1200);
    return () => {
      window.clearTimeout(t);
      if (idle) cancelIdleCallback(idle);
    };
  }, [connected, Boolean(found)]);
  const offer = useMemo(() => (read && found && coming === undefined ? offerOf(found, sources, seen) : []), [read, found, sources, seen, coming]);
  // While a press on the card is being answered it is away, and back if that failed. Gone, it fades from its place as it was.
  const life = usePresence(offer.length > 0, MOTION.menuOut);
  const last = useRef(offer);
  if (offer.length) last.current = offer;
  const shown = last.current;
  const named = shown.map((o) => IMPORT_NAMES[o.source]);
  const notNow = () => {
    offered(shown.map((o) => o.source));
    toBox();
  };
  if (!life.mounted && !open) return null;
  return (
    <>
      {life.mounted && (
        <section className="lc-im-offer" aria-label="Import your sessions" data-closing={life.closing || undefined} inert={life.closing || undefined} onTransitionEnd={life.onEnd}>
          <button type="button" className="lc-im-go l-focus" onClick={() => setOpen(true)}>
            <Tiles from={shown.map((o) => o.source)} size="offer" />
            <span className="lc-im-words">
              <b>{named.length === 1 ? `Import your ${named[0]} sessions` : "Import your sessions"}</b>
              <span>{named.length === 1 ? "Carry on where you left off" : `From ${andList(named)}`}</span>
            </span>
          </button>
          <button type="button" className="lc-im-x l-focus" aria-label="Not now" title="Not now" onClick={notNow}>
            <I.close size={14} />
          </button>
        </section>
      )}
      {open && <ImportCard rows={shown} ticked={shown.map((o) => o.source)} onClose={() => (setOpen(false), toBox())} />}
    </>
  );
}

/**
  The card as it is asked for by name: from the Imported row's menu, the ··· over the sessions and ⌘K. With nothing brought in it is the
  offer's card, everything ticked; else every tool with sessions, those that stand ticked. It is there at once, and fills as the engine
  has looked. Drawn once for the window (App.tsx).
*/
export function ImportAsk() {
  const { asking } = useImports();
  return asking ? <ChooseTools /> : null;
}
function ChooseTools() {
  const { sources, sessions } = useImports();
  const [found, setFound] = useState<Offer[] | null>(null);
  // What stood as it opened: the ticks are yours from there.
  const [stood] = useState(sources);
  const close = () => {
    askImport(false);
    // The keyboard goes back where it was by itself; from a menu that has gone, to the row this is about, else (or with the lists hidden, the row out of reach) to the message box.
    requestAnimationFrame(() => {
      if (!document.activeElement || document.activeElement === document.body) document.querySelector<HTMLElement>(".lc-sb-im .lc-sb-fd-b:not([inert] *), .lc-composer textarea.lc-field")?.focus({ preventScroll: true });
    });
  };
  useEffect(() => {
    let live = true;
    lookSources(true).then(
      (f) => live && setFound(f),
      (e: Error) => live && (toast.error(e.message), close()),
    );
    return () => void (live = false);
  }, []);
  const rows = useMemo(() => found && cardRows(found, stood, sessions), [found]);
  return <ImportCard rows={rows} ticked={stood.length ? stood : (rows ?? []).map((r) => r.source)} choosing={stood.length > 0} onClose={close} />;
}

/**
  The card: the marks of what is ticked, one line on what an import does, a tick for each tool with how many sessions it has (one tool has
  nothing to tick, so its name is in the title instead), and one button. The press closes it at once, and the Imported row is there; what
  goes wrong after is said in a notice, and the offer it came from is back. `rows` null: the engine still looks. `choosing`: some are in
  already, and unticking one of those takes its sessions off again.
*/
export function ImportCard({ rows: known, ticked, choosing, onClose }: { rows: Offer[] | null; ticked: ImportSource[]; choosing?: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);
  const id = useId();
  const rows = known ?? [];
  // Yours once you flip one; until then what the card came with, also where that comes a moment after it.
  const [own, setOn] = useState<ReadonlySet<ImportSource> | null>(null);
  const on = own ?? new Set(ticked);
  const { sources, sessions } = useImports();
  useSheetParting(ref);
  useEffect(() => openSheet(ref.current), []);
  // On the button where it can be pressed, else on the first tool, once there are any.
  useEffect(() => {
    if (known) (ref.current?.querySelector<HTMLElement>("[data-autofocus]:not(:disabled)") ?? ref.current?.querySelector<HTMLElement>("[role='checkbox']"))?.focus();
  }, [known === null]);
  const leave = () => closeSheet(ref.current, onClose);
  const alone = rows.length === 1 && !choosing ? rows[0] : undefined;
  const picked = rows.filter((r) => on.has(r.source));
  const { brings, idle } = pressOf(rows, sources, on);
  const flip = (s: ImportSource) => {
    const next = new Set(on);
    if (!next.delete(s)) next.add(s);
    setOn(next);
  };
  const go = () => {
    // What was brought in before and isn't in this card stays, with what waits from it.
    const all = picked.reduce((n, r) => n + r.count, 0) + sessions.filter((x) => !rows.some((r) => r.source === x.source)).length;
    // Only what came in was offered for good: after a failure the offer is there to press again.
    void bring(standAfter(sources, rows, on), all).then((came) => came && offered(rows.map((r) => r.source)));
    closeSheet(ref.current, onClose);
  };
  return (
    <dialog
      ref={ref}
      className="lc-sheet lc-im"
      aria-labelledby={`${id}t`}
      aria-describedby={`${id}d`}
      // Closed by the browser itself (a second Escape during the fade), it is told so.
      onClose={onClose}
      onCancel={(e) => (e.preventDefault(), leave())}
      onPointerDown={(e) => (pressedOutside.current = e.target === ref.current)}
      onClick={(e) => e.target === ref.current && pressedOutside.current && leave()}
    >
      <div className="lc-sheet-frame">
        <button type="button" className="lc-im-x l-focus" aria-label="Close" onClick={leave}>
          <I.close size={14} />
        </button>
        <Tiles from={picked.map((r) => r.source)} size={alone ? "one" : "card"} />
        <h2 id={`${id}t`} className="lc-im-t">
          {alone ? `Import from ${IMPORT_NAMES[alone.source]}` : "Import sessions"}
        </h2>
        <p id={`${id}d`} className="lc-im-say">
          They wait under Imported and add no folders. Send one a follow-up to carry it on.
        </p>
        {known === null && <p className="lc-im-look l-shimmer">Looking for sessions</p>}
        {known?.length === 0 && <p className="lc-im-look">None of your other tools has sessions to bring in.</p>}
        {!alone && rows.length > 0 && (
          <div className="lc-im-box" role="group" aria-label="Import from">
            {rows.map((r) => (
              <button key={r.source} type="button" className="lc-im-row l-focus" role="checkbox" aria-checked={on.has(r.source)} onClick={() => flip(r.source)}>
                <ModelMark kind={IMPORT_MARK[r.source]} size={16} />
                <span className="lc-im-n">
                  {IMPORT_NAMES[r.source]} <span>({r.count})</span>
                </span>
                <span className="lc-im-ck">
                  <I.check size={12} />
                </span>
              </button>
            ))}
          </div>
        )}
        <button type="button" className="lc-btn lc-im-btn l-focus" data-kind="accent" data-autofocus disabled={idle} onClick={go}>
          {brings !== null ? `Import ${plural(brings, "session")}` : choosing ? "Update" : "Import"}
        </button>
      </div>
    </dialog>
  );
}

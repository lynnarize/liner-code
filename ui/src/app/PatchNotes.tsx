/*
  The patch notes, in the middle of the window: what one release brings, its picture over four points at most, one button that does what is
  next for that version, and the releases before and after it. Opened by the card over the list's foot (NotesCard.tsx) and by What's new
  wherever it is said (openNotes); opening them is reading them, so the card goes. What is shown was read and checked by the engine
  (engine/src/release-notes.ts), its picture too: nothing here comes from the web, and an earlier release is asked for on the press.
  What the button does is patch-notes.ts. Styles: patch-notes.css.
*/
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { NoteIcon, NotesView, ReleaseNotes } from "@contracts";
import { bridge, isNative } from "./bridge";
import { rpc, useEngine } from "./engine";
import { I } from "./icons";
import { locale } from "./lang.ts";
import { toCircle, usePicture } from "./NotesCard";
import { allReleases, missingWords, nextStep, notesOn, releasePage } from "./patch-notes.ts";
import { closeSheet, openSheet, useSheetParting } from "./sheet";
import { atWork, footLine, updateRows } from "./update-notices";
import { updates } from "./Updates";
import { whenText } from "./when.ts";
import "./patch-notes.css";

/** The icons a release may name (contracts NOTE_ICONS), each by its name in the app's set. */
export const NOTE_GLYPHS: Record<NoteIcon, (p: { size?: number }) => ReactNode> = {
  "add-on": I.puzzle, agents: I.agents, "app-window": I.app, archive: I.box, bell: I.bell, book: I.book, bot: I.robot, branch: I.branch, browser: I.globe,
  build: I.hammer, calendar: I.calendar, camera: I.camera, changes: I.changes, chat: I.comment, clock: I.clock, cloud: I.cloud, code: I.code, compass: I.compass,
  design: I.design, download: I.download, edit: I.edit, effort: I.effort, "fast-forward": I.fast, files: I.files, folder: I.folder, idea: I.bulb, inbox: I.inbox,
  key: I.key, keyboard: I.keyboard, laptop: I.laptop, layers: I.layers, library: I.library, lightning: I.bolt, link: I.link, list: I.list, lock: I.lock,
  memory: I.brain, notes: I.notes, "open-link": I.external, package: I.cube, phone: I.device, play: I.play, plug: I.plug, processor: I.chip, "pull-request": I.pr,
  question: I.ask, refresh: I.refresh, reviewer: I.reviewer, search: I.search, server: I.server, settings: I.settings, shapes: I.blocks, share: I.share,
  "shield-check": I.shield, sidebar: I.sidebar, sliders: I.sliders, sparkle: I.sparkle, "split-view": I.split, star: I.star, team: I.group, terminal: I.terminal,
  timeline: I.timeline, undo: I.undo, upload: I.push, usage: I.usage, vault: I.vault, verified: I.verified, wand: I.wand, windows: I.windows, workflow: I.flow,
  wrench: I.tool,
};

/** Drawn once for the window (App.tsx): it waits to be asked for by openNotes. */
export function PatchNotes() {
  const [asked, setAsked] = useState<{ version?: string } | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const v = (e as CustomEvent).detail;
      setAsked({ version: typeof v === "string" ? v : undefined });
    };
    window.addEventListener("lc:open-notes", on);
    return () => window.removeEventListener("lc:open-notes", on);
  }, []);
  const close = () => {
    setAsked(null);
    // The card it was opened from has gone by then, and the keyboard with it: on to the circle beside where it stood.
    requestAnimationFrame(toCircle);
  };
  return asked ? <Notes key={asked.version ?? ""} asked={asked.version} onClose={close} /> : null;
}

export function Notes({ asked, onClose }: { asked?: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);
  const id = useId();
  const app = useEngine((s) => s.updates.app);
  const [view, setView] = useState<NotesView | null>(null);
  // The version on its way: as the dialog opens, and from a press on one of the two beside it.
  const [going, setGoing] = useState<"open" | "older" | "newer" | null>("open");
  const [first] = useState(() => notesOn(app, asked));
  // Going from one release to the next, its foot stays where it was while its top moves, so the button just pressed is still under the pointer.
  const foot = useRef<number>(undefined);
  const live = useRef(true);
  useEffect(() => ((live.current = true), () => void (live.current = false)), []);

  const notes = view?.notes;
  const version = notes?.version ?? first;
  const get = (how: "open" | "older" | "newer", q: { version?: string; step?: "older" }) => {
    setGoing(how);
    void rpc("updates.notes", q)
      .catch((): NotesView => ({ missing: "offline" }))
      .then((v) => {
        if (!live.current) return;
        foot.current = how === "open" ? undefined : ref.current?.getBoundingClientRect().bottom;
        // One that can't be had leaves what is shown, and says why.
        setView((was) => (v.notes || !was?.notes ? v : { ...was, missing: v.missing }));
        setGoing(null);
        const read = v.notes?.version;
        if (read && !v.missing) void rpc("updates.notesSeen", { version: read }).catch(() => {});
      });
  };
  useLayoutEffect(() => {
    const d = ref.current;
    if (!d || foot.current === undefined) return;
    // Never over the window's top: there it grows down again.
    d.style.margin = `${Math.max(24, foot.current - d.offsetHeight)}px auto auto`;
    foot.current = undefined;
  }, [view]);
  useEffect(() => {
    // Another window size puts it back in the middle.
    const middle = () => ref.current?.style.removeProperty("margin");
    window.addEventListener("resize", middle);
    return () => window.removeEventListener("resize", middle);
  }, []);
  useSheetParting(ref);
  useEffect(() => {
    openSheet(ref.current);
    get("open", { version: asked });
  }, []);
  const leave = () => closeSheet(ref.current, onClose);

  const step = nextStep(app, version, isNative());
  // Before a restart, what becomes of the sessions at work, counted and said as the Update button's pop-up does (Updates.tsx).
  const working = useEngine((s) => atWork(s.threads) + atWork(s.sides) + atWork(s.chats));
  const carryOn = useEngine((s) => s.settings.continueAfterRestart !== false);
  const why = step.act === "restart" ? footLine(updateRows({ app, tools: [], dismissed: {} }, { app: "auto", tools: "off" }, { native: true }), { working, carryOn }) : step.why;
  const page = notes?.url ?? (version === app.latest ? app.url : undefined) ?? releasePage(app.repo, version);
  const all = allReleases(app.repo);
  const act = () => {
    if (step.act === "wait") return;
    if (step.act === "download") return updates.download();
    if (step.act === "restart") return void updates.restart();
    if (step.act === "page" && page) return void bridge.openExternal(page);
    leave();
  };
  // Shown while it is asked for, and kept on screen where there is nothing: a button that goes takes the keyboard with it.
  const older = view?.older;
  const newer = view?.newer;
  return (
    <dialog
      ref={ref}
      className="lc-sheet lc-pn"
      aria-labelledby={`${id}t`}
      aria-describedby={notes?.line ? `${id}d` : undefined}
      aria-busy={going !== null || undefined}
      onClose={onClose}
      onCancel={(e) => (e.preventDefault(), leave())}
      onPointerDown={(e) => (pressedOutside.current = e.target === ref.current)}
      onClick={(e) => e.target === ref.current && pressedOutside.current && leave()}
    >
      <div className="lc-sheet-frame">
        <header className="lc-pn-h">
          <div>
            <h2 id={`${id}t`}>Liner Code {version}</h2>
            {notes?.at !== undefined && <time dateTime={new Date(notes.at).toISOString()}>{whenText(notes.at, locale("en-GB"), { day: "numeric", month: "long", year: "numeric" })}</time>}
          </div>
          <button type="button" className="lc-ib l-focus" aria-label="Close" onClick={leave}>
            <I.close size={16} />
          </button>
        </header>
        {notes ? <Body key={notes.version} notes={notes} id={`${id}d`} /> : going ? <p className="lc-pn-none l-shimmer">Getting what's new</p> : null}
        <p className="lc-pn-why" role="status">
          {view?.missing && !going && missingWords(view.missing, Boolean(notes))}
        </p>
        <div className="lc-pn-act">
          {/* Not `disabled` while it downloads: it is the same button a moment later, and the keyboard stays on it. */}
          <button type="button" className="lc-btn l-focus" data-kind="accent" aria-disabled={step.act === "wait" || undefined} onClick={act}>
            {step.say}
          </button>
          {why && <p>{why}</p>}
        </div>
        <footer className="lc-pn-foot">
          <button type="button" className="l-focus" aria-disabled={!older || going !== null || undefined} onClick={() => older && !going && get("older", { version, step: "older" })}>
            <I.chevL size={14} />
            <span className={going === "older" ? "l-shimmer" : undefined}>{typeof older === "string" ? older : "Earlier"}</span>
          </button>
          {all ? (
            <button type="button" className="l-focus" onClick={() => void bridge.openExternal(all)}>
              All releases
              <I.external size={14} />
            </button>
          ) : (
            <span />
          )}
          <button type="button" className="l-focus" aria-disabled={!newer || going !== null || undefined} onClick={() => newer && !going && get("newer", { version: newer })}>
            <span className={going === "newer" ? "l-shimmer" : undefined}>{newer ?? "Next"}</span>
            <I.chevR size={14} />
          </button>
        </footer>
      </div>
    </dialog>
  );
}

/** One release: its picture, or without one its line, and the points. */
export function Body({ notes, id }: { notes: ReleaseNotes; id: string }) {
  const picture = usePicture(notes.version, notes.picture);
  return (
    <>
      {picture !== null && <span className="lc-pn-p">{picture && <img src={picture} alt="" draggable={false} />}</span>}
      <div className="lc-pn-b">
        {/* Under a picture the line is for a screen reader alone: the points say the same in more words. */}
        {notes.line ? <p id={id} className={picture === null ? "lc-pn-l" : "l-sr-only"}>{notes.line}</p> : !notes.points.length && <p className="lc-pn-l">Its release page says what changed.</p>}
        {notes.points.length > 0 && (
          <ul className="lc-pn-ul">
            {notes.points.map((p, i) => {
              const Glyph = p.icon && NOTE_GLYPHS[p.icon];
              return (
                <li key={i}>
                  {Glyph && <Glyph size={18} />}
                  <div>
                    <b>{p.title}</b>
                    {p.words && <p>{p.words}</p>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}

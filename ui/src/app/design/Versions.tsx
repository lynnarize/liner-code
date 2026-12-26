/*
  Scrub the turns: the panel's Versions tab steps back through the copies the engine keeps of the
  design file (canvas.versions, by key): one at the end of each turn that changed it, and one
  "before" copy each time something is brought back. While a kept copy is shown the canvas only
  looks: every change refuses (store.scrub), and a bar over the canvas says which copy it is,
  with Bring it back (canvas.restore, which first keeps what's there now, so
  that can come back too: the toast's Undo brings that copy back) and Back to now.

  A kept turn's frames come from the engine's copy (canvas.version.read: its index and its drawn
  frames' HTML), shown in the file's place without writing anything. A copy that can't be read is
  still named and can be brought back; the canvas then keeps showing the file as it is now.
*/
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { CanvasVersion } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { onStream, rpc, useEngine } from "../engine";
import { I } from "../icons";
import { Over, PaneButton, PaneNote, PaneRowIn, PaneSection } from "../Pane";
import * as os from "../os";
import { design, getDesign, onCanvasEvent, useDesign } from "./store";
import { LOCALE } from "../lang.ts";
import "./build.css";

const when = (at: number) => new Date(at).toLocaleTimeString(LOCALE, { hour: "numeric", minute: "2-digit" });


/**
  A turn's copy by its number, as people count turns: from 1. The copy kept before any turn ran (turn 0, the frames New
  design made) is "Before the first turn", never "Turn 0".
*/
export const turnName = (turn: number) => (turn > 0 ? `Turn ${turn}` : "Before the first turn");

/** What a kept copy is, in words: a turn, your own edits between turns, or what was there before a turn was brought back. */
export function nameOf(v: CanvasVersion) {
  // backKind: what was being brought back when the copy was taken; "before" means it was the undo of a bring-back, and "yours"
  // is your edits between turns, kept as the next turn began.
  return v.kind === "before" ? (v.backKind === "yours" ? (v.back ? `Your changes before turn ${v.back}` : "Your changes before the first turn") : v.backKind === "before" ? "Before an undo" : v.back ? `Before bringing back turn ${v.back}` : v.back === 0 ? "Before bringing back the first copy" : "Before a bring-back") : turnName(v.turn);
}

// The list is read again after a bring-back or its undo, without waiting for the event.
let relist = () => {};

/**
  Puts a kept copy back by its key and draws the file again from disk (the store's own reload, as
  canvas.changed does it, so the undo stack stays). Answers with the "before" copy the engine took
  of what was there.
*/
async function restoreKey(threadId: string, file: string, key: string) {
  const t0 = Date.now();
  await rpc("canvas.restore", { threadId, file, key });
  design.scrub(undefined);
  const cwd = getDesign().cwd;
  if (cwd) onCanvasEvent({ type: "canvas.changed", cwd, file, by: "you", at: Date.now() });
  const list = await rpc("canvas.versions", { threadId, file }).catch((): CanvasVersion[] => []);
  relist();
  return list.filter((x) => x.kind === "before" && x.at >= t0 - 1000).sort((a, b) => b.at - a.at)[0];
}

/**
  Bring this back, as one step on the canvas's undo stack: ⌘Z (or the toast's Undo, the same
  handle) brings back the "before" copy the engine just took, ⇧⌘Z brings the chosen copy back again.
*/
async function bringBack(threadId: string, file: string, v: CanvasVersion) {
  let before = await restoreKey(threadId, file, v.key);
  const step = design.record({
    label: `Bring back ${nameOf(v).toLowerCase()}`,
    undo: async () => {
      if (!before) return void toast.error("What was here before wasn't kept, so it can't come back.");
      await restoreKey(threadId, file, before.key);
      toast("Put back as it was", { duration: 2500 });
    },
    redo: async () => {
      before = await restoreKey(threadId, file, v.key);
    },
  });
  toast(v.kind === "before" ? "What was there is back" : `${turnName(v.turn)} is back`, {
    description: `What was here before is kept too. ${os.mod}Z takes it back.`,
    duration: 8000,
    ...(before ? { action: { label: "Undo", onClick: () => step.undo() } } : {}),
  });
}

/*
  The kept copies and which of them shows, held here for the face: the keeper (always there while a design shows) reads
  them and draws the bar over the canvas, and the panel's Versions tab lists them. Closing the tab or the panel leaves a
  copy shown as it is, with its bar and Back to now.
*/
type Kept = { list: CanvasVersion[]; key?: string; shown: boolean };
let kept: Kept = { list: [], shown: false };
const keptFns = new Set<() => void>();
const putKept = (p: Partial<Kept>) => ((kept = { ...kept, ...p }), keptFns.forEach((f) => f()));
const useKeptCopies = () => useSyncExternalStore((f) => (keptFns.add(f), () => void keptFns.delete(f)), () => kept);

/** Shows the kept copy at `i` of the list (past its end: the design now), reading its frames from the engine's copy. */
async function look(threadId: string, file: string, i: number) {
  const list = kept.list;
  if (i >= list.length) return design.scrub(undefined);
  const v = list[Math.max(0, i)];
  putKept({ key: v.key });
  try {
    const got = await rpc("canvas.version.read", { threadId, file, key: v.key });
    putKept({ shown: true });
    return design.scrub(v.turn, got);
  } catch {
    // shown by name only
  }
  putKept({ shown: false });
  design.scrub(v.turn);
}

/**
  Always there while a design shows (DesignFace.tsx): reads the kept copies of the open file, keeps what could change the
  file out of reach while one is shown, and draws the bar over the canvas that says which copy it is.
*/
export function VersionsKeeper() {
  const threadId = useDesign((s) => s.threadId);
  const file = useDesign((s) => s.file?.id);
  const mock = useDesign((s) => s.mock);
  const scrub = useDesign((s) => s.scrub);
  const status = useEngine((s) => s.threads.find((t) => t.id === threadId)?.status);
  const { list, key, shown } = useKeptCopies();
  const [n, setN] = useState(0);
  // Only a change to this design file asks for its copies again (any folder's change used to).
  useEffect(() => onStream((e) => void (e.type === "canvas.changed" && e.cwd === getDesign().cwd && e.file === getDesign().file?.id && setN((x) => x + 1))), []);
  useEffect(() => {
    relist = () => setN((x) => x + 1);
    return () => void (relist = () => {});
  }, []);
  useEffect(() => {
    if (!threadId || !file || mock) return putKept({ list: [] });
    let live = true;
    const t = window.setTimeout(() => void rpc("canvas.versions", { threadId, file }).then((v) => live && putKept({ list: [...v].sort((a, b) => a.at - b.at) }), () => live && putKept({ list: [] })), 400);
    return () => void ((live = false), clearTimeout(t));
  }, [threadId, file, mock, n, status]);
  // Another file, or another session: the canvas shows what's there now again.
  useEffect(() => () => design.scrub(undefined), [threadId, file]);
  useEffect(() => {
    if (scrub === undefined) putKept({ key: undefined });
  }, [scrub]);
  // While a kept copy is shown, what could change the file can't be reached: the panel's Design tab (it says so itself), the dock (its send too), the tools.
  useEffect(() => {
    const face = document.querySelector(".ld-face");
    const parts = [...document.querySelectorAll<HTMLElement>(".ld-dock, .ld-rail")];
    const on = scrub !== undefined;
    face?.toggleAttribute("data-ld-scrub", on);
    for (const el of parts) el.inert = on;
    return () => {
      face?.removeAttribute("data-ld-scrub");
      for (const el of parts) el.inert = false;
    };
  }, [scrub]);
  const now = scrub === undefined ? undefined : list.find((v) => v.key === key);
  // As it goes the bar says what it last said.
  const last = useRef<{ v: CanvasVersion; shown: boolean; threadId: string; file: string } | null>(null);
  if (now && threadId && file) last.current = { v: now, shown, threadId, file };
  return last.current && <ScrubBar open={Boolean(now && threadId && file)} {...last.current} />;
}

/** The panel's Versions tab: the older and the newer copy, Now, and every kept copy by its turn, the one shown ticked. */
export function VersionsTab() {
  const threadId = useDesign((s) => s.threadId);
  const file = useDesign((s) => s.file?.id);
  const scrub = useDesign((s) => s.scrub);
  const status = useEngine((s) => s.threads.find((t) => t.id === threadId)?.status);
  const { list, key } = useKeptCopies();
  if (!list.length || !threadId || !file) return <PaneNote icon={<I.clock size={20} />} title="No kept copies yet">A copy is kept at the end of each turn that changes the design.</PaneNote>;
  const now = scrub === undefined ? undefined : list.find((v) => v.key === key);
  const at = now ? list.indexOf(now) : list.length;
  const busy = status === "running";
  return (
    <div className="ld-body ld-pn-ver">
      <PaneSection label={now ? nameOf(now) : "Now"} note={`${list.length} kept`}>
        <button type="button" className="lc-pane-row l-focus ld-pn-vrow" disabled={at <= 0 || busy} onClick={() => void look(threadId, file, at - 1)}>
          <PaneRowIn icon={<I.chevL size={14} />}>Older copy</PaneRowIn>
        </button>
        <button type="button" className="lc-pane-row l-focus ld-pn-vrow" disabled={!now} onClick={() => void look(threadId, file, at + 1)}>
          <PaneRowIn icon={<I.chevR size={14} />}>Newer copy</PaneRowIn>
        </button>
      </PaneSection>
      <PaneSection label="Copies">
        <button type="button" className="lc-pane-row l-focus ld-pn-vrow" aria-pressed={!now} onClick={() => design.scrub(undefined)}>
          <PaneRowIn icon={now ? <I.clock size={14} /> : <I.check size={14} />} value="As it is" quiet>
            Now
          </PaneRowIn>
        </button>
        {[...list].reverse().map((v) => (
          <button key={v.key} type="button" className="lc-pane-row l-focus ld-pn-vrow" aria-pressed={now?.key === v.key} disabled={busy} onClick={() => void look(threadId, file, list.indexOf(v))}>
            <PaneRowIn icon={now?.key === v.key ? <I.check size={14} /> : <I.clock size={14} />} value={`${v.frames} ${v.frames === 1 ? "frame" : "frames"} · ${when(v.at)}`} quiet>
              {nameOf(v)}
            </PaneRowIn>
          </button>
        ))}
      </PaneSection>
      {busy && <p className="ld-note ld-pn-ver-note">A turn is running: the copies wait until it ends.</p>}
    </div>
  );
}

/** Over the canvas while a kept copy is shown: which one, and the two ways out. */
function ScrubBar({ open, v, shown, threadId, file }: { open: boolean; v: CanvasVersion; shown: boolean; threadId: string; file: string }) {
  const [host, setHost] = useState<Element | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setHost(document.querySelector(".ld-cv")), []);
  if (!host) return null;
  const back = async () => {
    setBusy(true);
    try {
      await bringBack(threadId, file, v);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return createPortal(
    <Over plain open={open} className="ld-scrub" role="status" data-ld-ui onPointerDown={(e) => e.stopPropagation()}>
      <I.clock size={14} />
      <span className="ld-ell">
        <b>{nameOf(v)}</b>
        {shown ? `, as it was at ${when(v.at)}. Looking only.` : `, kept at ${when(v.at)}, ${v.frames} ${v.frames === 1 ? "frame" : "frames"}. Bring it back to see it here.`}
      </span>
      {/* The frame's buttons, as Code's Design surface's foot has Bring it back: the one ink action, last. */}
      <PaneButton onClick={() => design.scrub(undefined)}>Back to now</PaneButton>
      <PaneButton ink disabled={busy} onClick={() => void back()}>
        Bring it back
      </PaneButton>
    </Over>,
    host,
  );
}

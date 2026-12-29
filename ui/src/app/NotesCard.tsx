/*
  What a release brings, over the foot of the list: its picture where it has one, its name and one line that fades at its end. All of it is
  one button that opens the patch notes in the middle (PatchNotes.tsx); its × puts it away, and either keeps it away until a newer version.
  Which release there is something to tell of is the engine's word (Updates.unread), so every window agrees. It draws itself or nothing, at
  the width it is given. Styles: patch-notes.css.
*/
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { rpc, useEngine } from "./engine";
import { I } from "./icons";
import { MOTION } from "./motion";
import { usePresence } from "./ui";
import "./patch-notes.css";

/** Opens the patch notes in the middle: of the version named, else of the one there is something to say about. */
export const openNotes = (version?: string) => void window.dispatchEvent(new CustomEvent("lc:open-notes", { detail: version }));

/**
  On to your circle, for the keyboard that was on what goes: the card, or the dialog it opened. Anywhere else it stays. A dialog just shut
  still has it on one of its buttons until the page is drawn again, so that counts as gone too.
*/
export const toCircle = () => {
  const at = document.activeElement;
  if (!at || at === document.body || at.closest(".lc-nc, dialog:not([open])")) document.querySelector<HTMLElement>(".lc-rail-me")?.focus({ preventScroll: true });
};

/** The version whose notes were neither read nor put away, while there is one. */
export function useNotesFor(): { version: string } | null {
  return useEngine((s) => s.updates.unread) ?? null;
}

/** Each release's picture, asked for once and kept while the window is open. One that didn't come is asked for again the next time. */
const pictures = new Map<string, Promise<string | null>>();
const drawn = new Map<string, string | null>();
function pictureOf(version: string) {
  let p = pictures.get(version);
  if (!p) {
    p = rpc("updates.picture", { version }).then(
      (r) => {
        const url = r && `data:${r.mime};base64,${r.data}`;
        drawn.set(version, url);
        return url;
      },
      () => (pictures.delete(version), null),
    );
    pictures.set(version, p);
  }
  return p;
}
/** The picture as something an <img> takes; undefined while it is on its way, null where there is none after all. */
export function usePicture(version: string, has: boolean | undefined): string | null | undefined {
  // The one that has come, or that didn't, as this was drawn.
  const [came, setCame] = useState<string>();
  useEffect(() => {
    if (!has || drawn.has(version)) return;
    let live = true;
    void pictureOf(version).then(() => live && setCame(version));
    return () => void (live = false);
  }, [version, has]);
  if (!has) return null;
  return drawn.has(version) ? drawn.get(version) : came === version ? null : undefined;
}

export function NotesCard() {
  const unread = useEngine((s) => s.updates.unread);
  const life = usePresence(Boolean(unread), MOTION.menuOut);
  // Going, it fades as it was.
  const last = useRef(unread);
  if (unread) last.current = unread;
  const n = last.current;
  const picture = usePicture(n?.version ?? "", n?.picture);
  const card = useRef<HTMLElement>(null);
  // Put away here or in another window, it takes no press from the moment it fades, so the keyboard goes on before that.
  useLayoutEffect(() => {
    if (life.closing && card.current?.contains(document.activeElement)) toCircle();
  }, [life.closing]);
  if (!life.mounted || !n) return null;
  return (
    <section ref={card} className="lc-nc" aria-label="What's new" data-closing={life.closing || undefined} inert={life.closing || undefined} onTransitionEnd={life.onEnd}>
      <button type="button" className="lc-nc-b l-focus" data-plain={picture === null || undefined} onClick={() => openNotes(n.version)}>
        {picture !== null && <span className="lc-nc-p">{picture && <img src={picture} alt="" draggable={false} />}</span>}
        <b>Liner Code {n.version}</b>
        {n.line && <span className="lc-nc-l">{n.line}</span>}
      </button>
      <button type="button" className="lc-nc-x l-focus" aria-label="Put it away" title="Put it away" onClick={() => void rpc("updates.notesSeen", { version: n.version }).catch(() => {})}>
        <I.close size={13} />
      </button>
    </section>
  );
}

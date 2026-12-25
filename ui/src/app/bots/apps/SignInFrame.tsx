/*
  The place in the pop-up where a sign-in page of the web stands (Connect.tsx): its address over it, always, and under it the box the
  shell puts the page in (desktop signin-page.ts). The page is the shell's and not a part of this one, so nothing here can read it, and
  what comes from it is only the host it is at, whether it loads, and how it ended. The box follows the pop-up as it comes in and grows,
  and is let go in the moment the pop-up starts to close: what the shell draws stands over everything the app draws.
*/
import { useEffect, useRef, useState } from "react";
import { bridge, onCommand, type SignInState } from "../../bridge";
import { I } from "../../icons";

let last = 0;

export function SignInFrame({ name, page, onHost, onBrowser, onLeft }: { /** Whose page it is, for a screen reader and while it is waited for. */ name: string; /** Its address, once the engine gave it: asked for as it opens, and never drawn or kept here. */ page: (() => string) | undefined; /** Whose page is on screen now: "" while there is none yet, and where nobody can be named for it (`nameless`). */ onHost: (host: string, nameless: boolean) => void; onBrowser: () => void; onLeft: (why: "google" | "failed") => void }) {
  const box = useRef<HTMLDivElement>(null);
  const out = useRef<HTMLButtonElement>(null);
  const [s, setS] = useState<SignInState | null>(null);
  const left = useRef(onLeft);
  left.current = onLeft;
  const ready = Boolean(page);
  const url = useRef(page);
  url.current = page;
  useEffect(() => {
    const el = box.current;
    if (!ready || !el) return;
    const id = ++last;
    const dialog = el.closest("dialog");
    let over = false;
    let was = "";
    let frame = 0;
    const at = () => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, width: r.width, height: r.height };
    };
    const off = bridge.signIn.on((x) => {
      if (x.id !== id || over) return;
      // Escape in the page was the page's. The keyboard comes back to the pop-up, on its ×, with the ring a key's focus has (bridge.ts ringsForKeys): the next Escape is the pop-up's own.
      if (x.escape) {
        document.documentElement.removeAttribute("data-pointer");
        dialog?.querySelector<HTMLElement>(".lc-dlg-x")?.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
        return bridge.signIn.focus(true);
      }
      setS(x);
      if (x.left === "google" || x.left === "failed") left.current(x.left);
    });
    void bridge.signIn.open(id, url.current!(), at()).catch(() => !over && left.current("failed"));
    const follow = () => {
      const r = dialog?.hasAttribute("data-closing") ? null : at();
      const now = JSON.stringify(r);
      if (now !== was) (bridge.signIn.place(r), (was = now));
      frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);
    // F6 goes between the page and the pop-up round it, as it does between the app's own parts: no key pressed in the page is seen here, and of Escape only that it was (above).
    const commands = onCommand((c) => {
      if (c !== "focus.next" && c !== "focus.prev") return;
      out.current?.focus({ preventScroll: true });
      bridge.signIn.focus();
    });
    return () => {
      over = true;
      cancelAnimationFrame(frame);
      commands();
      off();
      bridge.signIn.close();
    };
  }, [ready]);
  const host = s?.left ? "" : (s?.host ?? "");
  const nameless = Boolean(s?.nameless) && !s?.left;
  useEffect(() => onHost(host, nameless), [host, nameless]);
  // Its sign-in came back, or it closed itself: the engine has the rest.
  const ends = s?.left === "back" || s?.left === "closed";
  return (
    <>
      <div className="lc-apps-addr" role="group" aria-label="Address of the page">
        {s?.over && (
          <button type="button" className="l-focus" data-back aria-label="Back to the page before" onClick={() => bridge.signIn.back()}>
            <I.chevL size={16} />
          </button>
        )}
        {nameless ? (
          <I.alert size={14} />
        ) : !host || /^127\./.test(host) ? (
          // No lock before it is anywhere, nor for a stand-in on this computer (a copy run from source), of which nothing is sealed.
          <I.globe size={14} />
        ) : (
          <I.lock size={14} />
        )}
        <span className="lc-apps-host" role="status">
          {host || (nameless ? "No address" : ends ? "Finishing…" : "Opening…")}
        </span>
        <button ref={out} type="button" className="l-focus" onClick={onBrowser}>
          Open in your browser
          <I.external size={13} />
        </button>
      </div>
      <div ref={box} className="lc-apps-site" tabIndex={0} role="group" aria-label={`${name}’s sign-in page`} onFocus={() => (host || nameless) && bridge.signIn.focus()}>
        <span className="lc-tg-spin lc-apps-spin" aria-hidden />
      </div>
    </>
  );
}

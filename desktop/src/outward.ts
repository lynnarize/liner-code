/*
  When a page shown inside the window may send an address out to the person's own browser: only on the person's own press inside that
  very page. A page can call window.open, or send itself to an outside address, by itself or because an agent pressed something in it
  (engine/src/proxy.ts), and what is in the address would leave this computer with it. An agent's press is made inside the page and never
  comes by here; the person's does, through the window (Electron's before-mouse-event and before-input-event), and the shell looks up
  which of the pages it shows was under it (main.ts pressedIn). A press in the app, or in another page, lets nothing out.
  No Electron here, so node can test it (desktop/test/outward.test.ts).
*/

/** How long after a press what it set off may still open: a page that asks its server first, not one that opens things on a timer. */
export const PRESS_MS = 1500;

/** What was pressed: a page the window shows, or the app's own page (`app`), by its frame and its address's origin. */
export type Pressed = { frame: number; origin: string; app?: true };
/**
  Who asks: the frame, where Electron says which (a page sending itself out); else only the referrer's origin (window.open), which a page
  can leave out. `shown`: the pages the window shows now, to know whether an origin, or no word at all, can only mean the one pressed.
*/
export type Asks = { frame?: number; origin?: string; shown: { frame: number; origin: string }[] };

/** Whether what asks is the page that was pressed. */
export function samePage(p: Pressed, a: Asks): boolean {
  if (a.frame !== undefined) return a.frame === p.frame;
  // The app's own links and a page on its origin (a server's) look the same from here: with such a page shown, the app's press lets nothing out.
  if (p.app) return a.origin === p.origin && !a.shown.some((f) => f.origin === p.origin);
  if (a.origin !== undefined) return a.origin === p.origin && a.shown.filter((f) => f.origin === a.origin).length <= 1;
  return a.shown.length === 1 && a.shown[0].frame === p.frame;
}

export class Presses {
  private last: { at: number; in: Promise<Pressed | null> } | undefined;
  /** The person's press, and where it was, which takes the shell a moment to look up. */
  note(where: Promise<Pressed | null>, now: number) {
    this.last = { at: now, in: where.catch(() => null) };
  }
  /** Whether this may open now. One press opens one thing. */
  async mayOpen(a: Asks, now: number): Promise<boolean> {
    const last = this.last;
    if (!last || now - last.at > PRESS_MS) return false;
    const p = await last.in;
    if (!p || this.last !== last || !samePage(p, a)) return false;
    this.last = undefined;
    return true;
  }
}

/** The keys that press what has the keyboard, once, not held. */
export const presses = (k: { type: string; key: string; isAutoRepeat?: boolean }) => k.type === "keyDown" && !k.isAutoRepeat && (k.key === "Enter" || k.key === " ");

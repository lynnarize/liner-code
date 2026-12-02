/*
  Small decisions main.ts makes about its windows, kept apart from Electron so a test can make them too: what a window
  whose page went does next, which window a bridge call came from, and putting them all out of sight.
*/

/**
  A window's page went (render-process-gone): loaded again three times a minute at most, then the person is asked, once.
  `gone` is when it went before; `asking` is whether that question is up already, so a page that keeps going while it's
  up doesn't stack another dialog on it.
*/
export function afterCrash(gone: readonly number[], now: number, asking: boolean): { gone: number[]; then: "reload" | "ask" | "nothing" } {
  const recent = gone.filter((t) => now - t < 60_000);
  if (recent.length < 3) return { gone: [...recent, now], then: "reload" };
  return { gone: recent, then: asking ? "nothing" : "ask" };
}

/**
  What closing a window does. The last one open keeps the app as a single window did: on a Mac it's hidden (the app and its
  sessions go on, and the Dock shows it again), elsewhere closing it quits, so the person is asked first while sessions work.
  Decided by how many are open, not by which was made first: with that, the first closed beside a New Window went for good,
  and the New Window, closed last, went too, leaving a Mac app no window to show and quitting elsewhere unasked.
*/
export const closeOf = (o: { open: number; quitting: boolean; mac: boolean }): "close" | "hide" | "ask" => (o.quitting || o.open > 1 ? "close" : o.mac ? "hide" : "ask");

/**
  Which of the app's windows a bridge call came from: the top frame of one of their pages, whichever is focused. A window
  behind another still sends its status, its badge and its notices, and a click lands before its focus does, so the
  focused window alone turned those away. Anything else is no window's: a frame inside a page (the Browser surface's, a
  panel's), a page drawn for a snapshot, a frame that has gone (Electron gives null for it).
*/
export function senderOf<W extends { isDestroyed(): boolean; webContents: { mainFrame: unknown } }>(windows: Iterable<W>, sender: unknown, frame: unknown): W | undefined {
  for (const w of windows) if (!w.isDestroyed() && w.webContents === sender) return frame != null && frame === w.webContents.mainFrame ? w : undefined;
  return undefined;
}

/** What hideEvery needs of a window. */
export type Hideable = { isDestroyed(): boolean; isFullScreen(): boolean; setFullScreen(on: boolean): void; once(event: "leave-full-screen", f: () => void): unknown; hide(): void };

/**
  Every window out of sight, for a quit that waits: a New Window left on screen said the app was still there after you
  quit it. A full-screen window leaves full screen first, as one closed does, and is hidden once out of it if the quit
  still waits by then (`still`). The windows it hid come back, to be shown again if the quit is
  called off.
*/
export function hideEvery<W extends Hideable>(windows: Iterable<W>, still: () => boolean): W[] {
  const hid: W[] = [];
  for (const w of windows) {
    if (w.isDestroyed()) continue;
    hid.push(w);
    if (w.isFullScreen()) {
      w.once("leave-full-screen", () => still() && !w.isDestroyed() && w.hide());
      w.setFullScreen(false);
    } else w.hide();
  }
  return hid;
}

/** What the File menu follows of a window: the face it shows, and whether a design shows there (⌘W is Close Design then). */
export type MenuFace = { face: "code" | "design" | "security"; design: boolean };

/**
  The File menu is the app's, one for every window, so it follows the window in front: each window says what it shows and is
  remembered, and the menu takes a window's own when it comes to the front. With one face kept for the whole app, a New Window
  in Code turned ⌘W back into Close Window while the window behind it still showed a design, and ⌘W there closed that window
  instead of its design. Each call says whether the menu must be built again.
*/
export class MenuFaces {
  private of = new Map<number, MenuFace>();
  private front: number | undefined;
  shown: MenuFace = { face: "code", design: false };

  /** A window says what it shows (`front`: it is the window in front): the menu changes only for the window in front. */
  set(id: number, m: MenuFace, front: boolean): boolean {
    this.of.set(id, m);
    if (front) this.front = id;
    return id === this.front ? this.show(m) : false;
  }

  /** A window came to the front: the menu takes what it shows, Code for one that hasn't said yet. */
  focus(id: number): boolean {
    this.front = id;
    return this.show(this.of.get(id) ?? { face: "code", design: false });
  }

  /** A window closed. */
  forget(id: number) {
    this.of.delete(id);
  }

  private show(m: MenuFace): boolean {
    if (m.face === this.shown.face && m.design === this.shown.design) return false;
    this.shown = { face: m.face, design: m.design };
    return true;
  }
}

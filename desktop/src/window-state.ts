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
  A bot's own window (BotWindows) is never counted: it shows one chat, so the app would be left with no window of its own.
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

/** The server a frame's address says it is for (ui/src/app/place.ts placeUrl), or "". */
const placeIn = (url: string): string => {
  try {
    return /^\?at=([A-Za-z0-9_-]{1,80})$/.exec(new URL(url).search)?.[1] ?? "";
  } catch {
    return "";
  }
};
/**
  Whether a frame that is a server's page goes on as that server's page: it never becomes another server's, a page on this Mac or any
  other, whatever a link in what the server wrote says. Its frame would go on under that server's name. Any other frame isn't asked.
*/
export const leavesItsPlace = (from: string, to: string, ours: (url: string) => boolean): boolean => ours(from) && placeIn(from) !== "" && !(ours(to) && placeIn(to) === placeIn(from));

/**
  All a server's page may ask of the shell (ui/src/app/place.ts): it has a door of its own (preload.ts `page`, main.ts "liner:page"),
  and anything that isn't here is refused, so a call added for the app is closed to it until it is written down. What such a page draws
  is the server's word, and that server may not be what it was: no picture of a page or of the window, no address, file, folder,
  Terminal line, key, notice or window. Those the window does for it, on the few messages it hears (ui server-page.ts).
*/
export const PAGE_CALLS: ReadonlySet<string> = new Set(["haptic"]);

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

/** What a window of one bot's chat needs of a window. */
type Shown = { isDestroyed(): boolean };
export type BotWindow<W> = { bot: string; thread: string; w: W };
/**
  The windows that show one bot's chat each, one a bot: opened again, the one that is there comes forward. They are the app's
  windows like any other (the same page, the same guards), but never the one its menu, its Dock icon or a link speaks to.
*/
export class BotWindows<W extends Shown> {
  private of = new Map<string, BotWindow<W>>();

  add(b: BotWindow<W>) {
    this.of.set(b.bot, b);
  }
  forget(w: W) {
    for (const [id, b] of this.of) if (b.w === w) this.of.delete(id);
  }
  /** The bot's window, while it is open. */
  get(bot: string): W | undefined {
    const w = this.of.get(bot)?.w;
    return w && !w.isDestroyed() ? w : undefined;
  }
  /** What a window shows, when it is one of these. */
  shown(w: unknown): BotWindow<W> | undefined {
    return [...this.of.values()].find((b) => b.w === w);
  }
  /** The window a chat is open in, for a notice about that chat. */
  withChat(thread: string | undefined): W | undefined {
    const b = thread ? [...this.of.values()].find((x) => x.thread === thread) : undefined;
    return b && this.get(b.bot);
  }
  /** Of these windows, the app's own. */
  mains(all: Iterable<W>): W[] {
    return [...all].filter((w) => !this.shown(w));
  }
  get all(): W[] {
    return [...this.of.values()].map((b) => b.w);
  }
}

/**
  Whether the window in front says a notice's news itself, so the system isn't asked to. A window of the app does: its lists show
  what needs you. A bot's own window has no list, so it does only for its own chat. `front`: the app's window in front, none in another app.
*/
export const saysItself = (front: { bot?: { thread: string } } | undefined, thread: string | undefined) => Boolean(front) && (!front!.bot || front!.bot.thread === thread);

/** An id as the engine makes them: it goes into a window's address, so nothing else is taken. */
export const isId = (v: string) => /^[A-Za-z0-9_-]{1,80}$/.test(v);

/** What a bot's own window may ask of the app's main one, which comes forward for it: a session opened, a page of Settings, its other dialogs (its own name and face among them). */
export const forMain = (command: string) => (/^(?:open:[^\s]{1,200}|settings:[a-z-]{1,40}|usage|new-bot|edit-bot:[A-Za-z0-9_-]{1,80}|places|places-add)$/.test(command) ? command : undefined);

type Frame = { x: number; y: number; width: number; height: number };
/** A bot's window as it first opens, and the least it may be. */
export const BOT_WINDOW = { width: 480, height: 760, minWidth: 380, minHeight: 420 };
/**
  Where the next bot's window goes: where the last one was left, a step down and right of any that stands exactly there, so two
  never hide each other; undefined when none was kept, or the step would leave the screen (`area`, its work area).
*/
export function botFrame(kept: Frame | undefined, open: readonly Frame[], area: Frame): Frame | undefined {
  if (!kept) return undefined;
  const f = { ...kept };
  while (open.some((o) => Math.abs(o.x - f.x) < 8 && Math.abs(o.y - f.y) < 8)) (f.x += 26), (f.y += 26);
  return f.width >= BOT_WINDOW.minWidth && f.height >= BOT_WINDOW.minHeight && fitsIn(f, area) ? f : undefined;
}
/** All the panel under the menu bar item may ask of the shell (tray-panel.ts): its own height and leave, and what opens in the app's window. */
export const TRAY_CALLS: ReadonlySet<string> = new Set(["trayHeight", "trayHide", "trayOpen", "trayQuit", "inMain"]);
/** That panel's width, the least height it has, and the most: past that its list scrolls. */
export const TRAY_PANEL = { width: 360, min: 120, max: 720 };
/**
  Where the panel goes for an item at `item` on a screen with this work area: middled under it, or over it where the bar is at the
  bottom (Windows), a little off the bar and never past the screen's edge. As it grows it grows away from the bar.
*/
export function trayFrame(item: Frame, tall: number, area: Frame): Frame {
  const [gap, edge] = [6, 8];
  const width = TRAY_PANEL.width;
  const height = Math.round(Math.min(Math.max(tall, TRAY_PANEL.min), TRAY_PANEL.max, area.height - gap - edge));
  const below = item.y + item.height / 2 < area.y + area.height / 2;
  const within = (v: number, from: number, to: number) => Math.round(Math.max(from, Math.min(v, to)));
  const x = within(item.x + item.width / 2 - width / 2, area.x + edge, area.x + area.width - width - edge);
  const y = below ? within(item.y + item.height + gap, area.y + gap, area.y + area.height - height - edge) : within(item.y - gap - height, area.y + edge, area.y + area.height - height - gap);
  return { x, y, width, height };
}
/** Whether a frame is on a screen's work area, give or take what a window's edge may hang over. */
export const fitsIn = (b: Frame, d: Frame, slack = 40) => b.x >= d.x - slack && b.y >= d.y - slack && b.x + b.width <= d.x + d.width + slack && b.y + b.height <= d.y + d.height + slack;

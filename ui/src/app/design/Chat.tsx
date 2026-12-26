/*
  The Design face's chat: the session's real conversation (Timeline.tsx, the one Liner Code shows), as a tab of the right
  panel (board Working), and the message box's one quiet row on the canvas (boards Main and Picked). The chat is closed or
  open, nothing between: closed, the box sits at the canvas's foot with its row on top (while a turn works, the app's live
  line, Timeline.tsx LiveLine; at rest, the last turn in a few words and its time, chat-words.ts) and "Open the chat ›";
  open, the panel shows its Chat tab, the conversation fills it and the same box sits at its foot, and the canvas has none.
  The composer is always Dock.tsx's, moved between the two places (DockHosts).

  A step's words are the trail's own (trailSteps, from contracts/doing.ts), so a frame is called by its name on the live
  line, in the chat and on the sidebar's row; its canvas steps have the canvas kind's mark. The sidekick's part (which
  frame it draws) is said after the live line's clock, as the canvas's tags say it.
*/
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, type CSSProperties, type RefObject } from "react";
import { readableFrame, type DesignFile, type Item, type Thread } from "@contracts";
import { useItems, useItemsWhere } from "../engine";
import { prefersReducedMotion } from "@liner/lib/spring";
import { isDockable, isDockPlan } from "../Ask";
import { partingOf } from "../glide";
import { MOTION } from "../motion.ts";
import { I, StateMark } from "../icons";
import { duration } from "../model";
import { FrameNames, LiveLine, Timeline, type FrameNamer, type Mark } from "../Timeline";
import { design, getDesign, useDesign, type ChatSize } from "./store";
import { openPanelTab, showPanelTab, usePanelTab } from "./panel/tabs";
import { turnSaid } from "./chat-words";
import "./chat.css";

/** A frame's name from its id (or its name), as the design file has it now. */
/**
  Only the open design file's frames are named here. A call names its design by slug or by title (as the engine's
  designFor takes either); one about another design gets no name from this one. A call that names none is taken for the
  open design only while the session works on one design (`many`: it has touched more than one).
*/
const nameIn = (file: DesignFile | undefined, id: string, design?: string, many = false) => {
  if (design ? design !== file?.id && design !== file?.title : many) return undefined;
  return file?.frames.find((f) => f.id === id || f.name === id)?.name;
};
const frameName: FrameNamer = (id, design) => nameIn(getDesign().file, id, design);
/**
  The same, as a value that changes when the design file's frames do: the timeline's turns draw again only when it changes,
  so steps written before the file came in (or before a frame joined it) take their names once it does.
*/
function useFrameNamer(threadId?: string): FrameNamer {
  const file = useDesign((s) => s.file);
  const items = useItems(threadId);
  // The first whole write of each frame's file in the session drew it; writes and edits after it change it. And which
  // design files the session has touched, by its frame files and its canvas calls' `design`.
  const { drew, many } = useMemo(() => {
    const seen = new Set<string>();
    const first = new Set<string>();
    const designs = new Set<string>();
    for (const it of items) {
      if (it.kind !== "tool") continue;
      const named = /"design"\s*:\s*"([^"]+)"/.exec(it.input ?? "")?.[1];
      if (named) designs.add(named);
      const m = it.path ? /\.liner\/designs\/([^/]+)\/frames\/[^/]+\.html$/.exec(it.path.replace(/\\/g, "/")) : null;
      if (!m) continue;
      designs.add(m[1]);
      if (!seen.has(it.path!) && it.toolKind === "write") first.add(it.id);
      seen.add(it.path!);
    }
    // A design named by its title and by its slug is one design.
    const one = new Set([...designs].map((d) => (d === file?.title ? file.id : d)));
    return { drew: first, many: one.size > 1 };
  }, [items, file?.id, file?.title]);
  return useMemo(() => Object.assign((id: string, design?: string) => nameIn(file, id, design, many), { drew: (toolId: string) => drew.has(toolId), open: file?.id }), [file, drew, many]);
}

/** Its first line said plainly: no list marks, headings, code ticks or bold. */
const firstLine = (s?: string) =>
  s
    ?.split("\n")
    .map((x) => x.replace(/^[#>*\-\s]+/, "").replace(/`|\*\*|__/g, "").trim())
    .find(Boolean);

/*
  The last reply each session's chat has shown you, for the window, so the row can say a reply came while it was small.
  A session seen for the first time counts as read up to where it is.
*/
const SEEN_KEY = "liner.design-chat-seen";
const seenReplies: Record<string, string> = (() => {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY) || "{}") as unknown;
    return v && typeof v === "object" ? (v as Record<string, string>) : {};
  } catch {
    return {};
  }
})();
function markSeen(threadId: string, itemId: string) {
  if (seenReplies[threadId] === itemId) return;
  seenReplies[threadId] = itemId;
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(seenReplies));
  } catch {
    // a window without storage forgets on reload
  }
}

/** The newest turn's items and marks, and its last reply. */
function lastTurnOf(items: Item[]) {
  let n = -1;
  for (const it of items) if (it.kind === "turn" && it.turn > n) n = it.turn;
  const list = n < 0 ? [] : items.filter((x) => x.turn === n);
  const marks = list.filter((x): x is Mark => x.kind === "turn");
  const reply = items.findLast((x): x is Extract<Item, { kind: "text" }> => x.kind === "text" && Boolean(x.text.trim()));
  return { list, marks, reply };
}

/**
  What the small row needs of the session: whether its newest turn is at work (its marks, as the live line reads them), its
  last reply, and the sidekick's part from the canvas's presence ("Sidekick Haiku: drawing Phone / Week").
*/
function useNow(items: Item[]) {
  const presence = useDesign((s) => s.presence);
  const { marks, reply } = useMemo(() => lastTurnOf(items), [items]);
  const running = marks.some((m) => m.status === "running");
  const side = Object.entries(presence).find(([, p]) => !p.lead);
  const lower = (w: string) => `${w.charAt(0).toLowerCase()}${w.slice(1)}`;
  // Named as the sidekick: a pair of one model (the Demo's, Opus with Opus) has the same name twice. Its label is what it does ("Drawing").
  const sideWords = side ? `Sidekick ${side[1].name}: ${lower(side[1].label || "Drawing")} ${frameName(side[0]) ?? readableFrame(side[0])}` : undefined;
  return { running, sideWords, reply };
}

/** The sidekick's part, after the live line's clock. */
const SideWords = ({ words }: { words?: string }) => (words ? <span className="ldc-side">· {words}</span> : null);

/** The chat is a tab of the right panel: every way to open it lands there (the box's row, an ask that waits in the conversation). */
export const openChat = () => openPanelTab("chat");

/** "Open the chat ›" at the quiet row's end, on the live line and the row at rest alike. */
function OpenTheChat({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" className="ldc-go l-focus" title="Open the chat in the panel" onClick={onOpen}>
      Open the chat
      <I.chevR size={12} />
    </button>
  );
}

/**
  The box's one quiet row on the canvas (boards Main and Picked). While a turn works, the app's live line; at rest, the last
  turn in a few words and its time ("Drew ten frames · 2m 14s", chat-words.ts), its mark fresh until the chat has shown its
  reply; "Open the chat ›" at the end of both opens the panel's Chat tab. No row before the session has said anything.
*/
export function ChatMin({ thread }: { thread: Thread }) {
  const items = useItems(thread.id);
  const now = useNow(items);
  const names = useFrameNamer(thread.id);
  const reply = now.reply;
  // Met for the first time (its timeline in), a session is read up to where it is: a mark only for a reply that comes while
  // you're here. One met mid-turn has read nothing of the reply under way.
  useEffect(() => {
    if (items.length && !(thread.id in seenReplies)) markSeen(thread.id, now.running ? "" : (reply?.id ?? ""));
  }, [thread.id, items.length > 0]);
  const said = useMemo(() => turnSaid(items, (id) => names(id)), [items, names]);
  if (!items.length || said.turn < 0) return null;
  const open = () => {
    // From the keyboard on the row, the focus goes on to the message box in the panel (the row goes away with the move).
    fromRow = Boolean(document.activeElement?.closest(".ldc-min, .ldc-live"));
    openChat();
  };
  if (now.running)
    return (
      <FrameNames.Provider value={names}>
        <LiveLine threadId={thread.id} className="ldc-live" extra={<SideWords words={now.sideWords} />} end={<OpenTheChat onOpen={open} />} />
      </FrameNames.Provider>
    );
  const unread = Boolean(reply) && seenReplies[thread.id] !== reply!.id;
  const fallback = said.status === "stopped" ? "Stopped" : said.status === "error" ? "Didn't finish" : (firstLine(reply?.text) ?? "Done");
  const words = said.words ?? fallback;
  const state = unread ? "fresh" : said.status === "stopped" ? "stopped" : said.status === "error" ? "problem" : "done";
  return (
    <div className="ldc-min" data-unread={unread || undefined}>
      <StateMark state={state} label={unread ? "A reply you haven't read" : undefined} />
      <span className="ldc-min-w" title={firstLine(reply?.text)}>{words}</span>
      {said.seconds !== undefined && <span className="ldc-min-time l-num">{duration(said.seconds)}</span>}
      <OpenTheChat onOpen={open} />
    </div>
  );
}

const NONE = new Set<string>();

/**
  The conversation itself: the real timeline, scrolled to its end and kept there while you're at the end. What was in it
  when it opened draws at once; what comes after comes in as it does in Liner Code. An ask waits at the composer (docked).
*/
export function ChatBody({ thread, visible = true }: { thread: Thread; visible?: boolean }) {
  const items = useItems(thread.id);
  const names = useFrameNamer(thread.id);
  // What was there when the chat opened (or when the timeline came in, for a chat open from the start) draws at once.
  const seen = useRef<Set<string> | null>(null);
  if (!seen.current && items.length) seen.current = new Set(items.map((x) => x.id));
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const stuck = useRef(true);
  // Where you were, for when the box comes back from a move (a pin or an unpin puts its node elsewhere, which scrolls it to the top).
  const at = useRef(0);
  const toEnd = useCallback(() => {
    const el = box.current;
    if (!el || !el.clientHeight) return;
    if (stuck.current) el.scrollTop = el.scrollHeight;
    else if (Math.abs(el.scrollTop - at.current) > 1) el.scrollTop = at.current;
  }, []);
  useLayoutEffect(toEnd, [items, toEnd]);
  // A reply that streams, a trail that opens: it grows without new items. The box itself changes height with the canvas.
  useEffect(() => {
    const ro = new ResizeObserver(toEnd);
    for (const el of [inner.current, box.current]) if (el) ro.observe(el);
    return () => ro.disconnect();
  }, [toEnd]);
  // Shown here, the last reply is read.
  const reply = useMemo(() => lastTurnOf(items).reply, [items]);
  // Kept drawn while the chat is small (so a note in a plan or an open fold stays), it reads nothing for you then.
  useEffect(() => {
    if (reply && visible) markSeen(thread.id, reply.id);
  }, [reply?.id, thread.id, visible]);
  const { sideWords } = useNow(items);
  return (
    <>
    <div
      ref={box}
      className="ldc-body"
      onScroll={(e) => {
        const el = e.currentTarget;
        // A box out of the page, or just put back, says nothing about where you read.
        if (!el.isConnected || !el.clientHeight) return;
        at.current = el.scrollTop;
        stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      }}
    >
      <div ref={inner} className="ldc-in">
        {items.length ? (
          <FrameNames.Provider value={names}>
            <Timeline threadId={thread.id} items={items} docked seen={seen.current ?? NONE} onReview={() => design.setFace("code")} reviewIn="in Liner Code" onGrow={toEnd} />
          </FrameNames.Provider>
        ) : (
          <p className="ldc-empty">Nothing said yet. Say what to draw below.</p>
        )}
      </div>
    </div>
    {/* A working turn's live line, at the conversation's foot right over the composer, as in Liner Code. */}
    <FrameNames.Provider value={names}>
      <LiveLine threadId={thread.id} className="ldc-live" extra={<SideWords words={sideWords} />} />
    </FrameNames.Provider>
    </>
  );
}

/*
  One composer and one conversation per design tab: Dock.tsx renders them once, into two hosts that never move in React's
  tree, and each place they can be holds a Slot the host is put into: the composer at the canvas's foot (DockFloat) while
  the chat is closed, and both at the panel's Chat tab (ChatPanel) while it shows. The move is a move of the hosts' nodes,
  so the draft, an open fold, the scroll and an ask's own state stay as they were, and there is never a second composer.
  `size` says where they are: "min" on the canvas, "open" in the panel.
*/
export type Hosts = { composer: HTMLDivElement; body: HTMLDivElement; size: ChatSize; /** Close the chat: the panel turns back to its Design tab, and the box goes back to the canvas. */ minimise: () => void };
export const DockHosts = createContext<Hosts | null>(null);
export function useHosts(): Omit<Hosts, "size" | "minimise"> {
  const hosts = useMemo(() => {
    const composer = document.createElement("div");
    const body = document.createElement("div");
    composer.className = "ldc-host";
    body.className = "ldc-host";
    return { composer, body };
  }, []);
  return hosts;
}
/*
  A node taken out of the page loses the focus and a field's caret. What a host held is noted before it moves (by the slot
  it leaves, or by the one it goes to when that comes first) and given back after: the focus to the same element, or to the
  message field when that element went with the old place (the row's Open the chat); each field its caret, focused or not.
*/
type Held = { focus: HTMLElement | null; fields: [HTMLTextAreaElement | HTMLInputElement, number, number, string][] };
const held = new WeakMap<HTMLElement, Held>();
function note(host: HTMLElement) {
  if (!host.isConnected) return;
  const a = document.activeElement;
  const fields = [...host.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>("textarea, input:is(:not([type]), [type='text'], [type='search'])")].map((f): Held["fields"][number] => [f, f.selectionStart ?? 0, f.selectionEnd ?? 0, f.selectionDirection ?? "none"]);
  held.set(host, { focus: a instanceof HTMLElement && host.contains(a) ? a : null, fields });
}
function giveBack(host: HTMLElement) {
  const h = held.get(host);
  held.delete(host);
  if (!h) return;
  const put = ([f, start, end, dir]: Held["fields"][number]) => {
    try {
      if (f.isConnected) f.setSelectionRange(start, end, dir as "forward" | "backward" | "none");
    } catch {
      // a field that takes no caret keeps none
    }
  };
  h.fields.forEach(put);
  if (!h.focus) return;
  const to = h.focus.isConnected ? h.focus : host.querySelector<HTMLElement>("textarea[aria-label='Message']");
  to?.focus({ preventScroll: true });
  // Focusing a field can put its caret at the end: the noted one stands.
  const f = h.fields.find(([x]) => x === to);
  if (f) put(f);
}
/** A place a host goes: it holds it while it is drawn. */
function Slot({ host, className, style }: { host: HTMLElement; className?: string; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (host.parentNode !== el) note(host);
    el.appendChild(host);
    giveBack(host);
    return () => {
      if (host.parentNode !== el) return;
      note(host);
      el.removeChild(host);
    };
  }, [host]);
  return <div ref={ref} className={className} style={style} />;
}

/** Something waiting on you that the composer doesn't hold (a question, an add-on's card, the PR card's tests): it is in the conversation. A plan waiting on you docks at the composer, so it doesn't open the chat. */
export const isUndocked = (it: Item) => (it.kind === "question" && it.state === "asking") || (it.kind === "proposal" && it.state === "asking" && !isDockPlan(it)) || (it.kind === "approval" && it.state === "asking" && !isDockable(it));

/**
  Where the chat is: in the panel ("open") while the panel is on screen on its Chat tab, else closed ("min"), the box on the
  canvas. Something waiting on you that isn't docked at the box opens the Chat tab once, when it comes (each ask once, so
  closing the chat while it waits keeps it closed); answered, nothing turns back by itself. `row` is kept for the face that
  passes it; the old column's width rule went with the column.
*/
export function useShownSize(_row: RefObject<HTMLElement | null>, threadId?: string): { size: ChatSize; minimise: () => void } {
  const { tab, open } = usePanelTab();
  const waiting = useItemsWhere(threadId, isUndocked).map((x) => x.id);
  const opened = useRef(new Set<string>());
  const key = waiting.join();
  useEffect(() => {
    const fresh = waiting.filter((id) => !opened.current.has(id));
    fresh.forEach((id) => opened.current.add(id));
    if (fresh.length) openChat();
  }, [key]);
  // Closing it leaves the focus in the box, now back on the canvas (the Slot gives it back to the field).
  const minimise = useCallback(() => showPanelTab("design"), []);
  return { size: open && tab === "chat" ? "open" : "min", minimise };
}

/** Set by the quiet row as it opens the chat with the focus on it: the message box in the panel takes it. */
let fromRow = false;

/**
  The panel's Chat tab (board Working): the conversation filling it and the one message box at its foot, an agent's ask
  docked above the box as in Code (it is the composer's). Drawn into while the tab shows (the hosts' size says so); a tab
  out of sight holds nothing, so the box stays on the canvas then.
*/
export function ChatPanel() {
  const hosts = useContext(DockHosts);
  const bound = useDesign((s) => Boolean(s.threadId));
  // While a kept copy is shown nothing may change the file: this dock is drawn after the Versions keeper made the others inert.
  const old = useDesign((s) => s.scrub !== undefined);
  const here = hosts?.size === "open";
  useEffect(() => {
    if (!here || !fromRow) return;
    fromRow = false;
    requestAnimationFrame(() => hosts?.composer.querySelector<HTMLElement>("textarea[aria-label='Message']")?.focus({ preventScroll: true }));
  }, [here]);
  if (!hosts || !here) return null;
  return (
    <div className="ldc-tab" role="region" aria-label="Chat">
      {bound ? <Slot host={hosts.body} className="ldc-slot ldc-grow" /> : <p className="ldc-empty ldc-grow">Nothing said yet. Say what to draw below.</p>}
      <div className="ldc-foot">
        <div className="ld-dock" data-place="panel" inert={old || undefined}>
          <Slot host={hosts.composer} className="ldc-slot" />
        </div>
      </div>
    </div>
  );
}

/*
  The dock on the canvas: the composer's place at the foot of the canvas. It never reaches past the canvas's top: the queue
  gives way, down to a row (it scrolls); the tray's rows and the composer's box keep their height. The dock's inner box is
  measured, not the dock (which a cap would hide the overflow of), and the queue is left out of what it is sized against,
  so nothing chases itself. The size goes on the dock as --ldc-queue-max (chat.css).
*/
const QUEUE_MAX = 168;
const QUEUE_MIN = 64;
function useDockFit(dock: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const el = dock.current;
    const inner = el?.firstElementChild as HTMLElement | null;
    const cv = el?.closest(".ld-cv") as HTMLElement | null;
    if (!el || !inner || !cv) return;
    let last = "";
    const fit = () => {
      const limit = cv.clientHeight - 16;
      const queue = el.querySelector<HTMLElement>(".lc-tray > .lc-queued");
      const queueH = queue?.getBoundingClientRect().height ?? 0;
      const other = inner.getBoundingClientRect().height - queueH;
      const queueMax = Math.round(Math.max(QUEUE_MIN, Math.min(QUEUE_MAX, limit - other)));
      const next = `${queueMax}`;
      if (next === last) return;
      last = next;
      el.style.setProperty("--ldc-queue-max", `${queueMax}px`);
    };
    const ro = new ResizeObserver(fit);
    ro.observe(cv);
    ro.observe(inner);
    // A queue that grows inside its cap changes no box the observer sees: watch what is put in.
    let soon = 0;
    const mo = new MutationObserver(() => void (soon ||= requestAnimationFrame(() => ((soon = 0), fit()))));
    mo.observe(inner, { childList: true, subtree: true });
    fit();
    return () => (ro.disconnect(), mo.disconnect(), cancelAnimationFrame(soon));
  }, [dock]);
}

/** The dock on the canvas, while the chat is closed: the box at the canvas's foot. With the Chat tab open it is at the panel's foot instead. */
export function DockFloat() {
  const hosts = useContext(DockHosts);
  if (!hosts || hosts.size === "open") return null;
  return <DockOnCanvas host={hosts.composer} />;
}
function DockOnCanvas({ host }: { host: HTMLDivElement }) {
  const ref = useRef<HTMLDivElement>(null);
  // Drawn anew as the Chat tab closes, so it says itself that a kept copy shown leaves it out of reach (Versions.tsx).
  const old = useDesign((s) => s.scrub !== undefined);
  useDockFit(ref);
  // The chat opening takes the box to the panel's foot, and closing it brings it back: it fades out of the one place and into the other.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!prefersReducedMotion()) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: "ease-out" });
    return () => {
      if (el.parentElement) partingOf(el, MOTION.menuOut, { into: el.parentElement, put: (picture) => picture });
    };
  }, []);
  return (
    <div ref={ref} className="ld-dock" data-chat="min" inert={old || undefined}>
      <div className="ld-dock-in">
        <Slot host={host} className="ldc-slot" />
      </div>
    </div>
  );
}

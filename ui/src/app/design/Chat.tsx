/*
  The Design face's chat: the session's real conversation (Timeline.tsx, the one Liner Code shows), at one of three sizes
  kept for the window (store.ts useChat). Minimised it is one row at the top of the composer's own tray: while a turn
  works, the app's live line (Timeline.tsx LiveLine, the one Liner Code shows over its message box), else the first line
  of its last reply. Open, the conversation sits in the same tray above the composer box, and scrolls inside it, with the
  live line at its foot. Pinned, it is a column between the sidebar and the canvas with the composer at its foot, and the
  dock leaves the canvas. The composer is always Dock.tsx's.

  A step's words are the trail's own (trailSteps, from contracts/doing.ts), so a frame is called by its name on the live
  line, in the chat and on the sidebar's row; its canvas steps have the canvas kind's mark. The sidekick's part (which
  frame it draws) is said after the live line's clock.
*/
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
import { readableFrame, type DesignFile, type Item, type Thread } from "@contracts";
import { useItems, useItemsWhere } from "../engine";
import { isDockable, isDockPlan } from "../Ask";
import { I, StateMark } from "../icons";
import { PANE_TOOL, PaneHead } from "../Pane";
import { CardLines } from "../CardLines";
import { FrameNames, LiveLine, Timeline, type FrameNamer, type Mark } from "../Timeline";
import { design, getDesign, setChat, useChat, useDesign, type ChatSize } from "./store";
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

/**
  The buttons every size shares: pin (pressed while the chat is pinned, even when a narrow window shows it open for now) and
  the way back to Liner Code.
*/
function Pin() {
  const pinned = useChat() === "pinned";
  return (
    // A press with the pointer leaves the focus where it was (in the composer, say), so the move gives it back there.
    <button type="button" className={`${PANE_TOOL} l-focus`} onMouseDown={(e) => e.preventDefault()} aria-pressed={pinned} aria-label={pinned ? "Unpin the chat" : "Pin the chat beside the canvas"} title={pinned ? "Unpin the chat" : "Pin the chat beside the canvas"} onClick={(e) => {
        // Pressed from the keyboard, the focus goes on to the pin button in the chat's new place (the column's isn't in a host, so nothing else gives it back).
        const keys = document.activeElement === e.currentTarget;
        setChat(pinned ? "open" : "pinned");
        if (keys) requestAnimationFrame(() => document.querySelector<HTMLElement>("[aria-label='Unpin the chat'], [aria-label='Pin the chat beside the canvas']")?.focus({ preventScroll: true }));
      }}>
      <I.pin size={16} />
    </button>
  );
}
/** The way back to Liner Code: one icon button, the same in the open chat and the column. */
function OpenInCode() {
  return (
    <button type="button" className={`${PANE_TOOL} l-focus`} aria-label="Open in Liner Code" title="Open in Liner Code" onClick={() => design.setFace("code")}>
      <I.external size={16} />
    </button>
  );
}

/**
  Minimised: one row at the top of the composer's tray. Working: the app's live line, with the way to open the chat and the
  pin at its right. Done: the first line of its last reply, with the fresh mark until the chat has shown it; the row
  itself opens the chat. No row before there is any.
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
  if (!items.length) return null;
  const unread = !now.running && Boolean(reply) && seenReplies[thread.id] !== reply!.id;
  const line = firstLine(reply?.text);
  if (!now.running && !line) return null;
  const open = () => {
    // From the keyboard on the row, the focus goes on to the open chat (the row goes away): ChatOpen picks it up.
    fromRow = Boolean(document.activeElement?.closest(".ldc-min, .ldc-live, .ldc-cards"));
    setChat("open");
  };
  // The Plan and the team at work, folded to a line each over the live line (board Tray); a press opens the chat, where the cards are.
  const cards = <CardLines thread={thread} items={items} onOpen={open} className="ldc-cards" />;
  if (now.running)
    return (
      <FrameNames.Provider value={names}>
        {cards}
        <LiveLine
          threadId={thread.id}
          className="ldc-live"
          extra={<SideWords words={now.sideWords} />}
          end={
            // The live line is one line: the step, its time and a › that opens the chat. Pin is in the open chat's head.
            <button type="button" className={`${PANE_TOOL} l-focus`} aria-label="Open the chat" title="Open the chat" onClick={open}>
              <I.chevR size={16} />
            </button>
          }
        />
      </FrameNames.Provider>
    );
  return (
    <>
    {cards}
    <div className="ldc-min" data-unread={unread || undefined}>
      <button type="button" className="ldc-min-t l-focus" onClick={open} title="Open the chat">
        {unread && <StateMark state="fresh" label="A reply you haven't read" />}
        <span className="ldc-min-w">{line}</span>
        <I.chevR size={14} className="ldc-min-go" />
      </button>
    </div>
    </>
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
  One composer and one conversation per design tab, whatever the size: Dock.tsx renders them once, into two hosts that
  never move in React's tree, and each place the chat can be (the floating dock, the open chat, the column) holds a Slot the
  host is put into. Pinning or unpinning moves the hosts' nodes, so the draft, an open fold, the scroll and an ask's own
  state stay as they were, and the canvas is never drawn anew. `size` is the size shown, which a narrow window can make
  open while the size kept is pinned (useShownSize).
*/
export type Hosts = { composer: HTMLDivElement; body: HTMLDivElement; size: ChatSize; /** Make the chat small: kept as min, or, shown open for something waiting on you, only for now. */ minimise: () => void };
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
  pin button when that element went with the old place; each field its caret, focused or not.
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
  const to = h.focus.isConnected ? h.focus : document.querySelector<HTMLElement>("[aria-label='Unpin the chat'], [aria-label='Pin the chat beside the canvas']");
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

/** Something waiting on you that the composer doesn't hold (a question, an add-on's card, the PR card's tests): it is in the conversation. A plan waiting on you docks at the composer, so it doesn't open the small chat. */
const isUndocked = (it: Item) => (it.kind === "question" && it.state === "asking") || (it.kind === "proposal" && it.state === "asking" && !isDockPlan(it)) || (it.kind === "approval" && it.state === "asking" && !isDockable(it));

/*
  The size shown. Something waiting on you that isn't docked at the composer shows a small chat open, the size kept
  staying min: answered, it folds back by itself, unless you changed the size meanwhile; made small while it waits, it
  stays small for that one. Pinned, the column takes 312px of the canvas's row: when the canvas would be left narrower than about
  420px the chat shows open, floating, and the size kept stays pinned; it goes back to the column once there are 460px. The
  row's width doesn't depend on the column (it is inside it), so the two lines can't chase each other.
*/
const COLUMN = 312;
/** The small row's way to open the chat again: the done row's own button, or the open button on the live line (ChatMin). */
export const OPEN_AGAIN = ".ldc-min > .ldc-min-t, .ldc-live [aria-label='Open the chat']";
export function useShownSize(row: RefObject<HTMLElement | null>, threadId?: string): { size: ChatSize; minimise: () => void } {
  const kept = useChat();
  const [narrow, setNarrow] = useState(false);
  const waiting = useItemsWhere(threadId, isUndocked).map((x) => x.id);
  const [letGo, setLetGo] = useState<string[]>([]);
  const forced = kept === "min" && waiting.some((id) => !letGo.includes(id));
  const key = waiting.join();
  // One press always makes it small: what waits now is let go and the size kept is min. The focus goes to the row's way to open
  // it again: the row itself when the turn is done (named by its line), the live line's open button while it works.
  const minimise = useCallback(() => {
    if (key) setLetGo((l) => [...l, ...key.split(",")]);
    setChat("min");
    requestAnimationFrame(() => document.querySelector<HTMLElement>(OPEN_AGAIN)?.focus({ preventScroll: true }));
  }, [key]);
  useLayoutEffect(() => {
    const el = row.current;
    if (!el || kept !== "pinned") return void setNarrow(false);
    const look = () => {
      const left = el.clientWidth - COLUMN;
      setNarrow((was) => (was ? left < 460 : left < 420));
    };
    const ro = new ResizeObserver(look);
    ro.observe(el);
    look();
    return () => ro.disconnect();
  }, [kept, row]);
  return { size: forced || (kept === "pinned" && narrow) ? "open" : kept, minimise };
}

/** Set by the small row as it opens the chat with the focus on it. */
let fromRow = false;

/** Open: in the composer's tray above its box, as wide as it, at most about half the canvas tall (the live line at the conversation's foot says how the turn goes). */
export function ChatOpen() {
  const hosts = useContext(DockHosts);
  // Focus comes here when the chat opens from the small row by the keyboard (its button goes with the row).
  const mini = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (fromRow && (document.activeElement === document.body || !document.activeElement)) mini.current?.focus({ preventScroll: true });
    fromRow = false;
  }, []);
  return (
    <div className="ldc-open" role="region" aria-label="Chat">
      {/* The pinned column's head in small: Pin and Open in Liner Code, then Make small where a pane's Close is. */}
      <div className="ldc-h">
        <b>Chat</b>
        <span className="lc-grow" />
        <Pin />
        <OpenInCode />
        <button ref={mini} type="button" className={`${PANE_TOOL} ldc-mini l-focus`} aria-label="Make the chat small" title="Make the chat small" onClick={() => (hosts ? hosts.minimise() : setChat("min"))}>
          <I.chevD size={16} />
        </button>
      </div>
      {hosts && <Slot host={hosts.body} className="ldc-slot" />}
    </div>
  );
}

/** Pinned: a column beside the canvas, the conversation filling it and the composer at its foot. */
export function ChatColumn({ thread }: { thread?: Thread }) {
  const hosts = useContext(DockHosts);
  return (
    <aside className="ldc-col" aria-label="Chat">
      {/* The panel's own head (Pane.tsx), as Code's Side chat has: its name, then its tools. */}
      <PaneHead name="Chat" tools={<><Pin /><OpenInCode /></>} />
      {thread && hosts ? <Slot host={hosts.body} className="ldc-slot ldc-grow" /> : <p className="ldc-empty ldc-grow">Nothing said yet. Say what to draw below.</p>}
      <div className="ldc-foot">
        <div className="ld-dock" data-place="column">
          {hosts && <Slot host={hosts.composer} className="ldc-slot" />}
        </div>
      </div>
    </aside>
  );
}

/*
  The dock on the canvas, for min and open: the composer's place at the foot of the canvas. It never reaches past the
  canvas's top: what it holds gives way in order. The conversation first, down to 80px (and never over 46% of the canvas);
  then the queue, down to a row (it scrolls); the tray's rows and the composer's box keep their height. The dock's inner
  box is measured, not the dock (which a cap would hide the overflow of), and what is sized is left out of what it is
  sized against, so nothing chases itself. The sizes go on the dock as --ldc-body-max and --ldc-queue-max (chat.css).
*/
const BODY_MIN = 80;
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
      const slot = el.querySelector<HTMLElement>(".ldc-open .ldc-slot");
      const body = slot?.querySelector<HTMLElement>(".ldc-body");
      // The live line sits in the slot under the conversation, inside the slot's cap.
      const liveH = slot?.querySelector<HTMLElement>(".ldc-live")?.getBoundingClientRect().height ?? 0;
      const queue = el.querySelector<HTMLElement>(".lc-tray > .lc-queued");
      const slotH = slot?.getBoundingClientRect().height ?? 0;
      const queueH = queue?.getBoundingClientRect().height ?? 0;
      const other = inner.getBoundingClientRect().height - slotH - queueH;
      const queueWant = queue ? Math.min(queue.scrollHeight, QUEUE_MAX) : 0;
      const bodyMax = Math.round(Math.max(BODY_MIN, Math.min(cv.clientHeight * 0.46, limit - other - queueWant)));
      const bodyUsed = slot ? Math.min(body ? body.scrollHeight + liveH : slotH, bodyMax) : 0;
      const queueMax = Math.round(Math.max(QUEUE_MIN, Math.min(QUEUE_MAX, limit - other - bodyUsed)));
      const next = `${bodyMax}|${queueMax}`;
      if (next === last) return;
      last = next;
      el.style.setProperty("--ldc-body-max", `${bodyMax}px`);
      el.style.setProperty("--ldc-queue-max", `${queueMax}px`);
    };
    const ro = new ResizeObserver(fit);
    ro.observe(cv);
    ro.observe(inner);
    // A queue or a conversation that grows inside its cap changes no box the observer sees: watch what is put in.
    let soon = 0;
    const mo = new MutationObserver(() => void (soon ||= requestAnimationFrame(() => ((soon = 0), fit()))));
    mo.observe(inner, { childList: true, subtree: true });
    fit();
    return () => (ro.disconnect(), mo.disconnect(), cancelAnimationFrame(soon));
  }, [dock]);
}

/** The dock on the canvas, for min and open: the composer's place at the foot of the canvas. */
export function DockFloat() {
  const hosts = useContext(DockHosts);
  const ref = useRef<HTMLDivElement>(null);
  useDockFit(ref);
  if (!hosts) return null;
  return (
    <div ref={ref} className="ld-dock" data-chat={hosts.size}>
      <div className="ld-dock-in">
        <Slot host={hosts.composer} className="ldc-slot" />
      </div>
    </div>
  );
}

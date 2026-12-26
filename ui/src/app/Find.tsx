/*
  Find, in a thread, a diff or a terminal: ⌘F opens it, Enter and ⇧Enter step through the matches,
  Escape closes it. In a page's text the matches are painted with the CSS Custom Highlight API, so the
  page's own text is never rewritten, and the current one scrolls into view. What isn't the page's text
  (a terminal's scrollback, drawn by xterm) hands in its own `search`: it counts the matches and shows one.
*/
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { prefersReducedMotion } from "@liner/lib/spring";
import { I } from "./icons";
import "./models.css";

type Highlights = { set(name: string, h: unknown): void; delete(name: string): void };
const registry = () => (globalThis.CSS as unknown as { highlights?: Highlights } | undefined)?.highlights;
const Highlight = (globalThis as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
/** On the text being searched while its matches are painted: models.css holds the match styles under it alone. */
const MARK = "data-lc-find";

/** Lower case, each letter kept in its place: "İ" lowers to two, which moved every match after it, or past its text. */
function fold(s: string) {
  const low = s.toLowerCase();
  return low.length === s.length ? low : Array.from(s, (c) => (c.toLowerCase().length === c.length ? c.toLowerCase() : c)).join("");
}

function rangesIn(root: HTMLElement, query: string) {
  const out: Range[] = [];
  const q = fold(query);
  if (!q) return out;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    // Nor what's folded away (a trail's steps, a thought), which a match would scroll to and not show.
    acceptNode: (n) => (n.parentElement?.closest("button, .lc-find, script, style, [hidden], [inert], :not([data-open], [data-open] > .lc-fcard) > .lc-fold") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const text = fold(n.textContent ?? "");
    for (let i = text.indexOf(q); i >= 0 && out.length < 2000; i = text.indexOf(q, i + q.length)) {
      const r = document.createRange();
      r.setStart(n, i);
      r.setEnd(n, i + q.length);
      out.push(r);
    }
  }
  return out;
}

/** Matches that aren't the page's text: `count` finds them for a query, `show` brings the i-th into view. */
export type FindSearch = { count: (query: string) => number; show: (i: number) => void };

export function FindBar({ root, search, onClose, label = "Find in this session", onQuery, onMove, asked, closing }: { root?: RefObject<HTMLElement | null>; /** Instead of `root`'s text. */ search?: FindSearch; onClose: () => void; label?: string; onQuery?: (q: string) => void; /** The current match is about to be scrolled to. */ onMove?: () => void; asked?: number; /** Shut and fading out: its matches are off the page and the keyboard is back where it was already. */ closing?: boolean }) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const [count, setCount] = useState(0);
  // Each new set of matches, and each step, even onto the match you're on.
  const [pass, setPass] = useState(0);
  const ranges = useRef<Range[]>([]);
  // Whether the next match shown scrolls to it: a thread that grows mustn't move you.
  const go = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  // The page's highlights are the thread's (or a diff's) own: a terminal's Find, which paints nothing, leaves them alone,
  // or opening it would wipe the thread's matches.
  const paint = () => (search ? undefined : registry());
  // The element carrying MARK, to take it off again when Find closes.
  const marked = useRef<HTMLElement | null>(null);
  // Into the field when it opens, and again each time ⌘F asks while it's open (`asked` counts them).
  // Where the keyboard was before that, kept again when Find is opened while it still fades.
  const before = useRef(document.activeElement);
  const was = useRef(closing);
  if (was.current && !closing) before.current = document.activeElement;
  was.current = closing;
  useEffect(() => {
    if (closing) return;
    field.current?.focus({ preventScroll: true });
    field.current?.select();
  }, [asked, closing]);
  // Closed, the matches go and the keys go back where they were at once, unless you've gone somewhere else meanwhile.
  useLayoutEffect(() => {
    if (closing) return;
    // The bar's own field and buttons count as nowhere: it is on its way out.
    const bar = field.current?.parentElement;
    return () => {
      const was = before.current;
      paint()?.delete("lc-find");
      paint()?.delete("lc-find-on");
      marked.current?.removeAttribute(MARK);
      marked.current = null;
      if ((document.activeElement === document.body || bar?.contains(document.activeElement)) && was instanceof HTMLElement && was.isConnected) was.focus({ preventScroll: true });
    };
  }, [closing]);
  // Matches again as you type, and as the thread grows.
  useEffect(() => {
    if (closing) return;
    onQuery?.(query);
    const run = () => {
      const el = root?.current;
      ranges.current = el && !search ? rangesIn(el, query.trim()) : [];
      const n = search ? (query.trim() ? search.count(query.trim()) : 0) : ranges.current.length;
      setCount(n);
      setAt((a) => Math.min(a, Math.max(0, n - 1)));
      setPass((p) => p + 1);
      const reg = paint();
      if (reg && Highlight) {
        reg.set("lc-find", new Highlight(...ranges.current));
        if (el && marked.current !== el) {
          marked.current?.removeAttribute(MARK);
          el.setAttribute(MARK, "");
          marked.current = el;
        }
      }
    };
    const t = window.setTimeout(() => ((go.current = true), run()), 60);
    // At most four times a second: a streaming reply changes the page every frame.
    let later = 0;
    const grown = new MutationObserver(() => {
      if (later || !query.trim()) return;
      later = window.setTimeout(() => ((later = 0), run()), 250);
    });
    if (root?.current) grown.observe(root.current, { childList: true, characterData: true, subtree: true });
    return () => {
      window.clearTimeout(t);
      window.clearTimeout(later);
      grown.disconnect();
    };
  }, [query, closing]);
  useEffect(() => {
    if (closing) return;
    if (search) {
      const asked = go.current;
      go.current = false;
      if (asked && count) search.show(at);
      return;
    }
    const r = ranges.current[at];
    const reg = paint();
    if (reg && Highlight) {
      if (r) reg.set("lc-find-on", new Highlight(r));
      else reg.delete("lc-find-on");
    }
    const asked = go.current;
    go.current = false;
    if (!r || !asked) return;
    onMove?.();
    r.startContainer.parentElement?.scrollIntoView({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [at, pass]);
  useEffect(() => setAt(0), [query]);
  const step = (d: number) => {
    // A terminal's lines go on coming after you typed: each step counts its matches again, as its own find did.
    const n = search ? (query.trim() ? search.count(query.trim()) : 0) : count;
    if (search) setCount(n);
    if (!n) return;
    go.current = true;
    setAt((a) => (a + d + n) % n);
    setPass((p) => p + 1);
  };
  return (
    <div className="lc-find l-glass" role="search" aria-label={label} data-closing={closing || undefined} inert={closing || undefined}>
      <I.search size={14} />
      <input
        ref={field}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={label}
        aria-label={label}
        spellCheck={false}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          if (e.key === "Enter") (e.preventDefault(), step(e.shiftKey ? -1 : 1));
          if (e.key === "Escape") (e.preventDefault(), onClose());
        }}
      />
      <span className="lc-find-n lc-quiet">{query.trim() ? (count ? `${at + 1} of ${count}` : "None") : ""}</span>
      <button type="button" className="lc-ib l-focus" aria-label="Previous match" disabled={!count} onClick={() => step(-1)}>
        <I.chevU size={16} />
      </button>
      <button type="button" className="lc-ib l-focus" aria-label="Next match" disabled={!count} onClick={() => step(1)}>
        <I.chevD size={16} />
      </button>
      <button type="button" className="lc-ib l-focus" aria-label="Close find" title="Close" onClick={onClose}>
        <I.close size={16} />
      </button>
    </div>
  );
}

/* Text sent to the composer from elsewhere: a quote from an answer, a terminal excerpt. */
const inserts = new Map<string, Set<(text: string) => void>>();
export function toComposer(threadId: string, text: string) {
  for (const fn of inserts.get(threadId) ?? []) fn(text);
}
export function onComposerInsert(threadId: string, fn: (text: string) => void) {
  const set = inserts.get(threadId) ?? new Set();
  set.add(fn);
  inserts.set(threadId, set);
  return () => void set.delete(fn);
}

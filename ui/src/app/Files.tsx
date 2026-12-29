/*
  The Files surface: the session's folder as a tree, with what the turns changed marked, and
  the file you pick beside it. Lines the latest turn touched carry a mark in the gutter:
  added, or changed. Show changes opens the diff at that file. Images show as images, Markdown
  rendered (or as its source), and an HTML page as source with a way to open it in the Browser.

  A link to a file elsewhere in the app (an answer's Markdown, the Terminal) opens it here, at its
  line: dispatch `lc:open-file` with { path, line, threadId }. The session it
  names takes it (with none, the side of Open beside you're in) and brings its Files tab up; that
  session's Files takes it now if it's on screen, or as it mounts, for a few seconds (reveal.ts).
*/
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import type { FileDiff, Item, Thread, TreeEntry } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import type { Lang, Token } from "@liner/components/code-block/tokenize";
import { StreamedMarkdown } from "@liner/pro/ai-kit/streamed";
import { bridge } from "./bridge";
import { browseTo } from "./agentBrowser";
import { rpc, useEngine, useItemsWhere } from "./engine";
import { I } from "./icons";
import { Late } from "./Late";
import { agentOf, checkpointsOf } from "./model";
import { baseOf, langOf, linesOf, marksOf, Toks } from "./code";
import { matchesIn, offsetsOf, OVERSCAN, painter, ROW, rowsInView, rowsInViewOf, widthOf, wrappedRows, type Span } from "./file-lines";
import { FindBar, type FindSearch } from "./Find";
import { is } from "./keymap";
import { FileTree } from "./FileTree";
import type { TreeNode } from "./treeRows";
import { SurfaceNote, useCwd } from "./Surfaces";
import { PANE_TOOL, PaneButton, PaneField, PaneFile, PaneFoot, PaneHead, PaneTool, useWrap, WrapTool } from "./Pane";
import { Empty } from "./system";
import { copyText, Pop, Row, saidCopied, Sep } from "./ui";
import { takers, takeWaiting, type Reveal } from "./reveal";
import { point } from "./lang.ts";

const LETTER = { added: "A", modified: "M", deleted: "D", renamed: "R" } as const;

/** What a file shows as, by its name. */
const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg|ico|bmp)$/i;
const MARKDOWN = /\.(md|mdx|markdown)$/i;
const HTML = /\.html?$/i;

/** How far a wrapped line hangs: its own indent in characters (a tab to the next stop of 8), up to 32, as Changes hangs one. */
const hangOf = (line: string) => {
  let n = 0;
  for (const ch of line) {
    if (ch === " ") n++;
    else if (ch === "\t") n += 8 - (n % 8);
    else break;
  }
  return Math.min(32, n);
};

type Pos = { line: number; col: number };

/** One line of an open file, drawn again only when it, its tokens, its mark, its light or wrapping change. */
const Line = memo(function Line({ i, line, toks, mark, lit, wrap }: { i: number; line: string; toks?: Token[]; mark?: "added" | "changed"; lit: boolean; wrap: boolean }) {
  return (
    <div className="lc-cl" data-i={i} data-mark={mark} data-hl={lit || undefined}>
      <span className="lc-cl-n">{i + 1}</span>
      <span className="lc-cl-t" style={wrap ? ({ "--hang": `${hangOf(line)}ch` } as CSSProperties) : undefined}>
        {toks ? <Toks line={toks} /> : line}
        {"\n"}
      </span>
    </div>
  );
});

/**
  An open file's lines: only the rows in view and some either side are drawn (file-lines.ts), between two spacers as tall as
  the rest, so a 50,000-line log opens as fast as a short file. Unwrapped every row is 20px. Wrapped (Changes' switch,
  Pane.tsx useWrap), a long line goes on under its own indent, as it does in Changes, and takes rows of its own: a line not yet
  drawn counts as tall as its characters fill the width, and one drawn as tall as it measured. Colours come a block of lines
  at a time, from a walk over the file in idle moments. A line asked for (a link, :line, Find) is scrolled to the middle.
*/
const Code = memo(function Code({ at, scroller, lines, lang, marks, lit, go, wrap }: { at: RefObject<HTMLPreElement | null>; scroller: RefObject<HTMLDivElement | null>; lines: string[]; lang?: Lang; marks: Map<number, "added" | "changed">; lit?: number; go?: { line: number; col?: number; key: string }; wrap: boolean }) {
  const n = lines.length;
  const [span, setSpan] = useState<Span>(() => ({ first: 0, last: Math.min(n, 2 * OVERSCAN + 60) }));
  const paint = useMemo(() => {
    const p = lang && n ? painter(lines, lang) : null;
    // The first of the colours at once, for a few milliseconds: a file was drawn plain and then coloured, and one read again lost its colours and got them back.
    p?.advance(6);
    return p;
  }, [lines, lang]);
  const [, setPainted] = useState(0);
  // Characters to a wrapped row, from the panel's width.
  const [cols, setCols] = useState(0);
  // Wrapped, each line's height: guessed from its characters, then as it measured once drawn (`measured` counts the changes).
  const [measured, setMeasured] = useState(0);
  const heights = useMemo(() => {
    if (!wrap || !cols) return null;
    const h = new Float64Array(n);
    for (let i = 0; i < n; i++) h[i] = wrappedRows(widthOf(lines[i]), cols, hangOf(lines[i])) * ROW;
    return h;
  }, [lines, wrap, cols]);
  const offsets = useMemo(() => (heights ? offsetsOf(heights) : null), [heights, measured]);
  // Unwrapped, the view is as wide as the longest line, drawn or not, so the sideways scroll doesn't change as you go down.
  const widest = useMemo(() => (wrap ? 0 : lines.reduce((w, l) => (l.length * 8 <= w ? w : Math.max(w, widthOf(l))), 0)), [lines, wrap]);

  const offsetsRef = useRef(offsets);
  offsetsRef.current = offsets;
  const spanRef = useRef(span);
  spanRef.current = span;
  const measure = () => {
    const sc = scroller.current;
    if (!sc) return;
    const o = offsetsRef.current;
    const next = o ? rowsInViewOf(o, sc.scrollTop, sc.clientHeight) : rowsInView(sc.scrollTop, sc.clientHeight, n);
    setSpan((s) => (s.first === next.first && s.last === next.last ? s : next));
  };
  const measureRef = useRef(measure);
  measureRef.current = measure;
  const chRef = useRef(7.2);

  // The rows to draw as you scroll, and the characters to a row as the panel changes width.
  useLayoutEffect(() => {
    const sc = scroller.current;
    const pre = at.current;
    if (!sc || !pre) return;
    const onScroll = () => measureRef.current();
    const fit = () => {
      const font = getComputedStyle(pre).font;
      const ctx = document.createElement("canvas").getContext("2d");
      if (ctx) ctx.font = font;
      const ch = (ctx?.measureText("0".repeat(64)).width ?? 0) / 64 || 7.2;
      chRef.current = ch;
      const num = pre.querySelector<HTMLElement>(".lc-cl-n")?.offsetWidth ?? 64;
      setCols(Math.max(8, Math.floor((sc.clientWidth - num - 16) / ch)));
      measureRef.current();
    };
    fit();
    sc.addEventListener("scroll", onScroll, { passive: true });
    const ro = new ResizeObserver(fit);
    ro.observe(sc);
    return () => {
      sc.removeEventListener("scroll", onScroll);
      ro.disconnect();
    };
  }, []);
  useLayoutEffect(() => measure(), [offsets, n]);

  // A line asked for: scrolled to where it would be, and once drawn (in this commit or the next), to the middle.
  const pending = useRef<{ line: number; col?: number } | null>(null);
  // Each ask once: a find with no match falls back to the line a link asked for, which mustn't scroll you back there.
  const gone = useRef(new Set<string>());
  useLayoutEffect(() => {
    const sc = scroller.current;
    if (!go || !sc || !n || gone.current.has(go.key)) return;
    gone.current.add(go.key);
    const line = Math.min(go.line, n) - 1;
    const o = offsetsRef.current;
    sc.scrollTop = (o ? o[line] : line * ROW) - sc.clientHeight / 2 + ROW / 2;
    pending.current = { line, col: go.col };
    measure();
  }, [go?.key, n]);

  // Wrapped, the drawn rows' real heights replace the guesses.
  useLayoutEffect(() => {
    const pre = at.current;
    if (!pre) return;
    if (heights) {
      let changed = false;
      for (const row of pre.querySelectorAll<HTMLElement>(":scope > .lc-cl")) {
        const i = Number(row.dataset.i);
        const h = row.offsetHeight;
        if (h && heights[i] !== h) ((heights[i] = h), (changed = true));
      }
      if (changed) setMeasured((m) => m + 1);
    }
    const p = pending.current;
    const row = p && pre.querySelector<HTMLElement>(`:scope > .lc-cl[data-i="${p.line}"]`);
    if (p && row) {
      pending.current = null;
      row.scrollIntoView({ block: "center", inline: "nearest" });
      // A match far along a long unwrapped line: across to it as well.
      const sc = scroller.current;
      if (sc && !wrap && p.col !== undefined) {
        const x = 64 + widthOf(lines[p.line].slice(0, p.col)) * chRef.current;
        if (x < sc.scrollLeft + 64 || x > sc.scrollLeft + sc.clientWidth - 40) sc.scrollLeft = Math.max(0, x - sc.clientWidth / 2);
      }
    }
  });

  // The colours, walked on in idle moments; the rows in view are drawn again as their blocks come within reach.
  useEffect(() => {
    if (!paint) return;
    let stop = false;
    let id = 0;
    const idle = (globalThis as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const later = (f: () => void) => void (id = idle ? idle(f, { timeout: 200 }) : window.setTimeout(f, 16));
    const run = () => {
      if (stop) return;
      const before = paint.reach();
      const done = paint.advance(8);
      const s = spanRef.current;
      if (before < s.last && paint.reach() > Math.max(before, s.first)) setPainted((x) => x + 1);
      if (!done) later(run);
    };
    later(run);
    return () => {
      stop = true;
      if (idle) (globalThis as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(id);
      else window.clearTimeout(id);
    };
  }, [paint]);

  /*
    Copy takes the lines from the file, not from the page: a selection longer than the rows drawn has its ends scrolled off the
    page. Where each end lies is kept as it moves, and an end on a row no longer drawn keeps where it was. ⌘A in the file
    selects the whole file.
  */
  const picked = useRef<{ a?: Pos; f?: Pos }>({});
  const linesRef = useRef(lines);
  linesRef.current = lines;
  useEffect(() => {
    const pre = at.current;
    const sc = scroller.current;
    if (!pre || !sc) return;
    const posOf = (node: Node | null, off: number): Pos | undefined => {
      const el = node instanceof Element ? node : node?.parentElement;
      const row = el?.closest<HTMLElement>(".lc-cl[data-i]");
      if (!node || !row || !pre.contains(row)) return undefined;
      const i = Number(row.dataset.i);
      const t = row.querySelector(".lc-cl-t");
      if (!t || !t.contains(node)) return node === row && off >= row.childNodes.length ? { line: i + 1, col: 0 } : { line: i, col: 0 };
      const r = document.createRange();
      r.setStart(t, 0);
      r.setEnd(node, off);
      const c = r.toString().length;
      return c > linesRef.current[i].length ? { line: i + 1, col: 0 } : { line: i, col: c };
    };
    const onSel = () => {
      const s = document.getSelection();
      if (!s || s.isCollapsed || !s.anchorNode || !s.focusNode || !pre.contains(s.anchorNode) || !pre.contains(s.focusNode)) return void (picked.current = {});
      picked.current = { a: posOf(s.anchorNode, s.anchorOffset) ?? picked.current.a, f: posOf(s.focusNode, s.focusOffset) ?? picked.current.f };
    };
    const onDown = () => void (picked.current = {});
    const onCopy = (e: ClipboardEvent) => {
      const { a, f } = picked.current;
      const s = document.getSelection();
      if (!a || !f || !s || s.isCollapsed || !e.clipboardData) return;
      const [x, y] = a.line < f.line || (a.line === f.line && a.col <= f.col) ? [a, f] : [f, a];
      const ls = linesRef.current;
      const text = x.line === y.line ? (ls[x.line] ?? "").slice(x.col, y.col) : [(ls[x.line] ?? "").slice(x.col), ...ls.slice(x.line + 1, y.line), ...(y.line < ls.length ? [ls[y.line].slice(0, y.col)] : [""])].join("\n");
      e.clipboardData.setData("text/plain", text);
      e.preventDefault();
    };
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "a" || e.target !== sc) return;
      const ls = linesRef.current;
      if (!ls.length) return;
      e.preventDefault();
      document.getSelection()?.selectAllChildren(pre);
      picked.current = { a: { line: 0, col: 0 }, f: { line: ls.length - 1, col: ls[ls.length - 1].length } };
    };
    document.addEventListener("selectionchange", onSel);
    pre.addEventListener("mousedown", onDown);
    pre.addEventListener("copy", onCopy);
    sc.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("selectionchange", onSel);
      pre.removeEventListener("mousedown", onDown);
      pre.removeEventListener("copy", onCopy);
      sc.removeEventListener("keydown", onKey);
    };
  }, []);

  const first = Math.min(span.first, n);
  const last = Math.min(span.last, n);
  const above = offsets ? offsets[first] : first * ROW;
  const below = offsets ? offsets[n] - offsets[last] : (n - last) * ROW;
  const rows: ReactNode[] = [];
  for (let i = first; i < last; i++) rows.push(<Line key={i} i={i} line={lines[i]} toks={paint?.line(i)} mark={marks.get(i + 1)} lit={lit === i + 1} wrap={wrap} />);
  return (
    <pre ref={at} className="lc-code-view" data-wrap={wrap || undefined}>
      {/* Unwrapped, the top spacer also holds the view as wide as the longest line: the number column and the padding past it. */}
      <div aria-hidden style={{ height: above, width: wrap ? undefined : `calc(${widest}ch + 80px)` }} />
      {rows}
      <div aria-hidden style={{ height: below }} />
    </pre>
  );
});

/** A size in words: 512 B, 40 KB, 3.1 MB. */
const sizeOf = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${point((n / (1024 * 1024)).toFixed(1))} MB`);
/** Past this the engine sends no text (surfaces.ts, readFile), whatever the file holds. */
const SHOWS_UP_TO = 2_000_000;

/** The session folder's path for a link's: ./a, /Users/…/project/a and a all read as "a". */
function inFolder(path: string, cwd: string) {
  let p = path.replace(/^file:\/\//, "");
  try {
    p = decodeURI(p);
  } catch {
    // Not encoded after all.
  }
  if (cwd && (p === cwd || p.startsWith(`${cwd}/`))) p = p.slice(cwd.length + 1);
  return p.replace(/^\.\//, "");
}

/** Rendered or source, for Markdown and SVG: your last pick, remembered. */
function useRendered() {
  const [rendered, set] = useState(() => {
    try {
      return localStorage.getItem("lc:files:rendered") !== "0";
    } catch {
      return true;
    }
  });
  const setRendered = (v: boolean) => {
    set(v);
    try {
      localStorage.setItem("lc:files:rendered", v ? "1" : "0");
    } catch {
      // Shut storage: the pick lasts until the window closes.
    }
  };
  return [rendered, setRendered] as const;
}

/** The open file as it was read: its text, or why it can't be shown as text. */
type OpenFile = { path: string; text: string; binary: boolean; size: number };
const sameFile = (a: OpenFile, b: OpenFile) => a.path === b.path && a.text === b.text && a.binary === b.binary && a.size === b.size;

/** What is being read, said only once it has taken a moment (Late.tsx): a file on this Mac is here before that, and the words would only flash. */
const Wait = ({ children }: { children: ReactNode }) => (
  <Late>
    <span className="l-shimmer lc-files-wait">{children}</span>
  </Late>
);

/** What Files reads of the timeline: the checkpoints and the turns' marks, and no reply's words, so a streaming reply doesn't redraw the open file. */
const isFilesView = (it: Item) => it.kind === "checkpoint" || it.kind === "turn";

export function FilesSurface({ thread, onShowChanges, reveal }: { thread: Thread; onShowChanges: (checkpointId: string, path: string) => void; reveal?: { path: string; line?: number } }) {
  const items = useItemsWhere(thread.id, isFilesView);
  const agents = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  const cwd = useCwd(thread);
  const [tree, setTree] = useState<TreeEntry[] | null>(null);
  const [filter, setFilter] = useState<"all" | "changed">("all");
  const [query, setQuery] = useState("");
  // Long lines wrap as they do in Changes, under the one switch both share (board 4 topic 5).
  const [wrap, setWrap] = useWrap();
  const [sel, setSel] = useState<string | null>(null);
  // What was read, and of which file (`of`): the same file read again (Look again, a turn that touched it) stays as it is drawn until the answer is here.
  const [read, setRead] = useState<{ of: string; file: OpenFile; diff: FileDiff | null } | null>(null);
  const [picture, setPicture] = useState<{ of: string; src?: string; error?: string } | null>(null);
  const showing = sel ? `${thread.id}:${sel}` : "";
  const file = read?.of === showing ? read.file : null;
  const diff = read?.of === showing ? read.diff : null;
  const image = picture?.of === showing ? picture : null;
  const [err, setErr] = useState<string | null>(null);
  const [rendered, setRendered] = useRendered();
  // The line a link asked for: scrolled to and lit once the file is open.
  const [goto, setGoto] = useState<{ path: string; line: number; n: number } | null>(null);
  const code = useRef<HTMLPreElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const fsv = useRef<HTMLDivElement>(null);

  // What changed, newest turn first: the latest status of each path, and which turn it was.
  const cps = useMemo(() => checkpointsOf(items).filter((c) => !c.reverted), [items]);
  const changed = useMemo(() => {
    const m = new Map<string, { status: keyof typeof LETTER; cp: string; turn: number }>();
    for (const c of [...cps].reverse()) for (const f of c.files) if (!m.has(f.path)) m.set(f.path, { status: f.status, cp: c.id, turn: c.turn });
    return m;
  }, [cps]);

  const [treeTick, setTreeTick] = useState(0);
  useEffect(() => {
    let live = true;
    void rpc("fs.tree", { projectId: thread.projectId, threadId: thread.id })
      .then((t) => {
        if (!live) return;
        setTree(t);
        setErr(null);
      })
      .catch((e) => live && (setTree([]), setErr(e instanceof Error ? e.message : String(e))));
    return () => {
      live = false;
    };
  }, [thread.id, cps.length, treeTick]);

  // A file asked for from elsewhere: picked, with its line to go to. A line shows in the source,
  // without changing how you like Markdown shown.
  // Each file asked for opens the tree again at it, its folders unfolded (the tree reads them only as it mounts).
  const [asked, setAsked] = useState(0);
  const open = (r: { path: string; line?: number }) => {
    const p = inFolder(r.path, cwd);
    if (!p) return;
    setQuery("");
    setFilter("all");
    setSel(p);
    setAsked((n) => n + 1);
    setGoto((g) => (r.line ? { path: p, line: r.line, n: (g?.n ?? 0) + 1 } : null));
  };
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    const take = (r: Reveal) => openRef.current(r);
    takers.set(take, thread.id);
    const w = takeWaiting(thread.id);
    if (w) take(w);
    return () => void takers.delete(take);
  }, [thread.id]);
  useEffect(() => {
    if (reveal?.path) open(reveal);
  }, [reveal?.path, reveal?.line]);

  // The first file to show: the one the last turn changed.
  useEffect(() => {
    if (sel || !changed.size) return;
    const first = [...changed.entries()].find(([, v]) => v.status !== "deleted");
    if (first) setSel(first[0]);
  }, [changed]);

  const drawn = useRef("");
  drawn.current = file ? showing : "";
  useEffect(() => {
    if (!sel) return;
    let live = true;
    const again = drawn.current === showing;
    const text = rpc("fs.read", { threadId: thread.id, path: sel })
      .then((f): OpenFile => ({ path: sel, ...f }))
      .catch((e): OpenFile => ({ path: sel, text: e instanceof Error ? e.message : String(e), binary: true, size: 0 }));
    const c = changed.get(sel);
    const lines = c
      ? rpc("checkpoint.diff", { threadId: thread.id, itemId: c.cp })
          .then((d) => d.files.find((x) => x.path === sel) ?? null)
          .catch(() => null)
      : Promise.resolve(null);
    // A file just picked shows as soon as its text is here. One read again waits for its changed lines too, or their tints would
    // sit on the wrong lines for a moment.
    if (!again) void text.then((f) => live && setRead({ of: showing, file: f, diff: null }));
    void Promise.all([text, lines]).then(([f, d]) => live && setRead((was) => ({ of: showing, file: was?.of === showing && sameFile(was.file, f) ? was.file : f, diff: d })));
    // An image's bytes come apart, at most 10 MB of them.
    if (IMAGE.test(sel))
      void rpc("files.raw", { threadId: thread.id, path: sel })
        .then((r) => live && setPicture({ of: showing, src: `data:${r.mime};base64,${r.data}` }))
        .catch((e) => live && setPicture({ of: showing, error: e instanceof Error ? e.message : String(e) }));
    return () => {
      live = false;
    };
  }, [showing, changed.get(sel ?? "")?.cp, treeTick]);

  const nodes = useMemo(() => {
    const q = query.trim().toLowerCase();
    const keep = (e: TreeEntry): boolean => (e.dir ? (e.children ?? []).some(keep) : (filter === "all" || changed.has(e.path)) && (!q || e.path.toLowerCase().includes(q)));
    const toNode = (e: TreeEntry): TreeNode => {
      const c = changed.get(e.path);
      return { id: e.path, label: baseOf(e.path.replace(/\/$/, "")), meta: c ? LETTER[c.status] : undefined, children: e.dir ? (e.children ?? []).filter(keep).map(toNode) : undefined };
    };
    const list = (tree ?? []).filter(keep).map(toNode);
    // Deleted files aren't in the tree any more; they still show under Changed.
    if (filter === "changed") for (const [p, c] of changed) if (c.status === "deleted" && (!q || p.toLowerCase().includes(q))) list.push({ id: p, label: p, meta: "D" });
    return list;
  }, [tree, filter, query, changed]);

  const openDirs = useMemo(() => {
    const out = new Set<string>();
    const want = query.trim() || filter === "changed" ? null : sel;
    const walk = (list: TreeNode[]) =>
      list.forEach((n) => {
        if (!n.children) return;
        if (!want || want.startsWith(`${n.id.replace(/\/$/, "")}/`) || query.trim() || filter === "changed") out.add(n.id);
        walk(n.children);
      });
    walk(nodes);
    return [...out];
  }, [nodes, sel, query, filter]);

  const lines = useMemo(() => (file && !file.binary ? linesOf(file.text) : []), [file]);
  const marks = useMemo(() => (diff && file ? marksOf(diff.before, diff.after) : new Map<number, "added" | "changed">()), [diff, file]);
  const c = sel ? changed.get(sel) : undefined;
  const turnItem = c ? items.find((x): x is Extract<Item, { kind: "turn" }> => x.kind === "turn" && x.turn === c.turn && !x.planning) : undefined;
  const turnAgent = agentOf(turnItem?.agent ?? thread.agent, agents, providers).name;

  // How the picked file shows: an image, Markdown rendered, or its source (an HTML page's too).
  const kind = !sel ? null : IMAGE.test(sel) ? "image" : MARKDOWN.test(sel) ? "markdown" : HTML.test(sel) ? "html" : "text";
  const twoWays = (kind === "markdown" || (kind === "image" && /\.svg$/i.test(sel ?? ""))) && file && !file.binary;
  const hl = goto && goto.path === sel ? goto.line : undefined;
  const showRendered = rendered && !hl;
  const asSource = kind === "text" || kind === "html" || (twoWays && !showRendered);

  /*
    ⌘F in a file. Only the rows in view are on the page, so the source hands the find bar a search of its own, over the file's
    lines, as the terminal does over its scrollback: the match's line is lit and scrolled to the middle (Code). Rendered
    Markdown is the page's own text, and the bar paints it as it does a thread.
  */
  const [finding, setFinding] = useState(0);
  const [found, setFound] = useState<{ line: number; col: number; n: number } | null>(null);
  const linesRef = useRef(lines);
  linesRef.current = lines;
  const hits = useRef<{ line: number; col: number }[]>([]);
  const [search] = useState<FindSearch>(() => ({
    count: (query) => {
      hits.current = matchesIn(linesRef.current, query);
      if (!hits.current.length) setFound(null);
      return hits.current.length;
    },
    show: (i) => {
      const h = hits.current[i];
      if (h) setFound((f) => ({ ...h, n: (f?.n ?? 0) + 1 }));
    },
  }));
  useEffect(() => setFound(null), [sel]);
  const hasFile = Boolean(sel && file && !file.binary);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !hasFile || !(e.target instanceof Node) || !fsv.current?.contains(e.target) || !is(e, "find")) return;
      e.preventDefault();
      setFinding((n) => n + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hasFile]);
  // The line to bring into view: Find's match, or the line a link or :line asked for.
  const go = useMemo(() => (found ? { line: found.line + 1, col: found.col, key: `f${found.n}` } : hl ? { line: hl, key: `g${goto?.n}` } : undefined), [found, hl, goto?.n]);

  const openInBrowser = () => {
    if (!sel) return;
    browseTo(thread.id, sel).catch((e: unknown) => toast.error(e instanceof Error ? e.message : String(e)));
  };

  // The head (Pane.tsx): the find field, then "only changed files" as a pressed toggle and the one Look again,
  // which reads the folder and the open file afresh.
  const head = (
    <PaneHead
      shows={
        <PaneField className="lc-files-field" icon={<I.search size={14} />}>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a file or :line"
            aria-label="Find a file or :line"
            onKeyDown={(e) => {
              if (e.key === "Escape") return void setQuery("");
              if (e.key === "Enter" && /^:\d+$/.test(query.trim()) && sel) {
                const line = Number(query.trim().slice(1));
                if (line > 0) setGoto((g) => ({ path: sel, line, n: (g?.n ?? 0) + 1 }));
                setQuery("");
              }
            }}
          />
        </PaneField>
      }
      tools={
        <>
          <PaneTool label={changed.size ? `Only changed files (${changed.size})` : "Only changed files"} icon={<I.filter size={16} />} pressed={filter === "changed"} onClick={() => setFilter(filter === "changed" ? "all" : "changed")} />
          <PaneTool label="Look again" icon={<I.refresh size={16} />} onClick={() => setTreeTick((n) => n + 1)} />
        </>
      }
    />
  );

  // An empty folder has nothing to find or pick: one note fills the surface, not a tree over an empty file view, and no bar
  // (board 4 topic 4: nothing on it to use); Look again is the note's own button.
  if (tree && !tree.length && !err && !sel)
    return (
      <SurfaceNote icon={<I.folder size={20} />} title="This folder is empty" action={<PaneButton onClick={() => setTreeTick((n) => n + 1)}>Look again</PaneButton>}>
        Files the agent writes show up here.
      </SurfaceNote>
    );

  const copy = (text: string, said: string) => void copyText(text).then((ok) => ok && saidCopied(said));
  return (
    <>
      {head}
      <div ref={fsv} className="lc-fsv">
        <div className="lc-files-side">
          <div className="lc-files-tree">
            {tree === null ? (
              <Wait>Reading the folder</Wait>
            ) : nodes.length ? (
              <FileTree key={`${filter}:${query.trim().toLowerCase()}:${asked}`} nodes={nodes} label="Files" defaultExpanded={openDirs} selected={sel} onSelect={(n) => !n.children && (setSel(n.id), setGoto(null))} />
            ) : query.trim() && !err && !(filter === "changed" && !changed.size) ? (
              // A find with nothing found is the one empty state, with the way out of it and no icon: the field over it already says it is a search (the owner's choice 6).
              <Empty title="No file matches" action={{ label: "Clear the search", onClick: () => setQuery("") }} />
            ) : (
              <p className="lc-quiet lc-files-none">{err ?? (filter === "changed" ? "No turn has changed a file yet." : "This folder is empty.")}</p>
            )}
          </div>
        </div>
        <section className="lc-files-view" aria-label={sel ?? "No file"}>
          {!sel ? (
            <SurfaceNote icon={<I.file size={20} />} title="Pick a file">
              Files the turns changed are marked in the tree.
            </SurfaceNote>
          ) : (
            <>
              {/* The file's own strip, as Changes draws one: its letter, its path, Preview or Source, Changes' wrap switch, and ··· for the rest. */}
              <PaneFile path={sel} status={c ? LETTER[c.status] : undefined}>
                {twoWays && (
                  <PaneTool
                    label="Show the source"
                    icon={<I.code size={16} />}
                    pressed={!showRendered}
                    onClick={() => {
                      setRendered(!showRendered);
                      if (!showRendered) setGoto(null);
                    }}
                  />
                )}
                {/* Wrapping is for source: a picture or rendered Markdown has no long lines to wrap. */}
                {asSource && <WrapTool on={wrap} onFlip={setWrap} />}
                <Pop label="More for this file" menu align="end" triggerClass={PANE_TOOL} trigger={<I.more size={16} />}>
                  {(close) => (
                    <>
                      <Row title="Copy path" icon={<I.copy size={14} />} onPick={() => (close(), copy(sel, "Copied path"))} />
                      <Row title="Copy text" icon={<I.copy size={14} />} disabled={!file || file.binary} onPick={() => (close(), file && copy(file.text, "Copied file"))} />
                      {kind === "html" && (
                        <>
                          <Sep />
                          <Row title="Open in Browser" icon={<I.globe size={14} />} onPick={() => (close(), openInBrowser())} />
                        </>
                      )}
                    </>
                  )}
                </Pop>
              </PaneFile>
              {/* Placed, so the find bar sits at the code's own top right, over the lines and not the file's strip. */}
              <div style={{ position: "relative", display: "flex", flex: 1, flexDirection: "column", minHeight: 0 }}>
              {finding > 0 && hasFile && (kind !== "image" || asSource) && <FindBar search={asSource ? search : undefined} root={asSource ? undefined : scroller} asked={finding} label="Find in this file" onClose={() => (setFinding(0), setFound(null))} />}
              <div ref={scroller} className="lc-files-code" tabIndex={-1}>
                {kind === "image" && !asSource ? (
                  // An image, on a checkerboard so a transparent one still reads.
                  !image ? (
                    <Wait>Opening {baseOf(sel)}</Wait>
                  ) : image.error ? (
                    <p className="lc-quiet lc-files-none">{image.error}</p>
                  ) : (
                    <div className="lc-files-img">
                      <img src={image.src} alt={baseOf(sel)} draggable={false} />
                      {file && <span className="lc-quiet">{sizeOf(file.size)}</span>}
                    </div>
                  )
                ) : !file ? (
                  <Wait>Opening {baseOf(sel)}</Wait>
                ) : file.binary ? (
                  <p className="lc-quiet lc-files-none">{!file.size ? file.text : file.size > SHOWS_UP_TO ? thread.remote ? `Too large to show here, at ${sizeOf(file.size)}.` : `Too large to show here, at ${sizeOf(file.size)}. Open it in your editor.` : `A binary file, ${sizeOf(file.size)}.`}</p>
                ) : kind === "markdown" && !asSource ? (
                  // Rendered with the app's own Markdown.
                  <div className="lc-files-md">
                    <StreamedMarkdown className="lc-md" text={file.text} streaming={false} animate={false} />
                  </div>
                ) : (
                  <Code key={file.path} at={code} scroller={scroller} lines={lines} lang={langOf(file.path)} marks={marks} lit={found ? found.line + 1 : hl} go={go} wrap={wrap} />
                )}
              </div>
              </div>
              {/* Where it stands, then what to do with it: the turn that changed it (its lines are tinted as Changes tints what it added), Show changes, your editor. */}
              <PaneFoot say={c ? <span title={`${turnAgent}, turn ${c.turn}`}>Changed in turn {c.turn}</span> : undefined}>
                {c && <PaneButton onClick={() => onShowChanges(c.cp, sel)}>Show changes</PaneButton>}
                {/* One of another computer's isn't on this Mac to open. */}
                {!thread.remote && (
                  <PaneButton icon={<I.external size={14} />} disabled={!cwd} onClick={() => cwd && bridge.openIn(`${cwd}/${sel}`, "editor")}>
                    Open in editor
                  </PaneButton>
                )}
              </PaneFoot>
            </>
          )}
        </section>
      </div>
    </>
  );
}

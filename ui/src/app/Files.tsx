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
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
import type { FileDiff, Item, Thread, TreeEntry } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { StreamedMarkdown } from "@liner/pro/ai-kit/streamed";
import { bridge } from "./bridge";
import { browseTo } from "./agentBrowser";
import { rpc, useEngine, useItemsWhere } from "./engine";
import { I } from "./icons";
import { agentOf, checkpointsOf } from "./model";
import { baseOf, langOf, linesOf, marksOf, tokensOf, Toks } from "./code";
import { FileTree } from "./FileTree";
import type { TreeNode } from "./treeRows";
import { SurfaceNote, useCwd } from "./Surfaces";
import { PANE_TOOL, PaneButton, PaneField, PaneFile, PaneFoot, PaneHead, PaneTool, useWrap, WrapTool } from "./Pane";
import { Empty } from "./system";
import { Pop, Row, Sep } from "./ui";
import { takers, takeWaiting, type Reveal } from "./reveal";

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

/**
  An open file's lines, drawn again only when they, their marks, the lit line or wrapping change: a 10,000-line file is that
  many rows. Wrapped (Changes' switch, Pane.tsx useWrap), a long line goes on under its own indent, as it does in Changes.
*/
const Code = memo(function Code({ at, lines, toks, marks, hl, wrap }: { at: RefObject<HTMLPreElement | null>; lines: string[]; toks: ReturnType<typeof tokensOf>; marks: Map<number, "added" | "changed">; hl?: number; wrap: boolean }) {
  return (
    <pre ref={at} className="lc-code-view" data-wrap={wrap || undefined}>
      {lines.map((line, i) => (
        <div key={i} className="lc-cl" data-mark={marks.get(i + 1)} data-hl={hl === i + 1 || undefined}>
          <span className="lc-cl-n">{i + 1}</span>
          <span className="lc-cl-t" style={wrap ? ({ "--hang": `${hangOf(line)}ch` } as CSSProperties) : undefined}>
            <Toks line={toks[i]} />
            {"\n"}
          </span>
        </div>
      ))}
    </pre>
  );
});

/** A size in words: 512 B, 40 KB, 3.1 MB. */
const sizeOf = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / (1024 * 1024)).toFixed(1)} MB`);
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
  const [file, setFile] = useState<{ path: string; text: string; binary: boolean; size: number } | null>(null);
  const [image, setImage] = useState<{ path: string; src?: string; error?: string } | null>(null);
  const [diff, setDiff] = useState<FileDiff | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [rendered, setRendered] = useRendered();
  // The line a link asked for: scrolled to and lit once the file is open.
  const [goto, setGoto] = useState<{ path: string; line: number; n: number } | null>(null);
  const code = useRef<HTMLPreElement>(null);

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

  useEffect(() => {
    if (!sel) return setFile(null);
    let live = true;
    setFile(null);
    setDiff(null);
    setImage(null);
    void rpc("fs.read", { threadId: thread.id, path: sel })
      .then((f) => live && setFile({ path: sel, ...f }))
      .catch((e) => live && setFile({ path: sel, text: e instanceof Error ? e.message : String(e), binary: true, size: 0 }));
    // An image's bytes come apart, at most 10 MB of them.
    if (IMAGE.test(sel))
      void rpc("files.raw", { threadId: thread.id, path: sel })
        .then((r) => live && setImage({ path: sel, src: `data:${r.mime};base64,${r.data}` }))
        .catch((e) => live && setImage({ path: sel, error: e instanceof Error ? e.message : String(e) }));
    const c = changed.get(sel);
    if (c)
      void rpc("checkpoint.diff", { threadId: thread.id, itemId: c.cp })
        .then((d) => live && setDiff(d.files.find((x) => x.path === sel) ?? null))
        .catch(() => {});
    return () => {
      live = false;
    };
  }, [sel, thread.id, changed.get(sel ?? "")?.cp, treeTick]);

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
  const toks = useMemo(() => (file ? tokensOf(lines, langOf(file.path)) : []), [lines]);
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

  // The asked-for line scrolls to the middle once its file's lines are there.
  useEffect(() => {
    if (!hl || !asSource || !lines.length) return;
    const row = code.current?.children[Math.min(hl, lines.length) - 1] as HTMLElement | undefined;
    row?.scrollIntoView({ block: "center" });
  }, [hl, goto?.n, asSource, lines.length]);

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

  const copy = (text: string, said: string) => void navigator.clipboard?.writeText(text).then(() => toast(said), () => {});
  return (
    <>
      {head}
      <div className="lc-fsv">
        <div className="lc-files-side">
          <div className="lc-files-tree">
            {tree === null ? (
              <span className="l-shimmer lc-files-wait">Reading the folder</span>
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
                <Pop label="More for this file" menu align="end" width={220} triggerClass={PANE_TOOL} trigger={<I.more size={16} />}>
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
              <div className="lc-files-code">
                {kind === "image" && !asSource ? (
                  // An image, on a checkerboard so a transparent one still reads.
                  !image ? (
                    <span className="l-shimmer lc-files-wait">Opening {baseOf(sel)}</span>
                  ) : image.error ? (
                    <p className="lc-quiet lc-files-none">{image.error}</p>
                  ) : (
                    <div className="lc-files-img">
                      <img src={image.src} alt={baseOf(sel)} draggable={false} />
                      {file && <span className="lc-quiet">{sizeOf(file.size)}</span>}
                    </div>
                  )
                ) : !file ? (
                  <span className="l-shimmer lc-files-wait">Opening {baseOf(sel)}</span>
                ) : file.binary ? (
                  <p className="lc-quiet lc-files-none">{!file.size ? file.text : file.size > SHOWS_UP_TO ? `Too large to show here, at ${sizeOf(file.size)}. Open it in your editor.` : `A binary file, ${sizeOf(file.size)}.`}</p>
                ) : kind === "markdown" && !asSource ? (
                  // Rendered with the app's own Markdown.
                  <div className="lc-files-md">
                    <StreamedMarkdown className="lc-md" text={file.text} streaming={false} animate={false} />
                  </div>
                ) : (
                  <Code key={file.path} at={code} lines={lines} toks={toks} marks={marks} hl={hl} wrap={wrap} />
                )}
              </div>
              {/* Where it stands, then what to do with it: the turn that changed it (its lines are tinted as Changes tints what it added), Show changes, your editor. */}
              <PaneFoot say={c ? <span title={`${turnAgent}, turn ${c.turn}`}>Changed in turn {c.turn}</span> : undefined}>
                {c && <PaneButton onClick={() => onShowChanges(c.cp, sel)}>Show changes</PaneButton>}
                <PaneButton icon={<I.external size={14} />} disabled={!cwd} onClick={() => cwd && bridge.openIn(`${cwd}/${sel}`, "editor")}>
                  Open in editor
                </PaneButton>
              </PaneFoot>
            </>
          )}
        </section>
      </div>
    </>
  );
}

/*
  The Files surface's tree: Liner's tree view in look and keys (its classes and its stylesheet), drawing only the rows
  that can be seen (treeRows.ts). A shut folder holds nothing on the page until it is opened, and a list longer than
  TREE_ROWS ends in "Show more". Opening a folder lays the list out once, in its new shape: what stands under it glides
  down to its new place, on the compositor, and what the folder holds fades in once that has passed over it. Shutting it,
  what it held goes and the rest closes up. A folder of hundreds of files costs no more than one of three.
*/
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { prefersReducedMotion } from "@liner/lib/spring";
import { feedback } from "@liner/lib/feedback";
import "@liner/components/tree-view/tree-view.css";
import { useGlide } from "./glide";
import { I } from "./icons";
import { PaneStatus } from "./Pane";
import { focusOf, TREE_ROWS, treeRows, type TreeNode } from "./treeRows";
import { LOCALE } from "./lang.ts";

const FOLDER = <I.folder size={16} />;
const FILE = <I.file size={16} />;

export function FileTree({ nodes, label, defaultExpanded = [], selected, onSelect }: { nodes: TreeNode[]; label: string; defaultExpanded?: string[]; selected: string | null; onSelect: (node: TreeNode) => void }) {
  const [open, setOpen] = useState(new Set(defaultExpanded));
  const [limit, setLimit] = useState(TREE_ROWS);
  const [focus, setFocus] = useState(nodes[0]?.id);
  const root = useRef<HTMLUListElement>(null);
  const typed = useRef({ q: "", at: 0 });

  // The rows a person can see, in order: what is drawn, and what the keyboard moves through.
  const { rows, more } = useMemo(() => treeRows(nodes, open, limit), [nodes, open, limit]);
  const shown = useMemo(() => new Set(rows.map((r) => r.node.id)), [rows]);
  const at = focusOf(rows, focus);

  // The folder just opened or shut, for this change of the rows only.
  const pressed = useRef<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  useGlide(
    () => list.current,
    // What a folder brings fades in as one, below; a file that turned up by itself fades in on its own.
    () => ({ pick: ".l-tree__row, .lc-files-more", key: (el) => el.dataset.id ?? "more", scroller: list.current?.parentElement, came: pressed.current ? false : undefined }),
    [rows, more],
  );
  useLayoutEffect(() => {
    const id = pressed.current;
    pressed.current = null;
    if (!id || prefersReducedMotion()) return;
    const kids = root.current?.querySelector(`[data-id="${CSS.escape(id)}"]`)?.parentElement?.querySelector(":scope > .l-tree__kids");
    kids?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay: 120, easing: "ease-out", fill: "backwards" });
  }, [rows]);

  const toggle = (id: string, to?: boolean) => {
    pressed.current = id;
    setOpen((s) => {
      const n = new Set(s);
      const want = to ?? !n.has(id);
      if (want) n.add(id);
      else n.delete(id);
      return n;
    });
    feedback.play("tick", 2);
  };
  const move = (id: string) => {
    setFocus(id);
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus());
  };

  const onKey = (e: KeyboardEvent) => {
    const i = rows.findIndex((v) => v.node.id === at);
    const cur = rows[i];
    if (!cur) return;
    const has = !!cur.node.children?.length;
    if (e.key === "ArrowDown") rows[i + 1] && move(rows[i + 1].node.id);
    else if (e.key === "ArrowUp") rows[i - 1] && move(rows[i - 1].node.id);
    else if (e.key === "ArrowRight") {
      if (has && !open.has(cur.node.id)) toggle(cur.node.id, true);
      // Its first child is the next row, when that row is drawn: at the foot of the rows drawn it waits for Show more.
      else if (has && rows[i + 1]?.parent === cur.node.id) move(rows[i + 1].node.id);
    } else if (e.key === "ArrowLeft") {
      if (has && open.has(cur.node.id)) toggle(cur.node.id, false);
      else if (cur.parent) move(cur.parent);
    } else if (e.key === "Home") move(rows[0].node.id);
    else if (e.key === "End") move(rows[rows.length - 1].node.id);
    else if (e.key === "Enter" || e.key === " ") {
      onSelect(cur.node);
      if (has) toggle(cur.node.id);
    } else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
      const now = performance.now();
      const q = (now - typed.current.at < 600 ? typed.current.q : "") + e.key.toLowerCase();
      typed.current = { q, at: now };
      const hit = [...rows.slice(i + (q.length === 1 ? 1 : 0)), ...rows].find((v) => v.node.label.toLowerCase().startsWith(q));
      if (hit) move(hit.node.id);
    } else return;
    e.preventDefault();
  };

  const render = (list: TreeNode[], level: number): ReactNode =>
    list.map((n, i) => {
      // Past the rows drawn this time: "Show more" brings them.
      if (!shown.has(n.id)) return null;
      const has = !!n.children?.length;
      // A folder is one by having a list of children, even an empty one: it keeps the folder's icon, not a file's.
      const isDir = Array.isArray(n.children);
      const isOpen = open.has(n.id);
      return (
        <li key={n.id} role="treeitem" aria-level={level} aria-setsize={list.length} aria-posinset={i + 1} aria-expanded={has ? isOpen : undefined} aria-selected={selected === n.id} className="l-tree__item" data-open={isOpen || undefined}>
          <div
            className="l-tree__row"
            data-id={n.id}
            data-selected={selected === n.id || undefined}
            tabIndex={at === n.id ? 0 : -1}
            style={{ ["--level" as string]: level - 1 }}
            onFocus={() => setFocus(n.id)}
            onClick={() => {
              setFocus(n.id);
              onSelect(n);
              if (has) toggle(n.id);
            }}
          >
            <span className="l-tree__chev" aria-hidden data-hidden={!has || undefined}>
              <I.chevR size={16} />
            </span>
            <span className="l-tree__icon">{isDir ? FOLDER : FILE}</span>
            <span className="l-tree__label">{n.label}</span>
            {/* A changed file's letter in its strip's tones (M amber, A green, D red), as Changes and Files' own strip show it. */}
            {n.meta && <PaneStatus status={n.meta} />}
          </div>
          {/* What a folder holds is on the page only while it is open. */}
          {has && isOpen && (
            <div className="l-tree__kids">
              <ul role="group" className="l-tree__group" style={{ ["--level" as string]: level - 1 }}>
                {render(n.children!, level + 1)}
              </ul>
            </div>
          )}
        </li>
      );
    });

  return (
    <div ref={list} className="lc-files-list">
      <ul ref={root} className="l-tree" role="tree" aria-label={label} onKeyDown={onKey}>
        {render(nodes, 1)}
      </ul>
      {more > 0 && (
        <button type="button" className="lc-files-more l-focus" onClick={() => setLimit((n) => n + TREE_ROWS)}>
          Show {Math.min(more, TREE_ROWS).toLocaleString(LOCALE)} more <span className="lc-quiet">of {more.toLocaleString(LOCALE)}</span>
        </button>
      )}
    </div>
  );
}

/*
  The design's pages and layers. Since the redraw (2026-12-13) the design has no column of its own:
  Layers is the top pane of the panel's Design tab (Inspector.tsx), and the pages are the canvas's
  lower-left chip, "Page 1 ⌄" (PageChip: pick, add, rename, delete). The lean and its skills moved to
  the panel's Lean tab (panel/Lean.tsx), which reads sideSlots here, as Skills.tsx fills them.
  Layers is the page's frames as top rows, the picked frame's outline under it from the bridge. A frame's row reads as a row in the list does: its
  mark (the frame, or the working mark while an agent draws it), its name, its facts at the end (its
  checks, its build state, or that nothing is drawn or its file is gone), and while you point at it
  one ··· with Rename, Duplicate and Delete (the canvas's label, ⌘D and Delete). A press
  picks; ⌘[ and ⌘] move what's picked up or down in its stack, here or on the canvas.
*/
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type KeyboardEvent, type MouseEvent } from "react";
import { toast } from "@liner/components/toast/toast";
import type { DesignFile, DesignFrame, TreeNode } from "@contracts";
import { I, StateMark } from "../icons";
import { useGlide } from "../glide";
import { ConfirmRow, Pop, Row, Sep } from "../ui";
import { parentIn } from "./Canvas";
import { LayerMark } from "./BuildTab";
import { LayerChecks } from "./ChecksTab";
import { D } from "./Rail";
import { pickAndShow } from "./travel";
import { design, exportFrameHtml, getDesign, isBlank, isGone, useDesign, type DesignState } from "./store";

/**
  What Skills.tsx puts in the panel's Lean tab: its skills rows (in place of the plain list there), and what pressing the
  lean row does (the Lean page). Each is set once, from the module that has it.
*/
export const sideSlots: { skills?: ComponentType<{ cwd: string }>; openLean?: () => void } = {};

/** Moves what's picked one place up (-1) or down (1) in its stack. */
export async function reorder(dir: -1 | 1) {
  const s = getDesign();
  const at = s.sel.find((x) => x.node);
  if (!at) return;
  if (!s.tree[at.frame]) await design.refreshTree(at.frame);
  const here = parentIn(getDesign().tree[at.frame], at.node!);
  if (!here?.parent) return;
  const sib = here.parent.children;
  if (dir < 0 && here.i > 0) await design.apply(at.frame, [{ id: at.node!, move: { before: sib[here.i - 1].id } }]);
  if (dir > 0 && here.i < sib.length - 1) await design.apply(at.frame, [here.i + 2 < sib.length ? { id: at.node!, move: { before: sib[here.i + 2].id } } : { id: at.node!, move: { into: here.parent.id } }]);
}

/*
  What the column shows of the open file: its pages, and each frame's id, name, kind, page, place in the order and whether
  its file is there; never where a frame sits or how big it is. Handed back as the very same object while only places and
  sizes change (a frame dragged on the canvas makes a new file on every move), so the column draws nothing then; a rename,
  a frame added, taken away or reordered, or a page changed gives a new one at once. A frame kept from before may carry an
  older place or size: nothing here reads those.
*/
type LayerView = { id: string; pages: DesignFile["pages"]; frames: DesignFrame[] };
let lastView: LayerView | undefined;
const sameRow = (a: DesignFrame, b: DesignFrame) => a.id === b.id && a.name === b.name && a.kind === b.kind && a.page === b.page && a.missing === b.missing && a.path === b.path;
function layersOf(s: DesignState): LayerView | undefined {
  const f = s.file;
  if (!f) return (lastView = undefined);
  const was = lastView;
  if (was && was.id === f.id && was.pages.length === f.pages.length && f.pages.every((p, i) => p === was.pages[i] || (p.id === was.pages[i].id && p.name === was.pages[i].name)) && was.frames.length === f.frames.length && f.frames.every((x, i) => sameRow(x, was.frames[i]))) return was;
  return (lastView = { id: f.id, pages: f.pages, frames: f.frames });
}

const kindIcon = (n: TreeNode) => (n.kind === "stack" ? <D.stack size={14} /> : n.kind === "text" ? <D.text size={14} /> : n.kind === "image" ? <D.picture size={14} /> : <D.box size={14} />);

/** A layer as `open` and `picked` know it: by its frame too, as a copied frame has the very same layer ids as its original. */
const layerKey = (frame: string, id: string) => `${frame}:${id}`;

/*
  The tree by keys, as the ARIA tree pattern has it: Tab reaches one row (the picked one, else the first frame), the arrows
  move among the rows the list shows (a picked layer's row is a stop of its own too), Right opens a row (or goes into it) and Left folds it (or goes to its parent), and
  Enter or Space picks it as a press does. The twisties stay out of the Tab order, as the arrows do what they do.
*/
function treeKeys(e: KeyboardEvent<HTMLDivElement>) {
  const row = e.target as HTMLElement;
  if (row.getAttribute("role") !== "treeitem") return;
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="treeitem"]')];
  const i = rows.indexOf(row);
  const level = Number(row.getAttribute("aria-level"));
  const open = row.getAttribute("aria-expanded");
  const go = (to: HTMLElement | undefined) => to?.focus();
  const twisty = () => row.querySelector<HTMLButtonElement>(":scope > button.ld-ly-tw")?.click();
  if (e.key === "ArrowDown") go(rows[i + 1]);
  else if (e.key === "ArrowUp") go(rows[i - 1]);
  else if (e.key === "ArrowRight") open === "false" ? twisty() : open === "true" && go(rows[i + 1]);
  else if (e.key === "ArrowLeft") open === "true" ? twisty() : go(rows.slice(0, i).reverse().find((r) => Number(r.getAttribute("aria-level")) < level));
  else if (e.key === "Enter" || e.key === " ") row.click();
  else return;
  e.preventDefault();
}

/*
  A press on a row picks it and leaves the focus off it, as before the rows could take the focus: a row focused by a press
  would keep Space and Enter for itself, so Space held would no longer pan and Enter would no longer edit the text just
  picked. Only Tab and the arrows walk the rows. The rename field and the buttons in a row keep their own focus.
*/
function pressOnly(e: MouseEvent<HTMLDivElement>) {
  const t = e.target as Element;
  if (t.closest("input, button") || !t.closest('[role="treeitem"]')) return;
  e.preventDefault();
  (document.activeElement as HTMLElement | null)?.blur();
}

function Nodes({ frame, node, depth, open, onToggle, picked }: { frame: string; node: TreeNode; depth: number; open: Set<string>; onToggle: (id: string) => void; picked: Set<string> }) {
  return (
    <>
      {node.children.map((c) => {
        const has = c.children.length > 0;
        const k = layerKey(frame, c.id);
        const on = open.has(k);
        return (
          <div key={c.id} role="none">
            <div className="ld-ly l-focus" data-ly={k} role="treeitem" tabIndex={picked.has(k) ? 0 : -1} aria-level={depth + 1} aria-selected={picked.has(k)} aria-expanded={has ? on : undefined} data-on={picked.has(k) || undefined} style={{ paddingLeft: 8 + depth * 14 }} onClick={(e) => pickAndShow(e.shiftKey ? [...getDesign().sel, { frame, node: c.id }] : [{ frame, node: c.id }])}>
              {has ? (
                <button type="button" className="ld-ly-tw" tabIndex={-1} aria-label={on ? "Fold" : "Open"} onClick={(e) => (e.stopPropagation(), onToggle(k))}>
                  <I.chevR size={12} />
                </button>
              ) : (
                <span className="ld-ly-tw" />
              )}
              {kindIcon(c)}
              <span className="ld-ell">{c.name || c.tag}</span>
            </div>
            {has && on && <Nodes frame={frame} node={c} depth={depth + 1} open={open} onToggle={onToggle} picked={picked} />}
          </div>
        );
      })}
    </>
  );
}

export function LayerList() {
  const file = useDesign(layersOf);
  const page = useDesign((s) => s.page ?? s.file?.pages[0]?.id);
  const sel = useDesign((s) => s.sel);
  const tree = useDesign((s) => s.tree);
  const presence = useDesign((s) => s.presence);
  const blanks = useDesign((s) => (s.file?.frames ?? []).filter((f) => isBlank(s, f)).map((f) => f.id).join(","));
  const blank = (f: { id: string }) => blanks.split(",").includes(f.id);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [naming, setNaming] = useState<string | null>(null);
  const frames = (file?.frames ?? []).filter((f) => f.page === page);
  const selKey = sel.map((x) => `${x.frame}:${x.node ?? ""}`).join(",");
  useEffect(() => {
    setOpen((was) => {
      const next = new Set(was);
      // A node picked shows where it is: its frame and every stack round it open. A frame picked
      // on its own stays as it was, so its chevron opens it with the first press.
      for (const x of sel) {
        if (!x.node) continue;
        next.add(x.frame);
        let at = x.node ? parentIn(tree[x.frame], x.node) : undefined;
        while (at?.parent) {
          next.add(layerKey(x.frame, at.parent.id));
          at = parentIn(tree[x.frame], at.parent.id);
        }
      }
      return next;
    });
  }, [selKey, tree]);
  const picked = useMemo(() => new Set(sel.filter((x) => x.node).map((x) => layerKey(x.frame, x.node!))), [selKey]);
  // A row you fold or open: what stands under it glides to its new place and what it holds fades in, as in the Files tree. One
  // opened for a pick on the canvas is simply open: your eyes are over there.
  const pressed = useRef(false);
  const list = useRef<HTMLDivElement>(null);
  useGlide(
    () => list.current,
    () => ({ pick: ".ld-ly", key: (el) => el.dataset.ly, view: page, scroller: list.current?.parentElement, still: !pressed.current, came: { most: 60, wait: 120 } }),
    [open, tree, file, page],
  );
  useLayoutEffect(() => void (pressed.current = false), [open]);
  const toggle = (id: string) => (pressed.current = true) && setOpen((was) => {
    const next = new Set(was);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  // The frame row Tab reaches: the picked one's (also when a layer in it is picked, whose row may be folded away), else the first.
  const tabTo = frames.find((f) => sel.some((x) => x.frame === f.id))?.id;
  if (!frames.length) return <div className="ld-none">No frames on this page yet. Press F for one, or ask in the message box.</div>;
  return (
    <div ref={list} className="ld-layers" role="tree" aria-label="Layers" onKeyDown={treeKeys} onMouseDown={pressOnly}>
      {frames.map((f, i) => {
        const root = tree[f.id];
        // Open only when its outline is there to show: a frame picked a moment ago is marked open
        // before its outline arrives, and a press then must open it, not shut it.
        const on = open.has(f.id) && Boolean(root);
        const p = presence[f.id];
        return (
          <div key={f.id} role="none">
            <div
              className="ld-ly l-focus"
              data-ly={f.id}
              data-top
              role="treeitem"
              tabIndex={(tabTo ? tabTo === f.id : i === 0) ? 0 : -1}
              aria-level={1}
              aria-expanded={on}
              aria-selected={sel.some((x) => x.frame === f.id && !x.node)}
              data-on={sel.some((x) => x.frame === f.id && !x.node) || undefined}
              onClick={(e) => {
                if (!e.shiftKey) return pickAndShow([{ frame: f.id }]);
                const cur = getDesign().sel;
                const has = cur.some((x) => x.frame === f.id && !x.node);
                design.select(has ? cur.filter((x) => !(x.frame === f.id && !x.node)) : [...cur, { frame: f.id }]);
              }}
            >
              <button
                type="button"
                className="ld-ly-tw"
                tabIndex={-1}
                aria-label={on ? "Fold" : "Open"}
                onClick={(e) => {
                  e.stopPropagation();
                  if (on) return toggle(f.id);
                  pressed.current = true;
                  if (!root) void design.refreshTree(f.id);
                  setOpen((was) => new Set(was).add(f.id));
                }}
              >
                <I.chevR size={12} />
              </button>
              {/* The mark column: the frame, or the working mark while an agent draws it (who it is shows in its ring's colour on the canvas). */}
              <span className="ld-ly-mk">{p ? <StateMark state="working" label={`${p.name} is drawing this`} /> : <D.frame size={14} />}</span>
              {naming === f.id ? (
                <input
                  className="lc-sb-rename"
                  aria-label={`Rename ${f.name}`}
                  defaultValue={f.name}
                  autoFocus
                  onClick={(e) => e.stopPropagation()}
                  onFocus={(e) => e.currentTarget.select()}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") (e.currentTarget.value = f.name), e.currentTarget.blur();
                  }}
                  onBlur={(e) => {
                    const v = e.currentTarget.value.trim();
                    if (v && v !== f.name) design.rename(f.id, v);
                    setNaming(null);
                  }}
                />
              ) : (
                <b className="ld-ell">{f.name}</b>
              )}
              {/* Its facts, in the list's order: checks, then the build state; or the words that say why it has neither. */}
              <span className="ld-ly-facts">
                {isGone(f) ? (
                  <span className="ld-ly-gone" title={`Its file is gone: ${f.path ?? `frames/${f.id}.html`}`}>
                    File gone
                  </span>
                ) : blank(f) ? (
                  <span className="ld-m">Nothing drawn yet</span>
                ) : (
                  <>
                    <LayerChecks frame={f.id} />
                    <LayerMark frame={f} />
                  </>
                )}
              </span>
              {naming !== f.id && <FrameMore f={f} onRename={() => setNaming(f.id)} />}
            </div>
            {on && root && <Nodes frame={f.id} node={root} depth={1} open={open} onToggle={toggle} picked={picked} />}
          </div>
        );
      })}
    </div>
  );
}

/** A frame's ···: what the canvas does to it by key (rename on its label, ⌘D, Delete), by name. */
const OLD_SHOWN = "An old turn is shown: go back to now to change the design";
function FrameMore({ f, onRename }: { f: DesignFrame; onRename: () => void }) {
  // A kept copy shown (Versions) refuses every change, so its rows wait, saying why, as the rest of the canvas does then.
  const old = useDesign((s) => s.scrub !== undefined);
  const pages = useDesign((s) => s.file?.pages ?? []);
  const otherPages = pages.filter((p) => p.id !== f.page);
  return (
    // Its presses are the menu's, not the row's (which picks the frame).
    <span className="ld-ly-acts" onClick={(e) => e.stopPropagation()}>
      <Pop label={`${f.name}: what to do with it`} menu align="end" width={230} triggerClass="lc-sb-a l-focus" triggerAttrs={{ title: old ? OLD_SHOWN : "Rename, duplicate, export or delete" }} trigger={<I.more size={16} />}>
        {(close) => (
          <div title={old ? OLD_SHOWN : undefined}>
            <Row title="Rename" icon={<I.edit size={16} />} disabled={old} onPick={() => (close(), onRename())} />
            <Row title="Duplicate" icon={<I.copy size={16} />} disabled={old} onPick={() => (close(), void design.copyFrames([f.id]))} />
            {f.kind === "drawn" && (
              <>
                <Row title="Copy frame HTML" icon={<I.code size={16} />} onPick={() => (close(), void exportFrameHtml(f.id, "copy"))} />
                <Row title="Export frame HTML…" icon={<I.download size={16} />} onPick={() => (close(), void exportFrameHtml(f.id, "download"))} />
              </>
            )}
            {otherPages.length > 0 && (
              <>
                <Sep />
                {otherPages.map((p) => (
                  <Row key={p.id} title={`Move to ${p.name}`} icon={<I.file size={16} />} disabled={old} onPick={() => (close(), design.moveFramePage([f.id], p.id), toast(`Moved ${f.name} to ${p.name}`))} />
                ))}
              </>
            )}
            <Sep />
            <Row
              title="Delete"
              icon={<I.trash size={16} />}
              disabled={old}
              red
              onPick={() => {
                close();
                // As Delete on the canvas: one step, with Undo in its toast, said only when the frame went.
                void design.removeFrames([f.id]).then((step) => step && toast(`Deleted ${f.name}`, { duration: 5000, action: { label: "Undo", onClick: () => step.undo() } }));
              }}
            />
          </div>
        )}
      </Pop>
    </span>
  );
}

/**
  The pages, as the canvas's lower-left chip: the page that shows and a chevron; its menu picks another, adds one, and
  renames or deletes the one that shows (deleting asks once more, as it can't be undone). While a kept copy is shown only
  picking works, as the rest of the canvas only looks then.
*/
export function PageChip() {
  const file = useDesign(layersOf);
  const page = useDesign((s) => s.page ?? s.file?.pages[0]?.id);
  const old = useDesign((s) => s.scrub !== undefined);
  const [naming, setNaming] = useState(false);
  if (!file) return null;
  const here = file.pages.find((p) => p.id === page) ?? file.pages[0];
  const count = (id: string) => file.frames.filter((f) => f.page === id).length;
  return (
    <Pop
      label={`${here?.name ?? "Page"}: the pages`}
      menu
      side="top"
      align="start"
      width={240}
      triggerClass="ld-corner-b ld-page-b l-focus"
      triggerAttrs={{ title: "Pages" }}
      trigger={
        <>
          <I.file size={14} />
          <span className="ld-ell">{here?.name ?? "Page"}</span>
          <I.chevD size={12} />
        </>
      }
      onOpenChange={(o) => !o && setNaming(false)}
    >
      {(close) => (
        <>
          {file.pages.map((p) => (
            <Row key={p.id} title={p.name} icon={<I.file size={16} />} end={count(p.id) || undefined} on={p.id === here?.id} keepIcon onPick={() => (close(), design.setPage(p.id))} />
          ))}
          <Sep />
          <Row title="Add a page" icon={<I.plus size={16} />} disabled={old} onPick={() => (close(), design.addPage(`Page ${file.pages.length + 1}`))} />
          {here &&
            (naming ? (
              <input
                className="lc-sb-rename ld-page-name"
                aria-label={`Rename ${here.name}`}
                defaultValue={here.name}
                autoFocus
                onFocus={(e) => e.currentTarget.select()}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Enter") e.currentTarget.blur();
                  if (e.key === "Escape") (e.currentTarget.value = here.name), e.currentTarget.blur();
                }}
                onBlur={(e) => {
                  const v = e.currentTarget.value.trim();
                  if (v && v !== here.name) design.renamePage(here.id, v);
                  setNaming(false);
                  close();
                }}
              />
            ) : (
              <Row title={`Rename ${here.name}`} icon={<I.edit size={16} />} disabled={old} onPick={() => setNaming(true)} />
            ))}
          {/* It can't be undone, so it asks once more, in the danger colour. */}
          {here && file.pages.length > 1 && !old && (
            <ConfirmRow title={`Delete ${here.name}`} sure="Delete it" note={count(here.id) > 0 ? "Its frames move to another page" : undefined} sureNote={count(here.id) > 0 ? "Its frames move to another page. This can't be undone" : "This can't be undone"} icon={<I.trash size={16} />} forGood onConfirm={() => (close(), design.removePage(here.id))} />
          )}
        </>
      )}
    </Pop>
  );
}

/*
  The design's own column, on the sheet before the canvas (DesignFace.tsx; it was the sidebar's body
  until the sidebar became the list of your designs): the design file's pages, Layers, and at its
  foot the lean (the project's DESIGN.md, a press away from its page) with the skills it loads.
  Layers is the page's frames as top rows, the picked frame's outline under it from the bridge. A frame's row reads as a row in the list does: its
  mark (the frame, or the working mark while an agent draws it), its name, its facts at the end (its
  checks, its build state, or that nothing is drawn or its file is gone), and while you point at it
  one ··· with Rename, Duplicate and Delete (the canvas's label, ⌘D and Delete). A press
  picks; ⌘[ and ⌘] move what's picked up or down in its stack, here or on the canvas.
*/
import { useEffect, useMemo, useState, type ComponentType, type KeyboardEvent, type MouseEvent } from "react";
import { toast } from "@liner/components/toast/toast";
import type { DesignFile, DesignFrame, TreeNode } from "@contracts";
import { I, StateMark } from "../icons";
import { SideLabel } from "../SideList";
import { ConfirmRow, Pop, Row, Sep } from "../ui";
import { parentIn } from "./Canvas";
import { LayerMark } from "./BuildTab";
import { LayerChecks } from "./ChecksTab";
import { useLean } from "./lean";
import { D } from "./Rail";
import { design, exportFrameHtml, getDesign, isBlank, isGone, useDesign, type DesignState } from "./store";

/**
  What other builders put in the column: E's skills rows under the lean (in place of the plain
  list here), and what pressing the lean row does (E's lean page). Each is set once, from the
  module that has it.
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

/**
  The lean's swatches and what it holds, in words. The lean is optional, in three states: none at
  all ("No lean": the agent uses its own taste), skills but no DESIGN.md, and a DESIGN.md.
*/
function LeanRow({ cwd }: { cwd: string }) {
  // The one lean the inspector and the Lean page read too (lean.ts), so an edit there shows here.
  const lean = useLean();
  const skills = useDesign((s) => s.file?.lean.skills.length ?? 0);
  const t = lean?.tokens;
  const name = lean?.off === "builtin" ? "Liner 2.0" : lean ? (lean.path?.split("/").pop() ?? "DESIGN.md") : skills ? "No DESIGN.md" : "No lean";
  const note = t && lean ? [t.colours.length && `${t.colours.length} colours`, t.type.length && `${t.type.length} ${t.type.length === 1 ? "voice" : "voices"}`, t.steps.length && `${t.steps[0]} pt steps`].filter(Boolean).join(" · ") : skills ? `${skills} ${skills === 1 ? "skill" : "skills"} loaded` : "Optional. The agent uses its own taste";
  // The value at the row's end, as board Design's "DESIGN.md · Foreshore": the lean's title when it has one, else a short word.
  const value = (lean?.text.match(/^#\s+(.+)$/m)?.[1].trim() || undefined) ?? (lean ? `${t?.colours.length ?? 0} colours` : skills ? "skills only" : "");
  return (
    <button type="button" className="ld-tr ld-lean l-focus" title={`${name}: ${note}. Open the lean`} aria-label={`The lean: ${name}, ${note}. Open it`} onClick={() => (sideSlots.openLean ? sideSlots.openLean() : window.dispatchEvent(new CustomEvent("ld:open-lean", { detail: { cwd } })))}>
      <I.file size={14} />
      <span className="ld-ell">{name}</span>
      <span className="ld-m ld-ell">{value}</span>
    </button>
  );
}

/** The skills the design file loads, plainly, until E's rows take their place. */
const NONE: string[] = [];
function SkillRows() {
  const skills = useDesign((s) => s.file?.lean.skills ?? NONE);
  return (
    <>
      {skills.map((n) => (
        <div key={n} className="ld-tr" title={`The ${n} skill is loaded for this design`}>
          <span className="ld-sl" aria-hidden>
            /
          </span>
          {n}
        </div>
      ))}
    </>
  );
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
            <div className="ld-ly l-focus" role="treeitem" tabIndex={picked.has(k) ? 0 : -1} aria-level={depth + 1} aria-selected={picked.has(k)} aria-expanded={has ? on : undefined} data-on={picked.has(k) || undefined} style={{ paddingLeft: 8 + depth * 14 }} onClick={(e) => design.select(e.shiftKey ? [...getDesign().sel, { frame, node: c.id }] : [{ frame, node: c.id }])}>
              {has ? (
                <button type="button" className="ld-ly-tw" tabIndex={-1} aria-label={on ? "Fold" : "Open"} onClick={(e) => (e.stopPropagation(), onToggle(k))}>
                  {on ? <I.chevD size={12} /> : <I.chevR size={12} />}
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

function LayerList() {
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
  const toggle = (id: string) => setOpen((was) => {
    const next = new Set(was);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  // The frame row Tab reaches: the picked one's (also when a layer in it is picked, whose row may be folded away), else the first.
  const tabTo = frames.find((f) => sel.some((x) => x.frame === f.id))?.id;
  if (!frames.length) return <div className="ld-none">No frames on this page yet. Press F for one, or ask in the dock.</div>;
  return (
    <div className="ld-layers" role="tree" aria-label="Layers" onKeyDown={treeKeys} onMouseDown={pressOnly}>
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
              data-top
              role="treeitem"
              tabIndex={(tabTo ? tabTo === f.id : i === 0) ? 0 : -1}
              aria-level={1}
              aria-expanded={on}
              aria-selected={sel.some((x) => x.frame === f.id && !x.node)}
              data-on={sel.some((x) => x.frame === f.id && !x.node) || undefined}
              onClick={(e) => {
                if (!e.shiftKey) return design.select([{ frame: f.id }]);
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
                  if (!root) void design.refreshTree(f.id);
                  setOpen((was) => new Set(was).add(f.id));
                }}
              >
                {on ? <I.chevD size={12} /> : <I.chevR size={12} />}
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

/** Opens the Lean page with DESIGN.md's empty box ready to write in: nothing is written until you write. */
function addDesignMd() {
  sideSlots.openLean?.();
  // The box is there once the page has drawn.
  window.setTimeout(() => document.querySelector<HTMLTextAreaElement>(".ld-lp-md textarea")?.focus(), 80);
}

/**
  The design's column, for the design open in its tab (its folder, `cwd`): Pages and Layers scroll, and the lean stays at
  the foot, as board A has it, so what the design is drawn by is in sight however many layers there are.
*/
export function DesignSide({ cwd }: { cwd: string }) {
  const file = useDesign(layersOf);
  const page = useDesign((s) => s.page ?? s.file?.pages[0]?.id);
  const old = useDesign((s) => s.scrub !== undefined);
  const lean = useLean();
  const Skills = sideSlots.skills;
  const [renamingPage, setRenamingPage] = useState<string | null>(null);
  const count = (id: string) => file?.frames.filter((f) => f.page === id).length ?? 0;
  return (
    <div className="ld-side">
      <div className="ld-side-list">
        {file && (
          <>
            <SideLabel
              name="Pages"
              count={file.pages.length}
              end={
                <button type="button" className="lc-ib l-focus ld-lab-b" aria-label="Add a page" title="Add a page" onClick={() => design.addPage(`Page ${file.pages.length + 1}`)}>
                  <I.plus size={16} />
                </button>
              }
            />
            {file.pages.map((p) => (
              // A row that holds its own ··· and rename field, so not a button itself; it takes the focus and Enter or Space as
              // the page's button did before, and F2 renames it as a design's row does.
              <div
                key={p.id}
                className="ld-tr l-focus"
                role="button"
                tabIndex={0}
                aria-current={p.id === page ? "page" : undefined}
                data-on={p.id === page || undefined}
                onClick={() => design.setPage(p.id)}
                onDoubleClick={() => !old && setRenamingPage(p.id)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === "Enter" || e.key === " ") (e.preventDefault(), design.setPage(p.id));
                  else if (e.key === "F2" && !old) (e.preventDefault(), setRenamingPage(p.id));
                }}
              >
                <I.file size={14} />
                {renamingPage === p.id ? (
                  <input
                    className="ld-name-in"
                    autoFocus
                    defaultValue={p.name}
                    aria-label="Rename page"
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur();
                      if (e.key === "Escape") setRenamingPage(null);
                    }}
                    onBlur={(e) => {
                      const v = e.currentTarget.value.trim();
                      if (v && v !== p.name) design.renamePage(p.id, v);
                      setRenamingPage(null);
                    }}
                  />
                ) : (
                  <span className="ld-ell">{p.name}</span>
                )}
                {count(p.id) > 0 && <span className="ld-m">{count(p.id)}</span>}
                {!old && renamingPage !== p.id && (
                  <span className="ld-ly-acts" onClick={(e) => e.stopPropagation()}>
                    <Pop label={`${p.name}: page actions`} menu align="end" width={200} triggerClass="lc-sb-a l-focus" triggerAttrs={{ title: "Rename or delete page" }} trigger={<I.more size={16} />}>
                      {(close) => (
                        <>
                          <Row title="Rename page" icon={<I.edit size={16} />} onPick={() => (close(), setRenamingPage(p.id))} />
                          {/* It can't be undone, so it asks once more, in the danger colour. */}
                          {file.pages.length > 1 && (
                            <ConfirmRow title="Delete page" sure="Delete it" note={count(p.id) > 0 ? "Its frames move to another page" : undefined} sureNote={count(p.id) > 0 ? "Its frames move to another page. This can't be undone" : "This can't be undone"} icon={<I.trash size={16} />} forGood onConfirm={() => (close(), design.removePage(p.id))} />
                          )}
                        </>
                      )}
                    </Pop>
                  </span>
                )}
              </div>
            ))}
            <SideLabel name="Layers" />
            <LayerList />
          </>
        )}
      </div>
      <div className="ld-side-lean">
        <SideLabel name={<>Lean<span className="ld-lab-opt">optional</span></>} />
        <LeanRow cwd={cwd} />
        {Skills ? <Skills cwd={cwd} /> : <SkillRows />}
        {!lean && file && (
          <button type="button" className="ld-tr ld-tr-add l-focus" onClick={addDesignMd}>
            <I.plus size={14} />
            <span className="ld-ell">Add DESIGN.md</span>
          </button>
        )}
      </div>
    </div>
  );
}

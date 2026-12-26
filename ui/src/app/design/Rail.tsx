/*
  The tools, a short upright rail floating on the canvas's left edge (layout C of the redraw, 2026-12-13; for a while it was a track in the top row): Move and Hand, then what you add (a frame of a size, a
  box, a text, a picture). The board's Comment tool isn't here: nothing in the design file holds a comment yet. What to say goes in the dock, always in view, and the say bar under a
  pick puts the caret there, so the rail has no Say of its own. A box, a text or a picture goes into what's
  picked: inside it when it's a stack, after it when it isn't, at the end of the page when a frame
  is picked. A text added is edited at once.
*/
import { toast } from "@liner/components/toast/toast";
import type { DesignSize } from "@contracts";
import { AlignBottomIcon, AlignCenterHorizontalIcon, AlignCenterVerticalIcon, AlignLeftIcon, AlignRightIcon, AlignTopIcon, ArrowsHorizontalIcon, ArrowsVerticalIcon, HashIcon, ImageIcon, NavigationArrowIcon, RowsIcon, SquareIcon, TextTIcon, type Icon as PhosphorIcon } from "@phosphor-icons/react";
import { I, WEIGHT } from "../icons";
import { Pop, Row, Sep } from "../ui";
import { editText } from "./bridge";
import { openLivePicker } from "./Live";
import { PictureTool } from "./Pictures";
import { openPanelTab } from "./panel/tabs";
import { parentIn } from "./Canvas";
import { design, getDesign, useDesign, type Tool } from "./store";
import { SIZE_ICON, SIZE_NAME, sizeWords } from "./sizes";

/** The rail's glyphs, from the app's one icon family (Phosphor, see icons.tsx) at its one weight. */
const g = (Glyph: PhosphorIcon) => {
  const Icon = ({ size = 16 }: { size?: number }) => <Glyph size={size} weight={WEIGHT} aria-hidden focusable={false} />;
  return Icon;
};
export const D = {
  move: g(NavigationArrowIcon),
  frame: g(HashIcon),
  box: g(SquareIcon),
  text: g(TextTIcon),
  picture: g(ImageIcon),
  stack: g(RowsIcon),
  /** Lining up and spacing several frames (Style's row for them): an edge or a middle line, and the frames against it. */
  alignLeft: g(AlignLeftIcon),
  alignCentreH: g(AlignCenterHorizontalIcon),
  alignRight: g(AlignRightIcon),
  alignTop: g(AlignTopIcon),
  alignCentreV: g(AlignCenterVerticalIcon),
  alignBottom: g(AlignBottomIcon),
  spreadH: g(ArrowsHorizontalIcon),
  spreadV: g(ArrowsVerticalIcon),
};

const SNIPPETS = {
  box: `<div style="width: 160px; height: 96px; border-radius: 8px; background: #E4E7E6"></div>`,
  text: `<p style="margin: 0">Text</p>`,
  picture: `<img alt="" style="display: block; width: 200px; height: 140px; object-fit: cover; border-radius: 8px; background: #E4E7E6">`,
};

/** Adds a box, a text or a picture into what's picked (see the header). */
export async function insert(kind: keyof typeof SNIPPETS) {
  const s = getDesign();
  const at = s.sel[0];
  if (!at) return void toast("Pick a frame or a stack first", { description: "What you add goes into it.", duration: 2500 });
  if (!s.tree[at.frame]) await design.refreshTree(at.frame);
  const tree = getDesign().tree[at.frame];
  if (!tree) return;
  const id = `x${Math.random().toString(36).slice(2, 8)}`;
  const html = SNIPPETS[kind].replace(/^<(\w+)/, `<$1 data-l="${id}"`);
  let op: { into: string; insert: string; before?: string };
  if (!at.node) op = { into: tree.id, insert: html };
  else {
    const here = parentIn(tree, at.node);
    if (!here) return;
    if (here.node.kind === "stack") op = { into: here.node.id, insert: html };
    else op = { into: here.parent?.id ?? tree.id, insert: html, before: here.parent?.children[here.i + 1]?.id };
  }
  await design.apply(at.frame, [op]);
  design.select([{ frame: at.frame, node: id }]);
  design.setTool("select");
  if (kind === "text") {
    design.edit({ frame: at.frame, node: id });
    editText(at.frame, id, true);
  }
}

const SIZES: DesignSize[] = ["desktop", "tablet", "phone"];

export function Rail() {
  const tool = useDesign((s) => s.tool);
  const pick = (t: Tool) => () => design.setTool(tool === t && t !== "select" ? "select" : t);
  const Btn = ({ t, label, keys, children }: { t: Tool; label: string; keys?: string; children: React.ReactNode }) => (
    <button type="button" className="lc-tb l-focus" aria-label={label} title={keys ? `${label} (${keys})` : label} aria-pressed={tool === t} onClick={pick(t)}>
      {children}
    </button>
  );
  return (
    <div className="ld-rail" role="toolbar" aria-label="Tools" onPointerDown={(e) => e.stopPropagation()}>
      <Btn t="select" label="Move" keys="V">
        <D.move />
      </Btn>
      <Btn t="hand" label="Hand" keys="H, or hold Space">
        <I.hand size={16} />
      </Btn>
      <hr />
      <Pop label="Frame: a new one, of a size" side="right" align="start" triggerClass="lc-tb" triggerAttrs={{ title: "Frame (F)", "aria-pressed": tool === "frame" }} trigger={<D.frame />} menu>
        {(close) => (
          <>
            {/* A size's value at the right end, as every menu shows a value (sizes.ts says them one way). */}
            {SIZES.map((x) => (
              <Row key={x} title={SIZE_NAME[x]} end={sizeWords(x)} icon={SIZE_ICON[x]} onPick={() => (close(), void design.addFrame(x))} />
            ))}
            <Row title="Custom" note="Draw it on the canvas" icon={<D.frame size={16} />} onPick={() => (close(), design.setTool("frame"))} />
            <Sep />
            <Row title="The running app, live" note="A page of its dev server" icon={<I.page size={16} />} onPick={() => (close(), openLivePicker())} />
          </>
        )}
      </Pop>
      <button type="button" className="lc-tb l-focus" aria-label="Box" title="Box (R): into what's picked" onClick={() => void insert("box")}>
        <D.box />
      </button>
      <button type="button" className="lc-tb l-focus" aria-label="Text" title="Text (T): into what's picked" onClick={() => void insert("text")}>
        <D.text />
      </button>
      <PictureTool />
      <button type="button" className="lc-tb l-focus" aria-label="Icon sets" title="Icon sets" onClick={() => openPanelTab("icons")}>
        <I.blocks size={16} />
      </button>
    </div>
  );
}

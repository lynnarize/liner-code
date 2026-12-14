/*
  The first and the last of the Style pane (board Picked). "From the lean": the lean's type style the
  picked text is (its name, size and line), and the lean's colours as swatches, the one the layer is
  in ringed; a press paints the layer in that colour (its words for a text, its fill for the rest),
  written as the frame's own token where it declares one (lean.ts written). With no lean it isn't
  there. "In the code": the file the picked layer's frame was built as, with the line where the page
  says it, and whether the two are in step (BuildTab.tsx's build states, which the store keeps fresh).
  Not built, it says so; a live frame's layer says where its source is.
*/
import type { DesignFrame } from "@contracts";
import { I } from "../../icons";
import { useBuilds } from "../BuildTab";
import { sourceOf } from "../Live";
import { colourToken, typeToken, written } from "../lean";
import { frameOf, useDesign } from "../store";
import { Section, Swatches } from "./controls";
import type { Target } from "./target";

export function FromLean({ t }: { t: Target }) {
  const lean = t.lean;
  if (!lean || (!lean.colours.length && !lean.type.length)) return null;
  const text = t.node.kind === "text";
  const prop = text ? "color" : "background-color";
  const now = colourToken(lean, t.value(prop));
  const type = text ? typeToken(lean, t.node.computed) : undefined;
  return (
    <Section id="from-lean" title="From the lean" plain>
      {type && (
        <div className="ld-tok" title={`The lean's ${type.name} style`}>
          <span className="ld-tok-aa" aria-hidden>
            Aa
          </span>
          <span className="ld-ell">{type.name}</span>
          <span className="ld-tok-v">{[type.size, type.line].filter(Boolean).join(" / ")}</span>
        </div>
      )}
      {lean.colours.length > 0 && <Swatches label={text ? "The text's colour, from the lean" : "The fill, from the lean"} colours={lean.colours.slice(0, 10)} value={now?.name} onPick={(c) => t.set({ [prop]: written(c.value, "colour", t.vars, c.name) }, `lean-${prop}`)} />}
    </Section>
  );
}

const STATE: Record<string, string> = { step: "In step", "design-ahead": "Design ahead", "code-ahead": "Code ahead", none: "Not built" };

/** Where the picked layer is in the project's code, from the frame's build, or the page's own source attribute. */
export function InCode({ frame }: { frame: string }) {
  const f = useDesign((s) => frameOf(s, frame)) as DesignFrame | undefined;
  const node = useDesign((s) => s.node);
  const b = useBuilds()[frame];
  if (!f) return null;
  const src = node ? sourceOf(node) : undefined;
  const file = src?.file ?? b?.file;
  const line = src?.line;
  const state = f.kind === "live" ? undefined : (b?.state ?? "none");
  return (
    <Section id="in-code" title="In the code" plain>
      {file ? (
        <div className="ld-incode" title={`${file}${line ? `:${line}` : ""}${state ? `: ${STATE[state]}` : ""}`}>
          <I.code size={14} />
          <span className="ld-incode-f ld-ell">
            {file}
            {line ? `:${line}` : ""}
          </span>
          {state && (
            <span className="ld-incode-s" data-state={state}>
              {state === "step" && <I.check size={12} />}
              {STATE[state]}
            </span>
          )}
        </div>
      ) : (
        <p className="ld-note">{f.kind === "live" ? "The page doesn't say which file this comes from." : "Not built yet: Build makes this frame into code, and its file shows here."}</p>
      )}
    </Section>
  );
}

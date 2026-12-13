/*
  The panel's Lean tab, from its +: what the design is drawn by, as the design's column showed it at its
  foot before the panel: the lean (the project's DESIGN.md, a press away from its page), the skills it
  loads with their switches (Skills.tsx puts its rows in sideSlots), and Add DESIGN.md while there is
  none. The Lean page itself still opens over the canvas. The lean as a chip in the message box is the
  dock's (wave 2).
*/
import { I } from "../../icons";
import { PaneButton, PaneFoot, PaneSection } from "../../Pane";
import { useLean } from "../lean";
import { sideSlots } from "../Layers";
import { useDesign } from "../store";

const openLean = () => (sideSlots.openLean ? sideSlots.openLean() : window.dispatchEvent(new CustomEvent("ld:open-lean")));

/**
  The lean's name and what it holds, in words. The lean is optional, in three states: none at all ("No lean": the agent
  uses its own taste), skills but no DESIGN.md, and a DESIGN.md.
*/
function LeanRow() {
  // The one lean the inspector and the Lean page read too (lean.ts), so an edit there shows here.
  const lean = useLean();
  const skills = useDesign((s) => s.file?.lean.skills.length ?? 0);
  const t = lean?.tokens;
  const name = lean?.off === "builtin" ? "Liner 2.0" : lean ? (lean.path?.split("/").pop() ?? "DESIGN.md") : skills ? "No DESIGN.md" : "No lean";
  const note = t && lean ? [t.colours.length && `${t.colours.length} colours`, t.type.length && `${t.type.length} ${t.type.length === 1 ? "voice" : "voices"}`, t.steps.length && `${t.steps[0]} pt steps`].filter(Boolean).join(" · ") : skills ? `${skills} ${skills === 1 ? "skill" : "skills"} loaded` : "Optional. The agent uses its own taste";
  // The value at the row's end, as board Design's "DESIGN.md · Foreshore": the lean's title when it has one, else a short word.
  const value = (lean?.text.match(/^#\s+(.+)$/m)?.[1].trim() || undefined) ?? (lean ? `${t?.colours.length ?? 0} colours` : skills ? "skills only" : "");
  return (
    <>
      <button type="button" className="ld-tr ld-lean l-focus" title={`${name}: ${note}. Open the lean`} aria-label={`The lean: ${name}, ${note}. Open it`} onClick={openLean}>
        <I.file size={14} />
        <span className="ld-ell">{name}</span>
        <span className="ld-m ld-ell">{value}</span>
      </button>
      {t && t.colours.length > 0 && (
        <div className="ld-pn-sws" aria-label="The lean's colours">
          {t.colours.slice(0, 10).map((c) => (
            <i key={c.name} title={`${c.name} ${c.value}`} style={{ background: c.value }} />
          ))}
        </div>
      )}
      <p className="ld-note ld-pn-lean-note">{note}</p>
    </>
  );
}

/** The skills the design file loads, plainly, until Skills.tsx's rows take their place. */
const NONE: string[] = [];
function PlainSkills() {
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

/** Opens the Lean page with DESIGN.md's empty box ready to write in: nothing is written until you write. */
function addDesignMd() {
  openLean();
  // The box is there once the page has drawn.
  window.setTimeout(() => document.querySelector<HTMLTextAreaElement>(".ld-lp-md textarea")?.focus(), 80);
}

export function LeanTab() {
  const cwd = useDesign((s) => s.cwd);
  const file = useDesign((s) => Boolean(s.file));
  const lean = useLean();
  const Skills = sideSlots.skills;
  return (
    <>
      <div className="ld-body ld-pn-lean">
        <PaneSection label="Lean" note="Optional">
          <div className="ld-pn-rows">
            <LeanRow />
          </div>
        </PaneSection>
        <PaneSection label="Skills">
          <div className="ld-pn-rows">
            {Skills && cwd ? <Skills cwd={cwd} /> : <PlainSkills />}
            {!lean && file && (
              <button type="button" className="ld-tr ld-tr-add l-focus" onClick={addDesignMd}>
                <I.plus size={14} />
                <span className="ld-ell">Add DESIGN.md</span>
              </button>
            )}
          </div>
        </PaneSection>
      </div>
      <PaneFoot say="Every token and rule">
        <PaneButton onClick={openLean}>Open the lean</PaneButton>
      </PaneFoot>
    </>
  );
}

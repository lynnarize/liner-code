/*
  One bot in the review every source of Import bots ends in: its tick, its face and name, and the parts it brings, each opening
  whole under it, and each with a tick of its own where it can be left out. ImportBots.tsx fills it with a bot that would be made here, ImportComputer.tsx with one that would move here.
*/
import { useState, type ReactNode } from "react";
import type { BotFace as Face } from "@contracts";
import { I } from "../icons";
import { Unfold } from "../ui";
import { BotFace } from "./Face";
import type { PartKey } from "./settings/kit-words";
import { Whole } from "./settings/Whole";

/** A part's chip, and what it opens: `lines` is how many lines of words are in `body`. `flip`: it can be left out, and `out` says it is. `shown`: open from the start, as what it holds would run here. */
export type RowPart = { k: PartKey; label: string; lines: number; body: ReactNode; out?: boolean; flip?: () => void; shown?: boolean };

/** `whole`: every part shown from the start. `held`: it can't be picked now. */
export function ImportRow({ name, face, size = 30, limit, on, held, whole, parts, tick, onPick, children }: { name: string; face: Face; size?: number; /** What it may do, by name. */ limit?: string; on: boolean; held?: boolean; whole?: boolean; parts: RowPart[]; /** The tick's own words, for a screen reader. */ tick: string; onPick: (on: boolean) => void; children?: ReactNode }) {
  const [open, setOpen] = useState<PartKey[]>(() => parts.filter((p) => whole || p.shown).map((p) => p.k));
  const icon: Record<PartKey, ReactNode> = { job: <I.idcard size={12} />, skills: <I.book size={12} />, memory: <I.brain size={12} />, routines: <I.clock size={12} />, files: <I.files size={12} />, chat: <I.think size={12} />, connections: <I.plug size={12} /> };
  const turn = (k: PartKey) => setOpen(open.includes(k) ? open.filter((x) => x !== k) : [...open, k]);
  return (
    <li className="lc-bim-bot" data-off={!on || undefined} data-held={held || undefined}>
      <input type="checkbox" className="lc-tick l-focus" checked={on} disabled={held} aria-label={tick} onChange={(e) => onPick(e.target.checked)} />
      <BotFace face={face} size={size} />
      <div className="lc-bim-x">
        <span className="lc-bim-nm">
          <b>{name}</b>
          {limit && <span>{limit}</span>}
        </span>
        {parts.length > 0 && (
          <div className="lc-bim-parts" role="group" aria-label={`What ${name} brings`}>
            {parts.map((p) => (
              <span key={p.k} className="lc-bim-part" data-flips={p.flip ? "" : undefined} data-out={p.out || undefined}>
                {/* The tick stands in for the part's icon, inside its chip. */}
                {p.flip && <input type="checkbox" className="lc-tick l-focus" checked={!p.out} disabled={held || !on} aria-label={`Bring along: ${p.label}`} onChange={p.flip} />}
                <button type="button" className="lc-nb-chip l-focus" aria-expanded={open.includes(p.k)} onClick={() => turn(p.k)}>
                  {!p.flip && icon[p.k]}
                  {p.label}
                </button>
              </span>
            ))}
          </div>
        )}
        {parts.map((p) => (
          <Unfold key={p.k} open={open.includes(p.k)}>
            <Whole label={`${name}: ${p.label}`} className="lc-nb-what" lines={p.lines}>
              {p.body}
            </Whole>
          </Unfold>
        ))}
        {children}
      </div>
    </li>
  );
}

/*
  One bot in the review every source of Import bots ends in: its tick, its face and name, and the parts it brings, each opening
  whole under it. ImportBots.tsx fills it with a bot that would be made here, ImportComputer.tsx with one that would move here.
*/
import { useState, type ReactNode } from "react";
import type { BotFace as Face } from "@contracts";
import { I } from "../icons";
import { Unfold } from "../ui";
import { BotFace } from "./Face";
import type { PartKey } from "./settings/kit-words";
import { Whole } from "./settings/Whole";

/** A part's chip, and what it opens: `lines` is how many lines of words are in `body`. */
export type RowPart = { k: PartKey; label: string; lines: number; body: ReactNode };

/** `whole`: every part shown from the start. `held`: it can't be picked now. */
export function ImportRow({ name, face, limit, on, held, whole, parts, tick, onPick, children }: { name: string; face: Face; /** What it may do, by name. */ limit?: string; on: boolean; held?: boolean; whole?: boolean; parts: RowPart[]; /** The tick's own words, for a screen reader. */ tick: string; onPick: (on: boolean) => void; children?: ReactNode }) {
  const [open, setOpen] = useState<PartKey[]>(() => (whole ? parts.map((p) => p.k) : []));
  const icon: Record<PartKey, ReactNode> = { job: <I.idcard size={12} />, skills: <I.book size={12} />, memory: <I.brain size={12} />, routines: <I.clock size={12} />, files: <I.files size={12} /> };
  return (
    <li className="lc-bim-bot" data-off={!on || undefined} data-held={held || undefined}>
      <input type="checkbox" className="lc-tick l-focus" checked={on} disabled={held} aria-label={tick} onChange={(e) => onPick(e.target.checked)} />
      <BotFace face={face} size={30} />
      <div className="lc-bim-x">
        <span className="lc-bim-nm">
          <b>{name}</b>
          {limit && <span>{limit}</span>}
        </span>
        {parts.length > 0 && (
          <div className="lc-bim-parts" role="group" aria-label={`What ${name} brings`}>
            {parts.map((p) => (
              <button key={p.k} type="button" className="lc-nb-chip l-focus" aria-expanded={open.includes(p.k)} onClick={() => setOpen(open.includes(p.k) ? open.filter((k) => k !== p.k) : [...open, p.k])}>
                {icon[p.k]}
                {p.label}
              </button>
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

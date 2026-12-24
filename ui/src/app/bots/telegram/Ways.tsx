import type { ReactNode } from "react";
import { I } from "../../icons";
import "../bots.css";
import "../safety.css";

/** A choice of one of two, each with a line that says what it means and a tick at the one picked: who customers write to, and whether replies wait for you. The same rows as New routine's (NewRoutine.tsx). */
export function Ways<T extends string>({ name, value, options, onPick, first }: { /** The group's name in the page, for the radio buttons and a screen reader. */ name: string; value: T; options: readonly { id: T; name: string; line: string; icon: ReactNode }[]; onPick: (v: T) => void; /** The picked one takes the focus as its step comes in. */ first?: boolean }) {
  return options.map((o) => (
    <label key={o.id} className="lc-sf-way">
      <input type="radio" name={name} className="l-sr-only" checked={value === o.id} data-autofocus={(first && value === o.id) || undefined} onChange={() => onPick(o.id)} />
      <span className="lc-wr-ic">{o.icon}</span>
      <span className="lc-bp-tw">
        <span className="lc-bp-tn">{o.name}</span>
        <span className="lc-bp-ts">{o.line}</span>
      </span>
      {value === o.id && <I.check size={14} />}
    </label>
  ));
}

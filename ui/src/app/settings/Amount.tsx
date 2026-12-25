/*
  A choice of an amount in dollars: none, a few round ones, and Another amount…, which turns the box into a field. An amount of your own then stands in
  the list with the others. Settings › General, the monthly budget and the session limit.
*/
import { useState } from "react";
import { dollars } from "../model";
import { takeFocus } from "../ui";
import { CHOICE_W, ChoiceRow, Row, type RowProps } from "./parts";

/** Taken by the keyboard with what it holds picked: what is typed is the new amount, and never lands behind the old one ($5, then 20, was $520). */
const takeAll = (el: HTMLInputElement | null) => {
  takeFocus(el);
  el?.select();
};
/** The field an amount of your own is typed in: Enter or leaving it keeps it, Escape leaves it as it was. */
export function AmountField({ name, value, onKeep, onLeave }: { name: string; value: number; onKeep: (typed: string) => void; onLeave: () => void }) {
  return (
    <span className="lc-st-amount" style={{ width: CHOICE_W }}>
      <span aria-hidden>$</span>
      <input className="lc-input" ref={takeAll} defaultValue={value || ""} placeholder="None" inputMode="decimal" aria-label={`${name} in dollars`} onBlur={(e) => onKeep(e.target.value)} onKeyDown={(e) => (e.key === "Enter" ? e.currentTarget.blur() : e.key === "Escape" ? (e.preventDefault(), onLeave()) : undefined)} />
    </span>
  );
}

const OTHER = "other";

export function AmountRow({ value, amounts, whole, onPick, ...row }: Omit<RowProps, "children" | "below"> & { value: number; amounts: number[]; /** Rounded to whole dollars. */ whole?: boolean; onPick: (dollars: number) => void }) {
  const [typing, setTyping] = useState(false);
  const name = typeof row.title === "string" ? row.title : "";
  if (typing) {
    const keep = (text: string) => {
      const n = whole ? Math.round(dollars(text)) : Math.round(dollars(text) * 100) / 100;
      setTyping(false);
      if (n !== value) onPick(n);
    };
    return (
      <Row {...row} back={undefined}>
        <AmountField name={name} value={value} onKeep={keep} onLeave={() => setTyping(false)} />
      </Row>
    );
  }
  const all = [...new Set([...amounts, ...(value ? [value] : [])])].sort((a, b) => a - b);
  return <ChoiceRow {...row} value={String(value || 0)} options={[{ value: "0", label: "None" }, ...all.map((n) => ({ value: String(n), label: `$${n}` })), { value: OTHER, label: "Another amount…" }]} onPick={(v) => (v === OTHER ? setTyping(true) : onPick(Number(v)))} />;
}

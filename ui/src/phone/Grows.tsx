/*
  A field that grows with what is typed in it, up to `max` lines, and scrolls from there. Its letters are 16px or more: under that Safari
  zooms the page in as the field is touched, and leaves it so.
*/
import { useImperativeHandle, useLayoutEffect, useRef, type KeyboardEvent, type Ref } from "react";

export function Grows({ ref, value, onChange, label, placeholder, className, max, most, readOnly, onKeyDown }: { ref?: Ref<HTMLTextAreaElement | null>; value: string; onChange: (s: string) => void; label: string; placeholder?: string; className?: string; max: number; /** The most letters the door takes. */ most?: number; readOnly?: boolean; onKeyDown?: (e: KeyboardEvent<HTMLTextAreaElement>) => void }) {
  const el = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => el.current as HTMLTextAreaElement);
  useLayoutEffect(() => {
    const t = el.current;
    if (!t) return;
    t.style.height = "auto";
    const s = getComputedStyle(t);
    const line = parseFloat(s.lineHeight) || 22;
    const pad = parseFloat(s.paddingTop) + parseFloat(s.paddingBottom);
    const tall = line * max + pad;
    t.style.height = `${Math.min(t.scrollHeight, tall)}px`;
    t.style.overflowY = t.scrollHeight > tall + 1 ? "auto" : "hidden";
  }, [value, max]);
  return <textarea ref={el} rows={1} className={className} aria-label={label} placeholder={placeholder} value={value} maxLength={most} readOnly={readOnly} dir="auto" autoComplete="off" onChange={(e) => onChange(e.target.value)} onKeyDown={onKeyDown} />;
}

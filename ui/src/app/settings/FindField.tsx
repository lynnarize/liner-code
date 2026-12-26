/* A field on top of a long list in a card, that finds in it: a tool's models, your projects, the agents of a registry. Escape clears it first. */
import { I } from "../icons";
import "./find-field.css";

export function FindField({ value, onChange, placeholder, label = placeholder }: { value: string; onChange: (v: string) => void; placeholder: string; label?: string }) {
  return (
    <div className="lc-st-in">
      <span className="lc-sb-find lc-st-find" role="search">
        <I.search size={16} />
        <input value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => e.key === "Escape" && value && (e.preventDefault(), onChange(""))} placeholder={placeholder} aria-label={label} spellCheck={false} />
      </span>
    </div>
  );
}

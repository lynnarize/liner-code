import type { Leaving as L } from "./inner";

/** Asked in place of an editor's own buttons when Escape, Back or Cancel would lose what was typed: Keep writing has the focus, as the safe way. */
export function Leaving({ of, what }: { of: L; what: string }) {
  return (
    <div className="lc-bs-acts" role="alertdialog" aria-label={`${what} isn't saved`}>
      <span className="lc-bs-ln">{what} isn't saved.</span>
      <span className="lc-grow" />
      <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={of.leave}>
        Don't save
      </button>
      <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" autoFocus onClick={of.stay}>
        Keep writing
      </button>
    </div>
  );
}

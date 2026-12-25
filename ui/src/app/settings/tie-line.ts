/*
  A setting's one line, tied to its control for a screen reader (aria-describedby): the control has the setting's name, and the line is what tells one switch from the next. Done once for every row there is
  (parts.tsx Row), whatever its control is, so no page has to remember it. No React here, so plain Node can test it.
*/
type Box = { querySelectorAll: (what: string) => Iterable<{ getAttribute: (name: string) => string | null; setAttribute: (name: string, value: string) => void; removeAttribute: (name: string) => void }> };

/** What a person works in a row. Not what only shows. */
const CONTROLS = [".lc-st-c button", ".lc-st-c input", ".lc-st-c textarea", ".lc-st-c select"].join(", ");

/** Ties the line `id` to the controls in `row`, or lets go of it when the row has none now. One that says its own description keeps it. */
export function tieLine(row: Box | null, id: string, has: boolean) {
  for (const el of row?.querySelectorAll(CONTROLS) ?? []) {
    const now = el.getAttribute("aria-describedby");
    if (has && now === null) el.setAttribute("aria-describedby", id);
    else if (!has && now === id) el.removeAttribute("aria-describedby");
  }
}

/*
  A message being changed in its place (Timeline.tsx, "Edit from here"), kept in the window's own storage as it is typed: the page may load
  again under it, in another language or by a reload, and the words come back in their box. One is enough, the last one typed in. A key in
  the words is never written down with them, as in a message box's draft.
*/
import { withoutKeys } from "../../../contracts/src/index.ts";
import { keptRead, keptWrite, type Store } from "./kept.ts";

const KEY = "lc:edit-message";
type Edit = { id: string; text: string };
const isEdit = (v: unknown): v is Edit | null => v === null || (typeof v === "object" && typeof (v as Edit).id === "string" && typeof (v as Edit).text === "string");

/** What was typed for this message, or null when it isn't being changed. */
export const editOf = (s: Store, id: string): string | null => {
  const v = keptRead<Edit | null>(s, KEY, null, isEdit);
  return v?.id === id ? v.text : null;
};
/** Keeps what is typed for a message; null lets go of it, and never of another message's. */
export function keepEdit(s: Store, id: string, text: string | null) {
  if (text === null && editOf(s, id) === null) return;
  keptWrite(s, KEY, text === null ? null : { id, text: withoutKeys(text) });
}

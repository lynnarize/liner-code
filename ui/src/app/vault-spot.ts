/*
  Asks the engine where words hold a value Vault keeps (vault.spot), which the window never has itself, and keeps what is found out of
  the drafts this window saves (Composer's keepDraft and stash, and here what was saved before the answer came).
*/
import { rpc } from "./engine";
import { cleanedStore, type Spot, typedKnown } from "./key-gate";

/** A value found in the words after a draft or a stash holding it was saved: out of what this window has saved, too. */
function forget(value: string) {
  try {
    for (const key of Object.keys(localStorage))
      if (key === "lc:drafts:v1" || key.startsWith("lc:stash")) {
        const saved = localStorage.getItem(key) ?? "";
        const clean = cleanedStore(saved, value);
        if (clean !== saved) localStorage.setItem(key, clean);
      }
  } catch {
    // Storage shut: nothing was saved in it either.
  }
}

/** Where a text holds a value Vault keeps, as the engine says; none when it doesn't answer. Each is remembered, for the drafts. */
export async function spotIn(text: string): Promise<Spot[]> {
  if (text.trim().length < 6) return [];
  const at = await rpc("vault.spot", { text }).catch(() => []);
  for (const k of at) {
    const value = text.slice(k.from, k.to);
    if (!k.name || typedKnown.has(value)) continue;
    typedKnown.add(value);
    forget(value);
  }
  return at;
}

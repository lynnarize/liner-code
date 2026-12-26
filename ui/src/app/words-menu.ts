/*
  What a right-click on words or in a field offers (WordsMenu.tsx draws it, in the app's one menu shape). The shell says what can be
  done (desktop/src/words-menu.ts); here it is put in groups, with the keys that do the same, and joined by what the place the words
  are in can do with them: ask about them, and find in it. No React, so plain Node can test it.
*/

/** What the shell tells of a right-click: where, and what to offer. */
export type WordsAsk = { id: number; x: number; y: number; field: boolean; cut: boolean; copy: boolean; paste: boolean; spell: string[]; learn: boolean; link: boolean; lookUp: boolean; inspect: boolean };
export type WordAct = "cut" | "copy" | "paste" | "selectAll" | "spell" | "learn" | "copyLink" | "lookUp" | "inspect";

/** A row: what the shell does (`act`), or what the place does (`here`). A spelling has no icon: a tick before it would say it is picked. `keys` as keymap.ts writes them; `off` for one that is there and can't be done now. */
export type WordsRow = { title: string; keys?: string; off?: boolean; icon?: "learn" | "cut" | "copy" | "paste" | "all" | "ask" | "find" | "link" | "book" | "inspect" } & ({ act: WordAct; at?: number } | { here: "ask" | "find" });

/** A part of the page whose words can be asked about, or searched: a session's chat. `holds` takes a node of the page, said as an object since this file is also read where there is no page. */
export type WordsPlace = { holds(node: object): boolean; ask?: (words: string) => void; find?: () => void };
const places = new Set<WordsPlace>();
/** Says what can be done with words picked in a part of the page, for as long as that part is there. */
export function wordsPlace(p: WordsPlace): () => void {
  places.add(p);
  return () => void places.delete(p);
}
export const placeOf = (node: object | null): WordsPlace | undefined => (node ? [...places].find((p) => p.holds(node)) : undefined);

/** The menu's groups, a line between each: how the word may be spelled, what to do with the text, what to do with it here, then the rest. None is empty. */
export function wordsGroups(ask: WordsAsk, place?: Pick<WordsPlace, "ask" | "find">): WordsRow[][] {
  const spelling: WordsRow[] = [...ask.spell.map((title, at): WordsRow => ({ title, act: "spell", at })), ...(ask.learn ? [{ title: "Add to the dictionary", icon: "learn", act: "learn" } as WordsRow] : [])];
  const text: WordsRow[] = ask.field
    ? [
        { title: "Cut", keys: "mod+x", icon: "cut", act: "cut", off: !ask.cut },
        { title: "Copy", keys: "mod+c", icon: "copy", act: "copy", off: !ask.copy },
        { title: "Paste", keys: "mod+v", icon: "paste", act: "paste", off: !ask.paste },
        { title: "Select all", keys: "mod+a", icon: "all", act: "selectAll" },
      ]
    : ask.copy
      ? [{ title: "Copy", keys: "mod+c", icon: "copy", act: "copy" }]
      : [];
  const here: WordsRow[] = !ask.field && ask.copy ? [...(place?.ask ? [{ title: "Ask about this", icon: "ask", here: "ask" } as WordsRow] : []), ...(place?.find ? [{ title: "Find", keys: "find", icon: "find", here: "find" } as WordsRow] : [])] : [];
  const rest: WordsRow[] = [...(ask.link ? [{ title: "Copy the link", icon: "link", act: "copyLink" } as WordsRow] : []), ...(ask.lookUp ? [{ title: "Look it up", icon: "book", act: "lookUp" } as WordsRow] : []), ...(ask.inspect ? [{ title: "Inspect", icon: "inspect", act: "inspect" } as WordsRow] : [])];
  // Words in the app: copying them and what to do with them here is one short list, as it reads.
  return [spelling, [...text, ...here], rest].filter((g) => g.length > 0);
}

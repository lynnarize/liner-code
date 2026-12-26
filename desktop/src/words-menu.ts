/*
  The right-click on words and on a field in the app's own page. The page draws that menu itself, in the shape of the app's other
  menus (ui/src/app/WordsMenu.tsx); what it can't do or know stays here: whether there is something to cut, copy or paste, how a
  misspelled word may be spelled, and the doing of it. So the page is told what to offer and never what is on the clipboard or in the
  dictionary, and it asks back by the number of the menu it was told of: one press for one right-click, of something that menu had.
  Only the window's own page is told. A page in the Browser panel, or a server's page in the window's frame, keeps the system's menu
  (main.ts), as does the app's page before it can draw one. Kept apart from main.ts (which starts Electron) so a plain test can run it.
*/

/** What a right-click finds: the parts of Electron's context-menu params that are used. */
export type Clicked = {
  x: number;
  y: number;
  frame: unknown;
  linkURL: string;
  isEditable: boolean;
  selectionText: string;
  misspelledWord: string;
  dictionarySuggestions: string[];
  editFlags: { canCut: boolean; canCopy: boolean; canPaste: boolean };
};
/** What the page is told: where the menu goes, in its own pixels, and what to offer. (The page's side of it: ui/src/app/words-menu.ts.) */
export type WordsAsk = { id: number; x: number; y: number; field: boolean; cut: boolean; copy: boolean; paste: boolean; spell: string[]; learn: boolean; link: boolean; lookUp: boolean; inspect: boolean };
export const WORD_ACTS = ["cut", "copy", "paste", "selectAll", "spell", "learn", "copyLink", "lookUp", "inspect"] as const;
export type WordAct = (typeof WORD_ACTS)[number];

/** What the menu does with a page: Electron's webContents, by the few of its methods that are used. */
export type Words = {
  readonly mainFrame: unknown;
  getZoomFactor(): number;
  send(channel: string, ...args: unknown[]): void;
  cut(): void;
  copy(): void;
  paste(): void;
  selectAll(): void;
  replaceMisspelling(word: string): void;
  showDefinitionForSelection(): void;
  inspectElement(x: number, y: number): void;
  session: { addWordToSpellCheckerDictionary(word: string): boolean };
};

/** A web address, or a mail address: what Copy the link may put on the clipboard. The app's own addresses on this computer hold nothing to share. */
const shares = (url: string) => /^(https?|mailto):/i.test(url) && !/^https?:\/\/(127\.0\.0\.1|\[::1\]|localhost)(:|\/|$)/i.test(url);

/** What to offer for a right-click, or null where there is nothing to do with it (the page's own chrome). */
export function askFor(p: Clicked, o: { id: number; isMac: boolean; inspect: boolean; zoom: number }): WordsAsk | null {
  const words = Boolean(p.selectionText.trim());
  const field = p.isEditable;
  const spelled = field && Boolean(p.misspelledWord);
  const link = shares(p.linkURL);
  if (!field && !words && !link && !o.inspect) return null;
  return {
    id: o.id,
    x: Math.round(p.x / (o.zoom || 1)),
    y: Math.round(p.y / (o.zoom || 1)),
    field,
    cut: field && p.editFlags.canCut,
    copy: field ? p.editFlags.canCopy : words,
    paste: field && p.editFlags.canPaste,
    spell: spelled ? p.dictionarySuggestions.slice(0, 5) : [],
    learn: spelled,
    link,
    lookUp: o.isMac && words,
    inspect: o.inspect,
  };
}

/** The menus asked of each window's page: whether it can draw them, and the one it was last told of, which it may act on once. */
export class WordsMenu<W extends Words> {
  private drawing = new WeakSet<W>();
  private last = new WeakMap<W, { ask: WordsAsk; p: Clicked }>();
  private n = 0;
  private o: { isMac: boolean; inspect: boolean; copyText: (text: string) => void };
  constructor(o: { isMac: boolean; inspect: boolean; copyText: (text: string) => void }) {
    this.o = o;
  }

  /** The page can draw the menu from now on, or no longer (another page is being loaded in its place). */
  draws(wc: W, on: boolean) {
    if (on) return void this.drawing.add(wc);
    this.drawing.delete(wc);
    this.last.delete(wc);
  }

  /** A right-click in this window: true once the page was told of it, and false where the system's menu should come up instead. */
  clicked(wc: W, p: Clicked): boolean {
    if (!this.drawing.has(wc) || !p.frame || p.frame !== wc.mainFrame) return false;
    const ask = askFor(p, { id: ++this.n, isMac: this.o.isMac, inspect: this.o.inspect, zoom: wc.getZoomFactor() });
    if (!ask) return true;
    this.last.set(wc, { ask, p });
    wc.send("liner:words", ask);
    return true;
  }

  /** What was picked in menu `id`: done once, and only what that menu offered. `at`: which of the spellings. */
  pick(wc: W, id: number, act: string, at = 0) {
    const was = this.last.get(wc);
    if (!was || was.ask.id !== id) return;
    this.last.delete(wc);
    const { ask, p } = was;
    if (act === "cut" && ask.cut) wc.cut();
    else if (act === "copy" && ask.copy) wc.copy();
    else if (act === "paste" && ask.paste) wc.paste();
    else if (act === "selectAll" && ask.field) wc.selectAll();
    else if (act === "spell" && ask.spell[at] !== undefined) wc.replaceMisspelling(ask.spell[at]);
    else if (act === "learn" && ask.learn) wc.session.addWordToSpellCheckerDictionary(p.misspelledWord);
    else if (act === "copyLink" && ask.link) this.o.copyText(p.linkURL.replace(/^mailto:/i, ""));
    else if (act === "lookUp" && ask.lookUp) wc.showDefinitionForSelection();
    else if (act === "inspect" && ask.inspect) wc.inspectElement(p.x, p.y);
  }
}

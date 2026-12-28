/*
  The first thing that runs on the phone's page. The code in the address is taken out of it before anything else, so it is in no history
  and on no picture of the screen for longer than that. Then the words: words are looked up as the files run, constants too, so their
  table is there before the rest of the page is read (ui/src/app/lang.ts). In English nothing is loaded for them.
*/
import { codeIn } from "./address.ts";

const scanned = codeIn(location.hash);
// The rest of the address goes with it: whatever was in it did its work on the way here.
if (scanned) history.replaceState(null, "", location.pathname);

/** What the Mac's app is in, as this phone last heard it; before that, the phone's own. */
const KEY = "lc-phone:language";
let language: string | null = null;
try {
  language = localStorage.getItem(KEY);
} catch {
  // Storage is shut: the phone's own language, each time.
}
const indonesian = language ? language === "id" : /^(?:id|in)\b/i.test(navigator.language);
if (indonesian) {
  document.documentElement.lang = "id";
  // Asked for, whether or not its table comes: a page that couldn't get it isn't loaded again and again for it.
  (globalThis as { __LC_LANG__?: string }).__LC_LANG__ = "id";
  try {
    (await import("virtual:phone-words")).put();
  } catch {
    // Without its table the page is in English.
  }
}
(await import("./main.tsx")).begin(scanned, KEY);
export {};

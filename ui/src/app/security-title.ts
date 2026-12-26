/*
  What a session of Liner Security is called on screen. The engine titles each in English as it makes it (contracts/src/security.ts scanName
  and fixName, engine/src/security-targets.ts), and Security's own pages name them by their scan or problem. Search, the Inbox, Settings
  and every other list show the session's title, so it is said as it comes into the window (engine.ts), and those agree. A session you
  renamed keeps your words. Apart from React and with no alias imports, so plain Node can test it (engine/test/lang-walk.test.ts).
*/
import type { Thread } from "../../../contracts/src/index.ts";
import { LANG, tr } from "./lang.ts";
import { inShapes } from "./shapes.ts";

const named = (what: string) => `Fix: ${what}`;
const fix = inShapes([
  [/^Fix: (#\S+)'s problems$/s, (pr) => `Fix: ${pr}'s problems`],
  [/^Fix: (.+)$/s, named],
]);
const asked = (what: string) => `Ask: ${what}`;
const ask = inShapes([[/^Ask: (.+)$/s, asked]]);
/** The session with the title it has on screen: the same one where nothing changes. */
export function titled(t: Thread): Thread {
  if (LANG === "en" || !t.security) return t;
  const title = t.security.kind === "scan" ? tr(t.title, "ScanRecord.title") : t.security.kind === "fix" ? fix(t.title) : ask(t.title);
  return title === t.title ? t : { ...t, title };
}
/** Whether a title is one the engine made for a fix, or for a question about a problem, in the language on screen or as it was written. */
export const isFixTitle = (title: string) => /^Fix:/.test(title) || title.startsWith(named("").trim());
export const isAskTitle = (title: string) => /^Ask:/.test(title) || title.startsWith(asked("").trim());

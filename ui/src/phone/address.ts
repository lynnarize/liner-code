/*
  What the page's address says. The picture on the Mac is an address with a code after `#`, which a
  browser keeps to itself: it is read once as the page starts and taken out of the address at once, so it stands in no history, no
  bookmark and no picture of the screen. After that the part behind `#` says which bot's chat is open, so Back goes from it to the list.
  Nothing here is shown, and nothing may be: this file is read before the page's words are there (start.ts). Plain Node can test it
  (engine/test/phone-page-rules.test.ts).
*/

/** The code, and the name of the computer that made it, when the link says one. Only what a code can be: the rest is no code of ours. */
export function codeIn(hash: string): { code: string; name?: string } | undefined {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const code = p.get("c") ?? "";
  if (!/^[A-Za-z0-9_-]{8,200}$/.test(code)) return undefined;
  // Anybody can write a link: the name is drawn as words and kept short.
  const name = clean(p.get("n") ?? "", 40);
  return { code, ...(name ? { name } : {}) };
}
/** A name on one line with nothing hidden in it. */
export const clean = (s: string, max: number) => [...s.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, " ").replace(/\s+/g, " ").trim()].slice(0, max).join("");

/** The bot whose chat the address opens. */
export const botIn = (hash: string): string | undefined => new URLSearchParams(hash.replace(/^#/, "")).get("bot") || undefined;
export const chatAddress = (bot: string) => `#bot=${encodeURIComponent(bot)}`;

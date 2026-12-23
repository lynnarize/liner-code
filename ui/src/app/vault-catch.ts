/*
  What the catch in the message box, and the one in front of every other box (key-gate.ts), say of the keys they found. No React, so
  node can test it (engine/test/vault-ui.test.ts).
*/
import { takesSecrets, type Thread } from "../../../contracts/src/index.ts";
import type { Held } from "./key-gate.ts";

/**
  Where the words go, for what is true of a secret there: a session whose tool takes secrets, one whose tool doesn't, a bot's own chat
  (which runs no commands; the work it starts does), a side chat, or a session on another computer.
*/
export type Where = "session" | "tool" | "bot" | "side" | "remote";

/** Where a thread's words go; a call that names none (a new session, a change asked in the Library) starts one of yours. */
export function whereOf<T extends Pick<Thread, "bot" | "sideOf" | "remote">>(t: T | undefined, tool: (t: T) => string): Where {
  if (!t) return "session";
  return t.remote ? "remote" : t.bot !== undefined ? "bot" : t.sideOf ? "side" : takesSecrets(tool(t)) ? "session" : "tool";
}

/** How much of a key still shows in the box, so the person knows which one it is. */
const SHOWN = 12;

export function catchWords(found: readonly Held[], o: { who: string; vault: boolean; where: Where }): { title: string; line: string; save?: string; covers: (text: string) => { from: number; to: number }[] } {
  const covers = (text: string) => found.map((k) => ({ from: k.to - k.from > SHOWN + 4 && !k.known && !text.slice(k.from, k.to).startsWith("-----") ? k.from + SHOWN : k.from, to: k.to }));
  // The engine couldn't look for values it keeps: said as it is, with nothing covered, since nothing was found.
  if (found.some((k) => k.known && !k.name)) return { title: "Vault couldn't check these words", line: "They may hold a secret it keeps. Nothing is sent until you choose.", covers: () => [] };
  const one = found.length === 1;
  const it = one ? "it" : "them";
  const known = found.length > 0 && found.every((k) => k.known);
  // A key kept elsewhere in Settings has no variable's name ("[OpenRouter key]"): it can only stay out or go.
  const named = found.every((k) => /^[A-Z]/.test(k.name));
  const names = [...new Set(found.map((k) => k.name.replace(/^\[|\]$/g, "")))];
  const title = known ? `That is ${named ? "" : "your "}${names.join(" and ")}${named ? " from your Vault" : ""}` : one ? `That looks like ${found[0]?.what ?? "a key"}` : `That holds ${found.length} keys`;
  const gets = { session: `${o.who} gets ${it} by name`, tool: `${o.who} can't take ${it} by name yet, but other tools can`, bot: `this chat runs no commands, but the work ${o.who} starts can ask for ${it} by name`, side: `a side chat gets no secrets, but your session beside it can have ${it} by name`, remote: `a session on another computer gets nothing from it, but your sessions here can` }[o.where];
  const instead = known ? (named ? ` Say ${one ? "its name" : "their names"} instead${o.where === "session" ? "" : `: ${gets}`}.` : "") : o.vault ? ` Put ${it} in your Vault instead: ${gets}.` : "";
  return {
    title,
    line: `Keys in a message stay in the chat history and go to the model.${instead} Nothing is sent until you choose.`,
    ...(!named ? {} : known ? { save: one ? `Use $${found[0].name}` : "Use their names" } : o.vault ? { save: one ? `Save as ${found[0].name}` : `Save ${found.length} in Vault` } : {}),
    covers,
  };
}

/*
  Changing the language (Settings › General, and the corner of the first-time setup). The engine keeps it, and every window of the app
  hears it from there and loads its page again in it: words are looked up as the files run, constants too, so nothing on a page is left
  in the other one. A page that loads again loses nothing by itself: what is typed in a message box is written down as it goes
  (Composer.tsx), where the window is stands in its own storage (App.tsx, face.ts), and the sessions run in the engine, which this
  doesn't touch. What isn't kept anywhere, that Settings was open and how far the setup had come, is left here for the page that follows.
*/
import { useEffect } from "react";
import { languageOf, type Language } from "@contracts";
import { bridge } from "./bridge";
import { rpc, rpcAt, useEngine } from "./engine";
import { ASKED } from "./lang.ts";
import { PLACE } from "./place.ts";

/** A copy of the engine's setting, for the first frame (ui/index.html): it is drawn before the engine has said anything. */
export const LANGUAGE_KEY = "lc:language";
const BACK_KEY = "lc:language-back";
/** How long what was left is good for: the page follows at once, and a window closed meanwhile starts as it always does. */
const BACK_MS = 60_000;

/** What the page that follows takes up again: Settings on its General page, or the setup with its step and what was picked in it. */
export type Back = { at: "settings" } | { at: "setup"; [part: string]: unknown };

/** Keeps the language for this app and lets every window follow. `back` is for this window's own next page. */
export async function chooseLanguage(to: Language, back: Back) {
  if (to === ASKED) return;
  try {
    sessionStorage.setItem(BACK_KEY, JSON.stringify({ ...back, till: Date.now() + BACK_MS }));
  } catch {
    // Without storage the window opens where it would after any reload.
  }
  try {
    await rpc("settings.save", { language: to });
  } catch (e) {
    leftOff();
    throw e;
  }
}

let left: Back | null | undefined;
/** What the last page left for this one: read once, then gone. */
export function leftOff(): Back | null {
  if (left !== undefined) return left;
  left = null;
  try {
    const kept = JSON.parse(sessionStorage.getItem(BACK_KEY) ?? "null") as (Back & { till?: number }) | null;
    sessionStorage.removeItem(BACK_KEY);
    if (kept && typeof kept === "object" && (kept.till ?? 0) > Date.now() && (kept.at === "settings" || kept.at === "setup")) left = kept;
  } catch {
    // Nothing kept, or not readable.
  }
  return left;
}

/** Keeps this window's copy, and says whether it holds: where storage is shut the page would load again for ever. */
function kept(to: Language): boolean {
  try {
    localStorage.setItem(LANGUAGE_KEY, to);
    return localStorage.getItem(LANGUAGE_KEY) === to;
  } catch {
    return false;
  }
}

const told = new Set<string>();
/** In every window of the app (window-start.ts): follows the language the engine has, and tells the shell which it is, for its menus. */
export function useLanguage() {
  // A server's page is a frame of this Mac's window and follows it, whatever that server's own setting is.
  const now = useEngine((s) => (s.ready && !PLACE ? languageOf(s.settings.language) : undefined));
  useEffect(() => {
    if (!now) return;
    if (now !== ASKED && kept(now)) return location.reload();
    bridge.language(now);
  }, [now]);
  // The bots on your servers write to you in it too, and to your phone (engine/src/say.ts): each server that can be reached is told, once in a window's life for each language.
  const up = useEngine((s) => (PLACE ? "" : Object.keys(s.serverLinks).filter((id) => s.serverLinks[id].state === "connected").join("\n")));
  useEffect(() => {
    if (!now || now !== ASKED) return;
    for (const id of up.split("\n").filter((x) => x && !told.has(x))) {
      told.add(id);
      void rpcAt(id, "settings.save", { language: now }).catch(() => told.delete(id));
    }
  }, [now, up]);
  useEffect(() => {
    if (left?.at !== "settings" && (left !== undefined || leftOff()?.at !== "settings")) return;
    // After the app's own listeners are there (App.tsx).
    const t = window.setTimeout(() => window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: "general" })), 0);
    return () => clearTimeout(t);
  }, []);
}

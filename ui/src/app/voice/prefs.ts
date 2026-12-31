/*
  How you talk to Liner Code: the language you speak, the ones you picked before, which microphone, and whether the button shows. Kept
  as lc:voice by this window, not by the engine: a microphone belongs to the computer you sit at, also while a server's page is open.
  Settings lies over a message box that stays, so both read it here and hear it change.
*/
import { useSyncExternalStore } from "react";
import { keptRead, keptWrite } from "../kept.ts";

/** `lang` and `langs` are the recognizer's codes (contracts/src/voice.ts). `mic`: a device's id, or "" for the system's own choice. */
export type VoicePrefs = { lang: string; langs: string[]; mic: string; button: boolean };
const KEY = "lc:voice";
const FIRST: VoicePrefs = { lang: "", langs: [], mic: "", button: true };
const isPrefs = (v: unknown): v is VoicePrefs => {
  const p = v as VoicePrefs | null;
  return typeof p === "object" && p !== null && typeof p.lang === "string" && Array.isArray(p.langs) && p.langs.every((l) => typeof l === "string") && typeof p.mic === "string" && typeof p.button === "boolean";
};

let now: VoicePrefs | undefined;
const hears = new Set<() => void>();
export const voicePrefs = () => (now ??= keptRead(localStorage, KEY, FIRST, isPrefs));

export function setVoicePrefs(patch: Partial<VoicePrefs>) {
  now = { ...voicePrefs(), ...patch };
  keptWrite(localStorage, KEY, now);
  for (const fn of [...hears]) fn();
}
/** The language you speak from now on, kept among those you picked. */
export const speak = (lang: string) => setVoicePrefs({ lang, langs: [...voicePrefs().langs.filter((l) => l !== lang), lang] });

function subscribe(fn: () => void) {
  // An event with no key: the whole store was cleared.
  const other = (e: StorageEvent) => (e.key === KEY || e.key === null) && ((now = undefined), fn());
  hears.add(fn);
  window.addEventListener("storage", other);
  return () => (hears.delete(fn), window.removeEventListener("storage", other));
}
export const useVoicePrefs = () => useSyncExternalStore(subscribe, voicePrefs, () => FIRST);

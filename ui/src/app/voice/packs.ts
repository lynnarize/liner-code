/*
  The languages kept on this computer (engine/src/voice.ts), always this Mac's own engine's, whichever this page talks to: the
  microphone is here. Asked for when something shows them, and again while one downloads.
*/
import { useSyncExternalStore } from "react";
import { packOf, type VoiceState } from "@contracts";
import { rpcMac } from "../engine";

let state: VoiceState | null = null;
const hears = new Set<() => void>();
let next: number | undefined;
/** How often a download's progress is asked for. */
const LOOK_MS = 250;

function take(s: VoiceState) {
  state = s;
  for (const fn of [...hears]) fn();
  window.clearTimeout(next);
  if (s.getting) next = window.setTimeout(() => void lookPacks().catch(() => take({ have: s.have, failed: { pack: s.getting!.pack, why: "The download was lost. Try again." } })), LOOK_MS);
  return s;
}
export const lookPacks = () => rpcMac("voice.state", {}).then(take);
export const getPack = (lang: string) => rpcMac("voice.get", { pack: packOf(lang)?.id ?? "" }).then(take);
export const cancelPack = () => rpcMac("voice.cancel", {}).then(take);
export const removePack = (pack: string) => rpcMac("voice.remove", { pack }).then(take);

const subscribe = (fn: () => void) => {
  hears.add(fn);
  if (!state) void lookPacks().catch(() => {});
  return () => void hears.delete(fn);
};
/** What is here, or null until the engine said. */
export const usePacks = () => useSyncExternalStore(subscribe, () => state, () => null);
/** Whether a language can be listened to now. */
export const ready = (s: VoiceState | null, lang: string) => Boolean(lang && s?.have.includes(packOf(lang)?.id ?? ""));

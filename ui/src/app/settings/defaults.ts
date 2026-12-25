/*
  The engine's own defaults, as it says them (settings.defaults), for the two things in Settings that go by them: the arrow beside the name of a
  setting that differs from its default, and Restore defaults in the bar. Nothing here is a copy of a default: a page reads a setting out of whole
  Settings with one function, and the same function read out of the defaults says what it would be untouched.
*/
import { useSyncExternalStore } from "react";
import type { Restored, RestoredSettings, Settings } from "@contracts";
import { rpc, useEngine } from "../engine";
import { fail, save } from "./shared";

let known: Settings | null = null;
let asked: Promise<void> | null = null;
const hear = new Set<() => void>();
const listen = (fn: () => void) => {
  hear.add(fn);
  // Asked once for the life of the page; one that failed (an older engine, a line that dropped) is asked again by the next to need it.
  asked ??= rpc("settings.defaults", {}).then(
    (d) => ((known = d), [...hear].forEach((f) => f())),
    () => void (asked = null),
  );
  return () => void hear.delete(fn);
};
/** The settings as the engine starts them, once it has said; null until then, and nothing is offered to be put back. */
export const useDefaults = () => useSyncExternalStore(listen, () => known);

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

export type Setting<T> = {
  value: T;
  /** Back to its default; there only while it differs from it. */
  back?: () => void;
  set: (value: T) => void;
};
/**
  One setting of the engine's: `keys` are the settings it is kept in, `read` how a page reads it out of all of them, and `write` what to save for a
  value (its one key, unless said). `read` is asked of the defaults too, so what is unset and what is set to the same thing read as one.
*/
export function useSetting<T>(keys: Restored | Restored[], read: (s: Settings) => T, write?: (value: T) => Partial<Settings>): Setting<T> {
  const list = Array.isArray(keys) ? keys : [keys];
  const now = useEngine((x) => x.settings);
  const first = useDefaults();
  const value = read(now);
  // One kept with others in a setting (a rule among the clean-up's, a bot's default) goes back by itself, written as any other value of it is;
  // what a default has no word for is unset by the engine.
  const back = (d: Settings) => {
    const patch = write ? write(read(d)) : Object.fromEntries(list.map((k) => [k, undefined]));
    const gone = Object.keys(patch).filter((k) => patch[k as keyof Settings] === undefined) as Restored[];
    if (gone.length) void rpc("settings.restore", { keys: gone }).catch(fail);
    if (gone.length < Object.keys(patch).length) save(patch);
  };
  return {
    value,
    ...(first && !same(value, read(first)) ? { back: () => back(first) } : {}),
    set: (v) => save(write ? write(v) : ({ [list[0]]: v } as Partial<Settings>)),
  };
}

/** These settings back to their defaults. Gives what they were, what they are now, and the way to undo it. */
export async function putBack(keys: readonly Restored[]): Promise<{ was: RestoredSettings; now: Partial<Settings>; undo: () => void }> {
  if (!keys.length) return { was: {}, now: {}, undo: () => {} };
  const now = known ?? (await rpc("settings.defaults", {}));
  const was = await rpc("settings.restore", { keys: [...keys] });
  return { was, now, undo: () => void rpc("settings.restore", { keys: [...keys], was }).catch(fail) };
}

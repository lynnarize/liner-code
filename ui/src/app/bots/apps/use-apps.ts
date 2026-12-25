/*
  Two things the list at the foot of the bots (AppsPill.tsx) and the pop-up that connects an app (Connect.tsx) both do: looking for an
  app by its name among all of Composio's, and saying who may use one.
*/
import { useRef, useState } from "react";
import { rpc, useEngine } from "../../engine";
import { flipBot, type App } from "./app-words";

export const wordsOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

type Look = { for: string; busy?: true; found?: App[]; error?: string };
/** What a look for these words came to, and the press that looks. Another word typed meanwhile, and what comes back for the first is dropped. */
export function useLook(q: string): { looked: Look | null; seek: () => void } {
  const [look, setLook] = useState<Look | null>(null);
  const looked = look?.for === q ? look : null;
  const seek = () => {
    if (looked?.busy) return;
    setLook({ for: q, busy: true });
    const put = (r: { found: App[] } | { error: string }) => setLook((l) => (l?.for === q ? { for: q, ...r } : l));
    void rpc("apps.look", { text: q }).then((r) => put({ found: r }), (e: unknown) => put({ error: wordsOf(e) }));
  };
  return { looked, seek };
}

/**
  Who may use an app, with what was pressed shown at once: two quick presses are two bots, the second counted from the first and not
  from what the engine said before it.
*/
export function useWho(slug: string, onError: (e: string | null) => void): { on: readonly string[]; flip: (id: string, yes: boolean) => void } {
  const app = useEngine((s) => s.apps.apps.find((a) => a.slug === slug));
  const [mine, setMine] = useState<string[] | null>(null);
  const going = useRef(0);
  const on = mine ?? app?.bots ?? [];
  const flip = (id: string, yes: boolean) => {
    const next = flipBot(on, id, yes);
    const n = ++going.current;
    setMine(next);
    onError(null);
    void rpc("apps.set", { slug, bots: next }).then(() => n === going.current && setMine(null), (e: unknown) => (setMine(null), onError(wordsOf(e))));
  };
  return { on, flip };
}

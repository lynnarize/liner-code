/*
  The Library's still pictures: a page in a file, and a design that draws itself by script, shown as the picture the desktop app
  took of it out of sight (desktop main.ts still) and the engine keeps (library.ts picture). A page's sealed frame loads nothing, so
  one that names three.js showed an empty sky there; let load, it would run in every preview at once. A picture does neither. It is
  asked for as its place comes into view, taken one at a time, and taken again only once what it shows may have changed.
*/
import { useEffect, useState } from "react";
import type { LibraryItem } from "@contracts";
import { bridge, isNative } from "./bridge";
import { rpc } from "./engine";

/** What to take: `part` and `url` for a design's frame, whose address the app has; a page's comes from the engine. */
export type StillOf = { kind: "page" | "design"; part?: string; url?: string; w: number; h: number };

/** The last picture of each, as a data: URL, so coming back to the list shows it at once; the oldest goes past KEEP. */
const kept = new Map<string, string>();
const KEEP = 24;
function keep(key: string, src: string) {
  kept.delete(key);
  kept.set(key, src);
  if (kept.size > KEEP) kept.delete(kept.keys().next().value!);
}
let last: Promise<unknown> = Promise.resolve();
/** One after another; one whose place left the view by its turn is passed over. */
function turn(wanted: () => boolean, f: () => Promise<void>) {
  const mine = last.then(() => (wanted() ? f() : undefined));
  last = mine.catch(() => {});
  return mine;
}
const jpeg = (data: string) => `data:image/jpeg;base64,${data}`;

/**
  The picture of `t` while `on` (in view, or opened). `none`: there is none to be had (not the desktop app, or it didn't draw), so
  its place shows what it did without one. The last picture stays while a newer one is taken.
*/
export function useStill(t: LibraryItem, of: StillOf | null, on: boolean): { src?: string; none?: boolean } {
  const key = of ? `${t.id}\n${of.part ?? ""}` : "";
  const [got, setGot] = useState<{ key: string; src?: string; none?: boolean }>({ key: "" });
  useEffect(() => {
    if (!of || !on) return;
    let live = true;
    const show = (src: string) => {
      keep(key, src);
      if (live) setGot({ key, src });
    };
    const part = of.part ? { part: of.part } : {};
    const look = async () => {
      const p = await rpc("library.picture", { id: t.id, ...part });
      if (p.data) show(jpeg(p.data));
      if (!p.stale) return;
      const url = of.url ?? p.url;
      if (!isNative() || !url) throw new Error();
      await turn(
        () => live,
        async () => {
          const { jpg, short } = await bridge.still(url, of.w, of.h, of.kind);
          show(jpeg(jpg));
          // One that lacks what the internet didn't bring is shown, and taken again the next time.
          if (!short) await rpc("library.pictured", { id: t.id, ...part, jpg, at: p.at });
        },
      );
    };
    look().catch(() => live && setGot((was) => (was.key === key && was.src ? was : { key, none: !kept.has(key) })));
    return () => void (live = false);
  }, [key, of?.url, of?.w, of?.h, t.at, on]);
  const src = got.key === key && got.src ? got.src : kept.get(key);
  return src ? { src } : { none: got.key === key && got.none };
}

/*
  What the window's glass shows, and the picture behind the session. The window is one glass frame
  (the sidebar and the gaps around the paper): with Vibrancy or Liquid Glass the desktop is behind
  it, and Clear to Tinted says how much of it comes through. The picture you chose in Settings,
  Appearance is the paper's alone, blurred under a white wash so the work stays easy to read; the
  sidebar never shows it. Pictures come from the engine as JPEGs and are kept as blob URLs for the
  life of the page; a picture of your own you replace is let go. A fetch that fails isn't kept, so
  it's asked again once the engine is back. Desktop, chosen in its place, has no picture: the window
  itself turns see-through and the ground and paper become tints (look.ts, applyLook; app.css).
*/
import { useEffect, useState, type CSSProperties } from "react";
import { rpc, useEngine } from "./engine";
import { onDesktop, readLook, type Look } from "./look";
import { samePicture } from "./motion.ts";

const urls = new Map<string, Promise<string | null>>();
let ownVersion = 0;

const toBlobUrl = (data: string, type: string) => {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes], { type }));
};

/** A picture's URL, fetched once per side (a dynamic wallpaper has a day and a night one). */
function backgroundUrl(id: string, dark: boolean) {
  const key = id === "own" ? `own:${ownVersion}` : `${id}:${dark ? "dark" : "light"}`;
  if (!urls.has(key)) urls.set(key, rpc("background.image", { id, dark }).then((r) => (r ? toBlobUrl(r.data, r.type) : null)).catch(() => (urls.delete(key), null)));
  return urls.get(key)!;
}

/** Your own picture changed: the next read fetches it again. */
export function ownChanged() {
  // The old one is never read again: its blob goes with it.
  const old = urls.get(`own:${ownVersion}`);
  urls.delete(`own:${ownVersion}`);
  void old?.then((u) => u && URL.revokeObjectURL(u));
  ownVersion++;
  window.dispatchEvent(new Event("lc:bg-own"));
}

export function useBackgroundUrl(id?: string) {
  const [url, setUrl] = useState<string | null>(null);
  // The theme the page is in now; the look changing re-renders whoever reads it.
  const dark = useLook() && document.documentElement.dataset.theme === "dark";
  const [v, setV] = useState(ownVersion);
  // Back from a reconnect: a picture whose fetch failed meanwhile is asked for again (a kept one is a free re-read).
  const connected = useEngine((s) => s.connected);
  useEffect(() => {
    const on = () => setV(ownVersion);
    window.addEventListener("lc:bg-own", on);
    return () => window.removeEventListener("lc:bg-own", on);
  }, []);
  useEffect(() => {
    // None and Desktop have no picture to fetch.
    if (!id || id === "none" || id === "desktop") return setUrl(null);
    let live = true;
    void backgroundUrl(id, dark).then((u) => live && setUrl(u));
    return () => {
      live = false;
    };
  }, [id, v, dark, connected]);
  return url;
}

/** The look as Settings changes it. */
export function useLook() {
  const [look, setLook] = useState<Look>(readLook);
  useEffect(() => {
    const on = (e: Event) => setLook((e as CustomEvent<Look>).detail);
    window.addEventListener("lc:look", on);
    return () => window.removeEventListener("lc:look", on);
  }, []);
  return look;
}

/** Says on <html> whether a picture is behind the session; the desktop behind the window is applyLook's (look.ts). */
export function Scene() {
  const look = useLook();
  const url = useBackgroundUrl(look.background);
  const desk = onDesktop(look);
  useEffect(() => {
    if (desk) return;
    // The session's own surfaces turn see-through only while a picture is behind them.
    if (url) document.documentElement.dataset.bg = "";
    else delete document.documentElement.dataset.bg;
  }, [url, desk]);
  return null;
}

/** The picture shown last, by its URL. The page is drawn anew between Home, a session and the rest, and its backdrop with it. */
let drawn: string | null = null;

/** Behind the session: the picture, blurred, under a wash of the ground. */
export function Backdrop() {
  const look = useLook();
  const url = useBackgroundUrl(look.background);
  const [last] = useState(() => drawn);
  useEffect(() => {
    if (url) drawn = url;
  }, [url]);
  if (!url) return null;
  return <div className="lc-bg" data-still={samePicture(last, url) || undefined} aria-hidden style={{ "--lc-bg": `url("${url}")`, "--lc-bg-blur": `${look.bgBlur ?? 28}px`, "--lc-bg-show": String(look.bgShow ?? 0.45) } as CSSProperties} />;
}

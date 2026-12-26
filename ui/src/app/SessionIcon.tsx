/*
  A session's own icon (Thread.icon): the picture where its row and its title show it, and the inside of the Edit icon list that picks
  one: eighteen icons in the colour picked, seven colours, and No icon.
*/
import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Thread } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "./engine";
import { I, SESSION_GLYPHS } from "./icons";
import { COLOR_WORDS, drawnIcon, ICON_WORDS, iconInk, iconMove, SESSION_COLORS, SESSION_ICONS, type SessionIconPick } from "./session-icon.ts";
import { Row, Sep } from "./ui";
import "./session-icon.css";

/** The session's icon in its colour; nothing when none is picked, or when it is one only a newer version knows. */
export function SessionIcon({ thread, size = 16 }: { thread: Thread; size?: number }): ReactNode {
  const icon = drawnIcon(thread.icon);
  if (!icon) return null;
  const Glyph = SESSION_GLYPHS[icon.name];
  return (
    <span className="lc-si" style={{ "--lc-si": iconInk(icon.color), width: size, height: size } as CSSProperties} aria-hidden>
      <Glyph size={size} />
    </span>
  );
}

/** The Edit icon list: an icon or a colour shows at once and leaves the list open, so both can be picked; No icon takes it away and closes. */
export function EditIconMenu({ thread: opened, close }: { thread: Thread; close: () => void }): ReactNode {
  // The session as it is now: the sidebar's menu holds the one it was opened on, and a second pick would put the first one's colour back.
  const thread = useEngine((s) => s.threads.find((t) => t.id === opened.id)) ?? opened;
  const now = drawnIcon(thread.icon);
  // The colour the icons are shown in: the session's own, or the one pressed before any icon is picked.
  const [ink, setInk] = useState(now?.color ?? SESSION_COLORS[0]);
  const color = now?.color ?? ink;
  const words = useId();
  // One stop for Tab, where the arrows last were: the icon it has, or the first, as the list opens.
  const list = useRef<HTMLDivElement>(null);
  const stops = () => [...(list.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
  const at = useRef(now ? SESSION_ICONS.indexOf(now.name) : 0);
  const stop = () => {
    const all = stops();
    at.current = Math.min(at.current, all.length - 1);
    all.forEach((b, i) => (b.tabIndex = i === at.current ? 0 : -1));
  };
  useLayoutEffect(stop);
  const pick = (icon: SessionIconPick | null) => void rpc("thread.update", { id: thread.id, icon }).catch((e: Error) => toast.error(e.message));
  return (
    <div
      ref={list}
      className="lc-si-menu"
      role="group"
      aria-labelledby={words}
      onFocus={(e) => {
        const i = stops().findIndex((b) => b === (e.target as Element));
        if (i >= 0) (at.current = i), stop();
      }}
      onKeyDown={(e) => {
        const all = stops();
        const to = iconMove(e.key, at.current, all.length - 1);
        if (to === undefined) return;
        // The menu's own ↑ and ↓ go one on and back, and its ← goes back a menu: here they are the grid's.
        e.preventDefault();
        e.stopPropagation();
        all[to]?.focus();
      }}
    >
      <span id={words} hidden>
        Edit icon
      </span>
      <div className="lc-si-grid" style={{ "--lc-si": iconInk(color) } as CSSProperties}>
        {SESSION_ICONS.map((name) => {
          const Glyph = SESSION_GLYPHS[name];
          return (
            <button key={name} type="button" role="menuitemradio" aria-checked={now?.name === name} data-autofocus={name === (now?.name ?? SESSION_ICONS[0]) || undefined} className="l-focus" aria-label={ICON_WORDS[name]} onClick={() => pick({ name, color })}>
              <Glyph size={18} />
            </button>
          );
        })}
      </div>
      <Sep />
      <div className="lc-si-colors">
        {SESSION_COLORS.map((c) => (
          <button key={c} type="button" role="menuitemradio" aria-checked={c === color} className="l-focus" aria-label={COLOR_WORDS[c]} style={{ "--lc-si": iconInk(c) } as CSSProperties} onClick={() => {
              setInk(c);
              if (now) pick({ name: now.name, color: c });
            }}
          >
            <i />
          </button>
        ))}
      </div>
      <Sep />
      <Row title="No icon" icon={<I.close size={16} />} disabled={!thread.icon} onPick={() => (close(), pick(null))} />
    </div>
  );
}

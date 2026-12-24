/*
  Telegram's own mark in its own colours, wherever the app speaks of it: the card that offers to connect, the pop-up's title and the
  row in a bot's settings. A logo, not an icon, so it isn't in icons.tsx, and its blue is the same in the dark and in the light.
*/
import { useId } from "react";

const PLANE =
  "M57.94 126.648q55.98-24.384 74.64-32.152c35.56-14.786 42.94-17.354 47.76-17.441c1.06-.017 3.42.245 4.96 1.49c1.28 1.05 1.64 2.47 1.82 3.467c.16.996.38 3.266.2 5.038c-1.92 20.24-10.26 69.356-14.5 92.026c-1.78 9.592-5.32 12.808-8.74 13.122c-7.44.684-13.08-4.912-20.28-9.63c-11.26-7.386-17.62-11.982-28.56-19.188c-12.64-8.328-4.44-12.906 2.76-20.386c1.88-1.958 34.64-31.748 35.26-34.45c.08-.338.16-1.598-.6-2.262c-.74-.666-1.84-.438-2.64-.258c-1.14.256-19.12 12.152-54 35.686c-5.1 3.508-9.72 5.218-13.88 5.128c-4.56-.098-13.36-2.584-19.9-4.708c-8-2.606-14.38-3.984-13.82-8.41c.28-2.304 3.46-4.662 9.52-7.072";

export function TelegramMark({ size = 16, className }: { size?: number; className?: string }) {
  // Two on one page each paint with their own gradient: a shared name goes with whichever of them leaves the page first.
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" aria-hidden focusable={false} className={className ? `lc-tgm ${className}` : "lc-tgm"} style={{ flex: "none", display: "block" }}>
      <defs>
        <linearGradient id={id} x1="50%" x2="50%" y1="0%" y2="100%">
          <stop offset="0%" stopColor="#2aabee" />
          <stop offset="100%" stopColor="#229ed9" />
        </linearGradient>
      </defs>
      {/* The plain blue after it is for the still picture a card leaves as it folds away, which has no names in it (leaving.tsx). */}
      <circle cx="128" cy="128" r="128" fill={`url(#${id}) #26a5e4`} />
      <path fill="#fff" d={PLANE} />
    </svg>
  );
}

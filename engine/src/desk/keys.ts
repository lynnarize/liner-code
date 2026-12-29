/*
  A key by the name a bot or a page gives it ("ctrl+l", "Enter"), as Chrome is told of one (Input.dispatchKeyEvent) and as a screen is
  (X's own numbers, over VNC).
*/
type Key = { key: string; code: string; n: number; x: number; text?: string };
const NAMED: Record<string, Key> = {};
const put = (names: string, k: Key) => names.split(" ").forEach((n) => (NAMED[n] = k));
put("enter return", { key: "Enter", code: "Enter", n: 13, x: 0xff0d, text: "\r" });
put("tab", { key: "Tab", code: "Tab", n: 9, x: 0xff09 });
put("escape esc", { key: "Escape", code: "Escape", n: 27, x: 0xff1b });
put("backspace", { key: "Backspace", code: "Backspace", n: 8, x: 0xff08 });
put("delete del", { key: "Delete", code: "Delete", n: 46, x: 0xffff });
put("space", { key: " ", code: "Space", n: 32, x: 0x20, text: " " });
put("home", { key: "Home", code: "Home", n: 36, x: 0xff50 });
put("end", { key: "End", code: "End", n: 35, x: 0xff57 });
put("pageup", { key: "PageUp", code: "PageUp", n: 33, x: 0xff55 });
put("pagedown", { key: "PageDown", code: "PageDown", n: 34, x: 0xff56 });
put("arrowleft left", { key: "ArrowLeft", code: "ArrowLeft", n: 37, x: 0xff51 });
put("arrowup up", { key: "ArrowUp", code: "ArrowUp", n: 38, x: 0xff52 });
put("arrowright right", { key: "ArrowRight", code: "ArrowRight", n: 39, x: 0xff53 });
put("arrowdown down", { key: "ArrowDown", code: "ArrowDown", n: 40, x: 0xff54 });
for (let i = 1; i <= 12; i++) put(`f${i}`, { key: `F${i}`, code: `F${i}`, n: 111 + i, x: 0xffbd + i });

const HELD: Record<string, { bit: number; key: string; code: string; n: number; x: number }> = {
  alt: { bit: 1, key: "Alt", code: "AltLeft", n: 18, x: 0xffe9 },
  ctrl: { bit: 2, key: "Control", code: "ControlLeft", n: 17, x: 0xffe3 },
  meta: { bit: 4, key: "Meta", code: "MetaLeft", n: 91, x: 0xffeb },
  shift: { bit: 8, key: "Shift", code: "ShiftLeft", n: 16, x: 0xffe1 },
};
const SAME: Record<string, string> = { control: "ctrl", cmd: "ctrl", command: "ctrl", option: "alt", super: "meta", win: "meta" };

export type Press = { held: (typeof HELD)[string][]; key: Key };

/** What X calls a letter: its own number for the first 256, else Unicode's with a mark on it. */
export const keysymOf = (ch: string) => {
  const c = ch.codePointAt(0)!;
  return c === 10 || c === 13 ? 0xff0d : c === 9 ? 0xff09 : c < 0x100 ? c : 0x1000000 + c;
};

/** "ctrl+shift+t" or "Enter" read; undefined when it isn't a key. */
export function pressOf(said: unknown): Press | undefined {
  const s = typeof said === "string" ? said.trim() : "";
  if (!s || s.length > 40) return undefined;
  const parts = s === "+" ? ["+"] : s.replace(/\+\+$/, "+plus").split("+").map((p) => p.trim());
  const last = parts.pop()!;
  const held = [...new Set(parts.map((p) => SAME[p.toLowerCase()] ?? p.toLowerCase()))].map((p) => HELD[p]);
  if (held.some((h) => !h)) return undefined;
  const named = NAMED[last.toLowerCase()];
  if (named) return { held, key: named };
  const ch = last === "plus" ? "+" : last;
  if ([...ch].length !== 1) return undefined;
  const up = ch.toUpperCase();
  const code = /[A-Z]/.test(up) ? `Key${up}` : /\d/.test(up) ? `Digit${up}` : "";
  return { held, key: { key: ch, code, n: /[A-Z0-9]/.test(up) ? up.charCodeAt(0) : 0, x: keysymOf(ch), ...(held.some((h) => h.bit !== 8) ? {} : { text: ch }) } };
}

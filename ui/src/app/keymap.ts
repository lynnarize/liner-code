/*
  Every shortcut in one place: what it does, its keys, and where it works. Your own come from
  Settings → Keyboard, written the way VS Code writes keybindings.json: an entry gives a command
  its keys in place of the defaults ({ "key": "mod+shift+n", "command": "new" }), "-new" takes
  its keys away, and `when` narrows where it works ("session", "composer", "!textInput",
  joined with &&). "mod" is ⌘ on a Mac and Ctrl elsewhere.

  Each part of the app asks `pressed(e)` (or `is(e, id)`) instead of reading keys itself, and
  the Mac app's menu takes the same keys, so a menu item and its shortcut never disagree.
*/
import { ROUTINES_ON, type KeyBinding } from "@contracts";
import { anyModal, MODAL, settingsOver } from "./menu-keys";

export type Command = { id: string; label: string; group: string; keys: string[]; when?: string };

const SURFACE_KEYS: [string, string, string][] = [
  ["session", "Session", "i"],
  ["side", "Side chat", "c"],
  ["browser", "Browser", "b"],
  ["design", "Design", "e"],
  ["terminal", "Terminal", "t"],
  ["files", "Files", "f"],
  ["changes", "Changes", "d"],
  ["pr", "Pull request", "p"],
  ["linked", "Linked pull requests", "l"],
  ["device", "Device", "m"],
  ["routines", "Routines", "r"],
  ["agents", "Agents", "a"],
].filter(([id]) => ROUTINES_ON || id !== "routines") as [string, string, string][];

/** What a surface key does where it no longer shows or hides a surface. */
const SURFACE_SAID: Record<string, string> = { session: "Fold or open the session's list", agents: "Open the agents", linked: "Pull request, with the project's pull requests to pick from" };

export const COMMANDS: Command[] = [
  { id: "new", label: "New (in Liner Design, a new design)", group: "Anywhere", keys: ["mod+n"] },
  { id: "commands", label: "Command menu: sessions, projects, everything", group: "Anywhere", keys: ["mod+k"] },
  { id: "settings", label: "Settings", group: "Anywhere", keys: ["mod+,"] },
  { id: "sidebar", label: "Show or hide the sidebar", group: "Anywhere", keys: ["mod+\\"] },
  { id: "usage", label: "Usage and cost", group: "Anywhere", keys: ["mod+shift+u"] },
  { id: "library", label: "Library: what your agents made, and back", group: "Anywhere", keys: ["mod+shift+o"] },
  { id: "open-project", label: "Add a project", group: "Anywhere", keys: ["mod+o"] },
  { id: "next-needs", label: "Next session that needs you", group: "Anywhere", keys: ["mod+alt+down"] },
  // ⌥⌘P: ⌘⇧P is the session's Pull request, which works in a bot's chat's place too.
  { id: "pause-bots", label: "Pause all bots, or resume them", group: "Anywhere", keys: ["mod+alt+p"] },
  // ⌥⌘E: ⌥⌘D is macOS's own (Dock hiding), ⌘⇧D is Changes; E is the Design surface's letter too.
  { id: "face", label: "Switch between Liner Code, Design and Security", group: "Anywhere", keys: ["mod+alt+e"] },
  // The window's areas: the sidebar, the thread, the composer, the panel.
  { id: "focus.next", label: "Move to the next area: sidebar, thread, composer, panel", group: "Anywhere", keys: ["f6"] },
  { id: "focus.prev", label: "Move to the area before", group: "Anywhere", keys: ["shift+f6"] },
  { id: "find", label: "Find in the session, in Changes, or in a file", group: "In a session", keys: ["mod+f"], when: "session || review" },
  // ⌘D, as terminals split; Liner Design has the same keys for Duplicate on its canvas, where no session splits.
  { id: "split", label: "Split right: a second session beside this one", group: "In a session", keys: ["mod+d"], when: "session" },
  // ⌥⌘\: the sidebar's ⌘\ with ⌥, for the panel on the other side (board 4 topic 3); nothing else used it.
  { id: "panel", label: "Show or hide the panel", group: "In a session", keys: ["mod+alt+\\"], when: "session" },
  // Linked pull requests went into Pull request's picker (2026-11-25): its key keeps its id, so a binding of yours still works, and opens that.
  // Session folds and opens the list at the page's right (OnSession.tsx), and Agents opens the agents: neither shows or hides a surface, and their keys say so.
  ...SURFACE_KEYS.map(([id, label, k]) => ({ id: `surface.${id}`, label: SURFACE_SAID[id] ?? `Show or hide ${label}`, group: "In a session", keys: [`mod+shift+${k}`], when: "session" })),
  { id: "stash", label: "Put the draft aside, or bring it back", group: "Writing a message", keys: ["mod+s"], when: "composer" },
  // ⌃ on a Mac too: ⌘⇧, and ⌘⇧. are taken in many apps, and nothing here held these. The picker needn't be open.
  { id: "effort.down", label: "Less effort: the model's level below", group: "Writing a message", keys: ["ctrl+shift+,"], when: "composer" },
  { id: "effort.up", label: "More effort: the model's level above", group: "Writing a message", keys: ["ctrl+shift+."], when: "composer" },
];

const mac = typeof navigator === "undefined" || /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
/** ⌘ on a Mac, Ctrl elsewhere, for the keys below. */
const MOD = mac ? "⌘" : "Ctrl";

/** Keys that are the app's behaviour rather than commands: shown, not changed. */
export const FIXED: { group: string; label: string; keys: string[] }[] = [
  { group: "Anywhere", label: "Open the first to ninth session in the sidebar", keys: [MOD, "1–9"] },
  { group: "Writing a message", label: "Send, or queue it while the agent works", keys: ["Enter"] },
  { group: "Writing a message", label: "Steer the running turn", keys: [MOD, "Enter"] },
  { group: "Writing a message", label: "On Home: start it in the background", keys: [MOD, "Enter"] },
  { group: "Writing a message", label: "A new line", keys: [mac ? "⇧" : "Shift", "Enter"] },
  { group: "Writing a message", label: "Your last messages", keys: ["↑", "↓"] },
  { group: "Writing a message", label: "Point at a file, a command, a skill", keys: ["@", "/", "$"] },
  { group: "When an agent asks", label: "Allow it, while the box is empty and you haven't typed for a moment", keys: ["Enter"] },
  { group: "When an agent asks", label: "Allow it, and the first thing it offers for the rest of the session", keys: [MOD, "Enter"] },
  { group: "When an agent asks", label: "Don't allow it: say what to do instead, or send it back", keys: ["Esc"] },
  { group: "When an agent asks", label: "Its answers by their letters, A first, while the keyboard is on the card", keys: ["A"] },
  { group: "In a session", label: "Rename it", keys: ["F2"] },
  { group: "In the sessions list", label: "Move between sessions", keys: ["↑", "↓"] },
  { group: "In the sessions list", label: "Pin, snooze, settle", keys: ["P", "S", "D"] },
  { group: "In the sessions list", label: "Rename", keys: ["F2"] },
  { group: "In Settings", label: "Back to sessions", keys: ["Esc"] },
  // The Mac app's File › Close Design, only while a design shows (desktop main.ts); Close Window is ⇧⌘W there.
  { group: "In Liner Design", label: "Close the design that shows: it stays in the sidebar", keys: [MOD, "W"] },
  { group: "In the Library", label: "Back to the list from a thing you opened", keys: ["Esc"] },
];

let mine: KeyBinding[] = [];
const listeners = new Set<() => void>();

/** Your bindings, from the engine's settings. A key you gave the old board of sessions (2026-12-15) goes to the Library, which has its key now. */
export function setBindings(list: KeyBinding[] | undefined) {
  mine = Array.isArray(list) ? list.map((b) => (b && typeof b.command === "string" && /^-?wall$/.test(b.command) ? { ...b, command: b.command.replace("wall", "library") } : b)) : [];
  for (const f of listeners) f();
}
export const onBindings = (f: () => void) => (listeners.add(f), () => void listeners.delete(f));

/** The keys a command answers to now, with where. */
export function bindingsOf(id: string): { key: string; when?: string }[] {
  const cmd = COMMANDS.find((c) => c.id === id);
  if (mine.some((b) => b.command === `-${id}`)) return mine.filter((b) => b.command === id).map((b) => ({ key: b.key, when: b.when ?? cmd?.when }));
  const own = mine.filter((b) => b.command === id);
  if (own.length) return own.map((b) => ({ key: b.key, when: b.when ?? cmd?.when }));
  return (cmd?.keys ?? []).map((key) => ({ key, when: cmd?.when }));
}

type Chord = { mod: boolean; ctrl: boolean; alt: boolean; shift: boolean; key: string };
const NAMES: Record<string, string> = { comma: ",", backslash: "\\", slash: "/", period: ".", space: " ", esc: "escape", return: "enter", plus: "+", up: "arrowup", down: "arrowdown", left: "arrowleft", right: "arrowright" };
const ARROWS: Record<string, string> = { arrowup: "↑", arrowdown: "↓", arrowleft: "←", arrowright: "→" };

export function parse(spec: string): Chord | null {
  const parts = spec.toLowerCase().replace(/\s+/g, "").split("+");
  // "mod++" is mod and the plus key.
  if (spec.endsWith("++")) parts.splice(parts.length - 2, 2, "+");
  const c: Chord = { mod: false, ctrl: false, alt: false, shift: false, key: "" };
  for (const p of parts) {
    if (p === "mod") c.mod = true;
    else if (p === "cmd" || p === "meta" || p === "⌘") mac ? (c.mod = true) : (c.ctrl = true);
    else if (p === "ctrl" || p === "control") mac ? (c.ctrl = true) : (c.mod = true);
    else if (p === "alt" || p === "option" || p === "opt") c.alt = true;
    else if (p === "shift") c.shift = true;
    else if (p) c.key = NAMES[p] ?? p;
  }
  return c.key ? c : null;
}

/** The key a press made, as a spec: what recording a shortcut writes down. */
export function specOf(e: KeyboardEvent): string | null {
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key.toLowerCase();
  if (["meta", "control", "shift", "alt", "os"].includes(key)) return null;
  const parts = [mac ? e.metaKey && "mod" : e.ctrlKey && "mod", mac && e.ctrlKey && "ctrl", e.altKey && "alt", e.shiftKey && "shift"].filter(Boolean) as string[];
  const named = Object.entries(NAMES).find(([, v]) => v === key)?.[0];
  const base = e.code.startsWith("Key") ? e.code.slice(3).toLowerCase() : e.code.startsWith("Digit") ? e.code.slice(5) : named ?? key;
  return [...parts, base].join("+");
}

/** The backslash by its place, as letters are: with ⌥ held a Mac types « for it, which no spec names (the panel's ⌥⌘\). */
const PLACES: Record<string, string> = { Backslash: "\\" };

/**
  The comma or full stop a press with ⇧ is, for a chord on one of them: with ⇧ held they type < and > (on a French keyboard the
  comma's key types a full stop, which would be the other chord), so they are read by their place; on Dvorak, where they sit on
  letter keys, by the < or > they type.
*/
export function shiftedMark(e: Pick<KeyboardEvent, "shiftKey" | "code" | "key">): string | undefined {
  if (!e.shiftKey) return undefined;
  if (e.code === "Comma") return ",";
  if (e.code === "Period") return ".";
  return e.key === "<" ? "," : e.key === ">" ? "." : undefined;
}

function same(e: KeyboardEvent, c: Chord) {
  const mod = mac ? e.metaKey : e.ctrlKey;
  if (mod !== c.mod || e.altKey !== c.alt || e.shiftKey !== c.shift || (mac && e.ctrlKey !== c.ctrl)) return false;
  const mark = c.key === "," || c.key === "." ? shiftedMark(e) : undefined;
  if (mark) return mark === c.key;
  // Letters by their place on the keyboard, so ⌥ and other layouts still match.
  const k = e.code.startsWith("Key") ? e.code.slice(3).toLowerCase() : e.code.startsWith("Digit") ? e.code.slice(5) : (PLACES[e.code] ?? e.key.toLowerCase());
  return k === c.key || e.key.toLowerCase() === c.key;
}

/** Where the press happened, for `when`. */
function context(e: KeyboardEvent) {
  const t = e.target instanceof Element ? e.target : null;
  const rv = document.querySelector(".lc-panel:not([data-leaving]) .lc-surface:not([hidden]) .lc-rv");
  // Settings opens over the session as a pop-up, and the session stays under it: its keys wait, as when Settings was a page.
  const over = settingsOver(t, document);
  // A dialog (⌘K, a sheet, a pop-up) holds the keys, as it does for the app's own (App.tsx hasOpenModal): ⌘⇧D under ⌘K
  // would open Changes behind it.
  const modal = anyModal(document.querySelectorAll(MODAL));
  return {
    session: !over && !modal && Boolean(document.querySelector(".lc-session")),
    review: !over && !modal && Boolean(rv && !rv.closest("[hidden]")),
    settings: Boolean(document.querySelector(".lc-st-side")),
    composer: Boolean(t?.closest(".lc-composer")),
    textInput: Boolean(t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || (t as HTMLElement).isContentEditable)),
  } as Record<string, boolean>;
}

export function holds(when: string | undefined, e: KeyboardEvent) {
  if (!when?.trim()) return true;
  const ctx = context(e);
  return when.split("||").some((any) =>
    any.split("&&").every((part) => {
      const p = part.trim();
      const not = p.startsWith("!");
      const v = Boolean(ctx[not ? p.slice(1) : p]);
      return not ? !v : v;
    }),
  );
}

/** Is this press these keys ("mod+shift+1"), whatever command they're for? */
export function matches(e: KeyboardEvent, spec: string) {
  const c = parse(spec);
  return c ? same(e, c) : false;
}
/** The command already on these keys, if any: for saying so when you give them to something else. */
export const commandOn = (spec: string) => COMMANDS.find((c) => bindingsOf(c.id).some((b) => b.key === spec));

/** Is this press the command's shortcut, here? */
export function is(e: KeyboardEvent, id: string) {
  return bindingsOf(id).some((b) => {
    const c = parse(b.key);
    return c ? same(e, c) && holds(b.when, e) : false;
  });
}

/** Which command this press is, if any. */
export function pressed(e: KeyboardEvent, among: string[] = COMMANDS.map((c) => c.id)) {
  return among.find((id) => is(e, id));
}

/** "mod+shift+u" → ⌘ ⇧ U, for showing. */
export function glyphs(spec: string): string[] {
  const c = parse(spec);
  if (!c) return [spec];
  const key = c.key === " " ? "Space" : c.key === "enter" ? "Enter" : c.key === "escape" ? "Esc" : ARROWS[c.key] ? ARROWS[c.key] : c.key.length === 1 ? c.key.toUpperCase() : c.key.charAt(0).toUpperCase() + c.key.slice(1);
  // Elsewhere in the order Windows writes them: Ctrl, Alt, Shift.
  if (!mac) return [(c.mod || c.ctrl) && "Ctrl", c.alt && "Alt", c.shift && "Shift", key].filter(Boolean) as string[];
  return [c.ctrl && "⌃", c.alt && "⌥", c.shift && "⇧", c.mod && "⌘", key].filter(Boolean) as string[];
}
export const shortcutOf = (id: string) => {
  const b = bindingsOf(id)[0];
  return b ? glyphs(b.key) : undefined;
};

/** Reads a keybindings JSON (comments and trailing commas allowed), or says what's wrong. */
export function readBindings(text: string): { list?: KeyBinding[]; error?: string } {
  const clean = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'])\/\/.*$/gm, "$1").replace(/,\s*([\]}])/g, "$1").trim();
  if (!clean) return { list: [] };
  let v: unknown;
  try {
    v = JSON.parse(clean);
  } catch (e) {
    return { error: `That isn't JSON yet: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (!Array.isArray(v)) return { error: "Write a list: [ { \"key\": \"mod+shift+n\", \"command\": \"new\" } ]" };
  const ids = new Set(COMMANDS.map((c) => c.id));
  for (const [i, b] of v.entries()) {
    const x = b as Partial<KeyBinding>;
    if (!x || typeof x.command !== "string") return { error: `Entry ${i + 1} needs a "command".` };
    if (!ids.has(x.command.replace(/^-/, ""))) return { error: `Entry ${i + 1}: there's no command "${x.command.replace(/^-/, "")}". Every command and its id is listed above.` };
    if (!x.command.startsWith("-") && (typeof x.key !== "string" || !parse(x.key))) return { error: `Entry ${i + 1} needs a "key", like "mod+shift+n".` };
    if (x.when !== undefined && typeof x.when !== "string") return { error: `Entry ${i + 1}: "when" is words, like "session".` };
  }
  return { list: v as KeyBinding[] };
}

/** Commands whose keys the Mac app's menu also holds, with their keys now (empty: none). */
export const MENU_COMMANDS = ["new", "commands", "settings", "sidebar", "usage", "library", "open-project", "next-needs", "focus.next", "focus.prev"];
export const menuKeys = () => Object.fromEntries(MENU_COMMANDS.map((id) => [id, bindingsOf(id)[0]?.key ?? ""]));

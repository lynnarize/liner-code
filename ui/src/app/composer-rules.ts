/*
  Rules of the message box (Composer.tsx) that decide between two boxes on one screen: a session's own and its side
  chat's (SideChat.tsx), and what its lists, keys and pastes do. No React here, so plain Node can test them
  (engine/test/reviewed-faults.test.ts, engine/test/composer-keys.test.ts).
*/

import { COLD_TOKENS } from "../../../contracts/src/index.ts";

/** Where the focus is as a box sees it: in its own box, in another message box, or in neither. */
export type BoxFocus = "mine" | "other" | "none";

/**
  Whether this box answers ⌘⇧Enter (send the first queued message now). Every box on the screen hears the key, so only
  one may: the box that holds the focus, else, with the focus in no box, the session's own one, never a side chat's.
*/
export const steersHere = (focus: BoxFocus, aside: boolean) => focus === "mine" || (focus === "none" && !aside);

/** Where ⌘S keeps a box's drafts: the project's own list for its sessions, and one apart for its side chats, so neither brings back the other's. */
export const stashKeyOf = (projectId: string, aside: boolean) => (aside ? `lc:stash-side:${projectId}` : `lc:stash:${projectId}`);

/**
  How a box asks the engine for its "/" and "$" lists, and the key the answer is kept under. The engine answers per thread
  (a side chat or a scan has no /teamwork or /swarm), and a session's box and its side chat are up at once on one tool, so
  the key holds the thread and the side; a side chat says it takes no team, since before its first turn it has no thread.
*/
export const commandsAsk = (projectId: string, agent: string, threadId: string | undefined, aside: boolean) => ({
  key: `${projectId}|${agent}|${threadId ?? ""}|${aside ? "side" : ""}`,
  ask: aside ? { projectId, agent, threadId, team: false } : { projectId, agent, threadId },
});

/**
  The icon a command's row carries in the "/" list, one on each row: Liner Code's own by what
  they do, the tools' common ones by their names, and the slash for any other (a command a tool or you added).
  Names of icons in icons.tsx `I`.
*/
const COMMAND_ICONS: Record<string, string> = {
  goal: "target", teamwork: "agents", swarm: "fanout", reviewer: "eye", pr: "pr",
  compact: "shrink", init: "notes", review: "verified", "security-review": "shield", plan: "list", model: "cube", clear: "undo",
  help: "info", status: "info", cost: "usage", usage: "usage", memory: "notes", config: "settings", settings: "settings",
  mcp: "plug", agents: "agents", resume: "carry", login: "lock", logout: "lock", permissions: "lock", approvals: "lock",
  doctor: "flask", bug: "alert", feedback: "comment", hooks: "flow", "add-dir": "folderPlus", export: "download",
  keybindings: "keyboard", vim: "keyboard", "terminal-setup": "terminal", ide: "code", "pr-comments": "comment",
  browser: "globe", schedule: "calendar", loop: "rotate", fork: "fork", rename: "edit", diff: "changes", mention: "file",
  new: "compose", quit: "close", exit: "close", skills: "notes", context: "layers", rewind: "back", undo: "undo",
};
export const commandIconOf = (name: string) => COMMAND_ICONS[name.toLowerCase()] ?? "slash";

/**
  Whether a session's tool takes /compact. Every tool does now: the engine runs the tool's own compact where it has one and
  compacts in Liner Code where it has none (runtime.ts COMPACT). Only the Demo is left out, which is handed the words as
  they are and would answer them as a message.
*/
export const compactsOn = (provider: string) => provider.split(".")[0] !== "demo";

/**
  The Compact button beside "N% of context" under a session's box: there once the context holds something on a tool that
  compacts, and not pressable while a turn runs or a press of it is still on its way (DetailsParts.tsx useCompact), since a
  second /compact would sum up what was just summed up.
*/
export const compactButton = (o: { provider: string; contextTokens?: number; running: boolean; compacting: boolean }) => ({
  shown: compactsOn(o.provider) && (o.contextTokens ?? 0) > 0,
  disabled: o.running || o.compacting,
});

/**
  How full the context must be, in percent, before the line under a session's box says so (the owner, 2026-12-06): below it
  the context is the session card's to say, and from it the line shows the share in amber, its pop-up holding Compact.
*/
export const CONTEXT_WARN = 75;
export const contextWarns = (pct: number | undefined) => pct !== undefined && pct >= CONTEXT_WARN;

/** A long thread past its cache: the next message is read again at full price, so the box offers to compact. How long is one word for the app and the engine, which may compact one ahead of time (engine/src/compact-ahead.ts). */
export { COLD_TOKENS };
/**
  Whether the box offers "Compact now" because the cache has run out on a long thread: past the cache's end, a thread over
  COLD_TOKENS, on any tool that compacts, and not once you dismissed it for this cache. Nor where the session was moved to another
  tool since (`saved`, the session it would go on with, is another's): the next message hands that one a note, and nothing long is read again.
*/
export const coldCompact = (o: { provider: string; saved?: string; cacheUntil?: number; seen?: number; now: number; contextTokens?: number }) =>
  compactsOn(o.provider) && (!o.saved || o.saved.startsWith(`${o.provider}:`)) && o.cacheUntil !== undefined && o.seen !== o.cacheUntil && o.now > o.cacheUntil && (o.contextTokens ?? 0) > COLD_TOKENS;

/**
  Whether the box may offer it at all: not in a paused bot's chat, which runs nothing, nor while a turn is open and waits on the person
  (its newest mark still says running), where nothing can be compacted under it. A question left with no turn open is no hindrance.
*/
export const coldHere = (o: { paused?: boolean; status?: string; mark?: string }) => !o.paused && o.status !== "running" && !(o.status === "waiting" && o.mark === "running");

/** The list a word in the box opens: `/` commands, `@` files, `$` skills, `#` pull requests. */
export type MentionKind = "@" | "/" | "$" | "#";

const AMOUNT = String.raw`[0-9][0-9,._]*(?:[kKmMbBtT]|[eE][0-9]+)?`;
const AMOUNT_QUERY = new RegExp(String.raw`^\.?${AMOUNT}(?:[-–]\p{Sc}?(?:${AMOUNT})?)?[+%]?(?:\/[A-Za-z]*)?[.,;:!?)]*$`, "u");
/**
  `$5`, `$12.50`, `$10k`, `$5-10` and `$20/month` are money, not skills. Half-typed ones (`$5-`, `$20/`) count too, so the
  list doesn't flash open on the way to a price.
*/
export const isAmountQuery = (query: string) => AMOUNT_QUERY.test(query);
/** `$PATH`, `$HOME`, `$GITHUB_TOKEN`: a shell's variable in capitals, never a skill, whose names are lower case. */
export const isEnvName = (query: string) => /^[A-Z][A-Z0-9_]*$/.test(query);

/**
  The list the text before the caret opens, if any: a command only at the very start; a file, skill or #PR anywhere after
  a space. `start` is where its `/`, `@`, `$` or `#` stands. A price or a shell variable after `$` opens nothing, or Enter
  would put a skill in the message instead of sending it.
*/
export function mentionAt(before: string): { start: number; query: string; kind: MentionKind } | null {
  const slash = /^\/([\w:.-]*)$/.exec(before);
  if (slash) return { start: 0, query: slash[1], kind: "/" };
  // A bot's name can have letters of any script, and stand in a bracket or a quote.
  const at = /(^|\s)([@$#])([\w./:-]*)$/.exec(before) ?? /(^|[\s([{"'“‘«])(@)([\p{L}\p{M}\p{N}_./:-]*)$/u.exec(before);
  if (!at) return null;
  const kind = at[2] as MentionKind;
  if (kind === "$" && (isAmountQuery(at[3]) || isEnvName(at[3]))) return null;
  return { start: before.length - at[3].length - 1, query: at[3], kind };
}

/**
  The skills `$query` offers: those whose name starts with it, or whose own name after a plugin's `plugin:` does. Matching
  anywhere in the name or description offered a skill for nearly any word, which Enter then took. The exact name comes first.
*/
export function skillsFor<T extends { name: string }>(skills: readonly T[], query: string): T[] {
  const q = query.toLowerCase();
  const fits = (name: string) => {
    const n = name.toLowerCase();
    return n.startsWith(q) || n.slice(n.lastIndexOf(":") + 1).startsWith(q);
  };
  const exact = (x: T) => (x.name.toLowerCase() === q ? 0 : 1);
  return skills.filter((x) => fits(x.name)).sort((a, b) => exact(a) - exact(b));
}

/**
  The row Enter picks in an open list, or -1 when Enter sends instead. In the `$` list a row is picked only once you moved
  in it with ↑, ↓ or the pointer, or when what you typed is a skill's whole name: a word that merely starts like one is sent
  as you wrote it. The other lists pick their lit row, as they always did: there a pick is what
  the `/`, `@` or `#` was typed for.
*/
export function enterRow(o: { kind: MentionKind; moved: boolean; query: string; rows: readonly { key: string }[]; hl: number }): number {
  if (!o.rows.length) return -1;
  if (o.kind !== "$" || o.moved) return Math.min(o.hl, o.rows.length - 1);
  const q = o.query.toLowerCase();
  return q ? o.rows.findIndex((r) => r.key.toLowerCase() === q) : -1;
}

/** The row Tab picks: Enter's, else the first. Tab sends nothing, so it always completes, as it did before Enter waited. */
export function tabRow(o: Parameters<typeof enterRow>[0]): number {
  const at = enterRow(o);
  return at >= 0 ? at : o.rows.length ? 0 : -1;
}

/** The row ↑ or ↓ lights next, from the one Enter would pick (enterRow), or from the list's end when there is none. */
export const stepRow = (from: number, down: boolean, count: number) => (from < 0 ? (down ? 0 : count - 1) : (from + (down ? 1 : count - 1)) % count);

/** Whether a page of HTML on the clipboard is a picture and nothing else: what a browser's Copy Image puts there. */
export function htmlIsOnlyImage(html: string) {
  if (!/<img\b/i.test(html)) return false;
  const text = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|head|title)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;|&#160;/gi, " ");
  return text.trim() === "";
}

/**
  Whether a paste into the box attaches the clipboard's files instead of pasting its text. Word, Excel, PowerPoint,
  Keynote, Pages and Numbers put a picture of what you copied beside its text: that text is what you meant, so text wins.
  The files win when there is no text (a screenshot), when the text is only the files' names (a copy in the Finder), or
  when the HTML beside them is a lone picture (a browser's Copy Image, which adds the picture's address as text).
  Paste and Match Style (⇧⌘V) never gets here with files: Chromium hands that paste its plain text alone.
*/
export function pasteAttaches(o: { files: readonly { name: string }[]; plain: string; html: string }) {
  if (!o.files.length) return false;
  // The Finder can part several names with a bare \r, an old Mac line end.
  const lines = o.plain.split(/\r\n|\r|\n/).filter((l) => l.trim() !== "");
  if (!lines.length) return true;
  const names = new Set(o.files.map((f) => f.name));
  if (lines.every((l) => names.has(l.trim()))) return true;
  return htmlIsOnlyImage(o.html);
}

/**
  The one-line box (the redesign, 2026-12-22): in a session, a bot's chat and a group chat the box is one row 52 high, the +,
  your words, who works, the permissions and Send, while what you wrote fits on it. Under BOX_MIN across, that row has no
  room for words, so the box is tall: the words over the controls, as it is everywhere else.
*/
export const BOX_MIN = 480;
/** The same for a bot's box, whose row is only the + and Send beside the words. */
export const BOX_MIN_BOT = 300;
/** The room the words keep on the one line, in px: the controls beside them give way before they are left with less (Composer.tsx useTrayFit). */
export const BOX_WORDS = 200;
/** What of the measured room is left free, in px: a caret's width, and what a canvas and the page may differ by over a line. */
const BOX_SLACK = 6;
/**
  Whether the box is tall now. `was`: whether it was. Files, a queued message being edited or a narrow box make it tall
  whatever is written; so do a new line and words wider than their room (`words` and `room` in px). Once tall it stays so
  until it is empty again, so it never flips back and forth as you type and delete at the edge. A width or a room of 0 is
  one not known yet (a hidden view) and decides nothing. `hint` is the message suggested in the empty box, which you read
  before you take it: it is held to the same room (`words` is then its width), while the box's usual grey words never are.
*/
export function boxTall(was: boolean, o: { text: string; hint?: string; files: number; editing: boolean; width: number; words: number; room: number; bot?: boolean }): boolean {
  if (o.files > 0 || o.editing) return true;
  if (o.width > 0 && o.width < (o.bot ? BOX_MIN_BOT : BOX_MIN)) return true;
  const shown = o.text || o.hint;
  if (!shown) return false;
  return (was && Boolean(o.text)) || /[\r\n]/.test(shown) || (o.room > 0 && o.words > o.room - BOX_SLACK);
}

type Turning = { dataset: Record<string, string | undefined>; offsetHeight: number; animate(frames: { height: string }[], o: { duration: number; easing: string }): { cancel(): void; onfinish: unknown; oncancel: unknown } };
/**
  The box's height on its way between one line and tall. While it moves the box is marked data-turning, which cuts what is
  inside to it (app.css), the lists over it too, so the mark must never outlive the way: a way cut short says nothing when it
  ends, so whoever stops it takes the mark off as well. One per box.
*/
export function boxTurn() {
  let now: { box: Turning; way: ReturnType<Turning["animate"]> } | null = null;
  const stop = () => {
    const was = now;
    now = null;
    if (!was) return;
    delete was.box.dataset.turning;
    was.way.cancel();
  };
  /** From the height it had to the one it has now, which is read once a way still running is off it. */
  const start = (box: Turning, from: number, easing: string) => {
    stop();
    const to = box.offsetHeight;
    if (!from || Math.abs(to - from) < 1) return;
    const way = box.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: to > from ? 200 : 160, easing });
    box.dataset.turning = "";
    now = { box, way };
    way.onfinish = way.oncancel = () => {
      if (now?.way === way) stop();
    };
  };
  return { start, stop };
}

/** What a key pressed in the message box does to the chat above it. */
export type ChatScroll = "page-up" | "page-down" | "top" | "end";
/**
  PageUp and PageDown scroll the chat from the box, unless the box itself still has a page to go that way. Home and End
  go to the chat's top or end only from the box's own start or end with nothing selected, so in a draft they still move
  the caret first. With a modifier they stay the box's (⇧ selects, ⌘ and ⌃ move by the whole text), and so do keys while
  an input method composes.
*/
export function chatScrollKey(e: { key: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; composing: boolean; defaultPrevented: boolean }, box: { selectionStart: number; selectionEnd: number; length: number; scrollTop: number; scrollHeight: number; clientHeight: number }): ChatScroll | null {
  if (e.composing || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null;
  const collapsed = box.selectionStart === box.selectionEnd;
  if (e.key === "Home") return collapsed && box.selectionStart === 0 ? "top" : null;
  if (e.key === "End") return collapsed && box.selectionEnd === box.length ? "end" : null;
  const room = box.scrollHeight - box.clientHeight;
  if (e.key === "PageUp") return box.scrollTop > 1 ? null : "page-up";
  if (e.key === "PageDown") return box.scrollTop < room - 1 ? null : "page-down";
  return null;
}

/**
  The message the session's tool suggests you send next (Thread.suggestion), as the empty box shows it in place of its usual
  grey words: only in a session's own box, empty, with no turn running, no ask up and no queued message being edited. Typing
  anything hides it, as any placeholder goes.
*/
export function suggestionShown(o: { suggestion?: string; text: string; running: boolean; ask: boolean; editing: boolean; aside: boolean }): string | undefined {
  const s = o.suggestion?.trim();
  return s && !o.text && !o.running && !o.ask && !o.editing && !o.aside ? s : undefined;
}

/** Whether a key in the empty box takes the suggestion it shows in as your words: Tab, or → at the end of the box, with no modifier. */
export const takesSuggestion = (e: { key: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }, shown: string | undefined) =>
  Boolean(shown) && (e.key === "Tab" || e.key === "ArrowRight") && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;

/*
  The words and keys of the ask at the composer (Ask.tsx), kept apart from React so they can be
  read and checked on their own: how a command is cut into rows, what in a row is marked, and what
  Enter and Esc do while an ask is up.
*/
import type { ApprovalGrant } from "../../../contracts/src/index.ts";

/**
  A command cut into rows, a step each, for showing only: what runs is always the command as the
  agent wrote it. It is cut outside quotes, `$(…)` and backticks: after a new line and after `;`
  (which stays at the end of its row, as it reads in a script), and before `&&`, `||`, `|` and a
  `do`, `done`, `then`, `else` or `fi` where a command would start (each starts the row it cuts).
  `2>&1` and `>|` aren't cuts. Joining the rows gives the command back, apart from the white space
  at a cut; rows inside `do … done` and `then … fi` are indented two spaces a level.
*/
export function rowsOf(command: string): string[] {
  const starts: number[] = [0];
  const cut = (at: number) => {
    const last = starts[starts.length - 1];
    // Only white space since the last cut: that row would be empty, so the cut moves here.
    if (!command.slice(last, at).trim()) starts[starts.length - 1] = at;
    else starts.push(at);
  };
  const stack: string[] = [];
  let atCommand = true;
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    const top = stack[stack.length - 1];
    if (top === "'") {
      if (c === "'") stack.pop();
      continue;
    }
    if (top === "`") {
      if (c === "\\") i++;
      else if (c === "`") stack.pop();
      continue;
    }
    if (c === "\\") {
      i++;
      atCommand = false;
      continue;
    }
    if (top === '"') {
      if (c === '"') stack.pop();
      else if (c === "$" && command[i + 1] === "(") (stack.push("("), i++);
      else if (c === "`") stack.push("`");
      continue;
    }
    if (c === "'" || c === '"' || c === "`") {
      stack.push(c);
      atCommand = false;
      continue;
    }
    if (c === "$" && command[i + 1] === "(") {
      stack.push("(");
      i++;
      atCommand = false;
      continue;
    }
    if (c === "(") {
      stack.push("(");
      continue;
    }
    if (c === ")") {
      if (top === "(") stack.pop();
      continue;
    }
    // Inside $( … ) nothing is cut: it's one part of the row it's in.
    if (stack.length) continue;
    if (c === "\n") {
      cut(i + 1);
      atCommand = true;
      continue;
    }
    if (c === ";") {
      // `;;` ends a case branch: it stays whole.
      if (command[i + 1] === ";") i++;
      cut(i + 1);
      atCommand = true;
      continue;
    }
    if ((c === "&" && command[i + 1] === "&") || (c === "|" && command[i + 1] === "|")) {
      cut(i);
      i++;
      atCommand = true;
      continue;
    }
    if (c === "|" && command[i - 1] !== ">") {
      cut(i);
      atCommand = true;
      continue;
    }
    if (/\s/.test(c)) continue;
    if (atCommand && (i === 0 || /[\s;|&]/.test(command[i - 1]))) {
      const kw = /^(do|done|then|else|fi)(?=[\s;|&)]|$)/.exec(command.slice(i))?.[1];
      if (kw) {
        cut(i);
        i += kw.length - 1;
        // After do, then and else a command starts; after done and fi, a redirect or a separator may follow.
        atCommand = kw === "do" || kw === "then" || kw === "else";
        continue;
      }
    }
    atCommand = false;
  }
  const rows: string[] = [];
  let depth = 0;
  for (const [n, start] of starts.entries()) {
    const row = command.slice(start, starts[n + 1] ?? command.length).trim();
    if (!row) continue;
    const kw = /^(do|done|then|else|fi)\b/.exec(row)?.[1];
    if (kw === "done" || kw === "fi" || kw === "else") depth = Math.max(0, depth - 1);
    rows.push(`${"  ".repeat(depth)}${row}`);
    if (kw === "do" || kw === "then" || kw === "else") depth++;
  }
  return rows.length ? rows : [command];
}

/** A piece of a row: plain, a program (`p`, in full ink), or a site (`u`, in the accent). */
type Bit = { t: string; k?: "p" | "u" };

const KEYWORDS = new Set(["for", "in", "case", "esac", "select", "function", "done", "fi", "do", "then", "else", "if", "while", "until"]);

/** A row's programs and sites, marked: the word a step starts with, the one after `$(`, and the scheme and host of a URL. */
export function bitsOf(row: string): Bit[] {
  const marks: { from: number; to: number; k: "p" | "u" }[] = [];
  for (const m of row.matchAll(/https?:\/\/[^\s/"'?#)`]+/g)) marks.push({ from: m.index, to: m.index + m[0].length, k: "u" });
  for (const m of row.matchAll(/\$\(\s*([A-Za-z0-9_./~+-]+)/g)) {
    const from = m.index + m[0].length - m[1].length;
    marks.push({ from, to: from + m[1].length, k: "p" });
  }
  // The row's own program: past a separator, a keyword that starts a block, and any NAME=value before it.
  const lead = /^\s*(?:&&|\|\||\|)?\s*(?:(?:do|then|else|if|while|until|!)\s+)*/.exec(row)![0];
  let at = lead.length;
  for (;;) {
    const word = /^[^\s;|&<>()]+/.exec(row.slice(at))?.[0];
    if (!word) break;
    if (/^[A-Za-z_]\w*=/.test(word)) {
      const gap = /^\s+/.exec(row.slice(at + word.length))?.[0];
      if (!gap) break;
      at += word.length + gap.length;
      continue;
    }
    if (!KEYWORDS.has(word) && !/["'`$]/.test(word)) marks.push({ from: at, to: at + word.length, k: "p" });
    break;
  }
  marks.sort((a, b) => a.from - b.from);
  const bits: Bit[] = [];
  let pos = 0;
  for (const m of marks) {
    if (m.from < pos) continue;
    if (m.from > pos) bits.push({ t: row.slice(pos, m.from) });
    bits.push({ t: row.slice(m.from, m.to), k: m.k });
    pos = m.to;
  }
  if (pos < row.length) bits.push({ t: row.slice(pos) });
  return bits;
}

/** How long after the last change to the box Enter is still the box's. */
const TYPING_GUARD = 1500;
/** How long an ask must have been in view before a key or a press can answer it: one made as it came was meant for what was there before. */
const SHOWN_GUARD = 600;
/** How long the second press of a double click is still taken for the last ask's. */
const DOUBLE_GUARD = 1500;

/**
  A press on an answer's own button that was meant for what stood there before it: too soon after its ask came into view, whether from
  the keyboard (which stays on the button as the next ask swaps in under it) or a pointer, or the second press of a double click
  (`detail` counts them), which lands on the next ask when the first one answered. That one only while the ask is new (DOUBLE_GUARD):
  later, someone who presses twice means this one. The box's Enter goes by the same rule (askKey). A press held back shows on its button
  (fresh-press.ts notYet).
*/
export const pressTooSoon = (detail: number, now: number, shownAt: number) => now - shownAt < SHOWN_GUARD || (detail > 1 && now - shownAt < DOUBLE_GUARD);

/**
  Called by a press that takes its own card away while others wait under it: they move up under the pointer, and the second click of a
  double one was never for them. It is dropped wherever it lands. Let go of at the next first click, or once no second one can still come.
  `at` hears it before anything in the page does: said as `{ capture }` and not as `true`, which Node 24's own EventTarget, where the test
  runs on GitHub, doesn't take when a listener is to go: it stayed, and went on dropping second clicks.
*/
export function dropSecond(at: EventTarget = globalThis as unknown as EventTarget): void {
  const over = () => (clearTimeout(timer), at.removeEventListener("click", hear, { capture: true }));
  const hear = (e: Event) => ((e as Event & { detail?: number }).detail! > 1 ? (e.preventDefault(), e.stopPropagation()) : over());
  const timer = setTimeout(over, DOUBLE_GUARD);
  at.addEventListener("click", hear, { capture: true });
}

/** The letters an ask's answers and a question's options go by, in order. */
export const LETTERS = "ABCDEFGHIJKLMNOP";

/**
  The answer a letter picks (its place in the list) while the keyboard is on the ask or the question itself, never while you
  type in a box. `swallow`: a held key, or one pressed as the ask came into view (SHOWN_GUARD), which was meant for what was
  there before it. `null`: not one of its letters.
*/
export function letterPick(s: { key: string; mod: boolean; alt: boolean; repeat: boolean; count: number; now: number; shownAt: number }): number | "swallow" | null {
  if (s.mod || s.alt || s.key.length !== 1) return null;
  const at = LETTERS.indexOf(s.key.toUpperCase());
  if (at < 0 || at >= s.count) return null;
  return s.repeat || s.now - s.shownAt < SHOWN_GUARD ? "swallow" : at;
}

type AskKeyIn = {
  key: string;
  mod: boolean;
  shift: boolean;
  alt: boolean;
  /** The key is held down (the system repeating it). */
  repeat: boolean;
  /** Choosing how to answer, or sending it back with the box's words. */
  mode: "choose" | "back";
  /** High risk: Enter runs it as a press does, and ⌘Enter offers no grant. */
  high: boolean;
  /** How many "don't ask again" grants it offers; ⌘Enter takes the first. */
  grants: number;
  /** What the composer's box holds now. */
  box: string;
  now: number;
  /** When the box last changed: a key, a paste, a message sent out of it. */
  typedAt: number;
  /** When this ask came into view at the composer. */
  shownAt: number;
};

/**
  What Enter or Esc does while an ask is up, pressed in the composer's box or on the ask. `null`:
  nothing to do with the ask, the key does what it does today. `swallow`: the key does nothing.

  Enter (no Shift, no Option):
  - sending it back: sends it back, with the box's words as the reason (empty is a plain no).
    ⌘Enter is swallowed there, so the reason isn't sent as a message instead.
  - the box has words: null. Enter sends them as it does today, and the ask waits for its buttons.
    So words that were there before the ask arrived are never taken for a yes.
  - the box changed in the last 1.5s, the ask came into view in the last 0.6s, or the key is
    repeating: swallowed. A person mid-sentence, or pressing Enter a second time to send, didn't
    mean to run a command.
  - otherwise Enter runs it once, and ⌘Enter runs it with its first grant (swallowed with none, and
    at high risk, where the ask offers no "don't ask again": one press, as the button is).
  Esc (no modifiers):
  - sending it back: back to choosing.
  - the box is empty: "Not this", which goes to sending it back. It never also stops the turn.
  - the box has words: null, as today.
*/
export function askKey(s: AskKeyIn): "run" | "grant" | "send-back" | "not-this" | "back" | "swallow" | null {
  const empty = !s.box.trim();
  if (s.key === "Escape") {
    if (s.mod || s.shift || s.alt) return null;
    if (s.mode === "back") return "back";
    return empty ? "not-this" : null;
  }
  if (s.key !== "Enter" || s.shift || s.alt) return null;
  if (s.mode === "back") return s.mod ? "swallow" : "send-back";
  if (!empty) return null;
  if (s.repeat || s.now - s.typedAt < TYPING_GUARD || s.now - s.shownAt < SHOWN_GUARD) return "swallow";
  if (s.mod) return s.grants > 0 && !s.high ? "grant" : "swallow";
  return "run";
}

/** A yes that lasts, as the session's menu lists it (Allowed.tsx): what it is for, whether that is a command (set as code), and in its tooltip how far it goes. */
export type AllowedWords = { title: string; code?: boolean; tip: string };
/** A tool whose own name says less than what it does. */
const TOOL_SAID: Record<string, string> = { Edit: "Edits" };
export function allowedWords(g: ApprovalGrant): AllowedWords {
  // A skill's yes is its folder: named by the folder's own name, whole in the tooltip.
  if (g.kind === "skill") return { title: `${g.label.replace(/[\\/]+$/, "").split(/[\\/]/).pop()} scripts`, tip: [g.label, "Its scripts count as the project's own. Anything else they reach still asks."].join("\n") };
  // A tool's rule is its name ("Edit"); a command's is that one command's rule.
  if (!/[\s,]/.test(g.label) && /^[A-Z]/.test(g.label)) return { title: TOOL_SAID[g.label] ?? g.label, tip: "Other tools still ask." };
  return { title: g.label, code: true, tip: "Only this command goes ahead. Anything else still asks." };
}
/** What runs, without the folder it is sent to first: a rule leaves that out too (risk.ts ruleOne). */
const ranAs = (command: string) => command.trim().replace(/^(?:cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*&&\s*)+/, "").replace(/\s+/g, " ");
/**
  How an ask's button names what a yes for the session is for. None when that is the very command the card shows, whole, right over
  the button: saying it again there only made the button as long as the command. A rule that covers more than that command ("npm
  install", any curl) is always named, a program by its file's name when its path is long.
*/
export function grantName(g: ApprovalGrant, command?: string): string | undefined {
  if (command !== undefined && ranAs(command) === ranAs(g.label)) return undefined;
  if (g.label === "Edit") return "edits";
  const [, program = "", rest = ""] = /^("[^"]*"|'[^']*'|\S+)([\s\S]*)$/.exec(g.label) ?? [];
  const file = program.replace(/["']/g, "").split(/[\\/]/).pop();
  return program.length > 24 && file && file.length < program.length - 2 ? `…/${file}${rest}` : g.label;
}
/** The yes that is for the rest of the turn. */
export const TURN_WORDS: AllowedWords = { title: "The rest of this turn", tip: "It runs as Auto. What Auto asks about still comes to you." };

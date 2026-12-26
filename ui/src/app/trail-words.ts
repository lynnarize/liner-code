/*
  What the chat's trail, the plan to approve and the error card say in words (Timeline.tsx), apart from the components so
  plain Node can test them (engine/test/polish-timeline.test.ts). No React and no alias imports here.
*/
import { callCommand, stepKind, type Item } from "../../../contracts/src/index.ts";

type Tool = Extract<Item, { kind: "tool" }>;

/**
  What a finished part did, as the folded line's small tags (board Main), in the order the steps happened and one counting
  form for all: "Read 1 · Searched 1 · Edited 1 · Ran 1". Files read or edited are counted once each where the call names
  one; the agents it sent are one tag, at the first one's place.
*/
export function didTags(tools: Tool[], sent: Tool[] = []): string[] {
  const own = tools.filter((t) => !sent.includes(t));
  const kinds = new Map<string, { at: number; calls: Tool[] }>();
  const add = (verb: string, t: Tool) => {
    const k = kinds.get(verb);
    if (k) (k.calls.push(t), (k.at = Math.min(k.at, t.at)));
    else kinds.set(verb, { at: t.at, calls: [t] });
  };
  for (const t of own) {
    const k = stepKind(t);
    if (k === "file") add(t.toolKind === "read" ? "Read" : "Edited", t);
    else if (k === "search") add("Searched", t);
    else if (k === "command") add("Ran", t);
    else if (k === "web") add("Browsed", t);
    else if (k === "canvas") add("Drew", t);
    else if (k === "agent") add("Sent", t);
  }
  for (const t of sent) add("Sent", t);
  const files = (ts: Tool[]) => new Set(ts.map((t) => t.path ?? t.id)).size;
  return [...kinds].sort((a, b) => a[1].at - b[1].at).map(([verb, { calls }]) => `${verb} ${verb === "Read" || verb === "Edited" ? files(calls) : calls.length}`);
}

/**
  Whether an opened step shows a call's input. A command the row already shows whole (its target) isn't said again over
  its output; one the row had to cut is, so the whole of it can be read.
*/
export const inputShown = (t: Tool, target?: string) => Boolean(t.input) && !(t.toolKind === "exec" && target !== undefined && callCommand(t).replace(/\s+/g, " ").trim() === target);

/** A plan's step as the proposal card holds it while you edit it. */
type PlanStep = { text: string; files: string[]; who?: string };
/** Whether the steps being edited differ from the plan as proposed: a word changed, a step moved, dropped or handed on. */
export const stepsEdited = (edit: PlanStep[] | null, parsed: PlanStep[]) =>
  edit !== null && (edit.length !== parsed.length || edit.some((s, i) => s.text.trim() !== parsed[i].text.trim() || s.who !== parsed[i].who || s.files.join("\n") !== parsed[i].files.join("\n")));

/** Words that end a command said after "run" in an error, or show there was none ("run again"). */
const NOT_COMMAND = "with|in|then|to|and|or|first|again|it|the|a|an|this|that|from|for|on|so|if|when|before|after|once|now";
/** The same after "jalankan", for an error said in Indonesian. What is run stands there as often in plain words, so only a program Liner names there is taken for one. */
const RUNS_ID = "claude|codex|opencode|hermes|gh|glab|git|npm|npx|brew|curl|liner|chmod|ssh|tailscale|ollama";
const NOT_COMMAND_ID = "di|dari|ke|lalu|dan|atau|dulu|untuk|kalau|jika|supaya|dengan|lagi|sekali|yang|ini|itu";
/**
  What an error says you could type or look for: anything a tool put in backticks; a command after "run" (two words at
  least, to the words that end it: "with", "in a terminal", "then", a comma or a full stop); a NAME=value setting; a path
  under ~ or from the root. A web address is never taken for a path.
*/
const CODE_IN_ERROR = new RegExp(
  [
    "`([^`\\n]+)`",
    `(?<=\\b[Rr]un )((?!(?:${NOT_COMMAND})\\b)[a-z][\\w.-]*(?: (?!(?:${NOT_COMMAND})\\b)[\\w@.:/~+=-]+)+)`,
    `(?<=\\b[Jj]alankan )((?:${RUNS_ID})(?: (?!(?:${NOT_COMMAND_ID})\\b)[\\w@.:/~+=-]+)+)`,
    "\\b([A-Z][A-Z0-9_]{2,}=[^\\s,;`]+)",
    "((?:~|(?<![\\w:/.~])\\/[\\w.@+-]+)(?:\\/[\\w.@+-]+)+\\/?)",
  ].join("|"),
  "g",
);
/** An error's words as runs, with those CODE_IN_ERROR finds set as code. A full stop or comma at a code run's end stays words. */
export function errorRuns(message: string): { text: string; code?: boolean }[] {
  const runs: { text: string; code?: boolean }[] = [];
  let at = 0;
  for (const m of message.matchAll(CODE_IN_ERROR)) {
    // In backticks the code is what's between them; found in the words, it is the match less a stop or comma at its end.
    const ticked = m[1] !== undefined;
    const code = ticked ? m[1] : (m[2] ?? m[3] ?? m[4] ?? m[5] ?? "").replace(/[.,:;]+$/, "");
    if (!code.trim()) continue;
    if (m.index > at) runs.push({ text: message.slice(at, m.index) });
    runs.push({ text: code, code: true });
    at = m.index + (ticked ? m[0].length : code.length);
  }
  if (at < message.length) runs.push({ text: message.slice(at) });
  return runs;
}

/**
  How many of a line's tags fit whole in `room` px, `gap` apart (board 4, "Also in this area"): all when they do, else as many
  as leave room for a "+N" tag `more` px wide after them, which stands for the rest. Never a tag cut mid-word.
*/
export function tagsThatFit(widths: number[], room: number, gap: number, more: number): number {
  const total = widths.reduce((n, w, i) => n + w + (i ? gap : 0), 0);
  if (total <= room) return widths.length;
  let used = 0;
  for (let i = 0; i < widths.length; i++) {
    const next = used + (i ? gap : 0) + widths[i];
    if (next + gap + more > room) return i;
    used = next;
  }
  return widths.length;
}

/** What going back to an earlier message put back, for its toast: the files (when you asked), and Claude's memory notes from the turns that came off. */
export function wentBack(r: { files: number; memory?: number }, files: boolean) {
  const n = (k: number, one: string) => `${k} ${k === 1 ? one : `${one}s`}`;
  const said = files && r.files ? `${n(r.files, "file")} back as they were` : "The files stay as they are";
  return r.memory ? `${said}. Claude's memory: ${n(r.memory, "note")} from those turns taken back` : said;
}

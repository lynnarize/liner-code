/*
  The Wall's board as plain rules (Wall.tsx draws it): its three columns, the project filter at its top, the pick and the
  arrows that move it, and the few words a card says of itself. No React and no alias imports here, so plain Node can
  test it (engine/test/wall-board.test.ts).
*/
import type { Thread } from "../../../contracts/src/index.ts";
import { statusKind, type WallKind } from "./session-state.ts";
import { stepWords } from "./side-folders.ts";

/** The board's columns, left to right, with the one quiet line each says when it has nothing. */
export const COLUMNS: readonly { kind: WallKind; name: string; none: string }[] = [
  { kind: "needs", name: "Needs you", none: "Nothing needs you." },
  { kind: "working", name: "Working", none: "Nothing is working." },
  { kind: "done", name: "Finished", none: "Everything is settled." },
];

/**
  The sessions shown, split into the three columns by By status's own test (statusKind), so the Wall and the sidebar
  never disagree about where a session stands. Each column keeps the order it is given (the Wall's order, or the order
  held while the pointer is over the board).
*/
export function wallColumns(shown: readonly Thread[], now = Date.now()): Record<WallKind, Thread[]> {
  const cols: Record<WallKind, Thread[]> = { needs: [], working: [], done: [] };
  for (const t of shown) cols[statusKind(t, now)].push(t);
  return cols;
}

/** The ids down the columns, left to right: what 1 to 9 count and what a session opened from the Wall steps through. */
export const columnIds = (cols: Record<WallKind, Thread[]>) => COLUMNS.map((c) => cols[c.kind].map((t) => t.id));

/** The projects with sessions on the Wall, in the order of your projects, for the filter at the top; a session in no project is listed last as No project. */
export function wallProjects(all: readonly Thread[], projects: readonly { id: string; name: string }[]): { id: string; name: string }[] {
  const have = new Set(all.map((t) => t.projectId));
  const known = projects.filter((p) => have.has(p.id));
  const loose = [...have].some((id) => !projects.some((p) => p.id === id));
  return loose ? [...known, { id: "", name: "No project" }] : known;
}

/** The filter's pick as it applies now: a project with nothing on the Wall any more shows them all rather than an empty board. */
export const wallProject = (picked: string | null, list: readonly { id: string }[]) => (picked !== null && list.some((p) => p.id === picked) ? picked : null);

/** The sessions of one project (`""`: those in no project known to the app), or all of them when none is picked. */
export function wallFilter(all: readonly Thread[], project: string | null, projects: readonly { id: string }[] = []): Thread[] {
  if (project === null) return [...all];
  if (project === "") return all.filter((t) => !projects.some((p) => p.id === t.projectId));
  return all.filter((t) => t.projectId === project);
}

/**
  The session picked: the one you picked while it is shown, whichever column it has moved to; one hidden by the filter
  gives way to the first shown; with none picked yet, the card at the place the last pick was. `adrift`: the pick left
  the Wall with words written to it, so nothing is picked until you pick.
*/
export function wallPick(ids: readonly string[], picked: string | null, o: { onWall: boolean; lastAt: number; adrift: boolean }): string | null {
  if (o.adrift) return null;
  if (picked && ids.includes(picked)) return picked;
  if (picked && o.onWall) return ids[0] ?? null;
  return ids[Math.max(0, Math.min(o.lastAt, ids.length - 1))] ?? null;
}

/**
  Where an arrow takes the pick: ↑ and ↓ within its column, stopping at its ends; ← and → to the card nearest it in the
  next column that has any, by where the cards stand on screen (`centre`, their middle's height) or, without it, by their
  place in the column. With nothing picked, any arrow picks the first card. Undefined: the arrow has nowhere to go.
*/
export function wallStep(cols: readonly (readonly string[])[], pick: string | null, key: string, centre?: (id: string) => number | undefined): string | undefined {
  const first = cols.find((c) => c.length)?.[0];
  const c = pick ? cols.findIndex((col) => col.includes(pick)) : -1;
  if (c < 0) return first;
  const col = cols[c];
  const at = col.indexOf(pick!);
  if (key === "ArrowUp") return col[Math.max(0, at - 1)];
  if (key === "ArrowDown") return col[Math.min(col.length - 1, at + 1)];
  const dir = key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : 0;
  if (!dir) return undefined;
  let n = c + dir;
  while (n >= 0 && n < cols.length && !cols[n].length) n += dir;
  if (n < 0 || n >= cols.length) return pick!;
  const next = cols[n];
  const y = centre?.(pick!);
  if (y === undefined) return next[Math.min(at, next.length - 1)];
  let best = next[0];
  let gap = Infinity;
  for (const id of next) {
    const d = Math.abs((centre!(id) ?? Infinity) - y);
    if (d < gap) (best = id), (gap = d);
  }
  return best;
}

/** A finished card offers Review only when it left changes for you to review, or the Reviewer holds them; one with none has Settle alone. */
export const offersReview = (t: Pick<Thread, "toReview" | "held" | "status">) => (t.toReview ?? 0) > 0 || (t.status === "waiting" && t.held === "review");

/** What a finished card says of the files its last turn changed: the file's name for one ("tides.js"), else how many ("2 files"), with the lines added and removed. */
export function filesWords(files: readonly { path: string; added: number; removed: number }[]): { text: string; added: number; removed: number } | null {
  if (!files.length) return null;
  const added = files.reduce((n, f) => n + f.added, 0);
  const removed = files.reduce((n, f) => n + f.removed, 0);
  const text = files.length === 1 ? files[0].path.slice(files[0].path.lastIndexOf("/") + 1) : `${files.length} files`;
  return { text, added, removed };
}

/**
  A working card's count beside its live line, only when the session has a plan with steps: "Step 2 of 4", with the
  agents it sent ahead of it ("2 agents · step 2 of 4"); and how full its bar is (steps done over steps). Null with no plan.
*/
export function stepLine(t: Pick<Thread, "steps" | "agentsAtWork">): { text: string; done: number } | null {
  const s = t.steps;
  if (!s || s.total <= 0) return null;
  const words = stepWords(s);
  const agents = t.agentsAtWork ?? 0;
  const text = agents > 0 ? `${agents} ${agents === 1 ? "agent" : "agents"} · ${words[0].toLowerCase()}${words.slice(1)}` : words;
  return { text, done: Math.max(0, Math.min(1, s.done / s.total)) };
}

// Inline marks out, `code` kept for the card to set in mono.
const inlineOf = (s: string) =>
  s
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[\s(])[*_]([^*_\s][^*_]*?)[*_](?=[\s).,:;!?]|$)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();

/**
  A finished card's lead: the answer's first paragraph with its marks taken out (the card cuts it to two lines), or,
  when the answer opens with a list, its first point. Headings, tables, rules and code are passed over. Undefined when
  the answer has no words to lead with.
*/
export function leadOf(md: string): string | undefined {
  let para: string[] = [];
  for (const line of md.replace(/```[\s\S]*?(?:```|$)/g, "\n").split("\n")) {
    const s = line.trim();
    if (!s || /^#{1,6}\s/.test(s) || /^\|/.test(s) || /^(?:-{3,}|\*{3,})$/.test(s)) {
      if (para.length) break;
      continue;
    }
    const mark = /^(?:[-*+]|\d+[.)])\s+(.*)$/.exec(s);
    if (mark) {
      if (para.length) break;
      para = [mark[1]];
      break;
    }
    para.push(s.replace(/^>\s?/, ""));
  }
  return inlineOf(para.join(" ")) || undefined;
}

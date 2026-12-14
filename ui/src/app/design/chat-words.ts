/*
  The message box's words on the canvas (boards Main and Picked), apart from the components so plain Node can test them
  (engine/test/design-chat-row.test.ts). No React and no alias imports here.

  The quiet row at rest (Chat.tsx ChatMin): the session's last turn said in a few words, with how long it took ("Drew ten
  frames", 2m 14s). The lean's chip in the tray (Skills.tsx LeanChip): "Foreshore lean".

  The words are about the canvas: the frames the turn drew (a frame file written for the first time in the session, or a
  design_frame call for a frame not met before), the frames it changed (written or edited again, a layer changed), and the
  pictures it made; a sidekick's frames count as the lead's. A turn that touched no frame says nothing here, and the row
  falls back to the first line of its reply.
*/
import { CANVAS_TOOL, FRAME_FILE, callInput, type Item, type Lean } from "../../../../contracts/src/index.ts";

type Tool = Extract<Item, { kind: "tool" }>;
type Mark = Extract<Item, { kind: "turn" }>;

const NUMBER = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
/** "ten frames", "one frame", "14 frames": small counts in words, as a person says them. */
export const counted = (n: number, word: string) => `${NUMBER[n] ?? n} ${n === 1 ? word : `${word}s`}`;

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const slashed = (p: string) => p.replace(/\\/g, "/");

/** The frame a call writes or changes, by id (or the name it gives), and whether it is a whole write; nothing for a call about no frame. */
type Touch = { frame: string; whole: boolean; picture?: boolean };
function frameOfCall(t: Tool): Touch | undefined {
  const file = FRAME_FILE.exec(slashed(t.path ?? str(callInput(t).file_path) ?? ""));
  if (file && (t.toolKind === "write" || t.toolKind === "edit")) return { frame: file[2], whole: t.toolKind === "write" };
  const kind = CANVAS_TOOL.exec(t.tool)?.[1];
  if (!kind) return undefined;
  const i = callInput(t);
  const frame = str(i.frame) ?? str(i.id) ?? str(i.name);
  if (kind === "frame") return frame ? { frame, whole: true } : undefined;
  if (kind === "node" && i.html !== undefined) return frame ? { frame, whole: false } : undefined;
  if (kind === "picture") return { frame: frame ?? "", whole: false, picture: true };
  return undefined;
}

export type TurnSaid = {
  /** The newest turn's number, or -1 when there is none. */
  turn: number;
  /** Whether a part of it is still at work. */
  running: boolean;
  /** How it ended: the newest part's status. */
  status?: Mark["status"];
  /** The words for what it did on the canvas, or undefined when it touched no frame. */
  words?: string;
  /** Seconds its parts worked, added up (the time spent waiting on you left out, as each part's `seconds` has it). */
  seconds?: number;
};

/**
  The newest turn, said: what it did on the canvas and how long it worked. `name` gives a frame's name from its id, for a
  turn about one frame ("Changed Phone / Week"); without it, or for more frames, they are counted ("Drew ten frames").
*/
export function turnSaid(items: readonly Item[], name: (frame: string) => string | undefined = () => undefined): TurnSaid {
  let turn = -1;
  for (const it of items) if (it.kind === "turn" && it.turn > turn) turn = it.turn;
  if (turn < 0) return { turn, running: false };
  const marks = items.filter((x): x is Mark => x.kind === "turn" && x.turn === turn);
  const running = marks.some((m) => m.status === "running");
  const seconds = marks.reduce((n, m) => n + (m.seconds ?? 0), 0);
  // Frames met before this turn: written again now, they were changed, not drawn.
  const before = new Set<string>();
  const drew = new Set<string>();
  const changed = new Set<string>();
  let pictures = 0;
  for (const it of items) {
    if (it.kind !== "tool" || it.status === "failed") continue;
    const sidekick = it.agent?.frames?.map((f): Touch => ({ frame: FRAME_FILE.exec(slashed(f.path))?.[2] ?? f.name, whole: true })) ?? [];
    const own = frameOfCall(it);
    for (const c of [...(own ? [own] : []), ...sidekick]) {
      if (it.turn !== turn) {
        if (c.frame) before.add(c.frame);
        continue;
      }
      if (c.picture) {
        pictures++;
        continue;
      }
      if (c.whole && !before.has(c.frame) && !changed.has(c.frame)) drew.add(c.frame);
      else if (!drew.has(c.frame)) changed.add(c.frame);
    }
  }
  const one = (set: Set<string>) => (set.size === 1 ? name([...set][0]) : undefined);
  const parts: string[] = [];
  if (drew.size) parts.push(one(drew) ?? counted(drew.size, "frame"));
  if (changed.size) parts.push(drew.size ? `changed ${changed.size === 1 ? (one(changed) ?? "one") : (NUMBER[changed.size] ?? changed.size)}` : (one(changed) ?? counted(changed.size, "frame")));
  if (pictures) parts.push(`${parts.length ? "made" : "Made"} ${counted(pictures, "picture")}`);
  // "a and b", "a, b and c".
  const list = parts.length > 2 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts.join(" and ");
  const words = drew.size ? `Drew ${list}` : changed.size ? `Changed ${list}` : pictures ? list : undefined;
  return { turn, running, status: marks.at(-1)?.status, words, seconds: seconds || undefined };
}

/**
  The lean's name for the box's chip: its DESIGN.md's title ("# Foreshore" is "Foreshore lean"; a title that already says
  design or lean drops the word), else its file's name; the built-in one by its name; "No lean" when the design follows
  none (the agent uses its own taste).
*/
export function leanName(lean: Pick<Lean, "off" | "path" | "text"> | null | undefined) {
  if (!lean) return "No lean";
  if (lean.off === "builtin") return "Liner 2.0 lean";
  const title = lean.text.match(/^#\s+(.+)$/m)?.[1].replace(/[*_`]/g, "").replace(/\s*[:·—–-]?\s*(design system|design|lean|brand|DESIGN\.md)$/i, "").trim();
  return title ? `${title} lean` : (lean.path?.split("/").pop() ?? "DESIGN.md");
}

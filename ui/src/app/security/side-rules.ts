/*
  What Liner Security's list says of a problem (Side.tsx), apart from React so plain Node can test it
  (engine/test/security-side-problems.test.ts): its name and second line, longest first so the row takes the longest that fits, how
  its fix stands, and the order problems are listed in. No alias imports here.
*/
import type { SecurityFinding } from "../../../../contracts/src/index.ts";
import { SEVERITIES, SEVERITY_LABEL, shortOf, SOURCE_LABEL } from "../../../../contracts/src/index.ts";

/** What the list beside the rail shows: the open problems themselves (the default), or the scans, fixes and questions that found and mend them. */
export type SideList = "problems" | "checks";
export const isSideList = (v: unknown): v is SideList => v === "problems" || v === "checks";

/** Where its fix has got to, as the row's sign and amber say it: ready for you to review, or at work. */
export const fixAt = (f: Pick<SecurityFinding, "state" | "fix">): "ready" | "working" | null => (f.state !== "open" ? null : f.fix?.state === "ready" ? "ready" : f.fix?.state === "working" ? "working" : null);

/** Its name as a row can say it: its whole sentence, else its few words with a capital. */
export const problemTitles = (f: Pick<SecurityFinding, "title" | "short">): string[] => {
  const few = shortOf(f);
  return [f.title, few.charAt(0).toUpperCase() + few.slice(1)];
};

/**
  Its last line: how bad it is, then what waits for you or goes on, else where it is, the path as far as it fits. One with no file
  says what found it.
*/
export function problemSay(f: Pick<SecurityFinding, "state" | "fix" | "file" | "line" | "severity" | "source">): string[] {
  const at = fixAt(f);
  const bad = SEVERITY_LABEL[f.severity];
  if (at === "ready") return [`${bad} · Fix ready, review it`, `${bad} · Fix ready`, "Fix ready", "Ready"];
  if (at === "working") return [`${bad} · Fixing`, "Fixing"];
  if (!f.file) return [`${bad} · ${SOURCE_LABEL[f.source]}`, bad];
  const name = f.file.split("/").pop() || f.file;
  const line = f.line ? `:${f.line}` : "";
  return [...new Set([`${f.file}${line}`, `${name}${line}`, name])].map((x) => `${bad} · ${x}`).concat(bad);
}

/** The order of rows: what waits for you, then what is at work, then the worst, then the newest. A scan or a fix at work or waiting is news, so it leads its own rank. */
export type Pressing = { rank: number; at: number; severity?: SecurityFinding["severity"] };
export const byPress = (a: Pressing, b: Pressing) => a.rank - b.rank || (a.severity ? SEVERITIES.indexOf(a.severity) : -1) - (b.severity ? SEVERITIES.indexOf(b.severity) : -1) || b.at - a.at;

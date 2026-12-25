/*
  What each permission level lets by, as Settings › Permissions draws it: a column a level, a row a kind of step. It says what the engine does, and
  engine/test/level-steps.test.ts asks the engine: reading in the project goes ahead at every level; edits there go ahead at each but Manual (the tools run
  Reviewer decides with edits allowed, so no Reviewer sees one); a routine command, such as the project's tests, goes ahead at Auto and Full
  access and is the Reviewer's at Reviewer decides; anything else is yours at Auto and Manual and the Reviewer's first at Reviewer decides, which brings you what it won't
  allow; and what can't be undone is always yours, at Full access while the switch under the picture is on. A file that holds keys asks below Full access, whatever reads it.
  No React here, so plain Node can test it.
*/
import type { Access } from "../../../../contracts/src/index.ts";

export type StepKind = "read" | "edit" | "test" | "unusual" | "permanent";
/** It goes ahead, it asks you, or the Reviewer reads it first and brings you what it won't allow. */
export type Lets = "go" | "ask" | "review";
/** The four levels a session can be given, in the app's order. */
export const LEVELS = ["auto", "ask", "review", "full"] as const satisfies readonly Access[];
export const STEPS: { kind: StepKind; label: string }[] = [
  { kind: "read", label: "Read files" },
  { kind: "edit", label: "Edit files" },
  { kind: "test", label: "Run tests" },
  { kind: "unusual", label: "Anything unusual" },
  { kind: "permanent", label: "Anything permanent" },
];

/** What a level does with a kind of step. `guard`: Always ask before anything permanent is on. */
export function levelLets(level: (typeof LEVELS)[number], step: StepKind, guard: boolean): Lets {
  if (step === "read") return "go";
  if (step === "permanent") return level === "full" && !guard ? "go" : "ask";
  if (level === "full") return "go";
  if (level === "ask") return "ask";
  if (step === "edit") return "go";
  if (level === "review") return "review";
  return step === "test" ? "go" : "ask";
}

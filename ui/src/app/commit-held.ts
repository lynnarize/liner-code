/*
  Where the commit form (Commit.tsx) keeps the message it wrote or you typed, under `lc:commit-messages`, with the change
  set it was written for, so it opens on that message again only while those changes are still the ones waiting. Plain
  code so engine/test/panel-tabs.test.ts runs it (no React, no alias imports). Nothing here asks a model for one.
*/
import type { Item } from "../../../contracts/src/index.ts";

export const HELD_KEY = "lc:commit-messages";

/** What a message was written for: each turn's snapshot still to commit, so any change to the files makes a new one. */
export function changeKey(items: Item[], files: number) {
  const waiting = items.flatMap((x) => (x.kind === "checkpoint" && !x.reverted && !x.committed ? [x] : []));
  return waiting.map((c) => `${c.id}:${c.to ?? ""}:${c.files.map((f) => `${f.path}+${f.added}-${f.removed}`).join(",")}`).join("|") || `files:${files}`;
}

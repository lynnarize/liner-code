/*
  Ready to land in words (LandCard.tsx): what the press does and where the change goes, or why it can't go now. No React, so node
  tests them. `server`: the engine is a server's, where Land pushes the work's own branch instead of changing your folder.
*/
import { tr } from "./lang.ts";

export function landWords(l: { onto?: string; can: boolean; why?: string }, server: string | undefined): { title: string; line: string; yes: string } {
  const yes = server ? "Push its branch" : l.onto ? `Land on ${l.onto}` : "Land";
  if (!l.can) return { title: "Can't land yet", line: tr(l.why) ?? "It can't land now.", yes };
  if (server) return { title: "Ready to push", line: `${server}'s folder isn't yours, so its own branch goes to the project's remote. Land here then brings it to this computer.`, yes };
  return { title: "Ready to land", line: `Land puts it ${l.onto ? `on ${l.onto}, ` : ""}in your own folder.`, yes };
}

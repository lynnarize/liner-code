/*
  What a session that runs on another computer (Thread.remote, contracts/src/computers.ts) has here beside its chat. Its files, changes and pull
  request are asked of that computer, which only a newer Liner Code there answers (ComputerFacts.asks); its Terminal and its sites are reached
  with this Mac's own ssh (Computer.shell). What it has neither way for isn't drawn at all, rather than drawn and refused.
  No React and no alias imports, so plain Node can test it (engine/test/vps-sessions-ui.test.ts).
*/
import type { Computer } from "../../../contracts/src/computers.ts";
import type { Project, Thread } from "../../../contracts/src/index.ts";
import { closeWhere, type DockState } from "./dock.ts";

/** The surfaces it can have, by their ids in the panel. */
type ThereTab = "changes" | "files" | "pr" | "terminal" | "browser";
/** What such a session has. `asks`: its computer answers for it, so it can be renamed, given files and told its access from here. */
export type There = { asks: boolean; shell: boolean; surfaces: readonly ThereTab[] };

const ASKED: readonly ThereTab[] = ["changes", "files", "pr"];
const REACHED: readonly ThereTab[] = ["terminal", "browser"];
// One of each kind, kept, so what reads them is not drawn again for an equal one.
const KINDS: There[] = [false, true].flatMap((asks) => [false, true].map((shell) => ({ asks, shell, surfaces: [...(asks ? ASKED : []), ...(shell ? REACHED : [])] })));

/** What a session has there; undefined for one of this Mac's own, which has everything. */
export function thereOf(t: Pick<Thread, "remote">, computers: readonly Computer[]): There | undefined {
  if (!t.remote) return undefined;
  const c = computers.find((x) => x.id === t.remote!.computerId);
  return KINDS[(c?.facts?.asks ? 2 : 0) + (c?.shell ? 1 : 0)];
}
/** Whether a session has a surface: all of them are this Mac's own session's. */
export const hasSurface = (there: There | undefined, id: string) => !there || (there.surfaces as readonly string[]).includes(id);
/** The panel as such a session shows it: with only the tabs it has, and shut where it has none. What was open is kept as it was, for a computer that is only not known yet. */
export const dockThere = (d: DockState, there: There | undefined): DockState => (!there ? d : there.surfaces.length ? closeWhere(d, (t) => !hasSurface(there, t)) : { ...d, open: false });

/** The project as a session of it sees it: one on another computer works in a folder and on a branch of that computer's (Thread.there), not in what its project here says. */
export const projectThere = (p: Project | undefined, t: Pick<Thread, "remote" | "there">): Project | undefined =>
  p && t.remote ? { ...p, git: Boolean(t.there?.git), branch: t.there?.branch, path: t.there?.folder ?? p.path } : p;

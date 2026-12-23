/*
  Settings › Projects and git: the folders agents work in (Projects.tsx), where their code lives and how commits and pull requests
  are written (SourceControl.tsx), and the worktrees sessions work in (Worktrees.tsx), three places that became one page. A
  project's own page opens over all three.
*/
import type { RefObject } from "react";
import { listedProjects } from "../model";
import { useEngine } from "../engine";
import { Part } from "./parts";
import { ProjectsPlace } from "./Projects";
import { SourceControlPlace } from "./SourceControl";
import { Git } from "./Worktrees";

export function ProjectsAndGit({ open, onOpen, heading }: { open: string | null; onOpen: (id: string | null) => void; heading: RefObject<HTMLHeadingElement | null> }) {
  // A project removed while its page was open is no page: the list comes back with the rest under it (Projects.tsx tells the shell).
  const inside = useEngine((x) => Boolean(open) && listedProjects(x.projects).some((p) => p.id === open));
  return (
    <>
      <ProjectsPlace open={open} onOpen={onOpen} heading={heading} />
      {!inside && (
        <>
          <Part title="Source control and issues" anchor="source">
            <SourceControlPlace />
          </Part>
          <Part title="Worktrees" anchor="worktrees" note="Clearing up old ones is in About and upkeep.">
            <Git />
          </Part>
        </>
      )}
    </>
  );
}

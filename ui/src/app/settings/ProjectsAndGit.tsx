/*
  Settings › Projects and git: the folders agents work in (Projects.tsx), where their code lives and how commits and pull requests
  are written (SourceControl.tsx), and the copies sessions work in (Worktrees.tsx). A project's own page, a host's and the copies'
  open over all of it.
*/
import type { RefObject } from "react";
import { BITBUCKET_PAGE, COPIES_PAGE, GITHUB_PAGE, GITLAB_PAGE, HOSTS_PAGE, IN_USE_PAGE, LINEAR_PAGE } from "./places";
import { ProjectPlace, ProjectsGroup } from "./Projects";
import { CommitsGroup, GithubPage, HostsGroup, KeyedPage, OtherHostsPage } from "./SourceControl";
import { CopiesPage, InUsePage, WorktreesGroup } from "./Worktrees";

export function ProjectsAndGit({ open, onOpen, heading }: { open: string | null; onOpen: (id: string | null) => void; heading: RefObject<HTMLHeadingElement | null> }) {
  if (open === GITHUB_PAGE) return <GithubPage />;
  if (open === GITLAB_PAGE) return <OtherHostsPage ids={["gitlab"]} />;
  if (open === BITBUCKET_PAGE) return <KeyedPage id="bitbucket" />;
  if (open === LINEAR_PAGE) return <KeyedPage id="linear" />;
  if (open === HOSTS_PAGE) return <OtherHostsPage ids={["azure", "forgejo", "origin"]} />;
  if (open === COPIES_PAGE) return <CopiesPage />;
  if (open === IN_USE_PAGE) return <InUsePage />;
  if (open) return <ProjectPlace id={open} onGone={() => onOpen(null)} heading={heading} />;
  return (
    <>
      <ProjectsGroup onOpen={onOpen} />
      <HostsGroup onOpen={onOpen} />
      <CommitsGroup />
      <WorktreesGroup onOpen={onOpen} />
    </>
  );
}

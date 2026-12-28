/*
  Choosing a project. ProjectQuickPick is the one menus use wherever a folder is picked: the folder menu itself (FolderMenu.tsx), without
  your other computers and No project, which only New session can start on. ProjectChooser is the full one, for a place that needs one list
  of its own: the projects already here, the Git repositories found on this Mac, or your repositories on GitHub (through the GitHub CLI,
  signed in as you), which clone with one press. Picking one that isn't here yet adds it.
*/
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ROUTINES_ON, type Project } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { toast } from "@liner/components/toast/toast";
import { bridge, ghInstall } from "./bridge";
import { rpc, useEngine } from "./engine";
import { lookAfresh, lookGitHub, lookMac, useFinds } from "./folder-finds";
import { cloneOf, pathKey } from "./folder-list.ts";
import { FolderMenu, PickFoot, PickList, useFolders } from "./FolderMenu";
import { I } from "./icons";
import { tr } from "./lang.ts";
import { listedProjects, since } from "./model";
import { MenuFind, MenuFoot, MenuNone, MenuScroll, PopActs, PopSay, PopTitle, Row, Sep } from "./ui";
import * as os from "./os";
import { ProjectRowMark } from "./ProjectMark";
import { ScmIcon } from "./scm-icons";
import "./models.css";

type Tab = "here" | "mac" | "github";
const tilde = os.tilde;

/** The folder menu for a place that only needs a project: a design's, a security scan's. Give it a Pop or a SubMenu with `menu`, with nothing else in it. */
export function ProjectQuickPick({ value, onPick, close }: { value?: string; onPick: (p: Project) => void; close?: () => void }) {
  return <FolderMenu value={value} onPick={onPick} close={close} />;
}

/**
  The full chooser. `only`: it shows the one list it opened on, with no switch between lists over it, in the folder menu's shape (Settings ›
  Projects, whose Add menu opens each list at its side).
*/
export function ProjectChooser({ value, onPick, need, extra, initialTab = "here", only }: { value?: string; onPick: (p: Project) => void; need?: "github"; extra?: ReactNode; initialTab?: Tab; only?: boolean }) {
  // A design on its own is Liner Design's, never one of the projects to choose here.
  const all = useEngine((s) => s.projects);
  const projects = useMemo(() => listedProjects(all), [all]);
  const root = useEngine((s) => s.settings.projectsRoot);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [query, setQuery] = useState("");
  const { mac, github: gh } = useFinds();
  const folders = useFolders();
  const platform = useEngine((s) => s.platform);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (tab === "mac") lookMac();
    if (tab === "github") lookGitHub();
  }, [tab]);

  const q = query.trim().toLowerCase();
  const match = (...s: (string | undefined)[]) => !q || s.some((x) => x?.toLowerCase().includes(q));
  const here = useMemo(() => [...projects].filter((p) => match(p.name, p.path, p.remote)).sort((a, b) => a.name.localeCompare(b.name)), [projects, q]);

  const add = async (key: string, run: () => Promise<Project>) => {
    setBusy(key);
    try {
      const p = await run();
      lookMac(true);
      if (gh) lookGitHub(true);
      onPick(p);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  const noRemote = (remote?: string) => need === "github" && !remote;

  // In the folder menu's shape the list's part and the foot are that menu's own.
  const List = only ? PickList : MenuScroll;
  const under = (rows: ReactNode) => (only ? <PickFoot>{rows}</PickFoot> : (
    <>
      <Sep />
      {rows}
    </>
  ));
  return (
    <div className={only ? "lc-fm" : "lc-pc"}>
      {!only && (
      <Segmented
        size="sm"
        full
        value={tab}
        onValueChange={setTab}
        options={[
          { value: "here", label: "Projects" },
          { value: "mac", label: `On ${os.here}` },
          { value: "github", label: "GitHub" },
        ]}
        aria-label="Where to choose from"
      />
      )}
      <MenuFind label={tab === "here" ? "Find a project" : "Find a repository"} value={query} onChange={setQuery} />
        {tab === "here" && (
          <MenuScroll label="Your projects">
            {here.map((p) => (
              <Row key={p.id} title={p.name} which={p.remote ?? tilde(p.path)} whichPath={!p.remote} note={[p.remote ?? tilde(p.path), noRemote(p.remote) ? "no GitHub remote" : ""].filter(Boolean).join(" · ")} on={p.id === value} icon={<ProjectRowMark id={p.id} name={p.name} />} onPick={() => onPick(p)} />
            ))}
            {here.length === 0 && <MenuNone>{q ? "No project matches that." : `No projects yet. Find one on ${os.here} or on GitHub.`}</MenuNone>}
          </MenuScroll>
        )}
        {tab === "mac" &&
          (mac === null ? (
            <MenuNone busy>Looking through your code folders</MenuNone>
          ) : (
            <>
              {mac.detail && <p className="lc-pc-warn">{tr(mac.detail)}</p>}
              <List label={`Repositories on ${os.here}`}>
              {mac.repos
                .filter((r) => match(r.name, r.path, r.remote))
                .map((r) => {
                  const p = projects.find((x) => x.id === r.projectId || pathKey(x.path, platform) === pathKey(r.path, platform));
                  return (
                    <Row
                      key={r.path}
                      title={r.name}
                      which={tilde(r.path)}
                      whichPath
                      note={[tilde(r.path), r.branch, r.lastCommitAt ? since(r.lastCommitAt) : "", noRemote(r.remote) ? "no GitHub remote" : ""].filter(Boolean).join(" · ")}
                      on={Boolean(p && p.id === value)}
                      icon={<I.folder size={16} />}
                      end={busy === r.path ? <span className="l-shimmer">Adding</span> : p ? "Added" : undefined}
                      disabled={busy !== null}
                      onPick={() => (p ? onPick(p) : void add(r.path, () => rpc("project.add", { path: r.path })))}
                    />
                  );
                })}
              {mac.repos.length === 0 ? !mac.detail && <MenuNone>No Git repositories in the usual folders.</MenuNone> : !mac.repos.some((r) => match(r.name, r.path, r.remote)) && <MenuNone>No repository here matches that.</MenuNone>}
              </List>
              {under(<>
              <Row title="Choose a folder…" note={`Any folder on ${os.here}`} icon={<I.folderPlus size={16} />} disabled={busy !== null} onPick={() =>
                  void bridge.pickFolder().then((path) => {
                    if (path) void add(path, () => rpc("project.add", { path }));
                  })
                } />
              <Row title="Look again" icon={<I.refresh size={16} />} onPick={() => lookAfresh("mac")} />
              </>)}
            </>
          ))}
        {tab === "github" &&
          (gh === null ? (
            <MenuNone busy>Asking GitHub</MenuNone>
          ) : gh.gh === "missing" ? (
            <>
              <PopTitle>It needs the GitHub CLI</PopTitle>
              <PopSay>Liner Code reads your repositories through it, signed in as you, and keeps no token of its own.</PopSay>
              <PopActs>
                <button type="button" className="lc-btn" data-kind="accent" data-size="sm" onClick={() => bridge.runInTerminal(ghInstall())}>
                  Install it in Terminal
                </button>
              </PopActs>
            </>
          ) : gh.gh === "signed-out" ? (
            <>
              <PopTitle>Connect GitHub</PopTitle>
              <PopSay>Sign the GitHub CLI in once; your repositories show here{ROUTINES_ON ? ", and routines can watch their pull requests" : ""}.</PopSay>
              <Row title="Sign in in Terminal" icon={<I.terminal size={16} />} onPick={() => bridge.runInTerminal("gh auth login")} />
              <Row title="I've signed in" icon={<I.refresh size={16} />} onPick={() => lookAfresh("github")} />
            </>
          ) : (
            <>
              {gh.detail && <p className="lc-pc-warn">{tr(gh.detail)}</p>}
              <List label="Your repositories on GitHub">
              {gh.repos
                .filter((r) => match(r.fullName, r.description))
                .map((r) => {
                  // The clone that is on this computer already is picked, and added where it is no project yet, never cloned a second time.
                  const at = cloneOf(r, folders, platform);
                  const p = projects.find((x) => x.id === r.projectId) ?? at?.project;
                  return (
                    <Row
                      key={r.fullName}
                      title={
                        <>
                          {r.fullName}
                          {r.private && <I.lock size={12} />}
                        </>
                      }
                      note={[r.description, r.pushedAt ? `pushed ${since(r.pushedAt)}` : ""].filter(Boolean).join(" · ")}
                      on={Boolean(p && p.id === value)}
                      icon={<ScmIcon id="github" size={16} />}
                      end={busy === r.fullName ? <span className="l-shimmer">Cloning</span> : p ? "Added" : at ? `On ${os.here}` : "Clone"}
                      disabled={busy !== null}
                      onPick={() => (p ? onPick(p) : void add(r.fullName, () => (at?.path ? rpc("project.add", { path: at.path }) : rpc("project.clone", { url: r.fullName }))))}
                    />
                  );
                })}
              {gh.repos.length === 0 ? !gh.detail && <MenuNone>No repositories on this account yet.</MenuNone> : !gh.repos.some((r) => match(r.fullName, r.description)) && <MenuNone>No repository matches that.</MenuNone>}
              </List>
              {under(<>
              <Row title="Look again" icon={<I.refresh size={16} />} onPick={() => lookAfresh("github")} />
              <MenuFoot>
                {gh.login ? `Signed in as ${gh.login}. ` : ""}Clones go to {tilde(root ?? "~/Code")}.
              </MenuFoot>
              </>)}
            </>
          ))}
      {extra}
    </div>
  );
}

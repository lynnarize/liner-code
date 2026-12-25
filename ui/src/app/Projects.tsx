/*
  Choosing a project, the way GitHub Desktop adds one: the projects already here, the Git
  repositories found on this Mac, or your repositories on GitHub (through the GitHub CLI,
  signed in as you), which clone with one press. Picking one that isn't here yet adds it.
  The quick pick is the one menus use: a field that finds, your projects on one line each, the last used
  first, then Add a project and Manage projects; From GitHub and Find on this Mac open the full
  chooser's lists at its side.
*/
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ROUTINES_ON, type FoundRepo, type GitHubRepo, type Project } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { toast } from "@liner/components/toast/toast";
import { bridge, ghInstall } from "./bridge";
import { rpc, useEngine } from "./engine";
import { I } from "./icons";
import { tr } from "./lang.ts";
import { listedProjects, since } from "./model";
import { MenuFind, MenuFoot, MenuNone, MenuScroll, PopActs, PopSay, PopTitle, Row, Sep, SubMenu } from "./ui";
import * as os from "./os";
import { parentHint, sharedNames } from "./path-hint";
import { ProjectRowMark } from "./ProjectMark";
import "./models.css";

type Tab = "here" | "mac" | "github";
type GitHub = { gh: "ready" | "missing" | "signed-out"; detail?: string; login?: string; repos: GitHubRepo[] };

// Scanning and asking GitHub take a moment, so the answers are kept while the app is open.
let found: Promise<{ repos: FoundRepo[]; detail?: string }> | null = null;
let github: Promise<GitHub> | null = null;
const tilde = os.tilde;

/**
  The project picker, in the menus' own shape: a field that finds, your projects a row each (the last used first, the rest by name; past seven
  the list scrolls in itself) with a tick on the one picked, `none` (No project) under them, then, after a line, Add a project, which opens the ways to add
  one at its side (a folder on this Mac, from GitHub, found on this Mac, and `more`, such as the sample), and Manage projects, which is
  Settings › Projects. A project of the same name as another says where it is. Give it a Pop or a SubMenu with `menu`.
*/
export function ProjectQuickPick({ value, onPick, more = [], none, close }: { value?: string; onPick: (p: Project) => void; more?: { title: string; icon: ReactNode; onPick: () => void }[]; none?: { title: string; on?: boolean; onPick: () => void }; close?: () => void }) {
  const all = useEngine((s) => s.projects);
  const threads = useEngine((s) => s.threads);
  const [query, setQuery] = useState("");
  // When you last worked in each project: its newest session's last activity.
  const used = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of threads) if (!t.archived) m.set(t.projectId, Math.max(m.get(t.projectId) ?? 0, t.updatedAt));
    return m;
  }, [threads]);
  const projects = useMemo(() => listedProjects(all).sort((a, b) => (used.get(b.id) ?? 0) - (used.get(a.id) ?? 0) || a.name.localeCompare(b.name)), [all, used]);
  const shared = useMemo(() => sharedNames(projects), [projects]);
  const q = query.trim().toLowerCase();
  const shown = q ? projects.filter((p) => p.name.toLowerCase().includes(q) || p.path.toLowerCase().includes(q)) : projects;
  const add = (path: string | null) => {
    if (!path) return;
    void rpc("project.add", { path }).then(onPick, (e: Error) => toast.error(e.message));
  };
  return (
    <>
      <MenuFind label="Find a project" value={query} onChange={setQuery} onEnter={() => shown[0] && onPick(shown[0])} />
      <MenuScroll label="Your projects">
        {shown.map((p) => (
          <Row key={p.id} title={p.name} which={shared.has(p.id) ? parentHint(p.name, tilde(p.path)) ?? tilde(p.path) : undefined} whichPath note={tilde(p.path)} on={p.id === value} icon={<ProjectRowMark id={p.id} name={p.name} />} onPick={() => onPick(p)} />
        ))}
        {q && shown.length === 0 && <MenuNone>No project matches that.</MenuNone>}
        {!q && projects.length === 0 && <MenuNone>No projects yet.</MenuNone>}
      </MenuScroll>
      {none && !q && <Row title={none.title} icon={<ProjectRowMark />} on={none.on || undefined} onPick={none.onPick} />}
      <Sep />
      <SubMenu title="Add a project" icon={<I.folderPlus size={16} />} label="The ways to add a project">
        {() => (
          <>
            <Row title={`A folder on ${os.here}`} icon={<I.folder size={16} />} onPick={() => void bridge.pickFolder().then(add)} />
            <SubMenu title={`Find on ${os.here}`} icon={<I.laptop size={16} />} label={`Repositories on ${os.here}`}>
              {() => <ProjectChooser value={value} onPick={onPick} initialTab="mac" only />}
            </SubMenu>
            <SubMenu title="From GitHub" icon={<I.box size={16} />} label="Your repositories on GitHub">
              {() => <ProjectChooser value={value} onPick={onPick} initialTab="github" only />}
            </SubMenu>
            {more.length > 0 && <Sep />}
            {more.map((m) => (
              <Row key={m.title} title={m.title} icon={m.icon} onPick={m.onPick} />
            ))}
          </>
        )}
      </SubMenu>
      <Row title="Manage projects" icon={<I.settings size={16} />} onPick={() => (close?.(), window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: "projects" })))} />
    </>
  );
}

/**
  The full chooser. `only`: it shows the one list it opened on, with no switch between lists over it (Home's quick pick,
  where From GitHub and Find on this Mac each open their own list with a way back, as a menu's rows do).
*/
export function ProjectChooser({ value, onPick, need, extra, initialTab = "here", only }: { value?: string; onPick: (p: Project) => void; need?: "github"; extra?: ReactNode; initialTab?: Tab; only?: boolean }) {
  // A design on its own is Liner Design's, never one of the projects to choose here.
  const all = useEngine((s) => s.projects);
  const projects = useMemo(() => listedProjects(all), [all]);
  const root = useEngine((s) => s.settings.projectsRoot);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [query, setQuery] = useState("");
  const [mac, setMac] = useState<{ repos: FoundRepo[]; detail?: string } | null>(null);
  const [gh, setGh] = useState<GitHub | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const loadMac = (again = false) => {
    // A failed scan keeps its words, as the GitHub tab does: an empty list alone would read as no repositories.
    if (again || !found) found = rpc("projects.scan", {}).then((repos) => ({ repos })).catch((e) => ({ repos: [] as FoundRepo[], detail: e instanceof Error ? e.message : String(e) }));
    setMac(null);
    void found.then(setMac);
  };
  const loadGh = (again = false) => {
    if (again || !github) github = rpc("github.repos", {}).catch((e) => ({ gh: "ready" as const, detail: e instanceof Error ? e.message : String(e), repos: [] }));
    setGh(null);
    void github.then(setGh);
  };
  useEffect(() => {
    if (tab === "mac" && !mac) loadMac();
    if (tab === "github" && !gh) loadGh();
  }, [tab]);

  const q = query.trim().toLowerCase();
  const match = (...s: (string | undefined)[]) => !q || s.some((x) => x?.toLowerCase().includes(q));
  const here = useMemo(() => [...projects].filter((p) => match(p.name, p.path, p.remote)).sort((a, b) => a.name.localeCompare(b.name)), [projects, q]);

  const add = async (key: string, run: () => Promise<Project>) => {
    setBusy(key);
    try {
      const p = await run();
      found = null;
      github = null;
      onPick(p);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  const noRemote = (remote?: string) => need === "github" && !remote;

  return (
    <div className="lc-pc">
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
              <MenuScroll label={`Repositories on ${os.here}`}>
              {mac.repos
                .filter((r) => match(r.name, r.path, r.remote))
                .map((r) => {
                  const p = projects.find((x) => x.path === r.path);
                  return (
                    <Row
                      key={r.path}
                      title={r.name}
                      which={tilde(r.path)}
                      whichPath
                      note={[tilde(r.path), r.branch, r.lastCommitAt ? since(r.lastCommitAt) : "", noRemote(r.remote) ? "no GitHub remote" : ""].filter(Boolean).join(" · ")}
                      on={p?.id === value}
                      icon={<I.folder size={16} />}
                      end={busy === r.path ? <span className="l-shimmer">Adding</span> : p ? "Added" : undefined}
                      disabled={busy !== null}
                      onPick={() => (p ? onPick(p) : void add(r.path, () => rpc("project.add", { path: r.path })))}
                    />
                  );
                })}
              {mac.repos.length === 0 ? !mac.detail && <MenuNone>No Git repositories in the usual folders.</MenuNone> : !mac.repos.some((r) => match(r.name, r.path, r.remote)) && <MenuNone>No repository here matches that.</MenuNone>}
              </MenuScroll>
              <Sep />
              <Row title="Choose a folder…" note={`Any folder on ${os.here}`} icon={<I.folderPlus size={16} />} disabled={busy !== null} onPick={() =>
                  void bridge.pickFolder().then((path) => {
                    if (path) void add(path, () => rpc("project.add", { path }));
                  })
                } />
              <Row title="Look again" icon={<I.refresh size={16} />} onPick={() => loadMac(true)} />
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
              <Row title="I've signed in" icon={<I.refresh size={16} />} onPick={() => loadGh(true)} />
            </>
          ) : (
            <>
              {gh.detail && <p className="lc-pc-warn">{tr(gh.detail)}</p>}
              <MenuScroll label="Your repositories on GitHub">
              {gh.repos
                .filter((r) => match(r.fullName, r.description))
                .map((r) => {
                  const p = r.projectId ? projects.find((x) => x.id === r.projectId) : undefined;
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
                      icon={<I.box size={16} />}
                      end={busy === r.fullName ? <span className="l-shimmer">Cloning</span> : p ? "Added" : "Clone"}
                      disabled={busy !== null}
                      onPick={() => (p ? onPick(p) : void add(r.fullName, () => rpc("project.clone", { url: r.fullName })))}
                    />
                  );
                })}
              {gh.repos.length === 0 ? !gh.detail && <MenuNone>No repositories on this account yet.</MenuNone> : !gh.repos.some((r) => match(r.fullName, r.description)) && <MenuNone>No repository matches that.</MenuNone>}
              </MenuScroll>
              <Sep />
              <Row title="Look again" icon={<I.refresh size={16} />} onPick={() => loadGh(true)} />
              <MenuFoot>
                {gh.login ? `Signed in as ${gh.login}. ` : ""}Clones go to {tilde(root ?? "~/Code")}.
              </MenuFoot>
            </>
          ))}
      {extra}
    </div>
  );
}

/*
  Where work happens, as one menu: the folder picker over New session's box, and the same list wherever a folder is chosen (Projects.tsx
  ProjectQuickPick). One field over everything. Under it No project and the last four folders you worked in, then All folders: this
  computer's, your other computers and GitHub, each opening its own list beside the menu, and at the foot Open a folder…, which takes any
  folder on this computer. A folder is one row, whatever tools worked in it, and joins the last four only once you write in it. Which rows
  there are is folder-list.ts; what is on the disk and on GitHub is folder-finds.ts.
  PickList, PickFoot and PickRow are the parts the branch's and the computer's pickers (Home.tsx) are built of too, so the three are one shape.
*/
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { familyOf, IMPORT_NAMES, IMPORT_SOURCES, splitModel, type GitHubRepo, type ImportSource, type Project } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge, ghInstall } from "./bridge";
import { serverName } from "./bots/server-words";
import { rpc, useEngine } from "./engine";
import { lookAfresh, lookGitHub, lookMac, useFinds } from "./folder-finds";
import { cloneOf, foldersHere, listHere, matching, pathKey, recentsOf, toolsAt, usedAt, type Folder } from "./folder-list.ts";
import { I } from "./icons";
import { useImports } from "./imported-store";
import { tr } from "./lang.ts";
import { threadModel } from "./model";
import { NO_PROJECT_SAID } from "./no-project.ts";
import * as os from "./os";
import { parentHint, sharedNames } from "./path-hint";
import { ProjectRowMark } from "./ProjectMark";
import { ScmIcon } from "./scm-icons";
import { toolName } from "./settings/tools";
import { rowAgo } from "./side-folders.ts";
import { MenuFind, MenuNone, PanelHead, PopSay, PopTitle, Row, Sep, SubMenu } from "./ui";
import "./folders.css";

/** The part of a wide picker that scrolls, between its field and its foot. */
export function PickList({ label, children }: { label: string; children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null);
  // It fades at an edge it runs on past (data-up, data-down), so a list cut right under a row still says there is more.
  useLayoutEffect(() => {
    const el = list.current!;
    const look = () => {
      el.toggleAttribute("data-up", el.scrollTop > 2);
      el.toggleAttribute("data-down", el.scrollTop + el.clientHeight < el.scrollHeight - 2);
    };
    look();
    const ro = new ResizeObserver(look);
    ro.observe(el);
    el.addEventListener("scroll", look, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", look);
    };
  });
  return (
    <div ref={list} className="lc-fm-list" role="group" aria-label={label}>
      {children}
    </div>
  );
}
/** Its foot, after a whole line: what is always there, however long the list is. */
export const PickFoot = ({ children }: { children: ReactNode }) => <div className="lc-fm-foot">{children}</div>;

/** The first row a search found: the one Enter takes, lit until the pointer or the keyboard is on another. `off`: an × beside the row, and Delete on it. */
export function PickRow({ lit, off, children }: { lit?: boolean; off?: { label: string; onOff: () => void }; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const take = () => {
    // The keyboard goes to the row that comes up in its place, or the one before the last.
    const rows = [...(box.current?.parentElement?.querySelectorAll<HTMLElement>("[role^='menuitem']") ?? [])];
    const at = rows.findIndex((r) => box.current?.contains(r));
    (rows[at + 1] ?? rows[at - 1])?.focus({ preventScroll: true });
    off?.onOff();
  };
  const keys = (e: KeyboardEvent) => {
    if (!off || (e.key !== "Delete" && e.key !== "Backspace")) return;
    e.preventDefault();
    take();
  };
  return (
    <div ref={box} className="lc-fm-r" data-lit={lit || undefined} onKeyDown={off && keys}>
      {children}
      {off && (
        <button type="button" className="lc-fm-x l-focus" aria-label={off.label} title={off.label} onClick={take}>
          <I.close size={14} />
        </button>
      )}
    </div>
  );
}

/** One of your computers as the menu lists it (Home.tsx works out how each stands). */
export type ComputerPick = { id: string; name: string; icon: ReactNode; /** How it stands: "Asleep", "2 working". */ end?: string; /** Why it can't be picked, or what picking it does. */ note?: string; disabled?: boolean; /** Picked now, in the place of a folder. */ on?: boolean };

type Props = {
  /** The project picked now. */
  value?: string;
  onPick: (p: Project) => void;
  /** No project, first of the recents, where work can be without a folder. */
  none?: { on: boolean; onPick: () => void };
  /** Your other computers, where a session can start on one: their own list and their own part of a search. */
  computers?: { list: ComputerPick[]; onPick: (id: string) => void };
  /** The Demo's sample project, while the Demo is on and it isn't here yet. */
  sample?: () => void;
  close?: () => void;
};

/** The folders of this computer and what is known of them, for the menu and for Home's own choice of where to start. */
export function useFolders(): Folder[] {
  const projects = useEngine((s) => s.projects);
  const threads = useEngine((s) => s.threads);
  const home = useEngine((s) => s.home);
  const demo = useEngine((s) => s.settings.showDemo === true);
  const platform = useEngine((s) => s.platform);
  return useMemo(() => foldersHere(projects, usedAt(threads), { home, demo, platform }), [projects, threads, home, demo, platform]);
}

/** The names of the tools that worked in a folder, by its path: in sessions here, and in those that wait in Imported. */
function useTools(): (path: string) => string[] {
  const projects = useEngine((s) => s.projects);
  const threads = useEngine((s) => s.threads);
  const agents = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  const platform = useEngine((s) => s.platform);
  const waiting = useImports().sessions;
  return useMemo(() => {
    const paths = new Map(projects.map((p) => [p.id, p.path]));
    const here = threads.flatMap((t) => {
      const path = paths.get(t.projectId);
      const tool = familyOf(splitModel(threadModel(t, agents, providers)).provider);
      // The Demo is no tool, and one only brought in is among those that wait.
      return path && !t.imported && !t.security && tool !== "demo" ? [{ path, tool: tool === "acp" ? splitModel(threadModel(t, agents, providers)).provider : tool }] : [];
    });
    const by = toolsAt(here, waiting, IMPORT_SOURCES, platform);
    const name = (t: string) => IMPORT_NAMES[t as ImportSource] ?? toolName(t, providers.find((p) => p.id === t)?.label ?? t);
    return (path) => (by.get(pathKey(path, platform)) ?? []).map(name);
  }, [projects, threads, agents, providers, waiting, platform]);
}

export function FolderMenu({ value, onPick, none, computers, sample, close }: Props) {
  const all = useEngine((s) => s.projects);
  // In a server's window the folders are the server's.
  const server = useEngine((s) => serverName(s));
  const folders = useFolders();
  const platform = useEngine((s) => s.platform);
  const toolsOf = useTools();
  const finds = useFinds();
  const [query, setQuery] = useState("");
  // Which one is being added or cloned: its row says so, and nothing else can be pressed meanwhile.
  const [busy, setBusy] = useState<string | null>(null);
  const q = query.trim();
  useEffect(() => lookMac(), []);
  // GitHub is asked as you look for something, or open its list: not for every look at the menu.
  useEffect(() => void (q && lookGitHub()), [Boolean(q)]);

  const recent = useMemo(() => recentsOf(folders), [folders]);
  const { worked, unused } = useMemo(() => listHere(folders, finds.mac?.repos ?? [], all, platform), [folders, finds.mac, all, platform]);
  // Two of one name each say where they are.
  const twins = useMemo(() => sharedNames([...worked.map((f) => ({ id: f.project.path, name: f.project.name })), ...unused.map((u) => ({ id: u.path, name: u.name }))]), [worked, unused]);
  const where = (path: string, name: string) => (twins.has(path) ? (parentHint(name, os.tilde(path)) ?? os.tilde(path)) : undefined);
  const here = server ?? os.Here;

  const make = async (key: string, run: () => Promise<Project>) => {
    setBusy(key);
    try {
      const p = await run();
      lookMac(true);
      if (finds.github) lookGitHub(true);
      onPick(p);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  const add = (path: string) => void make(path, () => rpc("project.add", { path }));
  const open = () => void bridge.pickFolder().then((path) => path && add(path));
  const takeRepo = (r: GitHubRepo) => {
    const at = cloneOf(r, folders, platform);
    if (at?.project) onPick(at.project);
    else if (at?.path) add(at.path);
    else void make(r.fullName, () => rpc("project.clone", { url: r.fullName }));
  };
  const takeOff = (p: Project) => void rpc("project.update", { id: p.id, offRecents: true }).catch((e: Error) => toast.error(e.message));

  /** A folder's row. `end`: when you last worked in it, only where the list is about that. */
  const folderRow = (path: string, name: string, project: Project | undefined, o: { lit?: boolean; end?: string; off?: boolean } = {}) => (
    <PickRow key={path} lit={o.lit} off={o.off && project ? { label: `Take ${name} off this list. Its sessions stay.`, onOff: () => takeOff(project) } : undefined}>
      <Row
        title={name}
        which={where(path, name)}
        whichPath
        // Where it is, and which tools worked in it: one row for them all, so this is where they are told apart.
        note={[os.tilde(path), toolsOf(path).join(", ")].filter(Boolean).join(" · ")}
        // Ticked among the recents, where it is one of a few to choose from; in the long list its end says when it was used.
        on={project && project.id === value && o.end === undefined ? true : undefined}
        icon={<ProjectRowMark id={project?.id ?? path} name={name} />}
        end={busy === path ? <span className="l-shimmer">Adding</span> : o.end}
        disabled={busy !== null}
        onPick={() => (project ? onPick(project) : add(path))}
      />
    </PickRow>
  );
  const computerRow = (c: ComputerPick, lit = false) => (
    <PickRow key={c.id} lit={lit}>
      <Row title={c.name} icon={c.icon} end={c.end} on={c.on || undefined} note={c.note} disabled={c.disabled || busy !== null} onPick={() => computers!.onPick(c.id)} />
    </PickRow>
  );
  const repoRow = (r: GitHubRepo, lit = false) => {
    const at = cloneOf(r, folders, platform);
    return (
      <PickRow key={r.fullName} lit={lit}>
        <Row title={r.fullName} note={[r.description, r.private ? "Private" : ""].filter(Boolean).join(" · ") || undefined} icon={<ScmIcon id="github" size={16} />} end={busy === r.fullName ? <span className="l-shimmer">Cloning</span> : at ? <span className="lc-row-v">On {server ?? os.here}</span> : "Clone"} disabled={busy !== null} onPick={() => takeRepo(r)} />
      </PickRow>
    );
  };

  // What a search finds, in its three groups: a repository that is here already is its folder, and not a second row.
  const hits = useMemo(() => {
    if (!q) return null;
    const mine = matching([...worked.map((f) => ({ path: f.project.path, name: f.project.name, project: f.project as Project | undefined })), ...unused.map((u) => ({ path: u.path, name: u.name, project: u.project }))], q, (x) => x.name, (x) => os.tilde(x.path));
    const pcs = matching(computers?.list ?? [], q, (c) => c.name);
    const repos = matching((finds.github?.repos ?? []).filter((r) => !cloneOf(r, folders, platform)), q, (r) => r.fullName, (r) => r.description);
    return { mine, pcs, repos, any: mine.length + pcs.length + repos.length > 0 };
  }, [q, worked, unused, computers, finds.github, folders]);
  const takeFirst = () => {
    if (!hits || busy) return;
    const [m] = hits.mine;
    if (m) return m.project ? onPick(m.project) : add(m.path);
    const pc = hits.pcs.find((c) => !c.disabled);
    if (pc) return computers!.onPick(pc.id);
    if (hits.repos[0]) takeRepo(hits.repos[0]);
  };
  const sampleRow = sample && <Row title="Try the sample project" icon={<I.mark size={16} />} onPick={sample} />;

  return (
    <div className="lc-fm">
      <MenuFind label={computers ? "Search folders, GitHub, computers…" : "Search folders and GitHub…"} value={query} onChange={setQuery} onEnter={takeFirst} />
      {hits ? (
        <PickList label="What was found">
          {hits.mine.length > 0 && <PanelHead>On {server ?? os.here}</PanelHead>}
          {hits.mine.map((m, i) => folderRow(m.path, m.name, m.project, { lit: i === 0 }))}
          {hits.pcs.length > 0 && hits.mine.length > 0 && <Sep />}
          {hits.pcs.length > 0 && <PanelHead>Your computers</PanelHead>}
          {hits.pcs.map((c, i) => computerRow(c, !hits.mine.length && i === 0))}
          {hits.repos.length > 0 && hits.mine.length + hits.pcs.length > 0 && <Sep />}
          {hits.repos.length > 0 && <PanelHead>GitHub</PanelHead>}
          {hits.repos.map((r, i) => repoRow(r, !hits.mine.length && !hits.pcs.length && i === 0))}
          {!hits.any && (finds.mac === null || finds.github === null ? <MenuNone busy>Looking for it</MenuNone> : <MenuNone>Nothing by that name. Open a folder to use one that isn’t listed.</MenuNone>)}
        </PickList>
      ) : (
        <PickList label="Folders">
          {(none || recent.length > 0) && <PanelHead>Recents</PanelHead>}
          {none && (
            <PickRow>
              <Row title={NO_PROJECT_SAID} icon={<ProjectRowMark />} on={none.on || undefined} onPick={none.onPick} />
            </PickRow>
          )}
          {recent.map((f) => folderRow(f.project.path, f.project.name, f.project, { off: true }))}
          {(none || recent.length > 0) && <Sep />}
          <PanelHead>All folders</PanelHead>
          <SubMenu hover title={here} icon={server ? <I.server size={16} /> : <I.laptop size={16} />} label={`Folders on ${server ?? os.here}`}>
            {() => (
              <div className="lc-fm">
                <PickList label={`Folders on ${server ?? os.here}`}>
                  {worked.length > 0 && <PanelHead>You worked in</PanelHead>}
                  {worked.map((f) => folderRow(f.project.path, f.project.name, f.project, { end: rowAgo(f.used!) }))}
                  {worked.length > 0 && (unused.length > 0 || sampleRow) && <Sep />}
                  {(unused.length > 0 || sampleRow) && <PanelHead>Not used here yet</PanelHead>}
                  {unused.map((u) => folderRow(u.path, u.name, u.project))}
                  {sampleRow}
                  {finds.mac === null ? <MenuNone busy>Looking through your code folders</MenuNone> : finds.mac.detail ? <p className="lc-pc-warn">{tr(finds.mac.detail)}</p> : !worked.length && !unused.length && !sampleRow && <MenuNone>No folders yet. Open one, or clone one from GitHub.</MenuNone>}
                </PickList>
                <PickFoot>
                  <Row title="Manage folders" icon={<I.settings size={16} />} onPick={() => (close?.(), window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: "projects" })))} />
                </PickFoot>
              </div>
            )}
          </SubMenu>
          {computers && computers.list.length > 0 && (
            <SubMenu hover title="Your computers" icon={<I.server size={16} />} label="Your computers">
              {() => (
                <div className="lc-fm">
                  <PickList label="Your computers">{computers.list.map((c) => computerRow(c))}</PickList>
                </div>
              )}
            </SubMenu>
          )}
          <SubMenu hover title="GitHub" icon={<ScmIcon id="github" size={16} />} label="Your repositories on GitHub">
            {() => <GitHubList row={repoRow} />}
          </SubMenu>
        </PickList>
      )}
      <PickFoot>
        <Row title="Open a folder…" note={`Any folder on ${server ?? os.here}`} icon={<I.folderOpen size={16} />} disabled={busy !== null} onPick={open} />
      </PickFoot>
    </div>
  );
}

/** Your repositories, asked for as the list opens: or what stands in the way, with the one thing to do about it. */
function GitHubList({ row }: { row: (r: GitHubRepo) => ReactNode }) {
  const gh = useFinds().github;
  useEffect(() => lookGitHub(), []);
  const again = <Row title="Look again" icon={<I.refresh size={16} />} onPick={() => lookAfresh("github")} />;
  return (
    <div className="lc-fm">
      <PickList label="Your repositories on GitHub">
        {gh === null ? (
          <MenuNone busy>Asking GitHub</MenuNone>
        ) : gh.gh === "missing" ? (
          <>
            <PopTitle>It needs the GitHub CLI</PopTitle>
            <PopSay>Liner Code reads your repositories through it, signed in as you, and keeps no token of its own.</PopSay>
            <Row title="Install it in Terminal" icon={<I.terminal size={16} />} onPick={() => bridge.runInTerminal(ghInstall())} />
            {again}
          </>
        ) : gh.gh === "signed-out" ? (
          <>
            <PopTitle>Connect GitHub</PopTitle>
            <PopSay>Sign the GitHub CLI in once; your repositories show here.</PopSay>
            <Row title="Sign in in Terminal" icon={<I.terminal size={16} />} onPick={() => bridge.runInTerminal("gh auth login")} />
            <Row title="I've signed in" icon={<I.refresh size={16} />} onPick={() => lookAfresh("github")} />
          </>
        ) : (
          <>
            {gh.detail && <p className="lc-pc-warn">{tr(gh.detail)}</p>}
            {gh.repos.map((r) => row(r))}
            {gh.repos.length === 0 && !gh.detail && <MenuNone>No repositories on this account yet.</MenuNone>}
            {(gh.detail || gh.repos.length === 0) && again}
          </>
        )}
      </PickList>
    </div>
  );
}

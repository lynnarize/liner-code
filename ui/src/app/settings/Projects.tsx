/*
  Settings › Projects and git › Projects: the folders agents work in, newest work first, each a row that opens the project's own page over
  the place (the shell holds which is open, so the bar reads Settings / Projects and git / its name, and Escape goes back). A project's page: its
  folder, who new sessions start with and how its worktrees are cleaned up (the rules in Maintenance, never, or rules of its own), its
  scripts, what every agent there knows (its rules, kept in AGENTS.md, and the facts agents saved), how a new worktree is set up, and Remove at the
  foot. A project whose folder is gone says so on its row, and its page offers Find it… to point it at the folder again.
*/
import { useEffect, useRef, useState, type RefObject } from "react";
import type { CleanupRules, Project, ProjectCleanup, ProjectRules, ProjectScript } from "@contracts";
import { tripsAsk } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge, isNative } from "../bridge";
import { rpc, useEngine } from "../engine";
import { I } from "../icons";
import { commandOn, glyphs, specOf } from "../keymap";
import { listedProjects, plural } from "../model";
import * as os from "../os";
import { ProjectRowMark } from "../ProjectMark";
import { ProjectChooser } from "../Projects";
import { REMOVE_IT } from "../same-words";
import { ScmIcon } from "../scm-icons";
import { ConfirmDialog } from "../system";
import { Kbd, Pop, Row as MenuRow, Sep, SubMenu, takeFocus, Unfold, UnfoldRows } from "../ui";
import { removeAsk, removedToast, removeLabel, sessionsGoing } from "./asks";
import { FindField } from "./FindField";
import { RuleRows } from "./Maintenance";
import { ActionRow, ChoiceRow, FactRow, HostTile, Mono, OpenRow, Row as Field, Section as Group, SmallButton, SwitchRow } from "./parts";
import { fail, NONE, save } from "./shared";
import { findProjects, newestFirst, PROJECTS_SHOWN, projectCleanNote, projectFacts, removeNote, WORKTREE_RULES } from "./upkeep";
import "./projects.css";

const tilde = os.tilde;
/** The box a menu opens from, in a row's end: a small button like any other there. */
const BOX = { triggerClass: "lc-btn lc-st-btn", triggerAttrs: { "data-kind": "box" } };

/** Adds a folder as a project, picked in the system's own dialog. */
const addFolder = () =>
  void bridge.pickFolder().then((p) => {
    if (p)
      void rpc("project.add", { path: p })
        .then((x) => toast.success(`Added ${x.name}`))
        .catch(fail);
  });

/** The projects as rows, with the ways to add one at the end. */
export function ProjectsGroup({ onOpen }: { onOpen: (id: string) => void }) {
  // Designs on their own are Liner Design's: listed there, not here.
  const projects = listedProjects(useEngine((x) => x.projects));
  const threads = useEngine((x) => x.threads);
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const hits = findProjects(newestFirst(projects, threads), query);
  // A search shows all it finds; otherwise the newest few, then Show all.
  const shown = query.trim() || all ? hits : hits.slice(0, PROJECTS_SHOWN);
  return (
    <Group title="Projects" anchor="projects">
      {projects.length > PROJECTS_SHOWN && <FindField value={query} onChange={setQuery} placeholder="Find a project" />}
      {shown.map((p) => {
        const facts = projectFacts(p, threads.filter((t) => t.projectId === p.id && !t.archived).length);
        return <OpenRow key={p.id} lead={<ProjectRowMark id={p.id} name={p.name} size={18} />} title={<span title={p.path}>{p.name}</span>} note={p.missing ? <span className="lc-st-whole" data-tone="warn">{facts}</span> : facts} words={p.path} onOpen={() => onOpen(p.id)} />;
      })}
      {query.trim() && !shown.length && <FactRow title="No project by that name" />}
      {hits.length > shown.length && <ActionRow title={plural(hits.length - shown.length, "more project")} note="Newest work first." action="Show all" onAct={() => setAll(true)} />}
      <Field lead={<I.folderPlus size={18} />} title="Add a project" note="A folder, or one from GitHub." words="add clone repository folder">
        <Pop label="Add a project" menu align="end" {...BOX} trigger="Add">
          {(close) => (
            <>
              <MenuRow title={`A folder on ${os.here}`} icon={<I.folder size={16} />} onPick={() => (close(), addFolder())} />
              <SubMenu title={`Find on ${os.here}`} icon={<I.laptop size={16} />} label={`Repositories on ${os.here}`}>
                {() => <ProjectChooser onPick={(p) => (close(), onOpen(p.id))} initialTab="mac" only />}
              </SubMenu>
              <SubMenu title="From GitHub" icon={<ScmIcon id="github" size={16} />} label="Your repositories on GitHub">
                {() => <ProjectChooser onPick={(p) => (close(), onOpen(p.id))} initialTab="github" only />}
              </SubMenu>
            </>
          )}
        </Pop>
      </Field>
    </Group>
  );
}

/** One project's page. One removed while its page was open (its own Remove, or another window) goes back to the list. `heading` is the page's title, which it draws itself. */
export function ProjectPlace({ id, onGone: onOpen, heading }: { id: string; onGone: (id: null) => void; heading: RefObject<HTMLHeadingElement | null> }) {
  const project = listedProjects(useEngine((x) => x.projects)).find((p) => p.id === id);
  const gone = !project;
  useEffect(() => {
    if (gone) onOpen(null);
  }, [gone]);
  return project ? <ProjectPage project={project} heading={heading} /> : null;
}

const CLEANUPS: { value: ProjectCleanup; label: string }[] = [
  { value: "inherit", label: "As everywhere" },
  { value: "never", label: "Never" },
  { value: "own", label: "By its own rules" },
];

/** Whether its code may be copied to a server of yours, for sessions that go on there (contracts/src/trips.ts): asked once, and changed here. Turned off, that server lets go of what was copied. */
function MayGo({ project: p }: { project: Project }) {
  const servers = useEngine((x) => x.servers);
  const asks = useEngine((x) => tripsAsk(x.settings));
  const on = useEngine((x) => x.tripsOn);
  const takes = servers.filter((s) => s.facts?.trips);
  if (!on || !takes.length) return null;
  return (
    <Group title="On your servers">
      {takes.map((s) => (
        <SwitchRow
          key={s.id}
          title={`Sessions may go on on ${s.name}`}
          note="Its code is copied there. Keys and .env files stay."
          checked={p.trips?.[s.id]?.yes ?? !asks}
          onChange={(yes) => void rpc("trips.answer", { projectId: p.id, serverId: s.id, yes }).catch(fail)}
        />
      ))}
    </Group>
  );
}

function ProjectPage({ project: p, heading }: { project: Project; heading: RefObject<HTMLHeadingElement | null> }) {
  const agents = useEngine((x) => x.agents);
  const threads = useEngine((x) => x.threads);
  const showDemo = useEngine((x) => x.settings.showDemo === true);
  const everywhere = useEngine((x) => x.settings.cleanup);
  // The fallback goes outside the selector: a fresh [] from inside it is a new snapshot on every read, and React loops until the page breaks.
  const hooksTrusted = useEngine((x) => x.settings.worktreeHooksTrusted) ?? NONE;
  const anyDemo = useEngine((x) => x.projects.some((q) => q.agent === "demo"));
  // Remove deletes the project's sessions, which can't be undone, so it asks in the small dialog.
  const [asking, setAsking] = useState<Project | null>(null);
  const n = threads.filter((t) => t.projectId === p.id && !t.archived).length;
  // The Demo is offered while it's on, or while a project (the sample) starts with it, so that one still names who it has.
  const demo = showDemo || anyDemo;
  const options = [{ value: "", label: "Whoever Home picks" }, ...agents.filter((a) => a.id !== "demo" || demo).map((a) => ({ value: a.id, label: a.name, hint: a.id === "demo" ? "Scripted, no account" : a.role || undefined }))];
  const update = (patch: { agent?: string; setup?: string; cleanup?: ProjectCleanup; cleanupRules?: CleanupRules }) => void rpc("project.update", { id: p.id, ...patch }).catch(fail);
  const cleanup = p.cleanup ?? "inherit";
  // Its own rules start as a copy of the rules everywhere, so picking Its own changes nothing until you change a rule.
  const pickCleanup = (v: ProjectCleanup) => update(v === "own" && !p.cleanupRules ? { cleanup: v, cleanupRules: worktreeRules(everywhere) } : { cleanup: v });
  const find = () =>
    void bridge.pickFolder().then((path) => {
      if (path)
        void rpc("project.relocate", { id: p.id, path })
          .then((x) => toast.success(`Found ${x.name}`, { description: tilde(x.path) }))
          .catch(fail);
    });
  return (
    <>
      <header className="lc-st-head lc-at-head">
        <HostTile>
          <ProjectRowMark id={p.id} name={p.name} size={26} />
        </HostTile>
        <span className="lc-at-head-t">
          <h1 ref={heading} tabIndex={-1}>
            {p.name}
          </h1>
          <p>{projectFacts(p, n)}</p>
        </span>
      </header>
      <Group>
        {p.missing ? (
          <ActionRow title="Folder" note={<span className="lc-st-whole" data-tone="warn">Not at {tilde(p.path)} any more.</span>} action="Find it…" main onAct={find} />
        ) : isNative() ? (
          <ActionRow title="Folder" note={tilde(p.path)} action={`Show in ${os.fileManager}`} onAct={() => bridge.reveal(p.path)} />
        ) : (
          <FactRow title="Folder" note={tilde(p.path)} />
        )}
        {!p.git && !p.missing && <FactRow title="Not a Git repository" note="So no undo and no worktrees." />}
      </Group>

      <Group title="New sessions">
        <ChoiceRow title="Start with" note="Who works when one starts here." value={p.agent ?? ""} options={options} onPick={(agent) => update({ agent })} back={p.agent ? () => update({ agent: "" }) : undefined} />
        {/* Only a Git project has worktrees to clean up. */}
        {p.git && <ChoiceRow title="Clean up its worktrees" note={projectCleanNote(cleanup, everywhere)} value={cleanup} options={CLEANUPS} onPick={pickCleanup} back={cleanup === "inherit" ? undefined : () => pickCleanup("inherit")} />}
        <Unfold open={Boolean(p.git) && cleanup === "own"} className="lc-st-unrows">
          <RuleRows rules={p.cleanupRules} keys={WORKTREE_RULES} onChange={(cleanupRules) => update({ cleanupRules })} />
        </Unfold>
      </Group>

      {p.git && !p.missing && <MayGo project={p} />}

      <ScriptsEditor project={p} />

      <Group title="What every agent here knows">
        <RulesEditor project={p} />
        <MemoryEditor project={p} />
      </Group>

      {p.git && (
        <Group title="New worktrees">
          <Field title="Set up with" note="Runs before its first turn.">
            <input
              className="lc-input lc-mono lc-pj-setup"
              key={p.setup ?? ""}
              defaultValue={p.setup ?? ""}
              placeholder="npm install"
              spellCheck={false}
              aria-label={`Setup command for ${p.name}`}
              onBlur={(e) => e.target.value.trim() !== (p.setup ?? "") && update({ setup: e.target.value.trim() })}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            />
          </Field>
          <SwitchRow title="Run .liner/worktree-setup.sh" note={<span className="lc-st-whole">The repository’s own script. <Mono>LINER_WORKTREE_PORT_OFFSET</Mono> is set for it, so two copies don’t share a port.</span>} checked={hooksTrusted.includes(p.id)} onChange={(on) => save({ worktreeHooksTrusted: on ? [...new Set([...hooksTrusted, p.id])] : hooksTrusted.filter((id) => id !== p.id) })} />
        </Group>
      )}

      <Group>
        <ActionRow title={`Remove ${p.name}`} note={<span className="lc-st-whole">{removeNote(sessionsGoing(threads, p.id))}</span>} action="Remove…" onAct={() => setAsking(p)} />
      </Group>
      {asking && (
        <ConfirmDialog
          {...removeAsk(asking.name, sessionsGoing(threads, asking.id))}
          confirm={removeLabel(true, sessionsGoing(threads, asking.id))}
          onClose={() => setAsking(null)}
          onConfirm={(done) => {
            const said = removedToast(asking.name, sessionsGoing(threads, asking.id));
            void rpc("project.remove", { id: asking.id })
              .then(() => toast(said.title, { description: said.description }))
              .catch(fail);
            done();
          }}
        />
      )}
    </>
  );
}

/** The worktree rules out of the rules everywhere: a project's own can't hold Liner's own files, which belong to none. */
function worktreeRules(r: CleanupRules | undefined): CleanupRules {
  return { deleted: r?.deleted, merged: r?.merged, idleDays: r?.idleDays, settledDays: r?.settledDays, unchanged: r?.unchanged, keep: r?.keep };
}

/** What agents saved about a project with memory_add: every new session there starts with it. Shut, it says how many; open, each fact with Forget, a field to add one, and MEMORY.md itself. */
function MemoryEditor({ project }: { project: Project }) {
  const [facts, setFacts] = useState<string[] | null>(null);
  const [memFile, setMemFile] = useState<{ exists: boolean; text: string; path: string } | null>(null);
  /** Why the file that is there can't be opened here: an empty box in its place would be saved over it. */
  const [memShut, setMemShut] = useState<string | null>(null);
  const [memDraft, setMemDraft] = useState("");
  const [memOpen, setMemOpen] = useState(false);
  const [memSaving, setMemSaving] = useState(false);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [again, setAgain] = useState(0);
  useEffect(() => {
    void Promise.all([rpc("memory.list", { projectId: project.id }), rpc("memory.file.read", { projectId: project.id }).catch((e) => (e instanceof Error ? e.message : String(e)))])
      .then(([f, m]) => {
        setFacts(f);
        setMemShut(typeof m === "string" ? m : null);
        if (typeof m !== "string") {
          setMemFile(m);
          setMemDraft(m.text);
        }
        setFailed(null);
      })
      .catch((e) => setFailed(e instanceof Error ? e.message : String(e)));
  }, [project.id, again]);
  // The row stays while the first read is out, and says a failed one: empty words would read as nothing saved.
  if (failed)
    return (
      <ActionRow title="Memory" note={<span role="alert">{failed}</span>} action="Look again" onAct={() => (setFailed(null), setFacts(null), setAgain((n) => n + 1))} />
    );
  if (!facts) return <Field title="Memory" note={<span className="l-shimmer">Reading what agents saved</span>} />;
  const add = () => {
    if (!draft.trim()) return;
    void rpc("memory.add", { projectId: project.id, fact: draft })
      .then((f) => (setFacts(f), setDraft("")))
      .catch(fail);
  };
  const saveFile = () => {
    setMemSaving(true);
    void rpc("memory.file.write", { projectId: project.id, text: memDraft })
      .then((m) => {
        setMemFile(m);
        setMemDraft(m.text);
        toast("Saved MEMORY.md");
      })
      .catch(fail)
      .finally(() => setMemSaving(false));
  };
  return (
    <>
      <ActionRow title="Memory" note={facts.length ? `${plural(facts.length, "fact")}. Every new session starts with them.` : "Facts agents save as they learn them."} action={open ? "Hide" : facts.length ? "Show" : "Add one"} onAct={() => setOpen(!open)} />
      <Unfold open={open} className="lc-st-unfold">
        <div className="lc-mem lc-pj-mem">
          <UnfoldRows className="lc-mem-un">{facts.map((f, i) => (
            <div key={`${facts.slice(0, i).filter((x) => x === f).length}:${f}`} className="lc-mem-row">
              <span>{f}</span>
              <SmallButton label={`Forget: ${f}`} onClick={() => void rpc("memory.forget", { projectId: project.id, fact: f }).then(setFacts).catch(fail)}>
                Forget
              </SmallButton>
            </div>
          ))}</UnfoldRows>
          <form
            className="lc-mem-add"
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
          >
            <input className="lc-input" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add one yourself, like: tests run with npm test -- --run" aria-label={`Something agents should remember about ${project.name}`} />
            <SmallButton disabled={!draft.trim()} onClick={add}>
              Remember
            </SmallButton>
          </form>
          <div className="lc-pj-memfile">
            {memShut ? <span className="lc-sinfo-note">{memShut}</span> : <SmallButton onClick={() => setMemOpen((o) => !o)}>{memOpen ? "Hide MEMORY.md" : memFile?.exists ? "Edit MEMORY.md" : "Create MEMORY.md"}</SmallButton>}
            <Unfold open={memOpen}>
              <div className="lc-pj-memedit">
                <textarea
                  className="lc-input lc-mono"
                  rows={6}
                  value={memDraft}
                  onChange={(e) => setMemDraft(e.target.value)}
                  placeholder={"# Project Memory\n\n- Build commands, conventions, and decisions distilled from sessions"}
                  aria-label={`MEMORY.md for ${project.name}`}
                />
                <div className="lc-pj-memacts">
                  {/* Cancel puts back the file as it is and closes, so a half-written draft isn't there the next time it opens. */}
                  <SmallButton disabled={memSaving} onClick={() => (setMemDraft(memFile?.text ?? ""), setMemOpen(false))}>
                    Cancel
                  </SmallButton>
                  <SmallButton main disabled={memSaving} onClick={saveFile}>
                    {memSaving ? "Saving…" : "Save MEMORY.md"}
                  </SmallButton>
                </div>
              </div>
            </Unfold>
          </div>
        </div>
      </Unfold>
    </>
  );
}

/**
  A project's rules for every agent. Claude Code reads CLAUDE.md and the rest read AGENTS.md, so
  the rules live in AGENTS.md and CLAUDE.md imports it: one text, the same for every tool. Two files
  that differ open together, so nothing is lost when they become one.
*/
function RulesEditor({ project }: { project: Project }) {
  const [rules, setRules] = useState<ProjectRules | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const [open, setOpen] = useState(false);
  // What you've written so far: Cancel closes the form, and that mustn't lose it.
  const draft = useRef<string | null>(null);
  useEffect(() => {
    void rpc("project.rules", { id: project.id })
      .then((r) => (setRules(r), setFailed(null)))
      .catch((e) => setFailed(e instanceof Error ? e.message : String(e)));
  }, [project.id, again]);
  // The row stays while the first read is out, and says a failed one instead of vanishing.
  if (failed)
    return (
      <ActionRow title="Rules" note={<span role="alert">{failed}</span>} action="Look again" onAct={() => (setFailed(null), setRules(null), setAgain((n) => n + 1))} />
    );
  if (!rules) return <Field title="Rules" note={<span className="l-shimmer">Reading the rules</span>} />;
  const { claude, agents, linked } = rules;
  const same = linked || (claude !== undefined && agents !== undefined && claude.trim() === agents.trim());
  // Rules only some of the tools see are said whole: which ones miss them is what matters.
  const part = same || (!claude && !agents) ? "" : !agents ? "Only in CLAUDE.md, so Codex, OpenCode and Cursor don’t see them." : !claude ? "Only in AGENTS.md, so Claude Code doesn’t see them." : "CLAUDE.md and AGENTS.md say different things.";
  const note = part ? <span className="lc-st-whole" data-tone="warn">{part}</span> : same ? "One text for every agent, in AGENTS.md." : "None yet. Kept in AGENTS.md, for every agent.";
  // What the editor starts with: the one text, or both under their names so you can make them one.
  const start = linked || !claude ? (agents ?? "") : !agents || same ? claude : `${agents.trim()}\n\n<!-- From CLAUDE.md -->\n${claude.trim()}\n`;
  return (
    <>
      <ActionRow title="Rules" note={note} action={claude || agents ? "Edit" : "Write them"} disabled={open} onAct={() => setOpen(true)} />
      <Unfold open={open} className="lc-st-unfold">
        <RulesForm project={project} start={draft.current ?? start} merging={!same && Boolean(claude && agents)} onDraft={(t) => (draft.current = t)} onCancel={() => setOpen(false)} onSaved={(r) => ((draft.current = null), setRules(r), setOpen(false))} />
      </Unfold>
    </>
  );
}

function RulesForm({ project, start, merging, onDraft, onCancel, onSaved }: { project: Project; start: string; merging: boolean; onDraft: (text: string) => void; onCancel: () => void; onSaved: (r: ProjectRules) => void }) {
  const [text, setText] = useState(start);
  const [busy, setBusy] = useState(false);
  const keep = () => {
    setBusy(true);
    void rpc("project.rules.save", { id: project.id, text })
      .then((r) => (toast.success("Rules saved", { description: "AGENTS.md has them; CLAUDE.md points to it." }), onSaved(r)))
      .catch(fail)
      .finally(() => setBusy(false));
  };
  return (
    <div className="lc-st-form">
      <textarea className="lc-input lc-mono lc-pj-rules" value={text} onChange={(e) => (setText(e.target.value), onDraft(e.target.value))} placeholder={"How to build and test, what to leave alone, the house style…"} spellCheck={false} aria-label={`Rules for ${project.name}`} ref={takeFocus} />
      <p className="lc-quiet lc-st-form-n">{merging ? "Both files are here, one under the other: make them one text. " : ""}Saving writes AGENTS.md and makes CLAUDE.md a one-line @AGENTS.md, which Claude Code follows. Commit them with the project.</p>
      <div className="lc-st-form-f">
        <SmallButton onClick={onCancel}>Cancel</SmallButton>
        <SmallButton main disabled={busy || !text.trim()} onClick={keep}>
          {busy ? "Saving" : "Save for every agent"}
        </SmallButton>
      </div>
    </div>
  );
}

/**
  A project's scripts, a row each: its command, its keys (press the chip, then the keys) and ··· for the rest (change its
  name and command, run it in each new worktree too, remove it). Add a script offers a blank one and the package's own
  npm scripts not added yet.
*/
function ScriptsEditor({ project }: { project: Project }) {
  const [list, setList] = useState<ProjectScript[]>(project.scripts ?? []);
  const [npm, setNpm] = useState<string[]>([]);
  // The script whose name and command are open to change: a new one opens so, as does Change… in its ···.
  const [editing, setEditing] = useState<string | null>(null);
  useEffect(() => setList(project.scripts ?? []), [JSON.stringify(project.scripts ?? [])]);
  // Only package.json is read: the branches would start four or more git processes for every project on the page.
  useEffect(() => {
    void rpc("project.npmScripts", { projectId: project.id })
      .then(setNpm)
      .catch(() => {});
  }, [project.id]);
  const commit = (next: ProjectScript[]) => {
    setList(next);
    void rpc("project.update", { id: project.id, scripts: next }).catch(fail);
  };
  const edit = (i: number, patch: Partial<ProjectScript>) => setList((l) => l.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const fresh = npm.filter((n) => !list.some((x) => x.command === `npm run ${n}`)).slice(0, 5);
  const blank = () => {
    const id = `s${Date.now().toString(36)}`;
    setList((l) => [...l, { id, name: "", command: "" }]);
    setEditing(id);
  };
  return (
    <Group title="Scripts">
      <UnfoldRows className="lc-st-unrows" view={project.id}>{list.map((x, i) =>
        editing === x.id ? (
          <div key={x.id} className="lc-st-row lc-pj-edit">
            <input className="lc-input" value={x.name} onChange={(e) => edit(i, { name: e.target.value })} onBlur={() => commit(list)} placeholder="Name" aria-label="Script name" ref={takeFocus} />
            <input className="lc-input lc-mono" value={x.command} onChange={(e) => edit(i, { command: e.target.value })} onBlur={() => commit(list)} onKeyDown={(e) => e.key === "Enter" && (commit(list), setEditing(null))} placeholder="npm run dev" aria-label="Command" spellCheck={false} />
            <SmallButton onClick={() => (commit(list), setEditing(null))}>Done</SmallButton>
          </div>
        ) : (
          <Field key={x.id} lead={<I.play size={18} />} title={x.name || x.command || "No command yet"} note={<span><span className="lc-mono">{x.command || "No command yet"}</span>{x.onWorktree && ". Also in each new worktree."}</span>}>
            <ScriptKey value={x.key} name={x.name || "the script"} others={list.filter((_, k) => k !== i).map((y) => y.key).filter(Boolean) as string[]} onChange={(key) => commit(list.map((y, k) => (k === i ? { ...y, key } : y)))} />
            <Pop label={`More for ${x.name || "the script"}`} menu align="end" triggerClass="lc-ib" triggerAttrs={{ title: "More", "aria-label": `More for ${x.name || "this script"}` }} trigger={<I.more size={16} />}>
              {(close) => (
                <>
                  <MenuRow title="Change name and command" icon={<I.edit size={16} />} onPick={() => (close(), setEditing(x.id))} />
                  <MenuRow title="Run in each new worktree" note="Before its first turn" keepNote on={Boolean(x.onWorktree)} onPick={() => (close(), commit(list.map((y, k) => (k === i ? { ...y, onWorktree: !x.onWorktree } : y))))} />
                  <Sep />
                  <MenuRow title={REMOVE_IT} icon={<I.trash size={16} />} onPick={() => (close(), commit(list.filter((_, k) => k !== i)))} />
                </>
              )}
            </Pop>
          </Field>
        ),
      )}</UnfoldRows>
      <Field lead={<I.plus size={18} />} title="Add a script" note="Runs from a session’s header, in a Terminal.">
        <Pop label={`Add a script to ${project.name}`} menu align="end" {...BOX} trigger="Add">
          {(close) => (
            <>
              <MenuRow title="A new script" note="A name and a command" icon={<I.plus size={16} />} onPick={() => (close(), blank())} />
              {fresh.length > 0 && <Sep />}
              {fresh.map((n) => (
                <MenuRow key={n} title={`npm run ${n}`} note="From package.json" icon={<I.play size={16} />} onPick={() => (close(), commit([...list, { id: `s${Date.now().toString(36)}${n}`, name: n, command: `npm run ${n}` }]))} />
              ))}
            </>
          )}
        </Pop>
      </Field>
    </Group>
  );
}

/** A script's keys: click, then press them (with ⌘, ⌃ or ⌥); the × takes them away. */
function ScriptKey({ value, name, others, onChange }: { value?: string; name: string; others: string[]; onChange: (key: string | undefined) => void }) {
  const [recording, setRecording] = useState(false);
  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return setRecording(false);
      const spec = specOf(e);
      if (!spec) return;
      if (!/^(mod|ctrl|alt)\+/.test(spec)) return toast(os.macKeys ? "Use ⌘, ⌃ or ⌥ with it" : "Use Ctrl or Alt with it", { description: "A key on its own would fire while you type." });
      const taken = commandOn(spec);
      if (others.includes(spec)) return toast(`${os.keys(spec)} already runs another script here`);
      if (taken) toast(`${os.keys(spec)} is also ${taken.label.split(":")[0].toLowerCase()}`, { description: "In a session the script wins. Change one of them in Keyboard." });
      onChange(spec);
      setRecording(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recording, others.join()]);
  return (
    <span className="lc-script-key">
      <button type="button" className="lc-kb-rec lc-script-rec l-focus" data-on={recording || undefined} aria-label={`Keys for ${name}`} title="Click, then press the keys" onClick={() => setRecording((r) => !r)}>
        {recording ? (
          <span className="lc-quiet">Press the keys</span>
        ) : value ? (
          <span className="lc-st-keys">
            {glyphs(value).map((k, i) => (
              <Kbd key={i}>{k}</Kbd>
            ))}
          </span>
        ) : (
          <span className="lc-quiet">No keys</span>
        )}
      </button>
      {value && !recording && (
        <button type="button" className="lc-ib l-focus" aria-label={`Take the keys off ${name}`} title="No keys" onClick={() => onChange(undefined)}>
          <I.close size={16} />
        </button>
      )}
    </span>
  );
}

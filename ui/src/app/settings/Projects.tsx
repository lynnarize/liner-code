/*
  Settings › Projects and git › Projects: the list of the folders agents work in, newest work first, and one project's own page, opened by
  a press on its row. The shell holds which is open (as Agent tools holds a tool's page), so the crumbs read Settings /
  Projects and git / its name, and Escape or the crumbs go back to the list. A project's page: who new sessions start with and
  how its worktrees are cleaned up (the rules in About and upkeep, never, or rules of its own), its scripts, what every agent there
  knows (its rules, kept in AGENTS.md, and the facts agents saved), how a new worktree is set up, and Remove at the foot.
  A project whose folder is gone says so on its row, and its page offers Find it… to point it at the folder again.
*/
import { useEffect, useRef, useState, type RefObject } from "react";
import type { CleanupRules, Project, ProjectCleanup, ProjectRules, ProjectScript, Settings as EngineSettings } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { toast } from "@liner/components/toast/toast";
import { bridge, isNative } from "../bridge";
import { rpc, useEngine } from "../engine";
import { I } from "../icons";
import { commandOn, glyphs, specOf } from "../keymap";
import { listedProjects, plural } from "../model";
import * as os from "../os";
import { Select } from "../Select";
import { REMOVE_IT } from "../same-words";
import { ProjectTile } from "../SideCards";
import { ConfirmDialog, Empty } from "../system";
import { Kbd, LookAgain, NamedSwitch, Pop, Row as MenuRow, Sep, takeFocus, Unfold, UnfoldRows } from "../ui";
import { removeAsk, removedToast, removeLabel, sessionsGoing } from "./asks";
import { RuleRows } from "./Maintenance";
import { Row as Field, Section as Group } from "./parts";
import { findProjects, newestFirst, PROJECTS_SHOWN, projectCleanNote, projectFacts, removeNote, WORKTREE_RULES } from "./upkeep";
import "./projects.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const save = (patch: Partial<EngineSettings>) => void rpc("settings.save", patch).catch(fail);
/** One empty list, so a store read of a missing one doesn't change every time. */
const NONE: never[] = [];
const tilde = os.tilde;

/** Adds a folder as a project, picked in the system's own dialog. */
const addProject = () =>
  void bridge.pickFolder().then((p) => {
    if (p)
      void rpc("project.add", { path: p })
        .then((x) => toast.success(`Added ${x.name}`))
        .catch(fail);
  });

/**
  Settings › Projects and git: the list, or one project's page when `open` names it. `heading` is the page's title, which a
  project's page draws itself (its tile, name and folder).
*/
export function ProjectsPlace({ open, onOpen, heading }: { open: string | null; onOpen: (id: string | null) => void; heading: RefObject<HTMLHeadingElement | null> }) {
  // Designs on their own are Liner Design's: listed there, not here.
  const projects = listedProjects(useEngine((x) => x.projects));
  const project = open ? projects.find((p) => p.id === open) : undefined;
  // Removed while its page was open (its own Remove, or another window): back to the list.
  const gone = Boolean(open) && !project;
  useEffect(() => {
    if (gone) onOpen(null);
  }, [gone]);
  if (project) return <ProjectPage project={project} heading={heading} />;
  return <ProjectList projects={projects} onOpen={onOpen} />;
}

function ProjectList({ projects, onOpen }: { projects: Project[]; onOpen: (id: string) => void }) {
  const threads = useEngine((x) => x.threads);
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  if (!projects.length)
    return (
      <Group title="Projects" anchor="projects">
        <Empty align="left" title="No projects yet" line="Add a folder to start a session in it." action={{ label: "Add a project", onClick: addProject }} />
      </Group>
    );
  const ordered = newestFirst(projects, threads);
  const hits = findProjects(ordered, query);
  // A search shows all it finds; otherwise the newest few, then Show all.
  const shown = query.trim() || all ? hits : hits.slice(0, PROJECTS_SHOWN);
  return (
    <>
      <Group
        title="Projects"
        anchor="projects"
        flush
        end={
          <span className="lc-pj-tools">
            {projects.length > PROJECTS_SHOWN && (
              <label className="lc-pj-find">
                <I.search size={14} />
                <input value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Escape" && query && (e.preventDefault(), setQuery(""))} placeholder="Find a project" aria-label="Find a project" />
              </label>
            )}
            <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={addProject}>
              <I.plus size={14} />
              Add a project
            </button>
          </span>
        }
      >
        {shown.map((p) => {
          const n = threads.filter((t) => t.projectId === p.id && !t.archived).length;
          const facts = projectFacts(p, n);
          return (
            <button key={p.id} type="button" className="lc-pj-row l-focus" data-missing={p.missing || undefined} aria-label={`${p.name}, ${facts}`} onClick={() => onOpen(p.id)}>
              <ProjectTile id={p.id} name={p.name} />
              <span className="lc-pj-t">
                <b>{p.name}</b>
                <small title={p.path}>{tilde(p.path)}</small>
              </span>
              <span className="lc-pj-facts">{facts}</span>
              <I.chevR size={14} />
            </button>
          );
        })}
        {!shown.length && <p className="lc-pj-none">No project is called that.</p>}
      </Group>
      {!query.trim() && !all && hits.length > PROJECTS_SHOWN && (
        <p className="lc-pj-more">
          <button type="button" className="lc-st-link l-focus" onClick={() => setAll(true)}>
            Show all {hits.length}
          </button>
        </p>
      )}
      <p className="lc-pj-note">Newest work first. A project's sessions, scripts, rules and memory are on its own page.</p>
    </>
  );
}

const CLEANUPS: { value: ProjectCleanup; label: string }[] = [
  { value: "inherit", label: "As everywhere" },
  { value: "never", label: "Never" },
  { value: "own", label: "Its own" },
];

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
  const options = [{ value: "", label: "Whoever Home picks" }, ...agents.filter((a) => a.id !== "demo" || demo).map((a) => ({ value: a.id, label: a.id === "demo" ? "Demo (scripted)" : `${a.name} · ${a.role}` }))];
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
  const where = p.missing ? "Folder not found" : p.git ? (p.branch ? `on ${p.branch}` : "Git") : "not a Git repository, so no undo";
  return (
    <>
      <header className="lc-st-head lc-pj-head">
        <ProjectTile id={p.id} name={p.name} />
        <span className="lc-pj-head-t">
          <h1 ref={heading} tabIndex={-1}>
            {p.name}
          </h1>
          <p title={p.path}>
            {tilde(p.path)} · {where} · {plural(n, "session")}
          </p>
        </span>
        {p.missing ? (
          <button type="button" className="lc-btn" data-kind="accent" data-size="sm" onClick={find}>
            Find it…
          </button>
        ) : (
          isNative() && (
            <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => bridge.reveal(p.path)}>
              <I.folder size={14} />
              Show in {os.fileManager}
            </button>
          )
        )}
      </header>

      <Group title="New sessions">
        <Field title="Start with" note="Who works when a session starts here.">
          <span className="lc-st-sel">
            <Select name="New sessions start with" options={options} value={p.agent ?? ""} onValueChange={(agent) => update({ agent })} placeholder="Starts with" />
          </span>
        </Field>
        {/* Only a Git project has worktrees to clean up. */}
        {p.git && (
          <Field title="Clean up its worktrees" note={projectCleanNote(cleanup, everywhere)}>
            <Segmented size="sm" value={cleanup} onValueChange={(v) => pickCleanup(v as ProjectCleanup)} options={CLEANUPS} aria-label={`Clean up ${p.name}'s worktrees`} />
          </Field>
        )}
        <Unfold open={Boolean(p.git) && cleanup === "own"} className="lc-st-unrows">
            <p className="lc-mt-label">Delete one of its worktrees when</p>
            <RuleRows rules={p.cleanupRules} keys={WORKTREE_RULES} onChange={(cleanupRules) => update({ cleanupRules })} />
        </Unfold>
      </Group>

      <ScriptsEditor project={p} />

      <Group title="What every agent here knows">
        <RulesEditor project={p} />
        <MemoryEditor project={p} />
      </Group>

      {p.git && (
        <Group title="New worktrees">
          <Field title="Set up with" note="Runs before a new worktree's first turn, since it has none of this checkout's packages.">
            <input
              className="lc-input lc-mono lc-st-setup"
              key={p.setup ?? ""}
              defaultValue={p.setup ?? ""}
              placeholder="npm install"
              spellCheck={false}
              aria-label={`Setup command for ${p.name}`}
              onBlur={(e) => e.target.value.trim() !== (p.setup ?? "") && update({ setup: e.target.value.trim() })}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            />
          </Field>
          <Field title="Run .liner/worktree-setup.sh" note="The repo's own script, with LINER_WORKTREE_PORT_OFFSET set.">
            <NamedSwitch
              name={`Run .liner/worktree-setup.sh for ${p.name}`}
              checked={hooksTrusted.includes(p.id)}
              onCheckedChange={(on) => {
                const next = on ? [...new Set([...hooksTrusted, p.id])] : hooksTrusted.filter((id) => id !== p.id);
                save({ worktreeHooksTrusted: next });
              }}
            />
          </Field>
        </Group>
      )}

      <Group title="Remove">
        <Field title={`Remove ${p.name} from Liner Code`} note={removeNote(sessionsGoing(threads, p.id))}>
          <button type="button" className="lc-btn lc-pj-remove" data-kind="plain" data-size="sm" onClick={() => setAsking(p)}>
            Remove…
          </button>
        </Field>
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
      <Field title="Memory" note={<span className="lc-sinfo-note" role="alert">{failed}</span>}>
        <LookAgain onLook={() => (setFailed(null), setFacts(null), setAgain((n) => n + 1))} />
      </Field>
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
      <Field title="Memory" note={facts.length ? `${plural(facts.length, "fact")} agents saved. Every new session here starts with them.` : "Nothing yet. Agents save facts here as they learn them (a command that works, a decision you made), and every new session starts with them."}>
        <button type="button" className="lc-st-link l-focus" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Hide" : facts.length ? `Show ${facts.length}` : "Add one"}
          {!open && <I.chevR size={14} />}
        </button>
      </Field>
      <Unfold open={open}>
        <div className="lc-mem lc-pj-mem">
          <UnfoldRows className="lc-mem-un">{facts.map((f, i) => (
            <div key={`${facts.slice(0, i).filter((x) => x === f).length}:${f}`} className="lc-mem-row">
              <span>{f}</span>
              <button type="button" className="lc-st-link l-focus" aria-label={`Forget: ${f}`} onClick={() => void rpc("memory.forget", { projectId: project.id, fact: f }).then(setFacts).catch(fail)}>
                Forget
              </button>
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
            <button type="submit" className="lc-btn" data-kind="plain" data-size="sm" disabled={!draft.trim()}>
              Remember
            </button>
          </form>
          <div className="lc-pj-memfile">
            {memShut ? <span className="lc-sinfo-note">{memShut}</span> : <button type="button" className="lc-st-link l-focus" aria-expanded={memOpen} onClick={() => setMemOpen((o) => !o)}>
              {memOpen ? "Hide MEMORY.md" : memFile?.exists ? "Edit MEMORY.md" : "Create MEMORY.md"}
              {!memOpen && <I.chevR size={14} />}
            </button>}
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
                  <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" disabled={memSaving} onClick={() => (setMemDraft(memFile?.text ?? ""), setMemOpen(false))}>
                    Cancel
                  </button>
                  <button type="button" className="lc-btn" data-kind="accent" data-size="sm" disabled={memSaving} onClick={saveFile}>
                    {memSaving ? "Saving…" : "Save MEMORY.md"}
                  </button>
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
  // What you've written so far: a press outside closes the pop, and that mustn't lose it.
  const draft = useRef<string | null>(null);
  useEffect(() => {
    void rpc("project.rules", { id: project.id })
      .then((r) => (setRules(r), setFailed(null)))
      .catch((e) => setFailed(e instanceof Error ? e.message : String(e)));
  }, [project.id, again]);
  // The row stays while the first read is out, and says a failed one instead of vanishing.
  if (failed)
    return (
      <Field title="Rules" note={<span className="lc-sinfo-note" role="alert">{failed}</span>}>
        <LookAgain onLook={() => (setFailed(null), setRules(null), setAgain((n) => n + 1))} />
      </Field>
    );
  if (!rules) return <Field title="Rules" note={<span className="l-shimmer">Reading the rules</span>} />;
  const { claude, agents, linked } = rules;
  const same = linked || (claude !== undefined && agents !== undefined && claude.trim() === agents.trim());
  const note = !claude && !agents ? "None yet. Kept in AGENTS.md, which Claude Code reads through CLAUDE.md." : same ? "One text for every agent: AGENTS.md, which CLAUDE.md points to." : !agents ? "Only in CLAUDE.md, so Codex, OpenCode and Cursor don't see them." : !claude ? "Only in AGENTS.md, so Claude Code doesn't see them." : "CLAUDE.md and AGENTS.md say different things.";
  // What the editor starts with: the one text, or both under their names so you can make them one.
  const start = linked || !claude ? (agents ?? "") : !agents || same ? claude : `${agents.trim()}\n\n<!-- From CLAUDE.md -->\n${claude.trim()}\n`;
  return (
    <Field title="Rules" note={note}>
      {/* Over its button while there's room there: hung under it, the editor ran past the foot of the Settings sheet. */}
      <Pop label={`Rules for ${project.name}`} side="top" align="end" width={520} triggerClass="lc-btn" triggerAttrs={{ "data-kind": "plain", "data-size": "sm" }} trigger={<>{claude || agents ? "Edit" : "Write them"}</>}>
        {(close) => <RulesForm project={project} start={draft.current ?? start} merging={!same && Boolean(claude && agents)} onDraft={(t) => (draft.current = t)} onSaved={(r) => ((draft.current = null), setRules(r), close())} />}
      </Pop>
    </Field>
  );
}

function RulesForm({ project, start, merging, onDraft, onSaved }: { project: Project; start: string; merging: boolean; onDraft: (text: string) => void; onSaved: (r: ProjectRules) => void }) {
  const [text, setText] = useState(start);
  const [busy, setBusy] = useState(false);
  const save = () => {
    setBusy(true);
    void rpc("project.rules.save", { id: project.id, text })
      .then((r) => (toast.success("Rules saved", { description: "AGENTS.md has them; CLAUDE.md points to it." }), onSaved(r)))
      .catch(fail)
      .finally(() => setBusy(false));
  };
  return (
    <div className="lc-rules">
      <textarea className="lc-input lc-mono lc-rules-t" value={text} onChange={(e) => (setText(e.target.value), onDraft(e.target.value))} placeholder={"How to build and test, what to leave alone, the house style…"} spellCheck={false} aria-label={`Rules for ${project.name}`} autoFocus />
      <p className="lc-quiet lc-rules-n">{merging ? "Both files are here, one under the other: make them one text. " : ""}Saving writes AGENTS.md and makes CLAUDE.md a one-line @AGENTS.md, which Claude Code follows. Commit them with the project.</p>
      <div className="lc-rules-f">
        <button type="button" className="lc-btn" data-kind="accent" data-size="sm" disabled={busy || !text.trim()} onClick={save}>
          {busy ? "Saving" : "Save for every agent"}
        </button>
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
    <>
      <Group
        title="Scripts"
        end={
          <Pop label={`Add a script to ${project.name}`} menu align="end" width={240} triggerClass="lc-st-link lc-pj-add l-focus" trigger={<><I.plus size={14} />Add a script</>}>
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
        }
      >
        <UnfoldRows className="lc-st-unrows" view={project.id}>{list.map((x, i) =>
          editing === x.id ? (
            <div key={x.id} className="lc-pj-script" data-editing>
              <I.play size={13} className="lc-pj-play" />
              <input className="lc-input" value={x.name} onChange={(e) => edit(i, { name: e.target.value })} onBlur={() => commit(list)} placeholder="Name" aria-label="Script name" ref={takeFocus} />
              <input className="lc-input lc-mono" value={x.command} onChange={(e) => edit(i, { command: e.target.value })} onBlur={() => commit(list)} onKeyDown={(e) => e.key === "Enter" && (commit(list), setEditing(null))} placeholder="npm run dev" aria-label="Command" spellCheck={false} />
              <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => (commit(list), setEditing(null))}>
                Done
              </button>
            </div>
          ) : (
            <div key={x.id} className="lc-pj-script">
              <I.play size={13} className="lc-pj-play" />
              <span className="lc-pj-cmd" title={x.name}>
                <code>{x.command || "No command yet"}</code>
                {x.name && !x.command.endsWith(x.name) && <small>{x.name}</small>}
                {x.onWorktree && <small>also in each new worktree</small>}
              </span>
              <ScriptKey value={x.key} name={x.name || "the script"} others={list.filter((_, k) => k !== i).map((y) => y.key).filter(Boolean) as string[]} onChange={(key) => commit(list.map((y, k) => (k === i ? { ...y, key } : y)))} />
              <Pop label={`More for ${x.name || "the script"}`} menu align="end" width={240} triggerClass="lc-ib" triggerAttrs={{ title: "More", "aria-label": `More for ${x.name || "this script"}` }} trigger={<I.more size={16} />}>
                {(close) => (
                  <>
                    <MenuRow title="Change name and command" icon={<I.edit size={16} />} onPick={() => (close(), setEditing(x.id))} />
                    <MenuRow title="Run in each new worktree" note="Before its first turn" keepNote on={Boolean(x.onWorktree)} onPick={() => (close(), commit(list.map((y, k) => (k === i ? { ...y, onWorktree: !x.onWorktree } : y))))} />
                    <Sep />
                    <MenuRow title={REMOVE_IT} icon={<I.trash size={16} />} onPick={() => (close(), commit(list.filter((_, k) => k !== i)))} />
                  </>
                )}
              </Pop>
            </div>
          ),
        )}</UnfoldRows>
        {!list.length && <Field title="No scripts yet" note="A dev server, the tests: anything you run often here." />}
      </Group>
      <p className="lc-pj-note">Each gets a run button in the session's header and runs in a Terminal tab of its own.</p>
    </>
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

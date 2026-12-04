/*
  New agent (or editing one), in two columns. The agent: what it's good at (its name, model,
  effort and what it may change fill in from that), how it runs and its helpers. What it knows:
  its soul.md, a prompt added to every turn, the skills it reads when a task calls for one, and
  files read at the start of each session. The foot says how it will show in the team.
*/
import { useEffect, useMemo, useRef, useState } from "react";
import type { Access, AgentGlyph, AgentProfile, Effort, RunMode, SkillInfo, Specialty } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "./engine";
import { Glyph, I, ModelMark } from "./icons";
import { keptLevel } from "./picker";
import { accessOf, AGENT_LEVELS, allModels, effortsFor, markOf, modelLabel, onClaude, plural } from "./model";
import { PermissionRows } from "./Composer";
import { ACCESS_ICONS } from "./access-icons";
import { EffortPick, ModelPicker } from "./Models";
import { PICKER, pickCloses, pickerOut, pickSends } from "./picker";
import { PanelHead, Pop, Row, Sep, SureButton } from "./ui";
import { whileBusy } from "./busy";
import * as os from "./os";
import { closeSheet, openSheet } from "./sheet";

type Preset = { id: Specialty; label: string; note: string; glyph: AgentGlyph; name: string; role: string; effort: Effort; access: Access; prefer: string[]; soul: (n: string) => string };

const PRESETS: Preset[] = [
  { id: "designer", label: "Designer", note: "Screens and flows", glyph: "shapes", name: "Prism", role: "Design", effort: "medium", access: "ask", prefer: ["opus", "sonnet"], soul: (n) => `# ${n}\n\nYou are ${n}, the team's designer. You make screens that are calm and easy to use.\n\n## How you work\n- Read the components that already exist before you add one.\n- Keep to the project's tokens: one accent, quiet greys.\n- Say what you changed on screen, and how to see it.` },
  { id: "coder", label: "Coder", note: "Ships clean code", glyph: "code", name: "Forge", role: "Code", effort: "medium", access: "edits", prefer: ["sonnet"], soul: (n) => `# ${n}\n\nYou are ${n}, the team's coder. You build what was asked, in the project's own style.\n\n## How you work\n- Read the code around a change before you make it.\n- Run the tests that cover it.\n- End by saying what changed and what you didn't get to.` },
  { id: "debugger", label: "Debugger", note: "Finds the cause", glyph: "scope", name: "Tracer", role: "Debugger", effort: "high", access: "ask", prefer: ["opus"], soul: (n) => `# ${n}\n\nYou are ${n}, the team's debugger. You find the cause before you touch the fix.\n\n## How you work\n- Reproduce it first, then narrow it down.\n- Write the failing test before the fix.\n- Name the cause in one sentence.\n\n## Never\n- Paper over a symptom.` },
  { id: "researcher", label: "Researcher", note: "Reads and cites", glyph: "lens", name: "Atlas", role: "Research", effort: "medium", access: "read", prefer: ["opus", "hermes"], soul: (n) => `# ${n}\n\nYou are ${n}, the team's researcher. You read before you claim, and cite what you read.\n\n## How you work\n- Say plainly when you're not sure.\n- Keep answers short; link the files and lines.` },
  { id: "writer", label: "Writer", note: "Posts and docs", glyph: "pen", name: "Quill", role: "Writing", effort: "medium", access: "edits", prefer: ["sonnet"], soul: (n) => `# ${n}\n\nYou are ${n}, the team's writer. You write docs and release notes people read to the end.\n\n## How you work\n- Plain words, short sentences, the reader's task first.` },
  { id: "custom", label: "Custom", note: "A blank soul", glyph: "spark", name: "", role: "Agent", effort: "medium", access: "ask", prefer: [], soul: (n) => `# ${n || "New agent"}\n\n` },
];

export function AgentDialog({ open, agent, onClose }: { open: boolean; agent?: AgentProfile; onClose: () => void }) {
  const agents = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  const models = useMemo(() => allModels(providers), [providers]);
  const ref = useRef<HTMLDialogElement>(null);
  // A press that started inside: a selection dragged out past the frame ends on the dialog, and isn't a click outside.
  const pressedOutside = useRef(false);
  const [spec, setSpec] = useState<Specialty>("coder");
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  // The level asked for, and whether it was the person's (picked here, or the agent's saved one) rather than the preset's:
  // a preset's level the model doesn't list is never saved (picker.ts keptLevel).
  const [effort, setEffort] = useState<Effort>("");
  const [effortMine, setEffortMine] = useState(false);
  const [model, setModel] = useState("");
  const [access, setAccess] = useState<Access>("ask");
  const [soul, setSoul] = useState("");
  const [touched, setTouched] = useState(false);
  // Shown in the footer: a toast would land under the modal dialog, out of sight.
  const [error, setError] = useState("");
  const [runMode, setRunMode] = useState<RunMode>("helpers");
  const [subs, setSubs] = useState<{ explorer?: string; tests?: string }>({});
  const [prompt, setPrompt] = useState("");
  const [skills, setSkills] = useState<string[]>([]);
  const [contextFiles, setContextFiles] = useState<string[]>([]);
  // A save or a remove on its way (busy.ts): its buttons wait, and a second press sends nothing.
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  // Opening fills the form: the agent being edited, or the Coder preset.
  useEffect(() => {
    if (!open) return;
    const p = PRESETS.find((x) => x.id === (agent?.specialty ?? "coder"))!;
    setSpec(agent?.specialty ?? "coder");
    setName(agent?.name ?? p.name);
    setRole(agent?.role ?? p.role);
    setEffort(agent?.effort ?? p.effort);
    setEffortMine(Boolean(agent));
    setModel(agent?.model ?? pickModel(p));
    setAccess(agent?.access ?? p.access);
    setSoul(agent?.soul ?? p.soul(p.name));
    setRunMode(agent?.runMode === "single" ? "single" : "helpers");
    setSubs({ explorer: agent?.subagents?.explorer, tests: agent?.subagents?.tests });
    setPrompt(agent?.prompt ?? "");
    setSkills(agent?.skills ?? []);
    setContextFiles(agent?.contextFiles ?? []);
    setTouched(Boolean(agent));
    setError("");
    setBusy(running.current);
    openSheet(ref.current);
  }, [open, agent?.id]);
  useEffect(() => {
    // Shut, it fades with its scrim first (sheet.ts), then closes, giving the focus back.
    if (!open) closeSheet(ref.current);
  }, [open]);

  function pickModel(p: Preset) {
    for (const want of p.prefer) {
      const m = models.find((x) => x.ref.includes(want));
      if (m) return m.ref;
    }
    return models[0]?.ref ?? "demo:demo";
  }

  const choose = (id: Specialty) => {
    const p = PRESETS.find((x) => x.id === id)!;
    setSpec(id);
    if (!touched) {
      setName(p.name);
      setSoul(p.soul(p.name));
    }
    setRole(p.role);
    setEffort(p.effort);
    setEffortMine(false);
    setAccess(p.access);
    setModel(pickModel(p));
  };

  const preset = PRESETS.find((x) => x.id === spec)!;
  const levelOf = (ref: string) => keptLevel(effortsFor(ref, providers).list, effort, effortsFor(ref, providers).fallback, effortMine);
  const pickLevel = (id: string) => (setEffort(id), setEffortMine(true));
  // What the Effort part shows for a model: the person's own word on the model picked ("" the tool's own default, which a
  // level pressed again goes back to), else the level it would be saved at, shown but not chosen, so a press picks it.
  const holds = (ref: string) => ref === model && effortMine;
  const effortHere = (ref: string) => (holds(ref) ? effort : levelOf(ref));
  const claude = onClaude(model);
  const small = models.filter((m) => m.ref.startsWith("claude:"));
  const haiku = small.find((m) => m.ref.includes("haiku"))?.ref;
  const subPick = (key: "explorer" | "tests", label: string, note: string, list: typeof models, fallback?: string) => {
    const current = subs[key] ?? fallback ?? "";
    return (
      <label className="lc-subrow">
        <span>
          <b>{label}</b>
          <small className="lc-quiet">{note}</small>
        </span>
        <select
          className="lc-subsel"
          value={current}
          aria-label={`${label} runs on`}
          onChange={(e) => setSubs((s) => ({ ...s, [key]: e.target.value }))}
        >
          {list.map((m) => (
            <option key={m.ref} value={m.ref}>
              {m.label}
            </option>
          ))}
        </select>
      </label>
    );
  };
  const glyph = agent?.glyph && spec === agent.specialty ? agent.glyph : preset.glyph;

  const save = () =>
    whileBusy(running, setBusy, async () => {
      const n = name.trim();
      if (!n) return setError("Give it a name first.");
      const id = agent?.id ?? (n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `agent-${Date.now().toString(36)}`);
      if (!agent && agents.some((a) => a.id === id)) return setError(`There's already an agent called ${n}.`);
      const knows = { prompt: prompt.trim() || undefined, skills: skills.length ? skills : undefined, contextFiles: contextFiles.length ? contextFiles : undefined };
      const next: AgentProfile = { id, name: n, role: role.trim() || preset.role, glyph, specialty: spec, model, effort: levelOf(model), access, soul, ...knows, ...(claude ? { runMode, subagents: subs } : {}) };
      try {
        await rpc("agents.save", { agents: agent ? agents.map((a) => (a.id === agent.id ? next : a)) : [...agents, next] });
        toast.success(agent ? `${n} is updated` : `${n} joined the team`);
        onClose();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    });
  const remove = () =>
    whileBusy(running, setBusy, async () => {
      if (!agent) return;
      try {
        await rpc("agents.save", { agents: agents.filter((a) => a.id !== agent.id) });
      } catch (e) {
        return setError(e instanceof Error ? e.message : String(e));
      }
      toast(`${agent.name} left the team`);
      onClose();
    });

  const RUNS = [
    { id: "helpers", t: "With cheap helpers", n: "Explorers and the test runner do the reading, so its context stays on the work" },
    { id: "single", t: `${modelLabel(model, providers)} alone`, n: "No subagents" },
  ] as const;
  const AccessIcon = ACCESS_ICONS[access];
  const summary = [modelLabel(model, providers), accessOf(access).label, skills.length ? plural(skills.length, "skill") : "", contextFiles.length ? plural(contextFiles.length, "file") : ""].filter(Boolean).join(" · ");

  return (
    <dialog ref={ref} className="lc-sheet lc-ad" aria-labelledby="lc-agent-t" onCancel={(e) => (e.preventDefault(), onClose())} onPointerDown={(e) => (pressedOutside.current = e.target === ref.current)} onClick={(e) => e.target === ref.current && pressedOutside.current && onClose()}>
      <div className="lc-sheet-frame lc-ad-frame">
        <div className="lc-sheet-head lc-ad-head">
          <span>
            <b id="lc-agent-t">{agent ? `Edit ${agent.name}` : "New agent"}</b>
            <small>Joins your team. Every project can use it.</small>
          </span>
          <button type="button" className="lc-ib l-focus" aria-label="Close" onClick={onClose}>
            <I.close size={16} />
          </button>
        </div>
        <div className="lc-ad-body">
          <div className="lc-ad-col">
            <span className="lc-ad-ch">The agent</span>
            <div className="lc-ad-f">
              <span className="lc-ad-l">Good at</span>
              <div className="lc-specs" role="radiogroup" aria-label="Good at">
                {PRESETS.map((p) => (
                  <button key={p.id} type="button" role="radio" aria-checked={spec === p.id} title={p.note} className="lc-spec l-focus" data-on={spec === p.id || undefined} onClick={() => choose(p.id)}>
                    <span className="lc-spec-g">
                      <Glyph glyph={p.glyph} size={14} />
                    </span>
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="lc-two">
              <label className="lc-ad-f">
                <span className="lc-ad-l">Name</span>
                <input
                  className="lc-ad-in"
                  value={name}
                  onChange={(e) => {
                    setTouched(true);
                    setError("");
                    setName(e.target.value);
                  }}
                />
              </label>
              <div className="lc-ad-f">
                <span className="lc-ad-l">Effort</span>
                {/* A chip that opens the levels this model takes, as its tool lists them; disabled for a model with none. */}
                <EffortPick modelRef={model} value={effortHere(model)} held={holds(model)} onChange={pickLevel} triggerClass="lc-ad-dd" align="start" />
              </div>
            </div>
            <div className="lc-two">
              <div className="lc-ad-f">
                <span className="lc-ad-l">Model</span>
                <Pop
                  label="Its model"
                  width={PICKER.width}
                  out={pickerOut("start")}
                  bare
                  triggerClass="lc-ad-dd"
                  trigger={
                    <>
                      <ModelMark kind={markOf(model)} size={14} />
                      <span className="lc-ad-dd-t">{modelLabel(model, providers)}</span>
                      <small>{providers.find((x) => model.startsWith(`${x.id}:`))?.label}</small>
                      <I.chevD size={12} />
                    </>
                  }
                >
                  {(close) => <ModelPicker value={model} autoFocus side="foot" effort={{ of: effortHere, held: holds, pick: (ref, id) => (setModel(ref), pickLevel(id)) }} onPick={(r, how) => (pickSends(how) && setModel(r), pickCloses(how) && close())} />}
                </Pop>
              </div>
              <div className="lc-ad-f">
                <span className="lc-ad-l">How it runs</span>
                {claude ? (
                  <Pop
                    label="How it runs"
                    width={320}
                    align="end"
                    triggerClass="lc-ad-dd"
                    trigger={
                      <>
                        <span className="lc-ad-dd-t">{RUNS.find((m) => m.id === runMode)?.t}</span>
                        <I.chevD size={12} />
                      </>
                    }
                  >
                    {(close) => (
                      <>
                        <PanelHead>How it runs</PanelHead>
                        {RUNS.map((m) => (
                          <Row key={m.id} title={m.t} note={m.n} on={runMode === m.id} onPick={() => (setRunMode(m.id), close())} />
                        ))}
                      </>
                    )}
                  </Pop>
                ) : (
                  <span className="lc-ad-dd" data-off>
                    The model alone
                  </span>
                )}
              </div>
            </div>
            {claude && runMode !== "single" && (
              <div className="lc-ad-f">
                <span className="lc-ad-l">Helpers</span>
                <div className="lc-subs">
                  {subPick("explorer", "Explorer", "Reads and searches the code", small, haiku)}
                  {subPick("tests", "Test runner", "Runs the tests, reads failures", small, haiku)}
                </div>
              </div>
            )}
            <div className="lc-ad-f">
              <span className="lc-ad-l">Permissions</span>
              {/* The message box's own list of levels, by the same names. */}
              <Pop
                label={`Permissions: ${accessOf(access).label}. Change them`}
                width={340}
                triggerClass="lc-ad-dd"
                trigger={
                  <>
                    <AccessIcon size={14} />
                    <span className="lc-ad-dd-t">{accessOf(access).label}</span>
                    <I.chevD size={12} />
                  </>
                }
              >
                {(close) => <PermissionRows levels={AGENT_LEVELS} value={access} onPick={(a) => (setAccess(a), close())} />}
              </Pop>
              <span className="lc-ad-hint">Pushing and merging still ask you.</span>
            </div>
          </div>

          <div className="lc-ad-col">
            <span className="lc-ad-ch">What it knows</span>
            <label className="lc-ad-f">
              <span className="lc-ad-l">
                <span className="lc-mono">soul.md</span>
                <small>Who it is and how it works</small>
                <span className="lc-ad-end">Drop a .md file</span>
              </span>
              <textarea
                className="lc-ad-code lc-mono"
                value={soul}
                spellCheck={false}
                rows={7}
                onChange={(e) => {
                  setTouched(true);
                  setSoul(e.target.value);
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files[0];
                  if (f) void f.text().then((t) => (setTouched(true), setSoul(t)));
                }}
              />
            </label>
            <label className="lc-ad-f">
              <span className="lc-ad-l">
                Prompt<span className="lc-ad-new">New</span>
                <small>Added to every turn, after the soul</small>
              </span>
              <textarea className="lc-ad-code lc-ad-prompt" value={prompt} rows={2} placeholder="Keep diffs small. When you touch a file you didn't expect to, say why." onChange={(e) => setPrompt(e.target.value)} />
            </label>
            <div className="lc-ad-f">
              <span className="lc-ad-l">
                Skills<span className="lc-ad-new">New</span>
                <small>skill.md files it reads when a task calls for one</small>
              </span>
              {/* The dialog stays mounted: each opening asks for the skills again (one added since, another project). */}
              <Paths key={open ? "open" : "shut"} list={skills} onChange={setSkills} kind="skill" />
            </div>
            <div className="lc-ad-f">
              <span className="lc-ad-l">
                Context files<span className="lc-ad-new">New</span>
                <small>Read at the start of each session</small>
              </span>
              <Paths list={contextFiles} onChange={setContextFiles} kind="file" />
            </div>
          </div>
        </div>
        <div className="lc-sheet-foot lc-ad-foot">
          {error ? (
            <span className="lc-ad-err" role="alert" title={error}>
              {error}
            </span>
          ) : (
            <span className="lc-ad-sum">
              <span className="lc-ad-disc">
                <Glyph glyph={glyph} size={14} />
              </span>
              <b>{name || "Unnamed"}</b>
              <span>{summary}</span>
            </span>
          )}
          <span className="lc-grow" />
          {/* Asked twice, as every Remove is: one stray press took an agent off the team with nothing to bring it back. */}
          {agent && (
            <SureButton className="lc-btn" attrs={{ "data-kind": "ghost" }} sure={`Remove ${agent.name}?`} onConfirm={() => void remove()}>
              Remove
            </SureButton>
          )}
          <button type="button" className="lc-btn" data-kind="ghost" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          {/* The dialog's one action is ink and last (RULING 1); Remove and Cancel stay quiet before it. */}
          <button type="button" className="lc-btn" data-kind="ink" disabled={busy} onClick={() => void save()}>
            {busy ? "Saving…" : agent ? "Save" : "Add to the team"}
          </button>
        </div>
      </div>
    </dialog>
  );
}

/** Where a path is read: an absolute (Windows `C:\` and `\\server` too) or ~/ path is the same everywhere; a relative one is in each project. */
const isOwn = (p: string) => p.startsWith("/") || p.startsWith("~/") || /^[a-z]:[\\/]/i.test(p) || p.startsWith("\\\\");
const shortPath = os.tilde;
/** A skill's description to its first sentence, for a list. */
const brief = (d: string) => {
  const first = d.split(/(?<=\.)\s/)[0] ?? d;
  return first.length > 90 ? `${first.slice(0, 88)}…` : first;
};
/** A skill's name from its path: the folder of a SKILL.md, or the file. */
const skillName = (p: string) => {
  const parts = p.split(/[\\/]/).filter(Boolean);
  const last = parts[parts.length - 1] ?? p;
  return /^skill\.md$/i.test(last) ? (parts[parts.length - 2] ?? last) : last.replace(/\.md$/i, "");
};

/**
  Skills or context files as chips, each saying whose it is (yours, the same in every project, or
  each project's own), and a picker that adds one: the skills on this Mac and in your last
  project, or any path you type.
*/
function Paths({ list, onChange, kind }: { list: string[]; onChange: (l: string[]) => void; kind: "skill" | "file" }) {
  const [found, setFound] = useState<{ yours: SkillInfo[]; project: SkillInfo[] } | null>(null);
  const [typed, setTyped] = useState("");
  const load = () => {
    if (kind !== "skill" || found) return;
    let projectId: string | undefined;
    try {
      projectId = localStorage.getItem("lc:project") ?? undefined;
    } catch {
      projectId = undefined;
    }
    void rpc("skills.list", { projectId })
      .catch(() => rpc("skills.list", {}))
      .then(setFound)
      .catch(() => setFound({ yours: [], project: [] }));
  };
  const add = (p: string) => {
    const v = p.trim();
    if (v && !list.includes(v)) onChange([...list, v]);
  };
  const offers = kind === "file" ? ["AGENTS.md", "CLAUDE.md", "README.md"].filter((x) => !list.includes(x)) : [];
  return (
    <div className="lc-ad-chips">
      {list.map((p) => (
        <span key={p} className="lc-ad-chip" title={p}>
          <span className="lc-mono">{kind === "skill" ? skillName(p) : isOwn(p) ? shortPath(p) : p}</span>
          <i>{isOwn(p) ? "yours" : kind === "skill" ? "this project" : "each project"}</i>
          <button type="button" className="lc-ad-x l-focus" aria-label={`Remove ${p}`} onClick={() => onChange(list.filter((x) => x !== p))}>
            <I.close size={12} />
          </button>
        </span>
      ))}
      <span onPointerDown={load} onFocusCapture={load}>
        <Pop
          label={kind === "skill" ? "Add a skill" : "Add a context file"}
          width={340}
          triggerClass="lc-ad-add"
          trigger={
            <>
              <I.plus size={12} />
              {kind === "skill" ? "skill.md" : "A file"}
            </>
          }
        >
          {(close) => (
            <>
              {kind === "skill" && (
                <>
                  <PanelHead>Yours</PanelHead>
                  {found === null && <span className="l-shimmer lc-ad-wait">Looking for skills</span>}
                  {found?.yours.map((x) => (
                    <Row key={x.path} title={x.name} which={shortPath(x.path ?? "")} whichPath note={brief(x.description) || undefined} on={list.includes(x.path ?? "")} onPick={() => (add(x.path ?? ""), close())} />
                  ))}
                  {found && !found.yours.length && <span className="lc-quiet lc-ad-wait">None in ~/.claude/skills or ~/.codex/skills</span>}
                  {found && found.project.length > 0 && (
                    <>
                      <Sep />
                      <PanelHead>Each project's own</PanelHead>
                      {found.project.map((x) => (
                        <Row key={x.path} title={x.name} which={x.path ?? ""} whichPath on={list.includes(x.path ?? "")} onPick={() => (add(x.path ?? ""), close())} />
                      ))}
                    </>
                  )}
                  <Sep />
                </>
              )}
              {offers.map((x) => (
                <Row key={x} title={x} note="In each project" onPick={() => (add(x), close())} />
              ))}
              <form
                className="lc-ad-type"
                onSubmit={(e) => {
                  e.preventDefault();
                  add(typed);
                  setTyped("");
                  close();
                }}
              >
                <input className="lc-ad-in" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={kind === "skill" ? "A path to a skill.md, ~/… or in the project" : "docs/architecture.md, or ~/notes/…"} aria-label="A path" />
                <button type="submit" className="lc-btn" data-kind="accent" data-size="sm" disabled={!typed.trim()}>
                  Add
                </button>
              </form>
            </>
          )}
        </Pop>
      </span>
    </div>
  );
}

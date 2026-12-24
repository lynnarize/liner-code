/*
  Liner Security: one problem, open in the panel beside the Problems list (board B), drawn in the shape the Inbox's detail
  and the pull request Overview share (lit sheets, 2026-12-12). Its top line: the project in the quiet mono line, its place
  in the list, the problem before and after, Close. Then the Overview's head (the title large, where it is in mono, which
  opens the file) and its facts row (Severity in its own colour, Status, Found by, Found, and Sure when the double-check
  wasn't), so nothing above says them again. Then What can happen, the lead at the chat's reading size; Who can do it and
  What they get as one card of two ruled rows; Where in the code as a card (the file in its head with Open in your editor,
  what is wrong, then the lines); How to fix it as a card whose head names who fixes it (the scan's own words and a small
  change when it gave one, else what Fix it will do); and one card of three rows that open in place: How to see it
  yourself, the double-check, and History and notes. Its foot: Not a problem (with why), Ask about it, and Fix it, which
  asks first, in the panel: who will fix it (changeable, through the app's own picker) and what it costs (a separate copy,
  a test, about how long on whose plan). Start the fix then does what Fix always did: a session in a separate copy of the
  project (a worktree of its own) with the problem as its brief, opened at once. The Overview's Fix opens a problem here
  with that ask already showing. While a fix works or waits, Fix it is Open the fix or Review the fix; a problem fixed or
  marked not a problem has Reopen. Builder U2.

  Everything a problem says was written by an agent, a checker or a report file, so it is shown as text only, never as
  HTML. The few shapes it may take are read here: `code` in backticks, a fenced ``` block as a command, lines starting
  "- " as a list. Long unbroken strings wrap, so nothing widens the panel.
*/
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { CodeExcerpt, DismissReason, FindingFixHow, ProviderInfo, SecurityFinding, Severity } from "@contracts";
import { DISMISS_LABEL, SEVERITY_LABEL, eventText, familyOf, fixingNow, lookText, splitModel, startOf } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge } from "../bridge";
import { useEngine } from "../engine";
import { tw } from "../lang.ts";
import { I, ModelMark, StateMark } from "../icons";
import { agentOf, modelLabel, toolMarkOf } from "../model";
import { ModelPicker } from "../Models";
import { PICKER, pickCloses, pickerOut, pickSends } from "../picker";
import { SendBox } from "../Composer";
import { PaneBody, PaneButton, PaneFold, PaneFoot, PaneHead, PaneTool, PaneWords, PANE_TOOL } from "../Pane";
import { MenuFoot, PanelHead, Pop, Row, Sep, Unfold } from "../ui";
import { OverCard, OverFacts, OverHead, type OverFact } from "../PrOver";
import { act, MOCK } from "./findings-data";
import { panelActs, type PanelAct } from "./picks";
import { takeFixAsk, toolName } from "./parts";
import { goSecurity } from "./store";
import { fixedAt, insideProject, tidyEnd, when } from "./when";
import "../pr-over.css";
import "./findings.css";

const REASONS = Object.keys(DISMISS_LABEL) as DismissReason[];
const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const upFirst = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

/** A tool by its family, for a ref whose tool this Mac doesn't list (a scan run on another Mac, the Demo's seed). */
const TOOL_NAME: Record<string, string> = { claude: "Claude Code", codex: "Codex", opencode: "OpenCode", gemini: "Gemini", hermes: "Hermes", antigravity: "Antigravity", cursor: "Cursor", grok: "Grok" };

/** Who did something, as a sentence names them: a model ref by its tool ("Claude Code", "Codex"), else "you", "the quick checks", "GitHub", "the Demo". */
export function useWho() {
  const providers = useEngine((s) => s.providers);
  return (by?: string) => {
    if (!by) return "";
    if (by === "you") return "you";
    if (by === "free checks") return "the quick checks";
    if (by === "gh") return "GitHub";
    if (by === "sarif") return "a report file";
    if (by === "demo") return "the Demo";
    if (!by.includes(":")) return by;
    const { provider } = splitModel(by.replace(/^@/, ""));
    const family = familyOf(provider);
    if (family === "demo") return "the Demo";
    const known = providers.find((p) => p.id === provider);
    return known ? toolName(known.label) : (TOOL_NAME[family] ?? provider);
  };
}

/**
  Who a fix starts with when you pick no one: the project's own tool, else the one new sessions start with (Settings),
  else the Demo when it is shown, else any tool that is ready. The engine's ownDefault (security-scan.ts) in its order, so
  the tool the ask names is the one that runs, and the ask passes it on so they can never differ.
*/
export function useFixer(projectId: string): string {
  const providers = useEngine((s) => s.providers);
  const settings = useEngine((s) => s.settings);
  const projects = useEngine((s) => s.projects);
  return useMemo(() => {
    const own = projects.find((p) => p.id === projectId)?.agent;
    if (own) return own;
    const start = startOf(settings, providers);
    if (start) return start.agent;
    if (settings.showDemo && providers.some((p) => p.id === "demo" && p.available)) return "@demo:demo";
    const any = providers.find((p) => p.available && p.adapter && p.id !== "demo" && p.signedIn !== false);
    return any ? `@${any.id}:${any.models.find((m) => m.isDefault)?.id ?? any.models[0]?.id ?? "default"}` : "";
  }, [projectId, projects, providers, settings]);
}

/** Whose plan a fix runs on, in a few words: "on your Claude plan", "billed by its API". The Demo costs nothing. */
function planOf(tool: ProviderInfo | undefined, claudeBilling: string | undefined) {
  if (!tool) return "on your plan";
  if (tool.endpoint) return "billed by its API";
  const family = familyOf(tool.id);
  if (family === "claude") return claudeBilling === "key" ? "billed to your API key" : "on your Claude plan";
  if (family === "codex") return "on your ChatGPT plan";
  return `on your ${toolName(tool.label)} account`;
}

/** A tool and model as a person reads them: its tool's mark, "Claude Code · Opus 5.5", the tool alone as a sentence names it, and what a fix by it costs. */
function useToolWords(agent: string) {
  const providers = useEngine((s) => s.providers);
  const agents = useEngine((s) => s.agents);
  const billing = useEngine((s) => s.settings.claudeBilling);
  // A model ("@claude:claude-opus-5-5") or one of your agents ("demo", a profile): its tool and model either way.
  const ref = agent.startsWith("@") ? agent.slice(1) : agent ? agentOf(agent, agents, providers).model : "";
  const tool = ref ? providers.find((p) => p.id === splitModel(ref).provider) : undefined;
  const model = ref && !ref.endsWith(":default") ? modelLabel(ref, providers) : "";
  const demo = tool?.id === "demo";
  return {
    ref,
    mark: tool ? <ModelMark kind={toolMarkOf(tool.id)} size={14} /> : <I.cube size={14} />,
    name: tool ? `${toolName(tool.label)}${model && model !== tool.label ? ` · ${model}` : ""}` : ref ? modelLabel(ref, providers) : "Pick a tool",
    tool: demo ? "the Demo" : tool ? toolName(tool.label) : ref ? modelLabel(ref, providers) : "",
    cost: !ref ? "There is no tool to fix it with yet: add one in Settings." : demo ? "Under a minute. The Demo is scripted: no model, nothing to pay." : `Usually a few minutes, ${planOf(tool, billing)}.`,
  };
}

/** A line of a problem's words with its `code` spans drawn as code, and nothing else read as markup. */
function Inline({ text }: { text: string }) {
  const parts = text.split(/`([^`\n]+)`/);
  return <>{parts.map((p, i) => (i % 2 ? <code key={i}>{p}</code> : <Fragment key={i}>{p}</Fragment>))}</>;
}

/** A problem's words as blocks: paragraphs (one per line), "- " lines as a list, and ``` fenced blocks as a command. */
function Words({ text, tight }: { text: string; tight?: boolean }) {
  const blocks: ReactNode[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let list: string[] = [];
  const flush = () => {
    if (list.length) blocks.push(<ul key={`u${blocks.length}`}>{list.map((l, i) => <li key={i}><Inline text={l} /></li>)}</ul>);
    list = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      flush();
      const cmd: string[] = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i])) cmd.push(lines[i]);
      blocks.push(<div key={`c${blocks.length}`} className="lf-x-ev lf-x-cmd">{cmd.join("\n")}</div>);
    } else if (/^\s*[-•]\s+/.test(line)) list.push(line.replace(/^\s*[-•]\s+/, ""));
    else if (line.trim()) (flush(), blocks.push(tight && !blocks.length ? <Fragment key={`p${blocks.length}`}><Inline text={line} /></Fragment> : <p key={`p${blocks.length}`}><Inline text={line} /></p>));
  }
  flush();
  return <>{blocks}</>;
}

/** A small box of code on the well, its file on a row of its own (with Open in your editor when it opens), then its lines, or a plain `note` where none came. */
function CodeBox({ file, label, onOpen, note, children }: { file?: string; label: string; onOpen?: () => void; note?: string; children?: ReactNode }) {
  return (
    <div className="lf-x-code">
      {file && (
        <div className="lf-x-cf">
          <I.file size={14} />
          <span className="lf-x-mono" title={file}>{file}</span>
          {onOpen && <PaneTool label="Open in your editor" icon={<I.external size={16} />} onClick={onOpen} />}
        </div>
      )}
      {note ? (
        <p className="lf-x-quiet lf-x-nolines">{note}</p>
      ) : (
        <div className="lf-x-ev" role="group" aria-label={label}>
          {children}
        </div>
      )}
    </div>
  );
}

/** A piece of code a problem points at: its lines numbered from where they start, the ones that matter tinted. */
function Excerpt({ x, own, onOpen }: { x: CodeExcerpt; own?: boolean; onOpen?: () => void }) {
  // The card's head names the first place's file; a place in another file names its own over its lines.
  return (
    <CodeBox file={own ? x.file : undefined} label={`${x.file}, from line ${x.start}`} onOpen={onOpen}>
      {x.lines.map((l, i) => {
        const n = x.start + i;
        const hit = x.hit.includes(n);
        return (
          <div key={i} className="lf-x-dl" data-hit={hit || undefined}>
            <span className="lf-x-n" aria-hidden>{n}</span>
            <span>{l || " "}</span>
            {hit && <span className="l-sr-only"> (this line)</span>}
          </div>
        );
      })}
    </CodeBox>
  );
}

/** How to fix it's small change: a line taken out is −, one put in is +, the lines kept as they are numbered from `start` when it is known. */
function Change({ change }: { change: NonNullable<FindingFixHow["change"]> }) {
  let n = change.start;
  return (
    <CodeBox file={change.file} label={`The change to ${change.file}`}>
      {change.lines.map((l, i) => {
        // A line put in has no number of its own in the file as it is; a line kept or taken out moves the count on.
        const at = l.op === "add" ? undefined : n;
        if (l.op !== "add" && n !== undefined) n++;
        return (
          <div key={i} className="lf-x-dl" data-op={l.op}>
            <span className="lf-x-n" aria-hidden>{l.op === "del" ? "−" : l.op === "add" ? "+" : (at ?? "")}</span>
            <span>{l.text || " "}</span>
            {l.op !== "ctx" && <span className="l-sr-only">{l.op === "del" ? " (taken out)" : " (put in)"}</span>}
          </div>
        );
      })}
    </CodeBox>
  );
}

const NO_FOLDS: Set<string> = new Set();
/** A folded row: its name and a quiet note at its end; open, what it holds under it. */
function Fold({ of, title, note, open, onToggle, children }: { /** The problem it is of: another's starts shut, with nothing folding away. */ of: string; title: ReactNode; note?: ReactNode; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div className="lf-x-fold" data-open={open || undefined}>
      <button type="button" className="lf-x-frow l-focus" aria-expanded={open} onClick={onToggle}>
        <I.chevR size={14} />
        <span className="lf-x-ft">{title}</span>
        {note !== undefined && note !== "" && <span className="lf-x-fn">{note}</span>}
      </button>
      <Unfold key={of} open={open}>
        <div className="lf-x-fbody">{children}</div>
      </Unfold>
    </div>
  );
}

/** The word a "fixed" event starts with, in the engine's English and in the window's language. */
const FIXED_LEAD = "Fixed:";
/** How a fixed problem closed, from its last "fixed" event: "Fixed 2 days ago: the quick checks no longer find it." The event is said whole in the window's language first, as what follows its first word is no sentence of its own. */
function fixedWords(f: SecurityFinding) {
  const ev = [...f.activity].reverse().find((e) => e.kind === "fixed");
  const said = ev ? tw(eventText(ev)) : "";
  const how = ev ? (said.startsWith(FIXED_LEAD) ? said.slice(FIXED_LEAD.length).trimStart() : said.replace(/^Fixed:?\s*/i, "")).replace(/\.$/, "") : f.fix?.state === "merged" ? "its fix was merged" : "";
  return `Fixed ${when(fixedAt(f))}${how ? `: ${how}` : ""}.`;
}

/** The foot's actions in words (picks.ts panelActs says which). */
const ACT_WORDS: Record<PanelAct, string> = { fix: "Fix it", "open-fix": "Open the fix", "review-fix": "Review the fix", reopen: "Reopen", "see-fix": "See the fix" };

/** The icon a history row is drawn with, by what happened. */
const ACT_ICON: Record<string, (p: { size?: number }) => ReactNode> = { found: I.search, "raised-again": I.refresh, looked: I.settle, dismissed: I.close, reopened: I.undo, "fix-started": I.tool, fixed: I.check, note: I.comment };

/** How bad, as a fact's round chip in that severity's own colour: its dot and its word, on a thin tone of it, never a filled slab. */
export function SevChip({ severity }: { severity: Severity }) {
  return (
    <span className="lc-chip lf-sevchip" data-sev={severity}>
      <i aria-hidden />
      {SEVERITY_LABEL[severity]}
    </span>
  );
}

/**
  Not a problem, with why: a reason marks it at once; Other asks for a note first, in the same menu, with a way back on top
  and the note sent by Enter, or no note by the row under it (a menu holds rows, never buttons of its own). It is keyed by
  the problem, so Next never carries one problem's note to the next. (Stored as "dismissed"; the name stays.)
*/
function Dismiss({ onDismiss }: { onDismiss: (r: DismissReason, note?: string) => void }) {
  const [other, setOther] = useState(false);
  const [note, setNote] = useState("");
  return (
    <Pop
      label="Not a problem, and say why"
      menu
      side="top"
      align="start"
      width={280}
      triggerClass="lc-pane-btn lf-x-dismiss"
      // Shut by a click outside or Escape, it opens next time at its reasons, not on Other with the note left in it.
      onOpenChange={(open) => !open && (setOther(false), setNote(""))}
      trigger={
        <>
          Not a problem
          <I.chevD size={12} />
        </>
      }
    >
      {(close) =>
        other ? (
          <>
            <Row title="Back" icon={<I.chevL size={14} />} onPick={() => setOther(false)} />
            <Sep />
            <PanelHead>Why it isn't a problem</PanelHead>
            <div className="lf-x-other">
              <SendBox
                value={note}
                lines={3}
                autoFocus
                label="Why it isn't a problem"
                placeholder="In a few words"
                onChange={setNote}
                onEscape={() => setOther(false)}
                onSend={() => {
                  close();
                  setOther(false);
                  onDismiss("other", note.trim() || undefined);
                  setNote("");
                }}
              />
            </div>
            {/* The box sends only words, and the note was always optional: while it is empty, this row marks it without one. */}
            {!note.trim() && (
              <>
                <Sep />
                <Row title="Mark it without a note" icon={<I.close size={14} />} onPick={() => (close(), setOther(false), onDismiss("other"), setNote(""))} />
              </>
            )}
          </>
        ) : (
          <>
            <PanelHead>Why it isn't a problem</PanelHead>
            {REASONS.map((r) => (
              <Row key={r} title={DISMISS_LABEL[r]} opens={r === "other" ? "Why" : undefined} onPick={() => (r === "other" ? setOther(true) : (close(), onDismiss(r)))} />
            ))}
            <Sep />
            <MenuFoot>The next scan won't raise it again.</MenuFoot>
          </>
        )
      }
    </Pop>
  );
}

/**
  Fix it, asked first, in the panel where the foot was (board B): who will fix it, with its mark and name, changeable
  through the app's own model picker; then what it costs in three lines; Cancel or Start the fix. The keyboard lands on
  the ask's heading, which a screen reader reads out: never on Start the fix, so a second Enter on Fix it (or on the
  Overview's Fix, which opens the ask) starts nothing. Tab goes on to the picker, Cancel and Start the fix; Escape is Cancel.
*/
function FixAsk({ f, busy, onCancel, onStart }: { f: SecurityFinding; busy: boolean; onCancel: () => void; onStart: (agent: string) => void }) {
  const fallback = useFixer(f.projectId);
  const [picked, setPicked] = useState<string | null>(null);
  const agent = picked ?? fallback;
  const w = useToolWords(agent);
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => head.current?.focus({ preventScroll: true }), []);
  return (
    <div
      className="lf-x-ask"
      role="group"
      aria-labelledby={`lf-x-ask-${f.id}`}
      onKeyDown={(e) => {
        // Escape in the picker is the picker's own (it bubbles here through its portal): only the ask's own Escape cancels.
        if (e.key !== "Escape" || e.defaultPrevented || (e.target as HTMLElement).closest?.(".lc-pop-panel")) return;
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }}
    >
      <div className="lf-x-ask-h">
        <h3 ref={head} id={`lf-x-ask-${f.id}`} tabIndex={-1} data-back>
          Fix this problem?
        </h3>
        <span className="lc-grow" />
        <Pop
          label={`Who fixes it: ${w.name}. Pick another`}
          width={PICKER.width}
          out={pickerOut("end")}
          align="end"
          side="top"
          bare
          triggerClass="lf-x-agent l-focus"
          trigger={
            <>
              <span className="ls-mk">{w.mark}</span>
              <span className="lf-x-agent-n">{w.name}</span>
              <I.chevD size={12} />
            </>
          }
        >
          {(close) => <ModelPicker value={w.ref} autoFocus side="foot" onClose={close} onPick={(ref, how) => (pickSends(how) && setPicked(`@${ref}`), pickCloses(how) && close())} />}
        </Pop>
      </div>
      <p className="lf-x-crow">
        <I.branch size={14} />
        <span>Works in a separate copy. Your project stays as it is until you review the change and merge it.</span>
      </p>
      <p className="lf-x-crow">
        <I.check size={14} />
        <span>Adds a test that fails without the fix when your project has tests. With none, it says how to check it.</span>
      </p>
      <p className="lf-x-crow">
        <I.clock size={14} />
        <span>{w.cost}</span>
      </p>
      <div className="lf-x-ask-f">
        <PaneButton onClick={onCancel}>Cancel</PaneButton>
        <PaneButton ink disabled={busy || !agent} onClick={() => onStart(agent)}>
          Start the fix
        </PaneButton>
      </div>
    </div>
  );
}

export function FindingPanel({ finding: f, onClose, onPrev, onNext, place, projectName, projectPath, onActed }: {
  finding: SecurityFinding;
  onClose: () => void;
  /** The problem before and after it in the list as it is narrowed and sorted; unset at its ends. */
  onPrev?: () => void;
  onNext?: () => void;
  /** "2 of 4", read out with the arrows. */
  place?: string;
  projectName?: string;
  /** The project's folder, for Open in your editor. */
  projectPath?: string;
  /** After Not a problem or Reopen moved it out of the tab it was in, so the list can open the next one. */
  onActed?: (f: SecurityFinding) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  // Fix it asks first; the ask belongs to this problem only.
  const [askingOf, setAskingOf] = useState<string | null>(null);
  const asking = askingOf === f.id;
  const setAsking = (on: boolean) => setAskingOf(on ? f.id : null);
  // The folded rows open: How to see it yourself ("see"), the double-check ("look"), History and notes ("history").
  // Kept with whose they are, so the next problem is simply there with its own shut: the last one's never fold away in it.
  const [foldsOf, setFoldsOf] = useState<{ of: string; open: Set<string> }>(() => ({ of: f.id, open: new Set() }));
  const folds = foldsOf.of === f.id ? foldsOf.open : NO_FOLDS;
  const setFolds = (next: (s: Set<string>) => Set<string>) => setFoldsOf((s) => ({ of: f.id, open: next(s.of === f.id ? s.open : NO_FOLDS) }));
  const who = useWho();
  const fixer = useToolWords(useFixer(f.projectId));
  const tool = fixer.tool;
  const root = useRef<HTMLElement>(null);
  // A new problem starts at its top, folded, with no ask open, unless the Overview's Fix opened it to ask (parts.tsx
  // askToFix): then "Fix this problem?" shows at once. The hand-off is taken once; the ref keeps it for this problem, so the
  // development build's second run of the effect (StrictMode) doesn't drop it, and lets it go when another problem opens.
  const askedFor = useRef<string | null>(null);
  useEffect(() => void root.current?.querySelector(".lc-pane-body")?.scrollTo({ top: 0 }), [f.id]);
  useEffect(() => {
    if (takeFixAsk(f.id)) askedFor.current = f.id;
    else if (askedFor.current !== f.id) askedFor.current = null;
    setAsking(askedFor.current === f.id && f.state === "open" && !fixingNow(f));
    setFolds(() => new Set());
  }, [f.id]);
  // And with an empty note box: the panel stays up across Next, and Enter would add words meant for the last problem to this one.
  useEffect(() => setNote(""), [f.id]);

  const ex = f.explain;
  const how = ex?.fix;
  const places: CodeExcerpt[] = ex?.where?.length ? ex.where : [];
  const firstFound = f.activity.find((a) => a.kind === "found");
  // Fixing follows the problem's state, not only its fix's: one marked not a problem (or fixed) is never Fixing, whatever
  // its fix session says. A fix left working or ready under one marked not a problem is still there, unmerged: said so, and
  // reachable from the foot as a quiet way in, never as the primary.
  const fixing = fixingNow(f);
  const acts = panelActs(f);
  const leftFix = acts.quiet === "see-fix";
  const fold = (key: string) => ({ of: f.id, open: folds.has(key), onToggle: () => setFolds((s) => (s.has(key) ? new Set([...s].filter((k) => k !== key)) : new Set([...s, key]))) });
  // Only a file that stays inside the project's folder opens; anything else has no Open in your editor. The shell checks it again
  // against the project's folder as the engine has it, and never runs it (desktop/src/editor.ts).
  const open = (file: string) => {
    const path = projectPath && bridge.opensFiles() ? insideProject(projectPath, file) : null;
    return path ? () => void bridge.openFile({ projectId: f.projectId }, path.slice(projectPath!.replace(/[\\/]+$/, "").length + 1)).catch(fail) : undefined;
  };
  const run = (p: Promise<unknown>) => (setBusy(true), void p.catch(fail).finally(() => setBusy(false)));
  const goThread = (id?: string) => id && goSecurity({ kind: "scan", threadId: id });
  const doubleCheck = () => run(act.look(f.id).then((n) => (toast(n.look.state === "confirmed" ? "Double-checked: it holds" : "Double-check finished: not sure it holds"), onActed?.(n))));
  const addNote = () => {
    const text = note.trim();
    if (!text) return;
    setNote("");
    run(act.note(f.id, text).then((n) => (toast("Note added"), onActed?.(n))));
  };
  // Back from the ask, the keyboard goes back to Fix it.
  const cancelAsk = () => (setAsking(false), requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(".lf-x-foot [data-ink]")?.focus({ preventScroll: true })));
  // Start the fix does what Fix always did: the session in its separate copy, opened at once.
  const startFix = (agent: string) => run(act.fix(f.id, agent || undefined).then((t) => (setAsking(false), t ? goThread(t.id) : MOCK && toast("Mock: the fix session would open here."))));
  // The head's ···: only for a problem that lives on GitHub too.
  const more = f.url && (
    <Pop label="More for this problem" menu align="end" width={220} triggerClass={PANE_TOOL} trigger={<I.more size={16} />}>
      {(close) => <Row title="Open on GitHub" icon={<I.external size={14} />} onPick={() => (close(), bridge.openExternal(f.url!))} />}
    </Pop>
  );
  // Who found it, as its fact names it: the tool of the scan, else the quick checks, GitHub or a report file.
  const foundBy = f.source === "agent" ? upFirst(who(firstFound?.by) || "a scan") : f.source === "checks" ? "Quick checks" : f.source === "github" ? "GitHub" : "A report file";
  const status = f.state === "fixed" ? "Fixed" : f.state === "dismissed" ? "Not a problem" : f.fix?.state === "ready" && fixing ? "Fix ready" : fixing ? "Fixing" : "Open";
  // The facts say once what the head's tag and the "found by" line used to: how bad, how it stands, who found it and when,
  // and Not sure only when the double-check said so (its fold says the rest of the double-check).
  const facts: (OverFact & { chips?: ReactNode })[] = [
    { name: "Severity", word: SEVERITY_LABEL[f.severity], chips: <SevChip severity={f.severity} /> },
    { name: "Status", word: status, mark: status === "Fixing" ? <StateMark state="working" size={12} still /> : status === "Fix ready" ? <StateMark state="needs" size={12} still /> : status === "Fixed" ? <I.check size={12} /> : undefined, tone: status === "Fixed" ? "ok" : status === "Fix ready" ? "warn" : undefined },
    { name: "Found by", word: foundBy },
    { name: "Found", word: when(firstFound?.at ?? f.foundAt), mark: <I.clock size={12} /> },
    ...(f.look.state === "unconfirmed" ? [{ name: "Sure", word: "Not sure" }] : []),
  ];
  const where = f.file ? `${f.file}${f.line ? `:${f.line}` : ""}` : "";
  const openWhere = f.file ? open(f.file) : undefined;
  // The first place's file heads the card; a second place in another file says its own over its lines.
  const headFile = places[0]?.file ?? f.file;
  const lookBy = who(f.look.by) || "another model";

  return (
    <aside ref={root} className="lf-x" aria-label={`The problem: ${f.title}`}>
      {/* The top line as the Inbox's detail has it: where it lives in the quiet mono line, then its place, the arrows and Close. */}
      <PaneHead
        name="Problem"
        hideName
        onClose={onClose}
        closeLabel="Close the problem"
        shows={projectName ? <span className="lf-x-where">{projectName}</span> : undefined}
        tools={
          <>
            {place && <span className="lf-x-place"><PaneWords>{place}</PaneWords></span>}
            <PaneTool label={`The problem before (↑)${place ? `, ${place}` : ""}`} icon={<I.chevU size={16} />} disabled={!onPrev} onClick={onPrev} />
            <PaneTool label={`The next problem (↓)${place ? `, ${place}` : ""}`} icon={<I.chevD size={16} />} disabled={!onNext} onClick={onNext} />
            {more}
          </>
        }
      />

      <PaneBody className="lf-x-body">
        <div className="lf-x-col">
          {/* The head and facts are the Overview's (PrOver.tsx): the title large, where it is in mono, then each fact under its name. */}
          <div className="lf-x-head">
            <OverHead
              title={f.title}
              extra={
                where ? (
                  openWhere ? (
                    <button type="button" className="lf-x-file l-focus" title="Open in your editor" onClick={openWhere}>
                      <code>{where}</code>
                    </button>
                  ) : (
                    <code>{where}</code>
                  )
                ) : undefined
              }
            />
            <OverFacts facts={facts} />
          </div>

          {/* Closed, it says how first: when it was fixed, or why it isn't a problem and when you said so. */}
          {f.state === "dismissed" && (
            <div className="lf-x-said">
              <I.close size={14} />
              <div>
                <p>{f.dismissed ? `Marked not a problem ${when(f.dismissed.at)}: ${DISMISS_LABEL[f.dismissed.reason].toLowerCase()}.` : "Marked not a problem."}</p>
                {f.dismissed?.note && <p className="lf-x-quiet">“{f.dismissed.note}”</p>}
                {leftFix && <p className="lf-x-quiet">Its fix {f.fix?.state === "ready" ? "was ready" : "was still working"} in a separate copy and wasn't merged. Reopen it to pick the fix up again.</p>}
              </div>
            </div>
          )}
          {f.state === "fixed" && (
            <div className="lf-x-said">
              <I.check size={14} />
              <p>{fixedWords(f)}</p>
            </div>
          )}

          {/* What can happen: the lead, at the chat's reading size, as the Overview's own words are; how bad is the Severity fact's. */}
          {ex ? (
            <section className="lf-x-lead" aria-label="What can happen">
              <div className="lf-x-lab">What can happen</div>
              <p className="lc-pov-sum"><Inline text={tidyEnd(ex.lead || f.title)} /></p>
            </section>
          ) : (
            <p className="lf-x-quiet">Nothing more was said about it than its title{f.rule ? ` and its rule, ${f.rule}` : ""}.</p>
          )}

          {/* Who can do it and What they get: one card of two ruled rows, the name at the left in grey, the words beside it. */}
          {(ex?.who || ex?.gets) && (
            <OverCard label="Who can do it and what they get" className="lf-x-card lf-x-pair">
              {ex?.who && (
                <div className="lf-x-prow">
                  <span className="lf-x-pname">Who can do it</span>
                  <div className="lf-x-txt"><Words text={ex.who} /></div>
                </div>
              )}
              {ex?.gets && (
                <div className="lf-x-prow">
                  <span className="lf-x-pname">What they get</span>
                  <div className="lf-x-txt"><Words text={ex.gets} /></div>
                </div>
              )}
            </OverCard>
          )}

          {(ex?.wrong || places.length > 0 || f.file) && (
            <OverCard
              label="Where in the code"
              className="lf-x-card"
              mark={<I.file size={14} />}
              title="Where in the code"
              meta={headFile ? <code className="lf-x-mono">{places[0] ? places[0].file : where}</code> : undefined}
              end={headFile && open(headFile) ? <PaneTool label="Open in your editor" icon={<I.external size={16} />} onClick={open(headFile)} /> : undefined}
            >
              {ex?.wrong && <div className="lf-x-txt lf-x-say"><Words text={ex.wrong} /></div>}
              {places.length ? (
                places.map((x, i) => <Excerpt key={i} x={x} own={x.file !== headFile} onOpen={open(x.file)} />)
              ) : f.file ? (
                <p className="lf-x-quiet lf-x-nolines">No lines came with this problem, only the file.</p>
              ) : null}
            </OverCard>
          )}

          {/* How to fix it: the scan's own words and its small change; without them, what Fix it will do. Its head names who fixes it. */}
          {(how || f.state === "open") && (
            <OverCard
              label="How to fix it"
              className="lf-x-card"
              mark={<I.tool size={14} />}
              title="How to fix it"
              end={f.state === "open" && fixer.ref ? <span className="lf-x-fixer">{fixer.mark}{fixer.tool ? upFirst(fixer.tool) : fixer.name}</span> : undefined}
            >
              {how ? (
                <>
                  <div className="lf-x-txt lf-x-say">
                    <Words text={how.how} />
                    {f.state === "open" && !fixing && tool && <p className="lf-x-quiet">Fix it makes this change for you in a separate copy.</p>}
                  </div>
                  {how.change && how.change.lines.length > 0 && <Change change={how.change} />}
                </>
              ) : (
                <div className="lf-x-txt lf-x-say">
                  <p>{fixing ? `${f.fix?.state === "ready" ? "A fix is ready" : "A fix is being made"} in a separate copy, with this problem as its brief.` : `Fix it starts ${tool || "a tool you have"} on a separate copy of your project, with this problem as its brief.`}</p>
                </div>
              )}
            </OverCard>
          )}

          {/* The three folds as one card of ruled rows that open in place, each with its count or date at its end. */}
          <OverCard label="More about it" className="lf-x-card lf-x-folds">
            {ex?.see?.length ? (
              <Fold title="How to see it yourself" note={ex.see.length === 1 ? "1 step" : `${ex.see.length} steps`} {...fold("see")}>
                <div className="lf-x-txt">
                  <ol>
                    {ex.see.map((s, i) => (
                      <li key={i}>
                        <Words text={s} tight />
                      </li>
                    ))}
                  </ol>
                </div>
              </Fold>
            ) : null}
            {f.look.state !== "none" ? (
              <Fold title={f.look.state === "confirmed" ? `Double-checked by ${lookBy}` : `Double-check by ${lookBy}`} note={f.look.at ? when(f.look.at) : undefined} {...fold("look")}>
                <div className="lf-x-txt">
                  {/* Through lookText: records saved by earlier builds carry the old words ("Couldn't confirm: the second look…"). */}
                  {lookText(f.look) && <p>{lookText(f.look)}</p>}
                  <p className="lf-x-quiet">{upFirst(lookBy)} is from another maker than the tool that found it, and read the code on its own.</p>
                </div>
              </Fold>
            ) : f.state === "open" ? (
              <Fold title="Not checked yet" {...fold("look")}>
                <div className="lf-x-txt">
                  <p className="lf-x-quiet">A model from another maker can read the code and say whether this holds. It only reads.</p>
                  <PaneButton disabled={busy} onClick={doubleCheck} className="lf-x-fbtn">
                    Double-check it
                  </PaneButton>
                </div>
              </Fold>
            ) : null}
            <Fold title="History and notes" note={f.activity.length} {...fold("history")}>
              <div className="lf-x-hist">
                {[...f.activity].reverse().map((a, i) => {
                  const Icon = ACT_ICON[a.kind] ?? I.info;
                  const text = tw(eventText(a));
                  return (
                    <div key={i} className="lf-x-hrow" title={text}>
                      <Icon size={14} />
                      <span className="lf-x-ht"><Inline text={text} /></span>
                      <span className="lf-x-hv">{[upFirst(who(a.by)), when(a.at)].filter(Boolean).join(" · ")}</span>
                    </div>
                  );
                })}
              </div>
              <div className="lf-x-note">
                <SendBox value={note} label="Add a note" placeholder="Add a note" disabled={busy} onChange={setNote} onSend={addNote} />
              </div>
            </Fold>
          </OverCard>
        </div>
      </PaneBody>

      {f.state === "open" ? (
        // The ask and the foot change places on one fold, so what is over them gives its room up and has it back smoothly.
        <Fragment key={f.id}>
          <PaneFold open={asking}>
            <FixAsk f={f} busy={busy} onCancel={cancelAsk} onStart={startFix} />
          </PaneFold>
          {/* Not a problem and Ask about it at the left, the one ink action at the right (board B): the frame's foot, its words' place left empty as the gap between them. */}
          <PaneFold open={!asking} still>
          <PaneFoot say={null} className="lf-x-foot">
            <Dismiss key={f.id} onDismiss={(r, note) => run(act.dismiss(f.id, r, note).then((n) => (toast(`Marked not a problem: ${DISMISS_LABEL[r].toLowerCase()}. The next scan won't raise it again.`), onActed?.(n))))} />
            <PaneButton disabled={busy} onClick={() => run(act.ask(f.id).then((t) => (t ? goThread(t.id) : MOCK && toast("Mock: a session to ask about it would open here."))))}>
              Ask about it
            </PaneButton>
            {acts.primary !== "fix" ? (
              <PaneButton ink onClick={() => goThread(f.fix?.threadId)}>
                {ACT_WORDS[acts.primary]}
              </PaneButton>
            ) : (
              <PaneButton ink disabled={busy} title="Asks first: who fixes it, and what it costs" onClick={() => setAsking(true)}>
                Fix it
              </PaneButton>
            )}
          </PaneFoot>
          </PaneFold>
        </Fragment>
      ) : (
        <PaneFoot say={f.state === "dismissed" ? "The next scan won't raise it again." : "A scan that finds it again opens it again."}>
          {acts.quiet && <PaneButton onClick={() => goThread(f.fix?.threadId)}>{ACT_WORDS[acts.quiet]}</PaneButton>}
          <PaneButton ink disabled={busy} onClick={() => run(act.reopen(f.id).then((n) => (toast("Opened again"), onActed?.(n))))}>
            {ACT_WORDS[acts.primary]}
          </PaneButton>
        </PaneFoot>
      )}
    </aside>
  );
}

/*
  Changes: one turn's diff, in the side panel and in the full canvas alike. Its top row is the turn,
  its totals, and the tools an engineer reaches for (step through the changes with the arrows or J
  and K, unified or split, wrap long lines, show spaces and tabs, the files as a menu, and ··· for
  find, fold every file, hide tests, copy as a patch and the full canvas). Each file's row says what
  happened to it, takes a Viewed tick, and opens the file in your editor in the desktop app. Press a
  line number (shift for a range) to ask the agent about those lines; its answer stays on those lines.
  The Reviewer's findings sit on the lines they name. Wrap starts on; it, spaces, hiding tests and the
  view are remembered, and so is what you've viewed, until the file changes again. In the full canvas
  (`wide`) the files keep a column of their own on the left with what the subagents checked, and the
  panel's tab row above is the paper's header; ··· and the right edge's menu lead back to the session.
*/
import { Fragment, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import type { FileChange, FileDiff, Finding, Item, Thread } from "@contracts";
import type { Token } from "@liner/components/code-block/tokenize";
import { CodeDiff } from "@liner/pro/code-diff/code-diff";
import { diffRows, segment, type Row } from "@liner/pro/code-diff/diff";
import { toast } from "@liner/components/toast/toast";
import { prefersReducedMotion } from "@liner/lib/spring";
import { bridge } from "./bridge";
import { CommitButton } from "./Commit";
import { is, shortcutOf } from "./keymap";
import { settingsOver } from "./menu-keys";
import { isCheckpoint, rpc, useEngine, useItemsWhere } from "./engine";
import { useProjectOf } from "./mirror";
import { I, ModelMark } from "./icons";
import { tr } from "./lang.ts";
import { Late } from "./Late";
import { agentTask, isSidekick, whoIs } from "./Crew";
import { agentOf, ago, markOf, modelLabel, plural } from "./model";
import { baseOf, dirOf, langOf, linesOf, tokensOf, Toks } from "./code";
import { keptRead, keptWrite, wordRead, wordWrite } from "./kept.ts";
import { fileLetter, fileStatus, patchOf } from "./patch.ts";
import { ship } from "./Ship";
import { Lines, MenuFoot, ModelTag, PanelHead, Pop, Row as MenuRow, Sep, SubMenu } from "./ui";
import { SendBox } from "./Composer";
import { StreamedMarkdown } from "@liner/pro/ai-kit/streamed";
import { FindBar } from "./Find";
import { MoreFiles, SurfaceNote, TurnPicker } from "./Surfaces";
import { SideKeys } from "./TopBar";
import { PANE_PICK, PANE_TOOL, PaneButton, PaneCheck, PaneFile, PaneFold, PaneFoot, PaneHead, PaneStatus, PaneTool, PaneWords, useWrap, WrapTool } from "./Pane";
import { EXIT_SLACK, MOTION } from "./motion.ts";
import { linesSaid, moreFilesSaid, SPLIT_CHANGE, SPLIT_LINE, viewedSaid } from "./review-words.ts";
import { firstLines, nearStep, roomOf } from "./review-draw.ts";
import { undoTurn } from "./undo";

type Checkpoint = Extract<Item, { kind: "checkpoint" }>;

/**
  A switch in Changes that's remembered: wrap, spaces and hide tests. `start` is
  what someone who never chose gets. Through kept.ts: with storage shut it starts at `start` and lasts until the window closes.
*/
function usePref(key: string, start = false) {
  const [on, set] = useState(() => wordRead(localStorage, key, ["1", "0"], start ? "1" : "0") === "1");
  const flip = (v: boolean) => {
    set(v);
    wordWrite(localStorage, key, v ? "1" : "0");
  };
  return [on, flip] as const;
}

/** The same function every render, calling the newest `f`: a memoised file's row doesn't redraw for a new one. */
function useStable<A extends unknown[]>(f: (...a: A) => void) {
  const now = useRef(f);
  now.current = f;
  return useState(() => (...a: A) => now.current(...a))[0];
}

/** What happened to a file, as its letter (patch.ts fileLetter, by git's word for it); PaneStatus says it in words for a screen reader. */
const statusOf = (p: Prepared) => fileLetter(p.file);

/** How a call of an agent's ended, for one that says nothing else. */
const ENDED_WORD = { done: "done", failed: "failed", stopped: "stopped" };

/** The width of a line's own indent, in characters (a tab to the next stop of 8, as the code draws it), for a wrapped line to hang under. */
function indentOf(line: Token[] | undefined) {
  let n = 0;
  for (const t of line ?? [])
    for (const ch of t.text) {
      if (ch === " ") n++;
      else if (ch === "\t") n += 8 - (n % 8);
      else return n;
    }
  return 0;
}

/**
  A line with its spaces and tabs shown: each stays the character it is, with a dot or an arrow drawn
  over it (surfaces.css, .lc-ws), so copying the line gives the text as it is.
*/
function Spaced({ line }: { line?: Token[] }) {
  const marked = (text: string) => text.split(/([ \t])/).map((s, j) => (s === " " || s === "\t" ? <span key={j} className="lc-ws" data-tab={s === "\t" || undefined}>{s}</span> : s));
  return <>{(line ?? []).map((t, k) => (t.kind ? <span key={k} className={`l-tok-${t.kind}`}>{marked(t.text)}</span> : <Fragment key={k}>{marked(t.text)}</Fragment>))}</>;
}

/** Tests and their support (mocks, fixtures, snapshots), by path alone. */
const TEST_NAME = /(\.(test|spec|e2e)\.[^.]+$|_(test|spec)\.[^.]+$|^test_.+\.py$|^conftest\.py$|^(vitest|jest)\.setup\.[^.]+$)/i;
const CLASS_TEST = /(Tests?|Spec)\.(java|kt|kts|scala|groovy|cs|php|swift|m)$/;
const MOCK_NAME = /(\.snap$|\.(mocks?|fixtures?|stubs?|fakes?)\.[^.]+$|^(mocks?|fixtures?|stubs?|fakes?)([-_.A-Z]|$))/;
const TEST_DIRS = new Set(["__tests__", "__test__", "cypress", "e2e", "spec", "specs", "test", "tests", "__fixtures__", "__mocks__", "__snapshots__", "fakes", "fixture", "fixtures", "mock", "mocks", "stubs", "testdata"]);
export function isTestFile(path: string) {
  const parts = path.split("/");
  const name = parts.pop() ?? "";
  return TEST_NAME.test(name) || CLASS_TEST.test(name) || MOCK_NAME.test(name) || parts.some((d) => TEST_DIRS.has(d.toLowerCase()));
}

/*
  Viewed, kept per session, file and what the file now says: a file that changes again after you
  looked comes back unviewed. Only the newest marks are kept.
*/
const VIEWED = "lc:review:viewed:v1";
const MAX_VIEWED = 1500;
/** FNV-1a over the file's new text: a short name for what it says now. */
function hashOf(s: string | undefined) {
  const t = s ?? "\u0000gone";
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}
const isMarks = (v: unknown): v is Record<string, number> => Boolean(v) && typeof v === "object" && !Array.isArray(v);
/** Through kept.ts: with storage shut, viewed lasts as long as Changes is open. */
const readViewed = (): Record<string, number> => keptRead(localStorage, VIEWED, {}, isMarks);
function writeViewed(all: Record<string, number>) {
  const newest = Object.entries(all)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_VIEWED);
  keptWrite(localStorage, VIEWED, Object.fromEntries(newest));
}

/** What was read last, and of which view (`of`): its files, null until they are here, how many there are in all, why it didn't open, and why a file in it may not have changed at all (checkpoint.diff's note). */
type Read = { of: string; files: FileDiff[] | null; total: number; err: string | null; why?: string };
const UNREAD: Read = { of: "", files: null, total: 0, err: null };
/** The same files saying the same: a commit changes none of them, so the diff isn't drawn again for it. */
const sameDiff = (a: FileDiff[] | null, b: FileDiff[]) => a !== null && a.length === b.length && a.every((f, i) => f.path === b[i].path && f.before === b[i].before && f.after === b[i].after && f.from === b[i].from && f.status === b[i].status);

/** The mark on a change you step to: how long it stands (past the end of the scroll to it), how long it takes to go, and how many rows of a long run it takes. */
const MARK_HOLD = 1000;
const MARK_FADE = 300;
const MARK_ROWS = 40;
const CHANGED_SIDE = ':scope > .l-cdiff__line:is([data-kind="add"], [data-kind="del"])';

type Anchor = { file: string; line: number; endLine?: number };
/** A question on lines: its answer is read on its own (Answer), so a reply's words redraw that answer and not the diff. */
type Thread_ = { id: string; anchor: Anchor; question: string; turn: number; who: string; model: string; at: number; running: boolean };
type Prepared = { file: FileDiff; binary: boolean; rows: Row[]; at: Map<Row, number>; segs: ReturnType<typeof segment>; before: string[]; after: string[]; lang: ReturnType<typeof langOf>; added: number; removed: number; isNew: boolean; gone: boolean; moved?: string; seenKey: string };

/*
  Review's views of the timeline (useItemsWhere): none holds a reply's words, so a streamed frame
  of a reply doesn't redraw the diff. Each is its own, so an agent's steps coming in don't remake
  the questions on the lines either.
*/
const isLineAsk = (it: Item) => (it.kind === "user" && Boolean(it.anchor)) || it.kind === "turn";
const isReview = (it: Item) => it.kind === "review";
const isTask = (it: Item) => it.kind === "tool" && it.toolKind === "task";
/** Lines by the line they end on, per file: a row looks its own up, not through the whole list. */
function byLine<T>(list: T[], at: (x: T) => { file: string; line?: number }) {
  const out = new Map<string, Map<number, T[]>>();
  for (const x of list) {
    const { file, line } = at(x);
    // A finding on the file as a whole sits on no line.
    if (line === undefined) continue;
    let lines = out.get(file);
    if (!lines) out.set(file, (lines = new Map()));
    lines.set(line, [...(lines.get(line) ?? []), x]);
  }
  return out;
}


/** With nothing to commit, the foot's one action pushes the branch or opens a pull request: the frame's ink button, as Commit is. */
function PushButton({ thread, branch }: { thread: Thread; branch?: string }) {
  return (
    <Pop label="Push or open a pull request" menu side="top" align="end" triggerClass="lc-pane-btn" triggerAttrs={{ "data-ink": true }} disabled={thread.status === "running"} trigger={<><I.push size={14} />Push</>}>
      {(close) => (
        <>
          <MenuRow title={`Push ${branch ?? "this branch"}`} note="To its branch on GitHub" icon={<I.push size={14} />} onPick={() => (close(), void ship(thread, null))} />
          <MenuRow title="Open a pull request" note="The PR card, in the chat" icon={<I.pr size={14} />} onPick={() => (close(), void rpc("thread.send", { id: thread.id, text: "create pr" }).catch((e) => toast.error(e instanceof Error ? e.message : String(e))))} />
        </>
      )}
    </Pop>
  );
}

export function Review({ thread, focus, onFocus, wide = false, visible = true }: { thread: Thread; focus: { id: string; path?: string } | null; onFocus: (f: { id: string; path?: string } | null) => void; /** In the full canvas: the files keep a column of their own, and the branch and "Change N of M" have room. */ wide?: boolean; /** Showing: a Changes tab out of sight takes no keys. */ visible?: boolean }) {
  const agents = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  const project = useProjectOf(thread);
  const cps = useItemsWhere(thread.id, isCheckpoint) as Checkpoint[];
  const lineAsks = useItemsWhere(thread.id, isLineAsk);
  const reviews = useItemsWhere(thread.id, isReview) as Extract<Item, { kind: "review" }>[];
  const tasks = useItemsWhere(thread.id, isTask) as Extract<Item, { kind: "tool" }>[];
  const [read, setRead] = useState<Read | null>(null);
  // Its own key: lc:view is the window's place (App.tsx, in sessionStorage). Released apps kept this choice under lc:view, so that is read when the new key is not there yet.
  const [view, setView] = useState<"unified" | "split">(() => wordRead(localStorage, "lc:changes-view", ["unified", "split"], wordRead(localStorage, "lc:view", ["unified", "split"], "unified")) as "unified" | "split");
  useEffect(() => wordWrite(localStorage, "lc:changes-view", view), [view]);
  const [marks, setMarks] = useState<Record<string, number>>(readViewed);
  // Wrapping starts on for someone who never chose; a saved choice stands. One switch with Files' (Pane.tsx useWrap).
  const [wrap, setWrap] = useWrap();
  const [spaces, setSpaces] = usePref("lc:review:spaces");
  const [hideTests, setHideTests] = usePref("lc:review:hide-tests");
  const [sel, setSel] = useState<Anchor | null>(null);
  const [ask, setAsk] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set());
  // Files folded down to their row, by path.
  const [folded, setFolded] = useState<Set<string>>(new Set());
  // Files drawn whole and whether near the screen or not, by path: the ones you asked to see all of, or stepped to a change in.
  const [inFull, setInFull] = useState<Set<string>>(new Set());
  // While something is searched for, every file is drawn whole, as the search reads what's drawn.
  const [findAll, setFindAll] = useState(false);
  const [at, setAt] = useState(0);
  const stepped = useRef(false);
  const [busy, setBusy] = useState<"undo" | null>(null);
  const [finding, setFinding] = useState(false);
  const [wtStatus, setWtStatus] = useState<{ branch?: string; changes: FileChange[]; note?: string } | null>(null);
  const [wtTick, setWtTick] = useState(0);

  // The working tree is read whenever no turn has changes still to commit (none yet, or all committed or undone), as the
  // message box's commit tab counts it (Session.tsx): while Changes shows that tab steps aside, so Commit is here instead.
  const turnsOpen = cps.some((c) => !c.reverted && !c.committed);
  useEffect(() => {
    if (!project?.git || turnsOpen) return;
    let live = true;
    void rpc("git.status", { projectId: project.id, threadId: thread.id })
      .then((st) => live && setWtStatus({ branch: st.branch, changes: st.changes, note: st.note }))
      .catch(() => live && setWtStatus(null));
    return () => {
      live = false;
    };
  }, [project?.id, project?.git, thread.id, thread.turns, cps.length, turnsOpen, wtTick]);
  // The turn you chose, or else the newest. While a comment is being written on a line, the newest stands still: a turn that
  // ends meanwhile would otherwise move the view to its own diff and close the comment under your hands.
  const chosen = focus?.id && (focus.id === "all" || focus.id === "branch" || cps.some((c) => c.id === focus.id)) ? focus.id : undefined;
  const newest = cps[cps.length - 1]?.id ?? "all";
  const shownNewest = useRef(newest);
  if (!sel) shownNewest.current = newest;
  const pick = chosen ?? shownNewest.current;
  const cp = cps.find((c) => c.id === pick);
  const root = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const coder = agentOf(thread.agent, agents, providers);
  const branch = thread.worktree?.branch ?? project?.branch;

  // All turns and This branch have no one checkpoint to watch: any turn added or undone changes what they show. One turn's own diff doesn't.
  const whole = pick === "all" || pick === "branch";
  // Before any turn changed a file, the working tree's own edits against the last commit (board 4 topic 5): the lines its
  // rows count, asked again whenever what git.status says of it changes.
  const wtSaid = !cps.length ? (wtStatus?.changes ?? []).map((f) => `${f.path}:${f.added}:${f.removed}`).join("|") : "";
  const key = `${pick}:${cp?.reverted}:${cp?.committed}:${whole ? `${cps.length}:${cps.filter((c) => c.reverted).length}` : ""}:${wtSaid}`;
  // Another turn's diff, or the working tree's, is something else to read, and what was drawn goes at once. The same one read
  // again (a commit, an undo, a turn that ended) stays as it is drawn until the answer is here, and your place in it with it.
  const showing = `${thread.id}:${cps.length ? pick : "worktree"}`;
  const { files: diff, total, err: diffErr, why } = read?.of === showing ? read : UNREAD;
  useEffect(() => {
    // No turn has changed a file yet, and the working tree hasn't either: there's no diff to ask for.
    if (!cps.length && !wtSaid) return setRead({ ...UNREAD, of: showing, files: [] });
    let live = true;
    void rpc("checkpoint.diff", { threadId: thread.id, itemId: cps.length ? pick : "worktree" })
      .then((d) => live && setRead((was) => ({ of: showing, files: was?.of === showing && sameDiff(was.files, d.files) ? was.files : d.files, total: d.total, err: null, why: d.note })))
      .catch((e) => live && setRead({ ...UNREAD, of: showing, files: [], err: e instanceof Error ? e.message : String(e) }));
    return () => {
      live = false;
    };
  }, [showing, key]);
  // Another turn's diff: where you stepped to, what you unfolded and folded and the lines you picked were the old one's.
  useEffect(() => {
    setAt(0);
    stepped.current = false;
    setOpen(new Set());
    setFolded(new Set());
    setInFull(new Set());
    setSel(null);
  }, [pick]);

  // Line questions and their answers, and the Reviewer's findings, by file.
  const asked = useMemo(() => {
    const out: Thread_[] = [];
    for (const it of lineAsks) {
      if (it.kind !== "user" || !it.anchor) continue;
      const turn = lineAsks.find((x) => x.kind === "turn" && x.turn === it.turn);
      const who = turn?.kind === "turn" ? turn.agent : thread.agent;
      out.push({ id: it.id, anchor: it.anchor, question: it.text, turn: it.turn, who: agentOf(who, agents, providers).name, model: turn?.kind === "turn" ? turn.model : coder.model, at: it.at, running: turn?.kind === "turn" && turn.status === "running" });
    }
    return out;
  }, [lineAsks, agents, providers, thread.agent, coder.model]);
  const findings = useMemo(() => {
    const last = reviews[reviews.length - 1];
    return { list: last?.findings ?? [], reviewer: last?.reviewer, status: last?.status };
  }, [reviews]);
  const askedAt = useMemo(() => byLine(asked, (t) => ({ file: t.anchor.file, line: t.anchor.endLine ?? t.anchor.line })), [asked]);
  const notesAt = useMemo(() => byLine(findings.list, (f) => ({ file: f.file, line: f.endLine ?? f.line })), [findings.list]);
  const reviewer = findings.reviewer ? modelLabel(findings.reviewer, providers) : "The Reviewer";

  const prepared = useMemo(
    () =>
      (diff ?? []).map((f): Prepared => {
        const before = linesOf(f.before);
        const after = linesOf(f.after);
        const lang = langOf(f.path);
        // git show hands a binary file over as it is: it says so rather than drawing its bytes as lines.
        const binary = f.before?.includes("\u0000") || f.after?.includes("\u0000") || false;
        const rows = binary ? [] : diffRows(before, after);
        // Coloured when the file is first drawn (FileBody), not here: a turn's 60 files coloured at once froze the panel.
        return { file: f, binary, rows, at: new Map(rows.map((r, i) => [r, i])), segs: segment(rows, 3), before, after, lang, added: rows.filter((r) => r.kind === "add").length, removed: rows.filter((r) => r.kind === "del").length, isNew: fileStatus(f) === "added", gone: fileStatus(f) === "deleted", moved: f.from && f.from !== f.path ? f.from : undefined, seenKey: `${thread.id}|${f.path}|${hashOf(f.after)}` };
      }),
    [diff],
  );
  // Test files out of the way when you ask, except the one you pressed.
  const tests = prepared.filter((p) => isTestFile(p.file.path)).length;
  const shown = hideTests ? prepared.filter((p) => !isTestFile(p.file.path) || p.file.path === focus?.path) : prepared;
  const changes = shown.flatMap((p) => [...new Set(p.rows.flatMap((r) => (r.change === undefined ? [] : [r.change])))].map((c) => ({ path: p.file.path, change: c })));
  const viewed = useMemo(() => new Set(prepared.filter((p) => marks[p.seenKey]).map((p) => p.file.path)), [prepared, marks]);
  const setViewed = useStable((path: string, on: boolean) => {
    const p = prepared.find((x) => x.file.path === path);
    if (!p || Boolean(marks[p.seenKey]) === on) return;
    // Read afresh, so another Review's marks aren't written over.
    const all = { ...readViewed(), ...marks };
    if (on) all[p.seenKey] = Date.now();
    else delete all[p.seenKey];
    setMarks(all);
    writeViewed(all);
  });
  const unfold = (path: string) => setFolded((f) => (f.has(path) ? new Set([...f].filter((x) => x !== path)) : f));
  const showWhole = useStable((path: string) => setInFull((w) => new Set(w).add(path)));
  /*
    Folding takes away what may be thousands of lines over what you are looking at, and the scroll stayed as it was, so the
    strip you pressed left from under the pointer and some later file stood there. The strip you pressed (for every file at
    once, the topmost one in sight) is put back where it was seen, before the fold is drawn.
  */
  const strip = useRef<{ path: string; top: number } | null>(null);
  const fileAt = (path: string) => box.current?.querySelector<HTMLElement>(`[data-file="${CSS.escape(path)}"]`);
  const holdStrip = (path?: string) => {
    const top = box.current?.getBoundingClientRect().top ?? 0;
    const el = path ? fileAt(path) : [...(box.current?.querySelectorAll<HTMLElement>("[data-file]") ?? [])].find((f) => f.getBoundingClientRect().bottom > top);
    // Pinned at the top, a strip is seen there however far over it its file starts.
    strip.current = el ? { path: el.dataset.file!, top: Math.max(0, el.getBoundingClientRect().top - top) } : null;
  };
  useLayoutEffect(() => {
    const was = strip.current;
    strip.current = null;
    const el = was && fileAt(was.path);
    if (el && box.current) box.current.scrollTop += el.getBoundingClientRect().top - box.current.getBoundingClientRect().top - was.top;
  }, [folded]);
  const fold = useStable((path: string) => (holdStrip(path), setFolded((f) => (f.has(path) ? new Set([...f].filter((x) => x !== path)) : new Set(f).add(path)))));
  const allFolded = shown.length > 0 && shown.every((p) => folded.has(p.file.path));
  // In the desktop app a file of the turn opens in your editor; the shell checks it's inside the session's folder.
  // One of another computer's isn't on this Mac to open.
  const canOpen = bridge.opensFiles() && !thread.remote;
  const openFile = useStable((path: string) => void bridge.openFile({ threadId: thread.id }, path).catch((e) => toast.error(e instanceof Error ? e.message : String(e))));

  // The file pressed elsewhere scrolls into view, unfolded; pressed again after scrolling away, it does again. Once a press:
  // the same diff read again leaves you where you are.
  const wentTo = useRef<typeof focus>(null);
  useEffect(() => {
    if (!diff || !focus?.path || wentTo.current === focus) return;
    wentTo.current = focus;
    unfold(focus.path);
    const path = focus.path;
    // Split is CodeDiff's, whose files carry no path: there it's found by its place among the files shown.
    const i = shown.findIndex((p) => p.file.path === path);
    requestAnimationFrame(() => (box.current?.querySelector<HTMLElement>(`[data-file="${CSS.escape(path)}"]`) ?? (i >= 0 ? box.current?.querySelectorAll<HTMLElement>(".l-cdiff__file")[i] : null))?.scrollIntoView({ block: "start", behavior: prefersReducedMotion() ? "auto" : "smooth" }));
    setViewed(focus.path, true);
  }, [diff, focus]);

  /*
    The change you land on takes a deeper tint for about a second: several are often on screen, and the next may be near the
    middle already, where nothing scrolls. One at a time, the last one's ending at once with the next step, so holding J
    leaves no trail. It is put on the rows themselves, as the diff isn't drawn again for it.
  */
  const lit = useRef<Animation[]>([]);
  const light = (first: HTMLElement | null | undefined) => {
    for (const a of lit.current) a.cancel();
    lit.current = [];
    if (!first) return;
    // The run it starts, a long one's first rows only; a question or a note between two of its lines is passed over.
    const rows = [first];
    for (let el = first.nextElementSibling; el && rows.length < MARK_ROWS; el = el.nextElementSibling) {
      const pair = el.classList.contains("l-cdiff__pair");
      if (!(el instanceof HTMLElement) || (!pair && !el.dataset.kind)) continue;
      if (el.hasAttribute("data-change") || (pair ? !el.querySelector(CHANGED_SIDE) : el.dataset.kind === "same")) break;
      rows.push(el);
    }
    // Side by side, the tint is on each side of a pair.
    lit.current = rows
      .flatMap((r) => (r.classList.contains("l-cdiff__pair") ? [...r.querySelectorAll<HTMLElement>(CHANGED_SIDE)] : [r]))
      .map((el) => [el, `color-mix(in oklab, var(--l-ink) 10%, ${getComputedStyle(el).backgroundColor})`] as const)
      .map(([el, backgroundColor]) => (prefersReducedMotion() ? el.animate([{ backgroundColor }, { backgroundColor }], MARK_HOLD) : el.animate([{ backgroundColor }, { backgroundColor, offset: MARK_HOLD / (MARK_HOLD + MARK_FADE), easing: "cubic-bezier(0, 0, 0.2, 1)" }], MARK_HOLD + MARK_FADE)));
  };
  const goChange = (i: number) => {
    stepped.current = true;
    if (view === "split") {
      // With no room for two sides CodeDiff draws one, whose changes start on a line and not on a pair.
      const hunks = box.current?.querySelectorAll<HTMLElement>(`${SPLIT_CHANGE}, .l-cdiff__line[data-change]`) ?? [];
      if (!hunks.length) return;
      const n = ((i % hunks.length) + hunks.length) % hunks.length;
      setAt(n);
      hunks[n]?.scrollIntoView({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
      light(hunks[n]);
      return;
    }
    if (!changes.length) return;
    const n = (i + changes.length) % changes.length;
    setAt(n);
    light(null);
    const c = changes[n];
    // A change in a folded file opens it first, and a file not drawn yet, or drawn only in part, is drawn whole; then it comes into view once it's drawn.
    unfold(c.path);
    setInFull((w) => (w.has(c.path) ? w : new Set(w).add(c.path)));
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const row = fileAt(c.path)?.querySelector<HTMLElement>(`[data-change="${c.change}"]`);
        row?.scrollIntoView({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
        light(row);
      }),
    );
  };
  // The first step goes to the first change: none is marked until then, so going straight to the second read as one skipped.
  const nextChange = () => goChange(stepped.current ? at + 1 : 0);
  const steps = useRef({ next: nextChange, back: () => goChange(at - 1) });
  steps.current = { next: nextChange, back: () => goChange(at - 1) };
  // Beside another session, J, K and ⌘F are the side you're in. In the side panel they're Changes' only while you're in it
  // (a press anywhere on it puts you there), so the chat beside it keeps its own; the full canvas is all Changes.
  const keys = useContext(SideKeys);
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      // Settings open over the full canvas has the keys, as it does over a session, Design and the Library (menu-keys.ts).
      if (!keys || e.defaultPrevented || settingsOver(e.target, document)) return;
      const t = e.target as HTMLElement;
      if (!wide && !root.current?.contains(t)) return;
      if (is(e, "find")) {
        e.preventDefault();
        setFinding(true);
        return;
      }
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || e.metaKey || e.ctrlKey) return;
      if (e.key === "j") steps.current.next();
      else if (e.key === "k") steps.current.back();
      else if (e.key === "Escape" && sel) setSel(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sel, keys, visible, wide]);

  // Two quick Enters are one question.
  const sending = useRef(false);
  const sendNow = useRef(async () => {});
  // The same function every render, so a file's rows don't redraw for a new one; it sends what's picked now.
  const send = useMemo(() => () => sendNow.current(), []);
  sendNow.current = async () => {
    if (!sel || !ask.trim() || sending.current) return;
    sending.current = true;
    try {
      await rpc("thread.send", { id: thread.id, text: ask.trim(), anchor: sel, mode: thread.status === "running" ? "queue" : undefined });
      setAsk("");
      setSel(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      sending.current = false;
    }
  };
  const undo = async () => {
    if (!cp) return;
    setBusy("undo");
    try {
      await undoTurn(thread.id, cp);
    } finally {
      setBusy(null);
    }
  };
  /** The shown turn as one patch on the clipboard (patch.ts), or why it can't be. */
  const copyPatch = async () => {
    const r = patchOf(diff ?? [], total);
    if ("why" in r) return void toast.error("The diff can't be copied as a patch", { description: r.why });
    try {
      await navigator.clipboard.writeText(r.patch);
      toast.success("Copied the diff as a patch", { description: "git apply takes it in the session's folder." });
    } catch {
      toast.error("The clipboard didn't take the patch");
    }
  };

  const openCps = cps.filter((c) => !c.reverted && !c.committed);
  const openFiles = new Set(openCps.flatMap((c) => c.files.map((f) => f.path))).size;
  // What Commit commits: the turns' files still open, else the working tree's (the same count as the message box's tab).
  const toCommit = openFiles || (turnsOpen ? 0 : (wtStatus?.changes.length ?? 0));
  const files = shown.map((p) => p.file.path);
  const seen = files.filter((f) => viewed.has(f)).length;
  const lines = shown.reduce((s, p) => ({ added: s.added + p.added, removed: s.removed + p.removed }), { added: 0, removed: 0 });
  // What the subagents checked: the turn's Task calls and the Reviewer.
  const turnNo = cp?.turn;
  const subs = tasks.filter((x) => turnNo === undefined || x.turn === turnNo);
  const hidden = prepared.length - shown.length;
  const hiddenNote = hidden > 0 && (
    <button type="button" className="lc-rv-hidden lc-quiet l-focus" onClick={() => setHideTests(false)}>
      {plural(hidden, "test file")} hidden · Show
    </button>
  );
  const more = diff && total > diff.length && <MoreFiles n={total - diff.length} turn={Boolean(cp)} pick={pick} />;
  const find = shortcutOf("find");

  if (!cps.length) {
    const wtFiles = wtStatus?.changes ?? [];
    // The working tree's edits before any turn made one: the same frame, its files as the strips a turn's are.
    if (wtFiles.length > 0)
      return (
        <div ref={root} className="lc-rv" data-wide={wide || undefined} tabIndex={-1}>
          <PaneHead
            shows={
              <>
                <PaneWords>Working tree</PaneWords>
                <span className="lc-rv-tot">
                  <PaneWords>{plural(wtFiles.length, "file")}</PaneWords>
                </span>
              </>
            }
            tools={<PaneTool label="Look again" icon={<I.refresh size={16} />} onClick={() => setWtTick((n) => n + 1)} />}
          />
          {/* The lines behind each row's "+4 −2", in the view a turn's diff uses; where git couldn't give them, each row says
              where a press takes it instead, and goes there (Files, on that file). */}
          <div ref={box} className="lc-rv-files" data-wrap={wrap || undefined}>
            {diff === null ? (
              <div className="lc-diff-wait">
                <Late>
                  <span className="l-shimmer">Reading the changes</span>
                </Late>
              </div>
            ) : shown.length > 0 ? (
              shown.map((p) => {
                const mine = sel?.file === p.file.path;
                return <FileBody key={p.file.path} p={p} threadId={thread.id} open={open} setOpen={setOpen} sel={mine ? sel : null} setSel={setSel} ask={mine ? ask : ""} setAsk={setAsk} send={send} asks={askedAt.get(p.file.path)} notes={notesAt.get(p.file.path)} reviewer={reviewer} coder={coder.name} folded={folded.has(p.file.path)} onFold={fold} viewed={viewed.has(p.file.path)} onViewed={setViewed} onOpen={canOpen ? openFile : undefined} wrap={wrap} spaces={spaces} whole={findAll || inFull.has(p.file.path)} onWhole={showWhole} scroller={box} />;
              })
            ) : (
              wtFiles.map((f) => {
                const inFiles = () => window.dispatchEvent(new CustomEvent("lc:open-file", { detail: { path: f.path, threadId: thread.id } }));
                return (
                  <PaneFile key={f.path} path={f.path} status={f.status[0]?.toUpperCase() || "M"} lines={{ added: f.added, removed: f.removed }} onOpen={inFiles}>
                    <PaneButton onClick={inFiles}>
                      Open in Files
                      <I.chevR size={12} />
                    </PaneButton>
                  </PaneFile>
                );
              })
            )}
          </div>
          {/* Files the project's own filter would change back can be here without having changed: said, as nothing marks them apart. */}
          {wtStatus?.note && <p className="lc-rv-why">{tr(wtStatus.note)}</p>}
          {/* The message box's commit tab steps aside while Changes shows, so the white Commit is here, in this view too. */}
          <PaneFoot say={plural(wtFiles.length, "file") + " in the working tree"}>
            <CommitButton thread={thread} files={wtFiles.length} disabled={thread.status === "running"} />
          </PaneFoot>
        </div>
      );
    return (
      <>
        <PaneHead />
        <SurfaceNote icon={<I.changes size={20} />} title="No changes yet">
          When a turn or your working tree edits files, changes land here so you can review, undo or commit them.
        </SurfaceNote>
      </>
    );
  }

  // The files as a menu under "N files ⌄", where they have no column of their own (surfaces.css shows it in a narrow full canvas too).
  const filesMenu = (
    <Pop label="Files in this turn" className="lc-rv-filesb" triggerClass={PANE_PICK} trigger={<>{plural(files.length, "file")}<I.chevD size={12} /></>}>
      {(close) => (
        <>
          <PanelHead end={viewedSaid(seen, files.length)}>Files in this turn</PanelHead>
          {shown.map((p) => (
            <MenuRow key={p.file.path} icon={<PaneStatus status={statusOf(p)} />} title={baseOf(p.file.path)} which={shown.some((x) => x !== p && baseOf(x.file.path) === baseOf(p.file.path)) ? dirOf(p.file.path) || undefined : undefined} whichPath on={viewed.has(p.file.path) || undefined} note={viewed.has(p.file.path) ? `${p.file.path}, viewed` : p.file.path} end={<Lines added={p.added} removed={p.removed} />} onPick={() => (close(), onFocus({ id: pick, path: p.file.path }))} />
          ))}
          {(hidden > 0 || (diff && total > diff.length)) && (
            <>
              <MenuFoot>{[hidden > 0 ? `${plural(hidden, "test file")} hidden` : "", diff && total > diff.length ? moreFilesSaid(total - diff.length, Boolean(cp), pick) : ""].filter(Boolean).join(" · ")}</MenuFoot>
            </>
          )}
        </>
      )}
    </Pop>
  );
  // How the diff is drawn, under the ··· every surface's bar ends in (board Menus): a choice among several is "Label  Value ›".
  const options = (
    <Pop label="How it's shown" menu align="end" triggerClass={PANE_TOOL} triggerAttrs={{ title: "More" }} trigger={<I.more size={16} />}>
      {(close) => (
        <>
          {/* One column or side by side, and Wrap, are on the bar itself (line and dot, board Main); both remembered.
              Split is drawn by CodeDiff, which doesn't mark spaces: there that row stands dimmed and says where it works. */}
          <MenuRow title="Previous change" icon={<I.chevU size={14} />} end="K" disabled={!shown.length} onPick={() => (close(), goChange(at - 1))} />
          <MenuRow title="Next change" icon={<I.chevD size={14} />} end="J" disabled={!shown.length} onPick={() => (close(), nextChange())} />
          <Sep />
          <MenuRow title="Spaces and tabs" note={view === "split" ? "In the unified view" : undefined} keepNote icon={<I.pilcrow size={16} />} sw={spaces && view === "unified"} disabled={view === "split"} onPick={() => setSpaces(!spaces)} />
          {tests > 0 && (
            <SubMenu title="Test files" icon={<I.flask size={14} />} value={hideTests ? "Hidden" : "Shown"} label="Test files">
              {() => (
                <>
                  <MenuRow title="Shown" end={String(tests)} on={!hideTests} onPick={() => (close(), setHideTests(false))} />
                  <MenuRow title="Hidden" on={hideTests} onPick={() => (close(), setHideTests(true))} />
                </>
              )}
            </SubMenu>
          )}
          <Sep />
          <MenuRow title="Find" icon={<I.search size={14} />} end={find?.join("")} onPick={() => (close(), setFinding(true))} />
          <MenuRow title={allFolded ? "Unfold every file" : "Fold every file"} icon={<I.fold size={14} />} disabled={!shown.length} onPick={() => (close(), holdStrip(), setFolded(allFolded ? new Set() : new Set(shown.map((p) => p.file.path))))} />
          <MenuRow title="Copy as a patch" icon={<I.copy size={14} />} disabled={!diff?.length} onPick={() => (close(), void copyPatch())} />
        </>
      )}
    </Pop>
  );

  return (
    <div ref={root} className="lc-rv" data-wide={wide || undefined} tabIndex={-1}>
      {/* The turn, its files and totals, then the tools. In the full canvas "Change N of M" and the branch come too, and give way first as it narrows (surfaces.css). */}
      <PaneHead
        shows={
          <>
            <TurnPicker cps={cps} pick={pick} turns={thread.turns} onPick={(id) => onFocus({ id })} />
            {filesMenu}
            <span className="lc-rv-tot">
              <PaneWords>
                <Lines {...lines} />
              </PaneWords>
            </span>
            {wide && changes.length > 0 && view === "unified" && (
              <span className="lc-rv-count">
                <PaneWords>
                  Change {Math.min(at + 1, changes.length)} of {changes.length}
                </PaneWords>
              </span>
            )}
            {wide && branch && (
              <span className="lc-branch lc-mono" title={branch}>
                <I.branch size={12} />
                <span>{branch}</span>
              </span>
            )}
          </>
        }
        tools={
          <>
            <span className="lc-pane-seg" role="group" aria-label="Layout">
              <PaneTool label="One column" icon={<I.unified size={16} />} pressed={view === "unified"} onClick={() => setView("unified")} />
              <PaneTool label="Side by side" icon={<I.split size={16} />} pressed={view === "split"} onClick={() => setView("split")} />
            </span>
            <WrapTool on={wrap} onFlip={setWrap} />
            {options}
          </>
        }
      />
      <div className="lc-rv-body">
        {wide && (
          <nav className="lc-rv-nav" aria-label="Files in this turn">
            <div className="lc-rv-navh">
              Files
              <span>
                {seen} of {files.length} viewed
              </span>
            </div>
            {shown.map((p) => (
              <div key={p.file.path} className="lc-rv-f" data-on={viewed.has(p.file.path) || undefined}>
                <PaneCheck checked={viewed.has(p.file.path)} label={`Viewed ${p.file.path}`} onChange={(on) => setViewed(p.file.path, on)} />
                <button type="button" className="lc-rv-fb lc-mono l-focus" title={p.file.path} onClick={() => onFocus({ id: pick, path: p.file.path })}>
                  {baseOf(p.file.path)}
                </button>
                <Lines added={p.added} removed={p.removed} />
              </div>
            ))}
            {hiddenNote}
            {more}
            {(subs.length > 0 || findings.reviewer) && (
              <div className="lc-rv-checked">
                <span className="lc-rv-navh">{subs.some(isSidekick) ? "Who else worked on it" : `${coder.name}'s subagents checked`}</span>
                {subs.map((s) => (
                  <div key={s.id} className="lc-rv-sub-a">
                    <span className="lc-tile">{isSidekick(s) && s.agent?.model ? <ModelMark kind={markOf(s.agent.model)} size={12} /> : <I.agents size={12} />}</span>
                    <span>
                      {/* A pair's sidekick by its model, with its brief. */}
                      <b>{isSidekick(s) ? whoIs(s, providers) : s.title.split(":")[0]}</b> <small className="lc-quiet">{s.status === "running" ? "working" : isSidekick(s) ? `Sidekick · ${agentTask(s) || ENDED_WORD[s.status]}` : (s.title.split(":").slice(1).join(":").trim() || ENDED_WORD[s.status])}</small>
                    </span>
                  </div>
                ))}
                {findings.reviewer && (
                  <div className="lc-rv-sub-a">
                    <span className="lc-tile">
                      <I.reviewer size={12} />
                    </span>
                    <span>
                      <b>Reviewer</b> <small className="lc-quiet">{findings.status === "running" ? "reading" : findings.list.length ? plural(findings.list.length, "note") : "nothing to note"}</small>
                      <ModelTag kind={markOf(findings.reviewer)} label={modelLabel(findings.reviewer, providers)} />
                    </span>
                  </div>
                )}
              </div>
            )}
          </nav>
        )}
        <section className="lc-rv-main" aria-label="Changes">
          {finding && (
            <FindBar
              root={box}
              label="Find in the changes"
              onClose={() => (setFinding(false), setFindAll(false))}
              // Folded lines and folded files are searched too: finding opens every fold.
              onQuery={(q) => {
                if (!q.trim()) return;
                setFindAll(true);
                setOpen(new Set(prepared.flatMap((p) => p.segs.flatMap((sg) => (sg.kind === "fold" ? [`${p.file.path}:${sg.id}`] : [])))));
                setFolded(new Set());
              }}
            />
          )}
          {why && <p className="lc-rv-why">{why}</p>}
          <div ref={box} className="lc-rv-files" data-wrap={wrap || undefined}>
            {diff === null ? (
              <div className="lc-diff-wait">
                <Late>
                  <span className="l-shimmer">Reading the changes</span>
                </Late>
              </div>
            ) : diffErr ? (
              <SurfaceNote icon={<I.alert size={20} />} title="The changes didn't open">
                {diffErr}
              </SurfaceNote>
            ) : !diff.length ? (
              <SurfaceNote title={pick === "branch" ? "This branch matches main" : "Nothing changed here"} />
            ) : !shown.length ? (
              <SurfaceNote title="Only test files changed here" action={<PaneButton ink onClick={() => setHideTests(false)}>Show them</PaneButton>} />
            ) : view === "split" ? (
              // Its own row of tools is hidden (app.css, .lc-diff): the head has them. Clicking a line number lets you ask about that line in split view too.
              <div
                className="lc-diff"
                onClick={(e) => {
                  const target = e.target as HTMLElement | null;
                  const numCell = target?.closest<HTMLElement>(SPLIT_LINE);
                  const lineNo = Number(numCell?.textContent?.trim());
                  if (!Number.isInteger(lineNo) || lineNo <= 0) return;
                  const fileEl = target?.closest<HTMLElement>(".l-cdiff__file");
                  const idx = fileEl ? Array.from(box.current?.querySelectorAll(".l-cdiff__file") ?? []).indexOf(fileEl) : -1;
                  const path = shown[idx]?.file.path;
                  if (!path) return;
                  setSel((prev) => (e.shiftKey && prev?.file === path ? { file: path, line: Math.min(prev.line, lineNo), endLine: Math.max(prev.line, lineNo) } : { file: path, line: lineNo }));
                }}
              >
                <CodeDiff key={`${wrap}:${[...folded].join("\n")}`} files={shown.map((p) => p.file)} view="split" maxHeight={100000} defaultWrap={wrap} defaultCollapsed={[...folded]} />
                {/* The same ask as the unified view's: the lines, then the message box's field and Send. */}
                <PaneFold open={sel !== null}>
                  {sel && (
                    <LineAsk lines={linesSaid(sel)}>
                      {(field) => <SendBox field={field} value={ask} onChange={setAsk} label={`Ask ${coder.name} about it`} placeholder={`Ask ${coder.name} about ${sel.endLine && sel.endLine !== sel.line ? "these lines" : "this line"} in ${baseOf(sel.file)}`} onSend={() => void send()} onEscape={() => setSel(null)} />}
                    </LineAsk>
                  )}
                </PaneFold>
              </div>
            ) : (
              shown.map((p) => {
                const mine = sel?.file === p.file.path;
                return <FileBody key={p.file.path} p={p} threadId={thread.id} open={open} setOpen={setOpen} sel={mine ? sel : null} setSel={setSel} ask={mine ? ask : ""} setAsk={setAsk} send={send} asks={askedAt.get(p.file.path)} notes={notesAt.get(p.file.path)} reviewer={reviewer} coder={coder.name} folded={folded.has(p.file.path)} onFold={fold} viewed={viewed.has(p.file.path)} onViewed={setViewed} onOpen={canOpen ? openFile : undefined} wrap={wrap} spaces={spaces} whole={findAll || inFull.has(p.file.path)} onWhole={showWhole} scroller={box} />;
              })
            )}
          </div>
          {/* Where things stand, then Undo, then the one action in ink: Commit, or with nothing to commit, Push. */}
          <PaneFoot say={`${Math.min(seen, files.length)} of ${files.length} viewed`}>
            {cp && !cp.reverted && !cp.committed && (
              <PaneButton icon={<I.undo size={14} />} disabled={busy !== null || thread.status === "running"} onClick={() => void undo()}>
                Undo turn {cp.turn}
              </PaneButton>
            )}
            {toCommit > 0 ? <CommitButton thread={thread} files={toCommit} disabled={busy !== null || thread.status === "running"} /> : <PushButton thread={thread} branch={branch} />}
          </PaneFoot>
        </section>
      </div>
    </div>
  );
}

/** What a line number says under the pointer: how to ask about it (the hint the foot used to carry). */
const ASK_TIP = "Press a line number to ask about it; shift for a range";

/*
  One file of the diff, drawn again only when what it shows changes: its rows, what's unfolded, the
  lines picked on it, its questions and notes, whether it's folded or viewed. A 2,000-line diff was
  2,000 rows remade each frame of a reply. Its row: the fold, what happened to it, its path, its
  lines, Viewed, and your editor.
*/
type FileProps = {
  p: Prepared;
  threadId: string;
  open: Set<string>;
  setOpen: (f: (o: Set<string>) => Set<string>) => void;
  /** The lines picked, when they are on this file. */
  sel: Anchor | null;
  setSel: (f: (s: Anchor | null) => Anchor | null) => void;
  ask: string;
  setAsk: (s: string) => void;
  send: () => void;
  asks?: Map<number, Thread_[]>;
  notes?: Map<number, Finding[]>;
  reviewer: string;
  coder: string;
  /** Down to its row. */
  folded: boolean;
  onFold: (path: string) => void;
  viewed: boolean;
  onViewed: (path: string, on: boolean) => void;
  /** Opens it in your editor; none outside the desktop app. */
  onOpen?: (path: string) => void;
  wrap: boolean;
  spaces: boolean;
  /** Drawn in full, near the screen or not: you asked to see all of it, stepped to a change in it, or are searching. */
  whole: boolean;
  onWhole: (path: string) => void;
  /** The list that scrolls, which says whether the file is near enough to draw. */
  scroller: RefObject<HTMLDivElement | null>;
};

/**
  Whether a file is near the part of the list in view: about two screens above or below. Out of reach its lines aren't
  drawn and the room they took holds their place, so a turn of 60 long files opens and scrolls as one of a few.
*/
function useNear(el: RefObject<HTMLElement | null>, root: RefObject<HTMLElement | null>, onLeave: () => void) {
  const [near, setNear] = useState(false);
  const leave = useRef(onLeave);
  leave.current = onLeave;
  useEffect(() => {
    const node = el.current;
    if (!node || typeof IntersectionObserver === "undefined") return setNear(true);
    const io = new IntersectionObserver(
      (es) => {
        // The newest entry is how it stands now, when one callback carries several (hidden and shown again at once).
        const step = nearStep(es[es.length - 1].isIntersecting, node.getClientRects().length > 0);
        if (step === "keep") return;
        // The lines are still drawn when this is called: their height is kept for the room they leave.
        if (step === "far") leave.current();
        setNear(step === "near");
      },
      { root: root.current, rootMargin: "1600px 0px" },
    );
    io.observe(node);
    return () => io.disconnect();
  }, []);
  return near;
}

const FileBody = memo(function FileBody({ p, threadId, open, setOpen, sel, setSel, ask, setAsk, send, asks, notes, reviewer, coder, folded, onFold, viewed, onViewed, onOpen, wrap, spaces, whole, onWhole, scroller }: FileProps) {
  const providers = useEngine((s) => s.providers);
  const me = useRef<HTMLElement>(null);
  const code = useRef<HTMLDivElement>(null);
  // The height the lines had when last drawn, which their room keeps while they aren't; another turn's file of the same path had its own.
  const had = useRef<{ p: Prepared; h: number } | null>(null);
  const near = useNear(me, scroller, () => {
    if (code.current?.offsetHeight) had.current = { p, h: code.current.offsetHeight };
  });
  const drawn = near || whole;
  // A long file draws its first lines; one with a question, a finding or a picked line on it draws whole, so none is out of sight.
  const cut = useMemo(() => (whole || asks?.size || notes?.size || sel ? { segs: p.segs, rest: 0 } : firstLines(p.segs)), [p, whole, asks, notes, sel]);
  // Coloured once, the first time the file is drawn, and kept while it scrolls out and back.
  const toks = useRef<{ p: Prepared; tb: ReturnType<typeof tokensOf>; ta: ReturnType<typeof tokensOf> } | null>(null);
  const tokens = () => (toks.current?.p === p ? toks.current : (toks.current = { p, tb: p.binary ? [] : tokensOf(p.before, p.lang), ta: p.binary ? [] : tokensOf(p.after, p.lang) }));
  // Questions here since before the file was drawn or unfolded are simply there; one you just sent opens under its line.
  const known = useRef<Set<string> | null>(null);
  const askIds = () => new Set([...(asks?.values() ?? [])].flat().map((t) => t.id));
  known.current ??= askIds();
  useEffect(() => void (known.current = askIds()), [folded, drawn, asks]);
  const leaving = useLeaving(sel ? (sel.endLine ?? sel.line) : undefined);
  // A folded run doesn't hide what's on its lines: a finding, a question, the line you picked.
  const st = statusOf(p);
  const carries = (r: Row) => r.new !== undefined && (Boolean(asks?.has(r.new)) || Boolean(notes?.has(r.new)) || (sel !== null && (sel.endLine ?? sel.line) === r.new));

  const lineRow = (r: Row, k: number) => {
    const { tb, ta } = tokens();
    const tok = r.kind === "del" ? tb[(r.old ?? 1) - 1] : ta[(r.new ?? 1) - 1];
    const inSel = sel && r.new !== undefined && r.new >= sel.line && r.new <= (sel.endLine ?? sel.line);
    const here = r.new !== undefined ? (asks?.get(r.new) ?? []) : [];
    const said = r.new !== undefined ? (notes?.get(r.new) ?? []) : [];
    const endsSel = sel && (sel.endLine ?? sel.line) === r.new;
    // A wrapped line hangs under its own indent (surfaces.css), up to a point.
    const hang = wrap ? Math.min(32, indentOf(tok)) : 0;
    return (
      <Fragment key={k}>
        <div className="lc-rv-l" data-kind={r.kind} data-sel={inSel || undefined} data-change={r.kind !== "same" && (k === 0 || p.rows[k - 1]?.change !== r.change) ? r.change : undefined}>
          <span className="lc-rv-n">{r.old ?? ""}</span>
          {r.new !== undefined ? (
            <button
              type="button"
              className="lc-rv-n lc-rv-pick l-focus"
              aria-label={`Ask about line ${r.new}`}
              title={ASK_TIP}
              onClick={(e) => {
                const line = r.new!;
                setSel((s) => (e.shiftKey && s && s.file === p.file.path ? { file: s.file, line: Math.min(s.line, line), endLine: Math.max(s.endLine ?? s.line, line) } : { file: p.file.path, line }));
                setAsk("");
              }}
            >
              {r.new}
            </button>
          ) : (
            <span className="lc-rv-n" />
          )}
          <span className="lc-rv-s" aria-hidden>
            {r.kind === "add" ? "+" : r.kind === "del" ? "−" : ""}
          </span>
          <span className="lc-rv-t" style={hang ? ({ "--hang": `${hang}ch` } as CSSProperties) : undefined}>
            {spaces ? <Spaced line={tok} /> : <Toks line={tok} />}
          </span>
        </div>
        {said.map((f, j) => (
          <Note key={`f${j}`} f={f} reviewer={reviewer} />
        ))}
        {here.map((t) => (
          <PaneFold key={t.id} open still={known.current!.has(t.id)}>
            <div className="lc-rv-thread">
              <div className="lc-rv-q">
                <span className="lc-rv-lines">{linesSaid(t.anchor)}</span>
                <span className="lc-quiet">You · {ago(t.at)}</span>
                <p>{t.question}</p>
              </div>
              <div className="lc-rv-a">
                <b>
                  {t.who} <ModelTag kind={markOf(t.model)} label={modelLabel(t.model, providers)} />
                </b>
                <Answer threadId={threadId} turn={t.turn} running={t.running} />
              </div>
            </div>
          </PaneFold>
        ))}
        {(endsSel || (r.new !== undefined && leaving.includes(r.new))) && (
          <PaneFold key="ask" open={Boolean(endsSel)}>
            {endsSel && (
              <LineAsk lines={linesSaid(sel!)}>
                {/* The message box's field and Send, as every place that writes to an agent has them. */}
                {(field) => <SendBox field={field} value={ask} onChange={setAsk} label={`Ask ${coder} about it`} placeholder={`Ask ${coder} about ${sel!.endLine && sel!.endLine !== sel!.line ? "these lines" : "this line"}`} onSend={() => void send()} onEscape={() => setSel(() => null)} />}
              </LineAsk>
            )}
          </PaneFold>
        )}
      </Fragment>
    );
  };

  return (
    <article ref={me} className="lc-rv-file" data-file={p.file.path}>
      {/* The file's own strip (Pane.tsx), as Files draws one: the fold, what happened, the path, its lines, your editor, Viewed. Sticky, so it stays over its lines. The path folds the file too, as the whole strip once did. */}
      <PaneFile className="lc-rv-fh" path={p.file.path} status={st} lines={{ added: p.added, removed: p.removed }} fold={{ open: !folded, onToggle: () => onFold(p.file.path) }} onOpen={() => onFold(p.file.path)}>
        {p.moved && (
          <span className="lc-rv-from" title={`Moved from ${p.moved}`}>
            from {baseOf(p.moved)}
          </span>
        )}
        {onOpen && !p.gone && <PaneTool label="Open in your editor" icon={<I.external size={16} />} onClick={() => onOpen(p.file.path)} />}
        <PaneCheck checked={viewed} label="Viewed" onChange={(on) => onViewed(p.file.path, on)} />
      </PaneFile>
      {!folded && !drawn && <div className="lc-rv-room" style={{ height: had.current?.p === p ? had.current.h : roomOf(cut.segs, cut.rest) }} aria-hidden />}
      {!folded && drawn && (
        <div ref={code} className="lc-rv-code lc-mono">
          {p.binary && <p className="lc-rv-bin lc-quiet">A binary file, so there's no text to compare.</p>}
          {cut.segs.map((s, si) =>
            s.kind === "fold" && !open.has(`${p.file.path}:${s.id}`) && !s.rows.some(carries) ? (
              <button key={si} type="button" className="lc-rv-fold l-focus" onClick={() => setOpen((o) => new Set(o).add(`${p.file.path}:${s.id}`))}>
                <I.chevD size={12} />
                {plural(s.rows.length, "unchanged line")}
              </button>
            ) : (
              <Fragment key={si}>{s.rows.map((r) => lineRow(r, p.at.get(r) ?? 0))}</Fragment>
            ),
          )}
          {cut.rest > 0 && (
            <button type="button" className="lc-rv-fold l-focus" onClick={() => onWhole(p.file.path)}>
              <I.chevD size={12} />
              Show {plural(cut.rest, "more line")}
            </button>
          )}
        </div>
      )}
    </article>
  );
});

/** The lines a comment box has just left: each keeps its box until it has folded away. */
function useLeaving(at: number | undefined) {
  const [left, setLeft] = useState<number[]>([]);
  const [was, setWas] = useState(at);
  if (was !== at) {
    setWas(at);
    if (was !== undefined) setLeft((l) => [...l, was]);
  }
  useEffect(() => {
    if (!left.length) return;
    const t = window.setTimeout(() => setLeft([]), MOTION.fold + EXIT_SLACK * 2);
    return () => window.clearTimeout(t);
  }, [left]);
  return left;
}

/**
  The box a comment on lines is written in. It opens under its line, so the field takes the focus without the browser
  scrolling to it while there is nothing of it to see yet; once it is open, one that runs past the foot of the list is
  brought into view.
*/
function LineAsk({ lines, children }: { lines: string; children: (field: RefObject<HTMLInputElement | null>) => ReactNode }) {
  const field = useRef<HTMLInputElement>(null);
  const me = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    field.current?.focus({ preventScroll: true });
    const t = window.setTimeout(() => me.current?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" }), prefersReducedMotion() ? 0 : MOTION.fold);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <div ref={me} className="lc-rv-ask">
      <span className="lc-rv-lines">{lines}</span>
      {children(field)}
    </div>
  );
}

/** The answer to a question on lines: the words of its turn, read here alone, so they stream without redrawing the diff. */
function Answer({ threadId, turn, running }: { threadId: string; turn: number; running: boolean }) {
  // A string, so the same words are the same answer and nothing redraws while another turn streams.
  const answer = useEngine((s) =>
    (s.items[threadId] ?? [])
      .filter((x): x is Extract<Item, { kind: "text" }> => x.kind === "text" && x.turn === turn)
      .map((x) => x.text)
      .join("\n\n"),
  );
  const streaming = useEngine((s) => (s.items[threadId] ?? []).some((x) => x.kind === "text" && x.turn === turn && x.streaming)) || running;
  return answer ? <StreamedMarkdown className="lc-md" text={answer} streaming={streaming} animate={false} /> : <span className="l-shimmer">{streaming ? "Answering" : "Waiting for its turn"}</span>;
}

function Note({ f, reviewer }: { f: Finding; reviewer: string }) {
  return (
    <div className="lc-rv-note" data-sev={f.severity}>
      <I.reviewer size={12} />
      <span>
        <b>{f.severity === "blocking" ? `${reviewer} blocks this` : reviewer}</b> {f.note}
      </span>
    </div>
  );
}

/*
  Liner Security: a scan, fix or question session (boards E and F, plain words). A scan is an ordinary session of your own
  tool, so while it runs it reads like one: the app's own timeline (its plan, its steps and words) and the app's own composer,
  with Read only locked on it (the engine refuses any other level too). What is a scan's own is drawn here, through the
  timeline's `draw` hook: your choices as its first message, each problem as a row the moment it is reported (it opens the
  problem), your answers to its questions with "saved to SECURITY.md", and the double-check as a second voice. Its
  questions dock at the composer as one card (Questions.tsx), and the scan stays paused on them until you answer or skip:
  nothing here ever answers for you. A working turn is the app's live line at the chat's foot (Timeline.tsx LiveLine), and
  the panel beside the chat is what it has found so far (FoundPanel).

  Once the scan has ended: your first message, then the whole of its work folded into one line, its summary as Code's
  "Worked for" is ("Scanned for 2 min 8 s · read 14 files · asked you 3 questions", which opens to the full timeline), then
  the tool's closing words and the double-check's voice, then the result card (how many new problems, a row each with its
  one action, what was already known, what it read and didn't get to, and Fix the double-checked one / Open in Problems),
  as Code ends a turn with its cards after the answer (board 6, FACES-50). What you ask after
  that follows as an ordinary chat. The Found panel starts shut then: the card says what it would. The message box says
  "Ask about a problem…", with the model and the Read only lock, and nothing under it: no context meter, no effort notices.

  A fix is a session in a separate copy that changes code: it gets the app's whole session view (Session.tsx), with its
  changes, its Reviewer and its terminal, through the view's Security slot: its head says "Fix: <short>", a strip under the
  head pins the problem and where it is on the way (Found, Fixing, Review, Fixed), and once the work is done one card in the
  chat says the fix is ready to review, with Review the change and the app's own pull request step. A question about a
  problem reads like a scan, with that problem beside it.
  With ?ls-mock=d, e or f in the dev URL, a scan session shows the mockup's data from scan-mock.ts instead of its timeline.
*/
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { prefersReducedMotion } from "@liner/lib/spring";
import type { Item, ScanRecord, SecurityFinding, SecurityItem, Severity, Thread } from "@contracts";
import { askName, DEPTH_LABEL, DISMISS_LABEL, fixName, lookText, scanName, SECOND_LOOK_LABEL, SEVERITIES, splitModel, targetName } from "@contracts";
import { useStickToBottom } from "@liner/pro/agents/agents";
import { StreamedMarkdown } from "@liner/pro/ai-kit/streamed";
import { toast } from "@liner/components/toast/toast";
import { AskDock, useDockAsk } from "../Ask";
import { Composer, type Outgoing, type RunSettings } from "../Composer";
import { shownWords } from "../chat-cards.ts";
import { useSpot } from "../use-spot";
import { getState, isCheckpoint, loadItems, rpc, threadOf, useEngine, useItems, useItemsWhere } from "../engine";
import { I, ModelMark, N, StateMark, StepMark, type MarkKind } from "../icons";
import { useGlide, type GlideOptions } from "../glide";
import { MOTION } from "../motion.ts";
import { Pop, Row, ShowSidebar, Unfold, usePresence } from "../ui";
import { agentOf, checkpointsOf, markOf, modelLabel, plural, toolMarkOf, turnsOf } from "../model";
import { Session, type SessionSlot } from "../Session";
import { watchFoot, wordsOnce } from "../session-moves.ts";
import { LiveLine, Timeline } from "../Timeline";
import { FoundPanel, placeOf, type FoundData } from "./FoundPanel";
import { askToFix, SevMark, Tag, toolName, TwoLines } from "./parts";
import { guessOf, onward, ScanQuestions, type QState, type QuestionItem } from "./Questions";
import { mockMode, mockScan, type MockScan } from "./scan-mock";
import { goSecurity, useScan, useSecurity } from "./store";
import { useReadWhileShown } from "../unread";
import { ProjectMark } from "../ProjectMark";
import { when } from "./when";
import "./scan.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const NONE_SEEN = new Set<string>();
/** The tool a scan reports a problem with, whatever its CLI calls Liner's tools (mcp__liner__…, liner_…). */
const REPORTS = /(^|_)security_report_finding$/;
const isAsking = (it: Item): it is QuestionItem => it.kind === "question" && it.state === "asking";
/** Below this width (the session's own) the found panel lies over the chat instead of beside it: the chat keeps 560px and the panel 420. */
const NARROW = 1000;
/** An engine notice a Security session never shows: that the model has no such effort level (the spec's word list leaves effort out). */
const EFFORT_NOTE = /\bhas no .+ effort, so this turn runs at\b/;
const quiet = (it: Item) => it.kind === "notice" && EFFORT_NOTE.test(it.text);
/** A fix's timeline: everything as Code draws it, but the effort notices. One identity, so the turns don't redraw for it. */
const drawFix = (it: Item): ReactNode | null | undefined => (quiet(it) ? null : undefined);
/** Worst first, for the result card's rows. */
const rank = (s: Severity) => SEVERITIES.indexOf(s);

/** How long, said out: "48 s", "2 min 8 s", "1 h 4 min". */
function spoken(seconds: number) {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m >= 60) return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
  return `${m} min${s % 60 ? ` ${s % 60} s` : ""}`;
}

/** A tool's own brand mark for a model ref ("codex:gpt-5.5" is Codex's), the model's when the tool has none, a cube only when neither has a logo. */
function toolMark(ref: string): MarkKind {
  const kind = toolMarkOf(splitModel(ref).provider);
  return kind !== "other" ? kind : markOf(ref);
}

/** Who read a scan, by name and mark: the tool ("Claude Code", never "… CLI"), or the security model of a Specialist scan ("Claude Mythos"). */
function useReader(scan: ScanRecord | null, fallback: string): { name: string; mark?: MarkKind } {
  const providers = useEngine((s) => s.providers);
  const agents = useEngine((s) => s.agents);
  const r = scan?.reader;
  if (!r) return { name: fallback };
  if (r.kind === "specialist") {
    const ref = r.model.replace(/^@/, "");
    return { name: modelLabel(ref, providers), mark: toolMark(ref) };
  }
  // A model ("@claude:claude-opus-5-5") or one of your agents ("demo", a profile): its tool either way.
  const ref = r.agent.startsWith("@") ? r.agent.slice(1) : agentOf(r.agent, agents, providers).model;
  const tool = ref && ref.includes(":") ? providers.find((p) => p.id === splitModel(ref).provider) : undefined;
  if (tool) return { name: toolName(tool.label), mark: toolMark(ref) };
  return { name: r.agent.startsWith("@") ? fallback : agentOf(r.agent, agents, providers).name, ...(ref && ref.includes(":") ? { mark: toolMark(ref) } : {}) };
}

/**
  Where a card starts: the answers the engine kept while it asks (Item.partial, by question text), on the first question
  still unanswered, or further on where you had got to (a question skipped has no answer: where you were is kept here,
  in the window, so a reload doesn't ask it again).
*/
const AT_KEY = "liner.security-card-at.";
function startOf(q: QuestionItem): QState {
  const answers = q.partial ?? {};
  const first = q.questions.findIndex((x) => answers[x.question] === undefined);
  let kept = 0;
  try {
    kept = Number(sessionStorage.getItem(AT_KEY + q.id)) || 0;
  } catch {
    // no storage: the first unanswered question
  }
  const at = Math.max(first < 0 ? q.questions.length - 1 : first, Math.min(kept, q.questions.length - 1));
  return { at, answers };
}
function keepAt(itemId: string, at: number) {
  try {
    sessionStorage.setItem(AT_KEY + itemId, String(at));
  } catch {
    // kept until it reloads
  }
}

/** What the scan's own drawings in the timeline read: its problems, the card's answers so far, the first message's words. */
type ScanView = { scan: ScanRecord | null; findings: SecurityFinding[]; q: QuestionItem | null; qs: QState; first?: string };
const View = createContext<ScanView>({ scan: null, findings: [], q: null, qs: { at: 0, answers: {} } });

export function ScanSession({ sidebar, onSidebar, threadId }: { sidebar: boolean; onSidebar: () => void; /** The session: a thread tagged security (scan, fix or ask). */ threadId: string }) {
  const thread = useEngine((s) => threadOf(s, threadId));
  if (!thread) return null;
  // A fix changes code in a separate copy: the whole session view, with its changes, Reviewer and terminal.
  if (thread.security?.kind === "fix") return <FixSession thread={thread} sidebar={sidebar} onSidebar={onSidebar} />;
  return <ScanChat thread={thread} sidebar={sidebar} onSidebar={onSidebar} />;
}

function ScanChat({ thread, sidebar, onSidebar }: { thread: Thread; sidebar: boolean; onSidebar: () => void }) {
  const tag = thread.security;
  const isScan = tag?.kind === "scan";
  // On screen, it is read, as a session open in Code is: a question it asks stops being news (unread.ts).
  useReadWhileShown(thread.id, thread.unread);
  const project = useEngine((s) => s.projects.find((p) => p.id === thread.projectId));
  const agents = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  const coder = agentOf(thread.agent, agents, providers);

  // The dev mock (?ls-mock=d, e or f): the mockup's data in place of the timeline, moved on as you answer.
  // Every use of scan-mock.ts sits behind import.meta.env.DEV itself, which a build makes false, so the build leaves the module out.
  const asked = import.meta.env.DEV ? mockMode() : null;
  const [mock, setMock] = useState<MockScan | null>(() => (import.meta.env.DEV && isScan && (asked === "d" || asked === "e" || asked === "f") ? mockScan(asked, thread.id, thread.agent) : null));
  const own = useItems(mock ? undefined : thread.id);
  const items = mock?.items ?? own;
  useEffect(() => {
    if (!mock) void loadItems(thread.id).catch(() => {});
  }, [thread.id]);
  // Items there when the session opened render at once; newer ones come in.
  const seen = useRef<Set<string> | null>(null);
  if (seen.current === null && items.length) seen.current = new Set(items.map((x) => x.id));

  const live = useScan(mock ? undefined : tag?.scan);
  const scan = mock?.scan ?? live;
  const listed = useSecurity("security.findings.list", { projectId: thread.projectId }, ["findings"]);
  const findings = mock?.findings ?? listed.data ?? [];
  const status = mock ? mock.status : thread.status;
  const busy = status === "running";

  // The question waiting, and where its card is.
  const q = useMemo(() => (items.findLast(isAsking) as QuestionItem | undefined) ?? null, [items]);
  const [qs, setQs] = useState<{ id: string; s: QState } | null>(null);
  const qState: QState = q && qs?.id === q.id ? qs.s : q && mock?.seed ? mock.seed : q ? startOf(q) : { at: 0, answers: {} };
  // Each answer goes to the engine as it is given (question.partial), so the answers so far survive a reload; once the
  // card is done the engine has them all through question.answer and may refuse this one, which is fine.
  const setQState = (s: QState) => {
    if (!q) return;
    setQs({ id: q.id, s });
    keepAt(q.id, s.at);
    if (!mock && JSON.stringify(s.answers) !== JSON.stringify(qState.answers)) void rpc("question.partial", { threadId: thread.id, itemId: q.id, answers: s.answers }).catch(() => {});
  };
  // Sent once per question item: a double-click or two quick keys on the last answer (or Skip, or Enter) would send it twice.
  const answered = useRef<string | null>(null);
  const answer = (answers: Record<string, string>) => {
    if (!q) return;
    if (import.meta.env.DEV && mock) return setMock(mockScan("e", thread.id, thread.agent));
    if (answered.current === q.id) return;
    answered.current = q.id;
    const id = q.id;
    const given = Object.keys(answers).length > 0;
    void rpc("question.answer", { threadId: thread.id, itemId: id, ...(given ? { answers } : {}) }).catch((e) => {
      // Not taken: it can be answered again.
      if (answered.current === id) answered.current = null;
      fail(e);
    });
  };
  const asking = useDockAsk(thread, coder.name);

  // The plan's progress and a guess at the time left, kept fresh while it runs.
  const plan = items.findLast((x): x is Extract<Item, { kind: "plan" }> => x.kind === "plan");
  const done = plan?.entries.filter((e) => e.status === "completed").length ?? 0;
  const total = plan?.entries.length ?? 0;
  const running = Boolean(scan && (scan.state === "running" || scan.state === "asking"));
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, [running]);
  const left = running && scan && !scan.looking ? leftOf(scan, done, total, now) : undefined;
  const finished = Boolean(scan && (scan.state === "done" || scan.state === "stopped" || scan.state === "failed"));

  // Writing when a question came (the box wasn't empty): those words stay a message, sent after the questions; once the box
  // is empty again, what you write answers the card.
  const [writing, setWriting] = useState(false);
  useEffect(() => {
    const box = root.current?.querySelector<HTMLTextAreaElement>(".lc-compose textarea.lc-field");
    setWriting(Boolean(q && box?.value.trim()));
  }, [q?.id]);
  // Beside the chat when there is room for both, while the scan works; once it has ended the result card says what the panel
  // would, so the panel starts shut (its toggle stays in the head). Narrower, the panel lies over the chat, shut until you
  // open it, and a question that comes shuts it so the card is in sight.
  const root = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  const [panelPick, setPanel] = useState<boolean | null>(null);
  const panel = panelPick ?? (!narrow && !(isScan && finished));
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setNarrow(el.clientWidth < NARROW));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    // Back to the panel's own default (shut when narrow): wide again, it shows as it would have.
    if (q && narrow) setPanel(null);
  }, [q?.id, narrow]);
  // As the panel comes or goes the chat takes another width: its lines break once, as a session's do.
  const besideWas = useRef(panel);
  useLayoutEffect(() => {
    if (besideWas.current === panel) return;
    besideWas.current = panel;
    wordsOnce(root.current?.querySelector<HTMLElement>(":scope > .lc-body") ?? null);
  }, [panel]);
  const { ref: scroller, contentRef, away, jump, stick, follow } = useStickToBottom();
  const jumpLife = usePresence(away, MOTION.menuOut);
  // Shut, by you or as the scan ends, the panel stays as it was drawn while its column closes over it, then goes, as a session's
  // does: taken away in the frame it shut, the chat slid over an empty strip.
  const panelLife = usePresence(panel, MOTION.sideShut);
  const panelStays = panelLife.closing && !prefersReducedMotion();
  const foot = useRef<HTMLDivElement>(null);
  const threadRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const d = foot.current;
    if (!d) return;
    // The composer's height, for the text to scroll clear of it, its end moving with the box as a session's does.
    const unwatch = watchFoot({ foot: d, thread: () => threadRef.current, chat: () => scroller.current, follow });
    // And for the narrow panel to end above it. Hidden while another page shows it measures 0; the last real height stands until it shows again.
    const ro = new ResizeObserver(() => d.offsetHeight > 0 && root.current?.style.setProperty("--lsc-dock-h", `${d.offsetHeight}px`));
    ro.observe(d);
    return () => (unwatch(), ro.disconnect());
  }, []);

  // The first message, which Start a scan wrote: drawn with where it came from.
  const first = items.find((x) => x.kind === "user")?.id;
  // The engine's own lines (Item kind "security"): the last word on how it ended, and the double-check's result.
  const lines = items.flatMap((x) => (x.kind === "security" ? [x.event] : []));
  const ended = lines.findLast((e): e is Extract<SecurityItem, { type: "done" }> => e.type === "done");
  const look = lines.findLast((e): e is Extract<SecurityItem, { type: "look" }> => e.type === "look");
  // A question whose answers the engine wrote down after it (an "answers" line) is drawn from that line, not twice.
  const told = new Set<string>();
  for (const a of items) if (a.kind === "security" && a.event.type === "answers") {
    const was = items.findLast((x) => x.kind === "question" && x.state !== "asking" && x.at <= a.at && !told.has(x.id));
    if (was) told.add(was.id);
  }
  const toldRef = useRef(told);
  toldRef.current = told;
  const view: ScanView = { scan, findings, q, qs: qState, first };
  const drawOwn = useCallback((it: Item): ReactNode | null | undefined => {
    if (quiet(it)) return null;
    if (it.kind === "user" && it.id === first) return <FirstMessage it={it} />;
    if (it.kind === "security") return it.event.type === "finding" ? <Reported ev={it.event} /> : it.event.type === "answers" ? <Answers ev={it.event} /> : it.event.type === "look" ? <Voice ev={it.event} /> : null;
    // The report call itself is the "finding" line above, which knows the problem's id: one row per problem.
    if (it.kind === "tool" && REPORTS.test(it.tool)) return null;
    if (it.kind === "question") return it.state === "asking" ? <SoFar id={it.id} /> : toldRef.current.has(it.id) ? null : <Answered it={it} />;
    return undefined;
  }, [first]);
  // A question about a problem: the app's own timeline, without the effort notices.
  const drawAsk = useCallback((it: Item): ReactNode | null | undefined => (quiet(it) ? null : undefined), []);

  /*
    A scan that has ended folds its work: everything up to its last "done" line is the scan's (its plan, steps, questions and
    words, and the double-check), shown as one line that opens to it; what you asked after it is an ordinary chat under the
    result card. Opened, the work is the same timeline the running scan showed, less what the folded view draws itself (your
    first message above it, the double-check's voice under the card).
  */
  const doneAt = items.findLastIndex((x) => x.kind === "security" && x.event.type === "done");
  const folded = isScan && finished && Boolean(scan);
  const work = useMemo(() => (folded ? (doneAt >= 0 ? items.slice(0, doneAt + 1) : items) : items), [items, folded, doneAt]);
  const after = useMemo(() => (folded && doneAt >= 0 ? items.slice(doneAt + 1) : []), [items, folded, doneAt]);
  const [workOpen, setWorkOpen] = useState(false);
  // A long timeline is laid out once: what is under it glides over to make room for it, or back, and it fades in once that has passed.
  const doneBox = useRef<HTMLDivElement>(null);
  const doneParts = (still = false): GlideOptions => ({
    pick: ":scope > *",
    // Each by its class, the second voice apart from the first.
    key: (el) => `${el.classList[0]}:${[...el.parentElement!.children].slice(0, [...el.parentElement!.children].indexOf(el)).filter((x) => x.classList[0] === el.classList[0]).length}`,
    scroller: scroller.current,
    still,
    came: { wait: 120 },
  });
  const doneGlide = useGlide(() => doneBox.current, () => doneParts(), [workOpen]);
  /** Read afresh before it changes: the words wrap anew with the window's width, which moves every part. */
  const openWork = (on: boolean) => (doneGlide.pass(doneBox.current, doneParts(true)), setWorkOpen(on));
  const drawWork = useCallback((it: Item): ReactNode | null | undefined => {
    if (it.kind === "user" && it.id === first) return null;
    if (it.kind === "security" && (it.event.type === "look" || it.event.type === "done")) return null;
    return drawOwn(it);
  }, [first, drawOwn]);

  // A message found by the search: what a finished scan said is in its folded work, which opens for it.
  const loaded = useEngine((s) => s.items[thread.id] !== undefined);
  useSpot(thread.id, scroller, loaded, () => folded && setWorkOpen(true));

  const settings: RunSettings = { agent: thread.agent, model: thread.model, effort: thread.effort ?? coder.effort, access: thread.access, ...(thread.sidekick ? { sidekick: thread.sidekick } : {}), ...(thread.tuning ? { tuning: thread.tuning } : {}), ...(thread.sidekickEffort ? { sidekickEffort: thread.sidekickEffort } : {}) };
  const update = (patch: Partial<RunSettings>) => {
    const p: Parameters<typeof rpc<"thread.update">>[1] = { id: thread.id };
    // A Specialist scan runs alone: the engine refuses a model that can't, and its own words show as they are (fail).
    if ("agent" in patch) p.agent = patch.agent;
    if ("model" in patch) p.model = patch.model ?? null;
    if ("effort" in patch) p.effort = patch.effort;
    // How a Specialist scan's pair works is picked in the same card as any pair's, so it holds here too. Who helps stays as the scan began, and so then does how.
    if (!("sidekick" in patch)) {
      if ("tuning" in patch) p.tuning = patch.tuning ?? null;
      if ("sidekickEffort" in patch) p.sidekickEffort = patch.sidekickEffort ?? null;
    }
    // A scan stays at Read only (the chip is locked, and the engine refuses it too).
    if ("access" in patch && !isScan && tag?.kind !== "ask") p.access = patch.access;
    void rpc("thread.update", p).catch(fail);
  };
  const send = async (m: Outgoing) => {
    // A question up: what you write is your own answer to it, not a message; unless you were already writing when it came.
    if (q && !writing) {
      // An answer is words only: files sent now stay in the box (the Composer puts back what a send throws on), to go once the questions are done.
      if (m.files.length) {
        toast("Files can't go as an answer", { description: "They're still in the box: answer or skip the question, then send them." });
        throw new Error("files with an answer");
      }
      const cur = q.questions[Math.min(qState.at, q.questions.length - 1)];
      if (cur) setQState(onward(q, qState, { ...qState.answers, [cur.question]: m.text.trim() }, answer));
      return;
    }
    if (mock) return;
    try {
      await rpc("thread.send", { id: thread.id, text: m.text, files: m.files, mode: q ? "queue" : m.mode });
      setWriting(false);
      stick();
    } catch (e) {
      fail(e);
      throw e;
    }
  };
  // Enter alone in the box, while a question is up, takes the scan's guess.
  const takeGuess = (e: KeyboardEvent) => {
    if (!q || e.key !== "Enter" || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || e.nativeEvent.isComposing) return;
    if (!(e.target instanceof HTMLTextAreaElement) || e.target.value.trim()) return;
    const cur = q.questions[Math.min(qState.at, q.questions.length - 1)];
    const guess = cur && guessOf(cur);
    if (!guess) return;
    e.preventDefault();
    e.stopPropagation();
    setQState(onward(q, qState, { ...qState.answers, [cur.question]: guess.label }, answer));
  };
  // Stop: the scan while it runs; once it has ended, the session is an ordinary chat, and Stop stops its turn.
  const stop = () => void (mock ? undefined : (tag?.scan && running ? rpc("security.scan.stop", { id: tag.scan }) : rpc("thread.stop", { id: thread.id })).catch(fail));

  // The live line over the tray shows while the last turn runs (as LiveLine judges it) and says it is working with its own
  // mark: the status row under it then only counts, or the two would stack two working marks.
  const liveShown = useMemo(() => Boolean(turnsOf(items).at(-1)?.items.some((x) => x.kind === "turn" && x.status === "running")), [items]);
  const lookName = useLookName(look?.by ?? scan?.secondLook);
  const reader = useReader(scan, coder.name);
  // The problem a question is about, for its name in the head ("Ask: admin role check").
  const about = tag?.kind === "ask" && tag.finding ? findings.find((f) => f.id === tag.finding) : undefined;
  const name = isScan && scan ? scanName(scan) : about ? askName(about) : thread.title;
  const row = q ? (
    <ScanQuestions key={q.id} it={q} state={qState} onState={setQState} onDone={answer} note={writing ? "Enter sends what you are writing as a message, after the questions. Empty the box to answer here." : undefined} />
  ) : asking ? (
    <AskDock dock={asking} />
  ) : isScan && scan && !finished && (!liveShown || scan.looking) ? (
    // The Plan card in the chat carries "N of M done", and the live line the step and the time left: while the live line
    // shows, this row would only repeat them, so it goes, and Stop is the message box's own (the same stop). Between turns,
    // and during the double-check, it says what runs and keeps Stop in reach. Once the scan has ended the result card in
    // the chat says how it went, so nothing stands here.
    <div className="lc-trow" role="status">
      {!liveShown && <StepMark state="working" size={14} live />}
      <span className="lc-trow-t lc-grow">{scan.looking ? `Double-check · ${lookName ?? "another maker's model"} reads what the scan found` : ["Working", left ?? ""].filter(Boolean).join(" · ")}</span>
      <button type="button" className="lc-trow-lk l-focus" onClick={stop}>
        Stop
      </button>
    </div>
  ) : null;

  const placeholder = q && writing ? "Your message goes after the questions" : q ? "Something else? Type it here. Enter alone takes my guess" : !isScan ? `Ask ${coder.name} about this problem` : finished ? "Ask about a problem, or what to scan next" : "Say where to look next, or ask about a problem";
  const data: FoundData | undefined = mock ? { scan: mock.scan, findings: mock.findings, model: mock.model } : undefined;
  return (
    <View.Provider value={view}>
      <div ref={root} className="lc-session lsc-scan" data-found={panel || undefined} data-narrow={narrow || undefined}>
        <div className="lc-body">
          <section ref={threadRef} className="lc-thread" aria-label={isScan ? "The scan" : "Session"}>
            <header className="lc-top" data-drag>
              {!sidebar && <ShowSidebar onShow={onSidebar} />}
              {/* Where you are, as a Code session's head has it: the project's folder in its colour and its name in grey, a slash, then what this is
                  ("Full scan") as the title pick, whose menu holds what to do with it (Code's EnvMenu shape). */}
              {project && (
                <span className="lc-crumb" aria-hidden>
                  <ProjectMark id={project.id} name={project.name} className="lc-crumb-tile" open />
                  <span className="lc-crumb-pj">{project.name}</span>
                  <span className="lc-crumb-sl">/</span>
                </span>
              )}
              <h1 className="l-sr-only">{name}</h1>
              <Pop label={`${name}: what to do with it`} align="start" className="lc-tt-pop" triggerClass="lc-tt" trigger={<><span className="lc-title">{name}</span><I.caret size={16} /></>} menu>
                {(close) => (
                  <>
                    {/* What was found, as the toggle at the row's end shows it (as Code's title menu starts with its details). */}
                    <Row title={panel ? "Hide what was found" : "Show what was found"} icon={<N.findings size={16} />} onPick={() => (close(), setPanel(!panel))} />
                    {isScan && scan && <Row title="Problems from this scan" icon={<I.list size={16} />} onPick={() => (close(), goSecurity({ kind: "findings", scan: scan.id, state: "open" }))} />}
                    {about && <Row title="Open the problem" icon={<I.list size={16} />} onPick={() => (close(), goSecurity({ kind: "findings", finding: about.id }))} />}
                    {isScan && finished && <Row title="Scan again" icon={<I.refresh size={16} />} onPick={() => (close(), goSecurity({ kind: "start", projectId: thread.projectId }))} />}
                  </>
                )}
              </Pop>
              {/* That it only reads is the message box's Permissions, locked at Read only: said once, there. */}
              <span className="lc-grow" data-drag />
              {/* The panel's toggle in the switcher's shape (Code's session header): its 20px icon in a 32px button, lit while
                  the Found panel shows. Scan again, once a scan finished, stopped or ran into a problem, is in the title's menu. */}
              <div className="lc-sw" role="toolbar" aria-label="Panels">
                <button type="button" className="lc-sw-b l-focus" aria-pressed={panel} aria-label={panel ? "What was found: showing. Press to hide the panel" : "Show what the scan found"} title={panel ? "Hide what the scan found" : "Show what the scan found"} onClick={() => setPanel(!panel)}>
                  <N.findings size={16} />
                </button>
              </div>
            </header>
            <div className="lc-stage">
              <div ref={scroller} className="lc-scroll">
                <div ref={contentRef} className="lc-scroll-in">
                  {folded && scan ? (
                    <div ref={doneBox} className="lc-tl lsc-done">
                      {/* Your choices, as the first message: they stay. */}
                      {(() => {
                        const you = work.find((x): x is Extract<Item, { kind: "user" }> => x.kind === "user");
                        return you ? <FirstMessage it={you} plain /> : null;
                      })()}
                      <Worked scan={scan} ended={ended} work={work} open={workOpen} onOpen={() => openWork(!workOpen)} />
                      {workOpen && <Timeline threadId={thread.id} items={work} docked seen={seen.current ?? NONE_SEEN} onGrow={follow} draw={drawWork} />}
                      {/* The words, then the card (board 6, FACES-50), as Code ends a turn with its cards after the answer: the next step sits by the message box. */}
                      <Closing work={work} scan={scan} ended={ended} reader={reader} />
                      {look && <Voice ev={look} />}
                      <Result scan={scan} ended={ended} lines={lines} findings={findings} project={project?.name ?? "this project"} reader={reader.name} lookName={lookName} />
                    </div>
                  ) : null}
                  {folded ? (
                    after.length > 0 && <Timeline threadId={thread.id} items={after} docked seen={seen.current ?? NONE_SEEN} onGrow={follow} draw={drawAsk} />
                  ) : (
                    <Timeline threadId={thread.id} items={mock ? items : undefined} docked seen={seen.current ?? NONE_SEEN} onGrow={follow} draw={isScan ? drawOwn : drawAsk} />
                  )}
                </div>
              </div>
            </div>
            <div ref={foot} className="lc-thread-foot">
              {jumpLife.mounted && (
                <button type="button" className="lc-jump l-glass l-focus" data-closing={jumpLife.closing || undefined} inert={jumpLife.closing || undefined} onTransitionEnd={jumpLife.onEnd} onClick={jump}>
                  <I.chevD size={14} />
                  Latest
                </button>
              )}
              {/* A working turn's one live line, at the chat's foot over the tray, as in every session. Waiting on you, its
                  clock (where the work stopped) isn't shown: a number that stands still read as a timer gone stale (scan.css). */}
              <LiveLine threadId={thread.id} items={mock ? items : undefined} draw={isScan ? drawOwn : drawAsk} className="lsc-ll" />
              {project && (
                <div className="lc-compose" onKeyDownCapture={takeGuess} onInputCapture={(e) => writing && e.target instanceof HTMLTextAreaElement && !e.target.value.trim() && setWriting(false)}>
                  <Composer
                    variant="session"
                    project={project}
                    thread={thread}
                    settings={settings}
                    onSettings={update}
                    onSend={send}
                    onStop={stop}
                    busy={busy && !q}
                    placeholder={placeholder}
                    autoFocus={!q}
                    ask={q ? undefined : (asking ?? undefined)}
                    accessLock={isScan ? "A scan only reads: it stays at Read only" : tag?.kind === "ask" ? "A question about a problem stays at Read only." : undefined}
                    checkOff
                    top={row}
                  />
                </div>
              )}
            </div>
          </section>
          {(panel || panelStays) && (
            <FoundPanel leaving={panelStays} onLeft={panelLife.onEnd} scanId={isScan ? (scan?.id ?? tag?.scan) : undefined} finding={tag?.finding} threadId={thread.id} projectId={thread.projectId} paused={Boolean(q)} left={left} data={data} onClose={() => setPanel(false)} />
          )}
        </div>
      </div>
    </View.Provider>
  );
}

/** "about 2 min left": by how long the plan's steps have taken so far, never past when the engine stops it. */
function leftOf(scan: ScanRecord, done: number, total: number, now: number) {
  const spent = now - scan.startedAt;
  // When the engine will stop it (pushed on by the time it waited on you), else Stops after from its start.
  const cap = scan.endsAt ? scan.endsAt - now : scan.stopsAfter ? scan.stopsAfter * 60_000 - spent : Infinity;
  const guess = done > 0 && total > done ? (spent / done) * (total - done) : cap;
  const ms = Math.min(guess, cap);
  if (!Number.isFinite(ms)) return undefined;
  const min = Math.max(1, Math.ceil(ms / 60_000));
  return `about ${min} min left`;
}

/** The first message: your choices on Start a scan, in your words, and (while it runs) where they came from. `plain`: the bubble alone, as a finished scan shows it. */
function FirstMessage({ it, plain }: { it: Extract<Item, { kind: "user" }>; plain?: boolean }) {
  const { scan } = useContext(View);
  const [told, setTold] = useState(false);
  const words = it.shown ? shownWords(it) : it.text.split(/\n\s*\n/)[0];
  // A pull request's or an issue's scan was started from its chip (or Scan new PRs, or an app), not Start a scan.
  const from = scan?.target ? `From ${scan.target.kind === "pr" ? "pull request" : "issue"} ${targetName(scan.target)}${scan.auto ? ", by Scan new PRs" : ""}` : "From Start a scan";
  const meta = [from, scan && !scan.target && (scan.depth === "branch" ? "this branch's changes" : DEPTH_LABEL[scan.depth].toLowerCase()), scan?.stopsAfter && `stops after ${scan.stopsAfter} min`].filter(Boolean).join(" · ");
  return (
    <div className="lsc-first" data-plain={plain || undefined}>
      <div className="lc-you">
        <p className="lc-you-shown">{words}</p>
      </div>
      {!plain && (
        <div className="lsc-bmeta">
          {meta}
          {words.trim() !== it.text.trim() && (
            <button type="button" className="lc-you-told l-focus" aria-expanded={told} onClick={() => setTold(!told)}>
              What the scan was told
              <I.chevR size={12} />
            </button>
          )}
        </div>
      )}
      <Unfold open={told}>
        <pre className="lc-you-toldbox">{it.text}</pre>
      </Unfold>
    </div>
  );
}

/**
  A finished scan's work, folded into one line under your first message (board E): how long it scanned, how many files it
  read, how many questions it asked you; pressed, the whole timeline opens under it ("How it went").
*/
function Worked({ scan, ended, work, open, onOpen }: { scan: ScanRecord; ended?: Extract<SecurityItem, { type: "done" }>; work: Item[]; open: boolean; onOpen: () => void }) {
  const seconds = ended?.seconds ?? (scan.finishedAt ? (scan.finishedAt - scan.startedAt) / 1000 : 0);
  const files = new Set(work.flatMap((x) => (x.kind === "tool" && x.toolKind === "read" ? [x.path ?? x.id] : []))).size;
  const asked = work.reduce((n, x) => n + (x.kind === "question" ? x.questions.length : 0), 0);
  const lead = scan.state === "failed" ? `Ran for ${spoken(seconds)}, then ran into a problem` : scan.state === "stopped" ? `Scanned for ${spoken(seconds)}, then stopped` : `Scanned for ${spoken(seconds)}`;
  const parts = [lead, files > 0 && `read ${plural(files, "file")}`, asked > 0 && `asked you ${plural(asked, "question")}`].filter(Boolean) as string[];
  return (
    <button type="button" className="lsc-worked l-focus" aria-expanded={open} onClick={onOpen}>
      <I.chevR size={14} className="lsc-worked-cv" />
      {parts.map((p, i) => (
        <span key={p} className="lsc-worked-p">
          {i > 0 && <i className="lsc-dot" aria-hidden />}
          {p}
        </span>
      ))}
      <span className="lc-grow" />
      <span className="lsc-worked-how">{open ? "Hide how it went" : "How it went"}</span>
    </button>
  );
}

/** What a problem's row says after its file: the double-check, and where its fix is, in the list's words. */
function stateWords(f: SecurityFinding | undefined, checked: boolean): { text: string; tone?: "ok" | "warn" }[] {
  if (!f) return [];
  const out: { text: string; tone?: "ok" | "warn" }[] = [];
  if (f.look.state !== "none" || checked) out.push({ text: SECOND_LOOK_LABEL[f.look.state], ...(f.look.state === "confirmed" ? { tone: "ok" as const } : {}) });
  if (f.state === "fixed") out.push({ text: "Fixed", tone: "ok" });
  else if (f.state === "dismissed") out.push({ text: "Not a problem" });
  else if (f.fix?.state === "ready") out.push({ text: "Fix ready to review", tone: "warn" });
  else if (f.fix?.state === "working") out.push({ text: "Fixing" });
  return out;
}

/**
  The result card (board E), after the scan's words, at the end of the turn: how many new problems in which project (or nothing new),
  a row per new problem with its one action (Fix for a double-checked one, Review when its fix is ready, Look otherwise), the
  ones already known and not counted again, what it read and what it didn't get to, and Fix the double-checked one / Open in
  Problems, with your answers saved to SECURITY.md as a quiet line that opens them. Fix opens the problem in Problems with
  its "Fix this problem?" already showing (askToFix), as the Overview's Fix does: a fix still asks first, in the panel. The
  rows are the scan's own "finding" lines (new, or found again after a fix) and what it found first, so the count in the
  head is the number of rows.
*/
function Result({ scan, ended, lines, findings, project, reader, lookName }: { scan: ScanRecord; ended?: Extract<SecurityItem, { type: "done" }>; lines: SecurityItem[]; findings: SecurityFinding[]; project: string; reader: string; lookName?: string }) {
  const [answersOpen, setAnswersOpen] = useState(false);
  const reported = lines.filter((e): e is Extract<SecurityItem, { type: "finding" }> => e.type === "finding" && e.scan === scan.id);
  const ids = [...new Set([...reported.filter((e) => e.finding && (e.outcome === "new" || e.outcome === "reopened")).map((e) => e.finding), ...findings.filter((f) => f.scan === scan.id).map((f) => f.id)])];
  const rows = ids
    .map((id) => {
      const f = findings.find((x) => x.id === id);
      const ev = reported.findLast((e) => e.finding === id);
      return { id, f, title: f?.title ?? ev?.title ?? "", severity: f?.severity ?? ev?.severity ?? "low", file: f?.file ?? ev?.file, line: f?.line ?? ev?.line };
    })
    .filter((r) => r.title)
    .sort((a, b) => rank(a.severity) - rank(b.severity));
  const known = [...new Map(reported.filter((e) => e.outcome === "already-open" && e.finding).map((e) => [e.finding, e.title])).values()];
  const checked = Boolean(scan.secondLook);
  const toFix = rows.filter((r) => r.f && r.f.state === "open" && r.f.look.state === "confirmed" && !r.f.fix);
  const n = rows.length;
  const read = [...(scan.areasRead ?? []), ...(scan.depth === "branch" || scan.depth === "project" ? ["Quick checks"] : [])];
  const readSaid = read.length > 1 || !scan.read?.length ? [] : scan.read;
  const missed = ended?.missed ?? scan.missed ?? [];
  const answers = lines.findLast((e): e is Extract<SecurityItem, { type: "answers" }> => e.type === "answers" && e.scan === scan.id);
  const given = answers?.lines.filter((l) => l.answer !== undefined) ?? [];
  const at = scan.finishedAt ?? Date.now();
  const tone = scan.state === "done" ? "ok" : scan.state === "failed" ? "bad" : "quiet";
  const head = scan.state === "failed" && !n ? "The scan didn't finish" : n ? `${plural(n, "new problem")} in ${project}` : `Nothing new in ${project}`;
  const them = n === 1 ? "it" : "them";
  const sub =
    scan.state === "done"
      ? n
        ? `Scan finished ${when(at)}. ${reader} found ${them}${checked && lookName ? `, ${lookName} double-checked` : ""}.`
        : `Scan finished ${when(at)}. ${reader} read it and found nothing to raise.`
      : scan.state === "stopped"
        ? `${scan.error ?? "Stopped."}${n ? ` ${reader} found ${them} before it stopped.` : ""}`
        : (scan.error ?? "It ran into a problem.");
  const open = (f: { id: string; f?: SecurityFinding }) => goSecurity({ kind: "findings", finding: f.id, state: f.f?.state });
  return (
    <section className="lsr-card" aria-label="Scan result">
      <div className="lsr-head">
        <span className="lsr-ic" data-tone={tone} aria-hidden>
          {scan.state === "done" ? <I.check size={16} /> : scan.state === "failed" ? <I.alert size={16} /> : <I.stop size={14} />}
        </span>
        <div className="lsr-head-t">
          <h3>{head}</h3>
          <p>{sub}</p>
        </div>
      </div>
      {rows.map((r) => {
        const words = stateWords(r.f, checked);
        const ready = r.f?.state === "open" && r.f.fix?.state === "ready";
        const fixIt = r.f?.state === "open" && r.f.look.state === "confirmed" && !r.f.fix;
        return (
          <div key={r.id} className="lsr-row">
            <SevMark severity={r.severity} />
            <button type="button" className="lsr-row-t l-focus" onClick={() => open(r)}>
              <span className="lsr-title">{r.title}</span>
              <span className="lsr-meta">
                {r.file && <span className="lsc-mono">{`${r.file}${r.line ? `:${r.line}` : ""}`}</span>}
                {words.map((w) => (
                  <span key={w.text} className="lsr-meta-w" data-tone={w.tone}>
                    <i className="lsc-dot" aria-hidden />
                    {w.text}
                  </span>
                ))}
              </span>
            </button>
            {ready ? (
              <button type="button" className="lc-btn l-focus" data-size="sm" onClick={() => goSecurity({ kind: "scan", threadId: r.f!.fix!.threadId })}>
                Review
              </button>
            ) : (
              // One look for every row's action (the wash button), Look as Fix: the row's words say which it needs.
              <button type="button" className="lc-btn l-focus" data-size="sm" onClick={() => (fixIt ? askToFix(r.id, r.f?.projectId ?? scan.projectId) : open(r))}>
                {fixIt ? "Fix" : "Look"}
              </button>
            )}
          </div>
        );
      })}
      {known.length > 0 && (
        // One line however many: the first by name, the rest counted, every name in its tooltip.
        <div className="lsr-row lsr-known" title={known.length > 1 ? known.join("\n") : undefined}>
          <I.info size={14} />
          <span>
            Already known, not counted again: {known[0]}
            {known.length === 2 ? `, and ${known[1]}` : known.length > 2 ? `, and ${known.length - 1} more` : ""}
          </span>
        </div>
      )}
      {(read.length > 0 || readSaid.length > 0 || missed.length > 0) && (
        <div className="lsr-cov">
          <span className="lsr-cov-h">What it read</span>
          {(read.length > 1 ? read : readSaid.length ? readSaid : read).map((a) => (
            <span key={a} className="lsr-cov-i">
              <I.check size={12} className="lsr-ok" />
              {a}
            </span>
          ))}
          {missed.map((m) => (
            <span key={m} className="lsr-cov-i lsr-cov-miss">
              <I.ring size={12} />
              Didn't get to: {m.charAt(0).toLowerCase() + m.slice(1)}
            </span>
          ))}
        </div>
      )}
      <div className="lsr-foot">
        {toFix.length > 0 && (
          <button type="button" className="lc-btn l-focus" data-kind="accent" onClick={() => askToFix(toFix[0].id, scan.projectId)}>
            {toFix.length === 1 ? "Fix the double-checked one" : "Fix the worst double-checked one"}
          </button>
        )}
        <button type="button" className="lc-btn l-focus" data-kind="ghost" onClick={() => goSecurity({ kind: "findings", state: "open", scan: scan.id })}>
          Open in Problems
        </button>
        <span className="lc-grow" />
        {given.length > 0 && (
          <button type="button" className="lsr-answers l-focus" aria-expanded={answersOpen} onClick={() => setAnswersOpen(!answersOpen)}>
            {given.length === 1 ? "Your answer" : `Your ${given.length} answers`}, {answers?.saved ? `saved to ${answers.saved}` : "kept for when SECURITY.md is written"}
            <I.chevR size={12} className="lsr-answers-cv" />
          </button>
        )}
      </div>
      <Unfold open={answersOpen}>
        <dl className="lsr-qa">
          {given.map((l) => (
            <div key={l.question}>
              <dt>{l.question}</dt>
              <dd>
                {l.answer}
                {l.guess && <span className="lsr-guess"> · it was the scan's guess</span>}
              </dd>
            </div>
          ))}
        </dl>
      </Unfold>
    </section>
  );
}

/** A heading a tool's closing words may break into lists under: "#### What I read", or a short bold line of its own ("**What I did not get to**"). */
const HEADING = /^\s*(#{1,6}\s|\*\*[^*\n]{1,40}[^.*\n]\*\*\s*$)/m;
/** Words before the first heading, so the lists the result card already shows aren't said twice. */
const lead = (text: string) => {
  const h = HEADING.exec(text);
  return (h ? text.slice(0, h.index) : text).trim();
};

/**
  The tool's closing words, over the result card (board 6): who said them, then what it said last. The lists it may end
  with (what it read, what it didn't get to) are the card's to show, so the words stop where those headings start; when its
  last words are only those lists, its one sentence from the end of the scan, else what it said before them.
*/
function Closing({ work, scan, ended, reader }: { work: Item[]; scan: ScanRecord; ended?: Extract<SecurityItem, { type: "done" }>; reader: { name: string; mark?: MarkKind } }) {
  const said = work.filter((x): x is Extract<Item, { kind: "text" }> => x.kind === "text" && !x.streaming && Boolean(x.text.trim()));
  const text = lead(said.at(-1)?.text ?? "") || ended?.summary || scan.summary || (said.length > 1 ? lead(said.at(-2)!.text) : "");
  if (!text) return null;
  return (
    <div className="lsc-voice">
      <div className="lc-head">
        {reader.mark ? <ModelMark kind={reader.mark} size={16} /> : <I.cube size={16} />}
        <b>{reader.name}</b>
        <span className="lc-head-meta">· the scan</span>
      </div>
      <StreamedMarkdown className="lc-md" text={text} streaming={false} animate={false} />
    </div>
  );
}

/** One answer in the thread: the question, quiet, over what you answered. */
function Bubble({ pairs, meta }: { pairs: [string, string][]; meta: string }) {
  return (
    <div className="lsc-qa">
      <div className="lsc-qa-b">
        {pairs.map(([q, a]) => (
          <span key={q} className="lsc-qa-p">
            <span className="lsc-qq">{q}</span>
            <span className="lsc-aa">{a}</span>
          </span>
        ))}
      </div>
      <div className="lsc-bmeta">{meta}</div>
    </div>
  );
}

const SAVED = "saved to SECURITY.md, so the next scan won't ask";
/** "it was my guess" when every answer given was the scan's guess. */
const guessed = (it: QuestionItem, answers: Record<string, string>) => {
  const given = it.questions.filter((q) => answers[q.question] !== undefined);
  return given.length > 0 && given.every((q) => guessOf(q)?.label === answers[q.question]);
};

/** A scan's questions once answered or skipped: what you said stays in the thread. */
function Answered({ it }: { it: QuestionItem }) {
  const answers = it.answers ?? {};
  const pairs = it.questions.filter((q) => answers[q.question] !== undefined).map((q) => [q.question, answers[q.question]] as [string, string]);
  if (it.state === "expired") return <p className="lsc-qa-note">The scan stopped before you answered {plural(it.questions.length, "question")}.</p>;
  if (!pairs.length) return <p className="lsc-qa-note">You skipped {it.questions.length === 1 ? "the question" : `the ${it.questions.length} questions`}: the scan goes by its guesses and says so in each problem.</p>;
  const skipped = it.questions.length - pairs.length;
  const meta = it.questions.length === 1 ? ["Your answer", guessed(it, answers) && "it was my guess", SAVED] : [`Your answers to ${pairs.length} of ${it.questions.length} questions`, skipped > 0 && `${skipped} skipped`, guessed(it, answers) && "each was my guess", "saved to SECURITY.md"];
  return <Bubble pairs={pairs} meta={meta.filter(Boolean).join(" · ")} />;
}

/** The questions still on the card: the answers given so far stay in the thread as you go. */
function SoFar({ id }: { id: string }) {
  const { q, qs } = useContext(View);
  if (!q || q.id !== id) return null;
  const pairs = q.questions.filter((x) => qs.answers[x.question] !== undefined).map((x) => [x.question, qs.answers[x.question]] as [string, string]);
  return (
    <>
      {pairs.map(([question, a]) => {
        const it = q.questions.find((x) => x.question === question)!;
        return <Bubble key={question} pairs={[[question, a]]} meta={["Your answer", guessOf(it)?.label === a && "it was my guess", "goes to SECURITY.md, so the next scan won't ask"].filter(Boolean).join(" · ")} />;
      })}
    </>
  );
}

/** The double-check's model by its tool's name as Security says it ("Codex", never "Codex CLI"), from "<provider>:<model>". */
function useLookName(by: string | undefined) {
  const providers = useEngine((s) => s.providers);
  if (!by) return undefined;
  const { provider } = splitModel(by);
  const label = providers.find((p) => p.id === provider)?.label;
  return label ? toolName(label) : provider.charAt(0).toUpperCase() + provider.slice(1);
}

/**
  A problem the scan reported (the engine's "finding" line), as a row in the thread the moment it comes: how bad, what,
  where, and the double-check as it stands now. One already open or set aside as not a problem before isn't raised again:
  the result card and the panel list what was already known apart, so the thread shows nothing for it.
*/
function Reported({ ev }: { ev: Extract<SecurityItem, { type: "finding" }> }) {
  const { scan, findings } = useContext(View);
  if (ev.outcome === "already-open" || ev.outcome === "dismissed-before" || !ev.finding) return null;
  const f = findings.find((x) => x.id === ev.finding);
  const severity = f?.severity ?? ev.severity;
  const look = f?.look.state ?? "none";
  const waiting = look === "none" && Boolean(scan?.secondLook) && (scan?.looking || (scan?.state !== "done" && scan?.state !== "stopped" && scan?.state !== "failed"));
  const note = [placeOf(f ?? { file: ev.file, line: ev.line }), ev.outcome === "reopened" ? "found again after its fix" : "", waiting ? "waiting for the double-check" : ""].filter(Boolean).join(" · ");
  return (
    <button type="button" className="lsc-rw lsc-tl-rw l-focus" title={ev.why} onClick={() => goSecurity({ kind: "findings", finding: ev.finding, state: f?.state })}>
      <SevMark severity={severity} />
      <TwoLines title={f?.title ?? ev.title} note={note} />
      {look !== "none" && <Tag tone={look === "confirmed" ? "ok" : undefined}>{SECOND_LOOK_LABEL[look]}</Tag>}
    </button>
  );
}

/** Your answers to the scan's questions, as the engine took them (its "answers" line): each answer, and where it went. */
function Answers({ ev }: { ev: Extract<SecurityItem, { type: "answers" }> }) {
  const given = ev.lines.filter((l) => l.answer !== undefined);
  if (!given.length) return <p className="lsc-qa-note">You skipped {ev.asked === 1 ? "the question" : `the ${ev.asked} questions`}: the scan goes by its guesses and says so in each problem.</p>;
  const where = ev.saved ? `saved to ${ev.saved}` : "kept for when SECURITY.md is written";
  const meta = ev.asked === 1 ? ["Your answer", given[0].guess && "it was my guess", ev.saved ? `${where}, so the next scan won't ask` : where] : [`Your answers to ${ev.answered} of ${ev.asked} questions`, ev.skipped > 0 && `${ev.skipped} skipped`, where];
  return <Bubble pairs={given.map((l) => [l.question, l.answer!] as [string, string])} meta={meta.filter(Boolean).join(" · ")} />;
}

/**
  The double-check, as a second voice in the same thread (the engine's "look" line, the same item from running to done):
  another maker's model, Read only, saying which problem holds.
*/
function Voice({ ev }: { ev: Extract<SecurityItem, { type: "look" }> }) {
  const name = useLookName(ev.by) ?? "Another model";
  // Through lookText: a double-check saved before the plain words read in today's ("Not sure: the double-check didn't finish").
  const words = lookText({ words: ev.words?.trim() }) || ev.results.flatMap((r) => { const t = lookText({ words: r.words }); return t ? [t] : []; }).join(" ");
  return (
    <div className="lsc-voice">
      <div className="lc-head">
        {/* The tool's own mark, as the scan's closing words have theirs. */}
        <ModelMark kind={toolMark(ev.by)} size={16} />
        <b>{name}</b>
        {/* One meta line, as a Code turn's: which voice this is. Read only is the message box's to say. */}
        <span className="lc-head-meta">· the double-check</span>
      </div>
      {ev.state === "running" ? (
        <p className="lsc-voice-wait">
          {/* Its tool's logo is in the head right over this, and it is an agent: only the scan's own row has the mark that moves. */}
          <span>Reading what the scan found</span>
        </p>
      ) : ev.state === "failed" ? (
        <p className="lsc-voice-wait">The double-check didn't finish{ev.error ? `: ${ev.error}` : ""}. The problems stay "Not checked yet".</p>
      ) : (
        <div className="lc-md">
          <p>{words}</p>
        </div>
      )}
    </div>
  );
}

/* ---------- A fix (board F) ---------- */

/** A test file the fix added: in a tests folder, or named *.test.* / *.spec.*. */
const TEST_FILE = /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.[a-z0-9]+$/i;

/**
  A fix is the app's whole session view (Session.tsx) with Security's slot filled: the head says "Fix: <short>", the problem
  is pinned under it with where it is on the way, and once the work is done one card in the chat says it is ready to review.
  Old fix sessions keep their own title until their problem is known.
*/
function FixSession({ thread, sidebar, onSidebar }: { thread: Thread; sidebar: boolean; onSidebar: () => void }) {
  const listed = useSecurity("security.findings.list", { projectId: thread.projectId }, ["findings"]);
  const f = listed.data?.find((x) => x.id === thread.security?.finding);
  const slot: SessionSlot = {
    title: f ? fixName(f) : thread.title,
    className: "lsf-fix",
    pin: f ? <FixPin f={f} thread={thread} /> : undefined,
    end: (open) => (f ? <FixCard f={f} thread={thread} open={open} /> : null),
    draw: drawFix,
    placeholder: "Ask for changes, or say what else to fix",
  };
  return <Session thread={thread} sidebar={sidebar} onSidebar={onSidebar} onNewAgent={() => {}} onOpenSession={(id) => threadOf(getState(), id)?.security && goSecurity({ kind: "scan", threadId: id })} onRoutine={() => {}} slot={slot} />;
}

type Stage = "fixing" | "review" | "fixed" | "dismissed" | "stopped";
/**
  Where a fix is on the way. The problem's own state comes first: fixed (by this fix's pull request, or closed as fixed some
  other way) is Fixed, and marked not a problem is that, whatever the fix's session says; then the fix itself: working, ready
  to review, or stopped.
*/
function stageOf(f: SecurityFinding, thread: Thread): Stage {
  if (f.state === "fixed" || f.fix?.state === "merged") return "fixed";
  if (f.state === "dismissed") return "dismissed";
  if (thread.status === "running" || thread.status === "waiting") return "fixing";
  if (f.fix?.state === "ready") return "review";
  if (f.fix?.state === "stopped") return "stopped";
  return f.fix?.state === "working" ? "fixing" : "review";
}

/** Why a problem was marked not a problem, as the menu says it, with your note: "Not real: the id is checked upstream". */
const dismissedWhy = (f: SecurityFinding) => (f.dismissed ? `${DISMISS_LABEL[f.dismissed.reason]}${f.dismissed.note ? `: ${f.dismissed.note}` : ""}` : "");

/**
  The strip pinned under a fix's head (board F): the problem (how bad, its sentence, its file, See the problem) and Found ✓ →
  Fixing → Review → Fixed; a problem marked not a problem says so in the steps' place, since none of them is next.
*/
function FixPin({ f, thread }: { f: SecurityFinding; thread: Thread }) {
  const stage = stageOf(f, thread);
  const step = (name: string, state: "done" | "now" | "wait" | "stopped") => (
    <li className="lsf-stp" data-s={state} aria-current={state === "now" ? "step" : undefined}>
      {state === "done" ? <I.check size={12} /> : state === "now" ? <StateMark state={name === "Fixing" ? "working" : "needs"} size={12} /> : <I.ring size={12} />}
      {state === "stopped" ? `${name}: stopped` : name}
    </li>
  );
  return (
    <div className="lsf-pin" role="group" aria-label="The problem this fixes">
      <SevMark severity={f.severity} />
      <div className="lsf-pin-t">
        <div className="lsf-pin-title">{f.title}</div>
        <div className="lsf-pin-meta">
          {f.file && <span className="lsc-mono">{`${f.file}${f.line ? `:${f.line}` : ""}`}</span>}
          {f.file && <i className="lsc-dot" aria-hidden />}
          <button type="button" className="lsf-see l-focus" onClick={() => goSecurity({ kind: "findings", finding: f.id, state: f.state })}>
            See the problem
            <I.chevR size={12} />
          </button>
        </div>
      </div>
      {stage === "dismissed" ? (
        <p className="lsf-steps lsf-off" title={dismissedWhy(f) || undefined}>
          <I.ring size={12} />
          Marked not a problem
        </p>
      ) : (
        <ol className="lsf-steps" aria-label="Where this problem is">
          {step("Found", "done")}
          <li className="lsf-bar" aria-hidden />
          {step("Fixing", stage === "fixing" ? "now" : stage === "stopped" ? "stopped" : "done")}
          <li className="lsf-bar" aria-hidden />
          {step("Review", stage === "review" ? "now" : stage === "fixed" ? "done" : "wait")}
          <li className="lsf-bar" aria-hidden />
          {step("Fixed", stage === "fixed" ? "done" : "wait")}
        </ol>
      )}
    </div>
  );
}

/** A card at the end of a fix's chat: its round mark, its head and its line, and what to press, if anything. */
function FixState({ tone, mark, head, says, children }: { tone: "ok" | "warn" | "quiet"; mark: ReactNode; head: string; says: string; children?: ReactNode }) {
  return (
    // Marked while it says the fix is ready, so the session's other ways to commit step aside for its one next step (scan.css).
    <section className="lsr-card lsf-card" aria-label="Fix status" data-ready={tone === "warn" || undefined}>
      <div className="lsr-head">
        <span className="lsr-ic" data-tone={tone} aria-hidden>
          {mark}
        </span>
        <div className="lsr-head-t">
          <h3>{head}</h3>
          <p>{says}</p>
        </div>
      </div>
      {children && <div className="lsr-foot">{children}</div>}
    </section>
  );
}

/**
  The one card at the end of a fix's chat once its work is done (board F): "Fix ready to review", what changed in a line
  counted as the chat's change card counts it (every file once, the new tests among them), and its one next step. The pull
  request step (the Pull request panel) carries only what is committed, and says so when nothing is: so while the change is
  still to commit, the next step is Review and commit (the session's Changes, whose foot commits); once it is committed, it
  is Open a pull request, then Merge into main, with Review the change beside it. The problem closes as fixed when that pull
  request merges. A fix that changed nothing says so, a problem fixed or marked not a problem says that instead.
*/
function FixCard({ f, thread, open }: { f: SecurityFinding; thread: Thread; open: (tab: "changes" | "pr") => void }) {
  const cps = useItemsWhere(thread.id, isCheckpoint);
  const stage = stageOf(f, thread);
  if (stage === "fixing" || stage === "stopped") return null;
  const kept = checkpointsOf(cps ?? []).filter((c) => !c.reverted);
  const files = [...new Map(kept.flatMap((c) => c.files).map((x) => [x.path, x])).values()];
  const tests = files.filter((x) => x.status === "added" && TEST_FILE.test(x.path)).length;
  // What the tray's "N files to commit" counts too (Session.tsx): the files of the turns not committed yet.
  const toCommit = new Set(kept.filter((c) => !c.committed).flatMap((c) => c.files.map((x) => x.path))).size;
  if (stage === "fixed")
    return (
      <FixState tone="ok" mark={<I.check size={16} />} head="Fixed" says={f.fix?.state === "merged" ? "Its pull request was merged, so the problem is closed as fixed." : "The problem was closed as fixed another way, so this fix isn't needed. Nothing in your project changes unless you merge it."} />
    );
  if (stage === "dismissed")
    return (
      <FixState tone="quiet" mark={<I.ring size={14} />} head="Marked not a problem" says={`${dismissedWhy(f) ? `${dismissedWhy(f)}. ` : ""}This fix isn't needed any more. Nothing in your project changes unless you merge it.`} />
    );
  if (!files.length) return <FixState tone="quiet" mark={<I.ring size={14} />} head="Nothing to review yet" says="It finished without changing a file. Ask for changes below, or see the problem again." />;
  // "2 files changed, 1 of them a new test": every file once, as the chat's change card counts them; "in all" when more than
  // one turn changed some, so the last turn's card, which counts its own, can't seem to disagree.
  const turns = new Set(kept.filter((c) => c.files.length).map((c) => c.turn)).size;
  const changed = `${plural(files.length, "file")} changed${turns > 1 ? " in all" : ""}${tests ? `, ${tests === 1 ? "1 of them a new test" : `${tests} of them new tests`}` : ""}`;
  const prOpen = thread.pr && thread.pr.state === "OPEN";
  return (
    <FixState
      tone="warn"
      mark={<StateMark state="needs" size={12} />}
      head="Fix ready to review"
      says={toCommit ? `${changed}, in a separate copy. Commit ${toCommit === files.length ? (files.length === 1 ? "it" : "them") : "what's left"}, then open a pull request to merge it. Nothing in your project changes until you merge.` : `${changed}, committed in a separate copy. Nothing in your project changes until you merge it.`}
    >
      {toCommit ? (
        // The pull request carries only what's committed: the one next step is Changes, whose foot commits.
        <button type="button" className="lc-btn l-focus" data-kind="accent" onClick={() => open("changes")}>
          Review and commit
        </button>
      ) : (
        <>
          <button type="button" className="lc-btn l-focus" onClick={() => open("changes")}>
            Review the change
          </button>
          <button type="button" className="lc-btn l-focus" data-kind="accent" title="The Pull request panel: open a pull request, then merge it" onClick={() => open("pr")}>
            <I.merge size={14} />
            {prOpen ? "Merge into main" : "Open a pull request"}
          </button>
        </>
      )}
      <span className="lc-grow" />
      <span className="lsr-aside">or ask for changes below</span>
    </FixState>
  );
}

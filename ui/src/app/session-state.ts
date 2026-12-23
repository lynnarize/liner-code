/*
  How a session stands, read from the session alone: where it sits in the sidebar, whether it needs you, and the mark its row
  shows. One place for every face (Code's sidebar, Liner Design's rows, Liner Security's, the Dock and the menu bar), so
  they can't disagree. No React and no alias imports here, so plain Node can test it (engine/test/session-state.test.ts).
*/
import type { Thread } from "../../../contracts/src/index.ts";
import { familyOf, isEndpoint, planWord, PROBLEM_WORDS, splitModel } from "../../../contracts/src/index.ts";

export type Bucket = "pinned" | "needs" | "working" | "open" | "snoozed" | "settled";

/** The Reviewer blocked its change, and its agent asked nothing: it reads as finished, its mark fresh until you open it. */
export const reviewHeld = (t: Thread) => t.status === "waiting" && t.held === "review";

/**
  Where a session sits: Needs you and Working follow the agents; Pinned, Snoozed and Settled are
  yours. A session that needs nothing more from you stays open in its project until you settle
  it (or a rule you turned on does); new work there brings it back.
*/
export function bucketOf(t: Thread, now = Date.now()): Bucket {
  if (t.snoozedUntil && t.snoozedUntil > now) return "snoozed";
  if (t.done) return "settled";
  if (t.pinned) return "pinned";
  if (t.status === "running") return "working";
  // Files changed and not committed don't wait on you: committing is yours to do or not
  // (only what asks, fails or hasn't been seen is marked).
  const needs = (t.status === "waiting" && !reviewHeld(t)) || failed(t) || t.status === "limited" || (t.unread && !waitsForLine(t)) || t.turns === 0;
  // Agents it sent still at work in the background: it works, though its turn has ended.
  return needs ? "needs" : t.agentsAtWork ? "working" : "open";
}

/**
  Waits on you, wherever you keep it: a pinned session or one in your groups as well, the way the
  Dock's count takes it (App). Snoozed and settled ones are put away, so they don't.
*/
export const waitsOnYou = (t: Thread, now = Date.now()) => bucketOf(t.pinned ? { ...t, pinned: false } : t, now) === "needs";
/** Cut as the internet went (TurnProblem.waits): it goes on by itself, so it is no failure and asks nothing of you. */
export const waitsForLine = (t: Thread) => t.status === "error" && Boolean(t.problem?.waits);
/** Ran into a problem that stays until someone does something. */
const failed = (t: Thread) => t.status === "error" && !waitsForLine(t);
/** Asks you something: it waits on your answer, ran into a problem, or hit its plan's limit. A Reviewer block isn't asking (reviewHeld). */
export const asksYou = (t: Thread) => (t.status === "waiting" && !reviewHeld(t)) || failed(t) || t.status === "limited";
/**
  Needs you, the same everywhere: the sidebar's live cards and Next session that needs you (the pill, the status headings,
  the Dock's count and the menu bar item count only what asks: statusKind). It asks you something, or it finished and you haven't
  read it. Not one that hasn't started, nor one put away (archived, snoozed, settled); a pinned one or
  one in your groups does. One answered while you were away whose agents still work is working until they're done.
*/
export const needsYou = (t: Thread, now = Date.now()) => !t.archived && t.turns > 0 && waitsOnYou(t, now) && (asksYou(t) || !t.agentsAtWork);
/**
  A question you have seen and left open: it waits on your answer, and you have opened the session since it began to (the
  engine marks a session unread as it starts waiting, and opening it clears that). Grey once seen (the owner's ruling): its
  amber goes, its row says what it waits for in plain grey, and it draws no mark at all (markStateOf's "seen"), never the done
  tick, since it still waits. It still Needs you (needsYou), and it is no longer news (newsForYou). A problem or a plan's limit
  isn't a question: those keep their colour.
  `looking`: it is the open session in a focused window. It is being looked at, so it is seen already, though the engine's
  unread mark (set as it starts waiting) is still on its way to being cleared; without this its row would flash amber.
*/
export const seenAsk = (t: Thread, looking = false) => t.status === "waiting" && !reviewHeld(t) && (!t.unread || looking);
/**
  Needs you and is news to you: what a folded project's sign shows in amber. The session you are
  looking at (`looking`, as seenAsk) is news only for what looking doesn't clear: a problem, or its plan's limit.
*/
export const newsForYou = (t: Thread, now = Date.now(), looking = false) => needsYou(t, now) && (looking ? t.status === "error" || t.status === "limited" : !seenAsk(t));

/** How a row stands, as its mark shows it. */
export type SideState = "working" | "needs" | "limited" | "error" | "done" | "new";

export type StatusKind = "needs" | "working" | "done";

/** Heard from within this long, another computer that reports here is awake (contracts/src/computers.ts): it pushes or asks for its inbox well inside it. */
export const AWAKE_MS = 2 * 60_000;
export const isAwake = (c: { seenAt?: number } | undefined, now = Date.now()) => Boolean(c?.seenAt && now - c.seenAt < AWAKE_MS);
/**
  Whether a session mirrored from another computer (Thread.remote) has that computer asleep now, so what its mirror last said
  (running) is not live: told by the app's store, which holds the computers (engine.ts whenAsleep); never for one of this Mac's.
*/
let asleepTest: (t: Thread) => boolean = () => false;
export const whenAsleep = (test: (t: Thread) => boolean) => void (asleepTest = test);
export const asleepNow = (t: Thread) => Boolean(t.remote) && asleepTest(t);

/** Works now, as By status, a folder and the top pill count it: its turn runs, or agents it sent still work and it asks you nothing; never a mirror whose computer sleeps. */
export const worksNow = (t: Thread) => !asleepNow(t) && (t.status === "running" || (!asksYou(t) && Boolean(t.agentsAtWork)));
/**
  Which of By status's three a session sits under: Needs you (needsYou and it asks you something: a question, an approval,
  a problem or its plan's limit), else Working (worksNow), else Finished, where a finished session you haven't read leads
  (its fresh mark says it is new). The sidebar's status headings, the Sessions heading's pill ("2 need you"), the Dock's count
  and the menu bar item all take this, so the same sessions are counted the same everywhere: news is not a need (the owner,
  2026-12-04, after the pill said "7 waiting" over two questions).
*/
export const statusKind = (t: Thread, now = Date.now()): StatusKind => (needsYou(t, now) && asksYou(t) ? "needs" : worksNow(t) ? "working" : "done");

/** The mark a session's row shows. `busy`: it works now (its turn runs, or agents it sent still do). A session not started yet is "new". */
export const sideStateOf = (t: Thread, busy = t.status === "running"): SideState =>
  busy ? "working" : waitsForLine(t) ? "done" : t.status === "error" ? "error" : t.status === "limited" ? "limited" : reviewHeld(t) ? "done" : t.status === "waiting" ? "needs" : t.turns === 0 ? "new" : "done";

/**
  The state mark's states (icons.tsx StateMark): the one mark for how a session, turn, agent, step, scan, design, add-on build or
  pull request stands, wherever that is shown. Needs is a session that waits on you and you haven't opened since it began to;
  seen is one that still waits and you have seen, which draws nothing (StateMark), named "Waits for your answer"; fresh is
  finished and not opened yet; done is finished and seen, and never a session that still waits; stopped is one whose last
  turn was stopped before it finished (Thread.stopped); pr, checks, ready and merged are its pull request's.
*/
export type MarkState = "working" | "needs" | "seen" | "fresh" | "done" | "new" | "pr" | "checks" | "ready" | "merged" | "problem" | "limit" | "stopped";

/**
  A finished session you have opened says nothing at its row's end: its tick (an answer, or work ready for you) went with your
  opening it (the owner, 2026-12-23), and the words under its title still say what is left. A blue dot stands there until then.
*/
export const saysNothing = (mark: MarkState) => mark === "done" || mark === "ready";

/** A row's state as the mark draws it. */
export const MARK_OF: Record<SideState, MarkState> = { working: "working", needs: "needs", limited: "limit", error: "problem", done: "done", new: "new" };

/** How a pull request's checks stand: the session carries it (Thread.pr.checks) as of the app's last read of the pull request. */
export type ChecksState = "running" | "passed" | "failed";

/**
  The mark a session shows, from the session alone. `busy` and `looking` as sideStateOf and seenAsk take them; `checks` is its pull
  request's checks, the session's own (Thread.pr.checks) unless the caller knows better. What asks something of you comes first:
  amber until you have seen it, then "seen", which draws nothing (never done's tick: it still waits); then a turn that was
  stopped, its own grey mark whether or not you have opened it (the owner, 2026-12-04), wherever its words say Stopped
  (SideList.tsx rowWords: no pull request and no files left to review, which its words say first); then news you haven't
  opened, then where its pull request stands; a closed one says nothing, so the session reads as finished.
*/
export function markStateOf(t: Thread, o: { busy?: boolean; looking?: boolean; checks?: ChecksState } = {}): MarkState {
  const side = sideStateOf(t, o.busy ?? t.status === "running");
  if (side === "needs") return seenAsk(t, o.looking) ? "seen" : "needs";
  if (side !== "done" && side !== "new") return MARK_OF[side];
  if (t.stopped && side === "done" && !t.pr && !t.toReview) return "stopped";
  if (t.unread && !o.looking) return "fresh";
  const pr = t.pr?.state.toUpperCase();
  const checks = o.checks ?? t.pr?.checks?.state;
  if (pr === "MERGED") return "merged";
  if (pr === "OPEN") return checks === "running" ? "checks" : checks === "failed" ? "problem" : checks === "passed" ? "ready" : "pr";
  return side;
}

/** The mark's words for a screen reader where MARK_WORD's would mislead: a pull request whose checks failed is a problem, but not one the agent ran into. */
export const markLabelOf = (t: Thread, mark: MarkState) => (mark === "problem" && t.status !== "error" && t.pr?.checks?.state === "failed" ? "Checks failed" : undefined);

/** What a session waits on you for, in its own words (Thread.asking, set by the engine), or the plain words for a session saved before it. */
export const askWords = (t: Thread) => t.asking?.text || "Waits for your answer";

/** Whether a session runs on something billed by use, with no plan to run out of: an API endpoint, or a model OpenCode runs on a key. */
export const noPlan = (t: Pick<Thread, "agent">) => {
  if (!t.agent.startsWith("@")) return false;
  const { provider } = splitModel(t.agent.slice(1));
  return (isEndpoint(provider) || familyOf(provider) === "opencode") && planWord(t.agent) === undefined;
};
/** "Hit its plan's limit", or its model's where there is no plan; what a face adds after it is its own. */
export const limitWords = (t: Pick<Thread, "agent">) => (noPlan(t) ? "Hit its model's limit" : "Hit its plan's limit");

/**
  How a session's last turn ended badly, in its row's words (SideList.tsx rowWords) and only when it did: a problem says its kind
  ("Stopped: the network failed", red), else the plain words when the tool gave no reason; a limit says when it reopens, or, on a
  headless computer that tries again by itself (Thread.retry), which try is next and when, or that it gave up; a turn that
  came back empty (Thread.emptyTurns) asks whether the model is throttled (amber), since its row would otherwise read Finished.
  `at` writes a time as the row does (model.ts clock). Each fits a row at the sidebar's usual width (about 200px of 12px text):
  the row's amber mark already says it's the plan's limit, so the words go to the try.
*/
export function endWords(t: Thread, at: (ms: number) => string): { text: string; tone?: "danger" | "warn" } | undefined {
  if (t.status === "error") {
    if (waitsForLine(t)) return { text: "Waits for the internet" };
    const kind = t.problem && PROBLEM_WORDS[t.problem.kind];
    return { text: kind ? `Stopped: ${kind}` : "Ran into a problem", tone: "danger" };
  }
  if (t.status === "limited") {
    const r = t.retry;
    if (r?.gaveUp) return { text: `Limit hit, gave up after ${r.of} ${r.of === 1 ? "try" : "tries"}`, tone: "warn" };
    if (r) return { text: `Limit hit, try ${r.n} of ${r.of} at ${at(r.at)}`, tone: "warn" };
    // A model with no plan (an API endpoint's) hits its own limit (contracts/bot-models.ts planWord).
    return { text: `${limitWords(t)}${t.limit?.until ? `, back at ${at(t.limit.until)}` : ""}`, tone: "warn" };
  }
  if (t.status !== "running" && (t.emptyTurns ?? 0) > 0) return { text: "Came back empty: throttled?", tone: "warn" };
  return undefined;
}

/** How a row colours its pull request's number: green open or ready, purple merged, red when its checks failed, grey while they run or once it's closed. */
export type PrTone = "open" | "merged" | "bad" | "checks" | "closed";
/** A session's pull request as its row says it: the words for its second line, their tone, and its number's colour. */
export function prSaid(pr: NonNullable<Thread["pr"]>): { text: string; tone?: "danger"; num: PrTone } {
  const s = pr.state.toUpperCase();
  if (s === "MERGED") return { text: "Merged", num: "merged" };
  if (s === "CLOSED") return { text: "PR closed", num: "closed" };
  const c = pr.checks;
  if (c?.state === "running") return { text: "Checks running", num: "checks" };
  if (c?.state === "failed") return { text: c.failed ? `${c.failed} ${c.failed === 1 ? "check" : "checks"} failed` : "Checks failed", tone: "danger", num: "bad" };
  if (c?.state === "passed") return { text: "Ready to merge", num: "open" };
  return { text: "PR open", num: "open" };
}

/**
  A pull request as Code's rows say it on their state line (2026-11-28): its number first, then how it
  stands, "#131 open, checks passed", in the colour prSaid gives its number.
*/
export function prLine(pr: NonNullable<Thread["pr"]>): string {
  const s = pr.state.toUpperCase();
  if (s === "MERGED") return `#${pr.number} merged`;
  if (s === "CLOSED") return `#${pr.number} closed`;
  const c = pr.checks;
  if (c?.state === "running") return `#${pr.number} open, checks running`;
  if (c?.state === "failed") return `#${pr.number} open, ${c.failed ? `${c.failed} ${c.failed === 1 ? "check" : "checks"} failed` : "checks failed"}`;
  if (c?.state === "passed") return `#${pr.number} open, checks passed`;
  return `#${pr.number} open`;
}

/**
  Whether Code's sidebar draws a session's row as live (its title in full ink, its state line in its state's colour) or finished
  (the title in the second ink, the words grey): colour alone, never the row's height (three-line shapes, 2026-11-28). Live: it works (`busy`: its turn runs or agents it sent still do), waits on you,
  hit a limit, ran into a problem, the Reviewer blocked it, it finished and you haven't opened it (`looking` clears that for the
  open session in a focused window, as markStateOf does), it is snoozed with a line that says when it wakes, or it has files to
  review or a pull request that is open (checks running, passed or failed). Quiet: finished and read, not started, a merged or
  closed pull request, and anything archived, whose words would be old news. Its words follow rowWords' order, so a merged pull
  request is quiet even with files left over.
*/
export function liveRow(t: Thread, o: { busy: boolean; snoozed?: boolean; looking?: boolean }): boolean {
  if (t.archived) return false;
  if (o.busy) return true;
  if (reviewHeld(t) || t.status === "waiting" || t.status === "error" || t.status === "limited") return true;
  // A turn that came back empty says so in amber (endWords), so it isn't a quiet Finished.
  if ((t.emptyTurns ?? 0) > 0) return true;
  if (o.snoozed && (t.wake || t.snoozedUntil)) return true;
  if (t.turns === 0) return false;
  if (t.unread && !o.looking) return true;
  if (t.pr) return t.pr.state.toUpperCase() === "OPEN";
  return (t.toReview ?? 0) > 0;
}

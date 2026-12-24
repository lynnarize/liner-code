/*
  The parts the lists beside the rail share (Code's sessions, Liner Design's designs, Liner Security's scans and fixes), so
  they read as one: the arrows that walk a list, the sign at a session's row's end, and what a session says it is doing. The
  row itself and a folder's label are SideCards.tsx, and what they decide is side-folders.ts.
  Styles: app.css, the blocks "The lists beside the rail" (class prefix lc-sb-).
*/
import { useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import type { Thread } from "@contracts";
import { I, MARK_WORD, StateMark, type MarkKind } from "./icons";
import { clock, plural } from "./model";
import { asleepNow, askWords, endWords, markLabelOf, markStateOf, prSaid, reviewHeld, saysNothing, worksNow, type MarkState, type SideState } from "./session-state";
import { snoozeWords } from "./snooze.ts";

/**
  ↑ and ↓ in every face's list (.lc-sl-list): from a row or a folder's header to the next one as they
  show, so a folded folder is reached and opened from the keyboard too. A handler of the row's own
  that took the key first (it prevented it) has the say. Every stop is marked .lc-sb-stop.
*/
export function listArrows(e: KeyboardEvent<HTMLElement>) {
  if (e.defaultPrevented || e.target !== e.currentTarget || e.metaKey || e.ctrlKey || e.altKey || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
  const stops = [...(e.currentTarget.closest(".lc-sl-list")?.querySelectorAll<HTMLElement>(".lc-sb-stop") ?? [])];
  const to = stops[stops.indexOf(e.currentTarget) + (e.key === "ArrowDown" ? 1 : -1)];
  e.preventDefault();
  to?.focus();
}

export type { SideState } from "./session-state";

/**
  Whether this window is focused. The open session in a focused window is being looked at, so every face's list draws it as
  seen (session-state.ts, seenAsk and newsForYou), with no amber in its row, its folder or the pill.
*/
export function useWindowFocused() {
  return useSyncExternalStore(
    (f) => {
      window.addEventListener("focus", f);
      window.addEventListener("blur", f);
      return () => {
        window.removeEventListener("focus", f);
        window.removeEventListener("blur", f);
      };
    },
    () => document.hasFocus(),
  );
}

/**
  A row's mark, in the 24px column: the state mark (icons.tsx StateMark) for how it stands. `state` is
  a mark's state or a row's (session-state.ts SideState: limited and error draw as limit and
  problem). Each keeps its words for a screen reader (`label` says something else, as a folded
  folder's "One of its sessions is working"). A working mark is never tinted by its model (SPEC rule 7):
  `tint` and `brand` are taken for the other states only, so callers need not tell them apart.
*/
export function SideMark({ state, tint, brand, label, size, still }: { state: SideState | MarkState; tint?: string; brand?: MarkKind; label?: string; size?: number; still?: boolean }) {
  const s: MarkState = state === "limited" ? "limit" : state === "error" ? "problem" : state;
  const working = s === "working";
  // `still`: Working held (icons.tsx StateMark), where another mark of the same session is the one that moves.
  return <StateMark state={s} size={size} tint={working ? undefined : tint} brand={working ? undefined : brand} label={label ?? MARK_WORD[s]} still={still} />;
}

/** The glyph each resting state wears at a row's end; working is the moving mark, and unread is the dot a new message has. */
const SIGN: Partial<Record<MarkState, (p: { size?: number }) => ReactNode>> = {
  needs: I.hand,
  seen: I.hand,
  done: I.check,
  new: I.ring,
  pr: I.pr,
  checks: I.pr,
  ready: I.settle,
  merged: I.merge,
  problem: I.alert,
  limit: I.clock,
  stopped: I.stopped,
};
/**
  How a session stands, at its row's end, in every list of sessions: three squares running while it works, a hand in amber while it
  asks you (in grey once you have seen it), a blue dot for an answer you haven't opened, a ringed tick for work that is ready,
  the merge mark for what landed, a tick for an answer, and a warning, a clock or a square for one that failed, hit its plan's
  limit or was stopped. The shape says it as well as the colour. `ready`: changes are left for you, so a finished one is ready
  rather than answered. `still`: it works, and another mark of the same session is the one that moves.
*/
export function SideSign({ state, ready, label, size = 16, still }: { state: MarkState; ready?: boolean; label?: string; size?: number; still?: boolean }) {
  const s: MarkState = ready && state === "done" ? "ready" : state;
  const word = label ?? (ready && state === "done" ? "Ready for you" : MARK_WORD[s]);
  if (s === "working") return <StateMark state="working" size={size - 2} label={word} still={still} />;
  const Icon = SIGN[s];
  return (
    <span className="lc-sign" data-s={s} role="img" aria-label={word} title={word}>
      {Icon ? <Icon size={size} /> : <i />}
    </span>
  );
}

/**
  A session's mark where it is listed outside the lists beside the rail (⌘K's sessions): the sign its row there ends with, so one
  session never reads two ways.
*/
export function SessionMark({ t }: { t: Thread }) {
  const busy = worksNow(t);
  const mark = markStateOf(t, { busy });
  if (saysNothing(mark)) return null;
  return <SideSign state={mark} ready={(t.toReview ?? 0) > 0} label={markLabelOf(t, mark)} />;
}

/**
  A session's second line, the same in every list: what it is doing while it works
  (the engine's Thread.doing, the agents it sent after it), else how it stands or ended, the first
  that applies: the Reviewer's block, what it waits on you for in its own words (askWords: amber
  until you open it, then plain grey: `seenQ`), a problem, its plan's limit or a turn that came back empty (endWords), a snooze, not started, its pull request
  (prSaid), changes left to review (a step darker), else Stopped for a turn that was stopped (in grey, as Crew's agents say
  it) or Finished. The time is the row's own (at
  the title's end, or the second line's end in Code), so it is never said here. `asks`: the words are its question, which matters
  more than where it is (a row's `where` steps aside for it).
*/
export function rowWords(t: Thread, o: { busy: boolean; agents?: number; seenQ?: boolean; snoozed?: boolean; now?: number }): { text: string; tone?: "warn" | "danger" | "strong"; asks?: boolean; pr?: boolean } {
  // A mirror that last said it was working, on a computer asleep now: it isn't working, and it hasn't finished either.
  if (t.status === "running" && asleepNow(t)) return { text: "Asleep" };
  const agents = o.agents ?? 0;
  if (o.busy) {
    // The engine's own line for sending agents ("Sending an agent", its English): only how many are at work, not the same word twice.
    if (agents > 0 && t.status === "running" && t.doing?.text.startsWith("Sending an agent")) return { text: `${plural(agents, "agent")} working` };
    const doing = t.status === "running" ? t.doing?.text || "Working" : "Working";
    return { text: agents > 0 ? `${doing} · ${plural(agents, "agent")}` : doing };
  }
  if (reviewHeld(t)) return { text: "Reviewer blocked it" };
  if (t.status === "waiting") return { text: askWords(t), tone: o.seenQ ? undefined : "warn", asks: true };
  const ended = endWords(t, (at) => clock(at, o.now));
  if (ended) return ended;
  if (o.snoozed) {
    if (t.wake) return { text: t.wake.kind === "checks" ? `Until #${t.wake.pr}'s checks finish` : `Until a reply on #${t.wake.pr}` };
    if (t.snoozedUntil) return { text: snoozeWords(t.snoozedUntil, (at) => clock(at, o.now)) };
  }
  if (t.turns === 0) return { text: "Not started" };
  if (t.pr) {
    const pr = prSaid(t.pr);
    // `pr`: the words are its pull request's, so Code's rows say them with its number and mark (session-state.ts prLine).
    return { text: pr.text, tone: pr.tone, pr: true };
  }
  if ((t.toReview ?? 0) > 0) return { text: `${plural(t.toReview!, "file")} to review`, tone: "strong" };
  return { text: t.stopped ? "Stopped" : "Finished" };
}

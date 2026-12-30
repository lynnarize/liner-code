/*
  Pull requests, from the GitHub CLI. The Pull request surface is the PR card (PrCard.tsx) on
  this session's branch, in the panel's one frame: your commits, what reached the base beside
  them, each clash with its two lines, the checks, and Squash and merge once it's ready.
  A real agent drives it (see sessionPrAgent), with Liner's PR flow's events.
  Its head's "#N ⌄" picks among the project's pull requests (pr-pick.ts), this session's on top:
  a picked one shows what it waits on, with its actions in the foot. This was the Linked pull
  requests surface, which went into the picker on 2026-11-25; its key opens the picker.
  Asking for a pull request in the chat ("create pr", /pr) puts the same card in the conversation.
  There it runs the project's tests on this Mac before anything is pushed: a check on the card,
  the usual request first when the session asks first, and the output in a console under it.
*/
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { canFollow, PR_TEST_TOOL, WRITER_CANCELLED, type Item, type PrInfo, type PrPicture, type Thread } from "@contracts";
import type { PrAgent, PrCheck, PrCommit, PrConflict, PrEvent, PrStage } from "@liner/pro/pr-flow/pr-flow";
import { toast } from "@liner/components/toast/toast";
import { bridge, ghInstall } from "./bridge";
import { getState, isCheckpoint, rpc, saidBy, subscribe, useEngine, useItemsWhere } from "./engine";
import { I, ModelMark, StepMark } from "./icons";
import { tr } from "./lang.ts";
import { andList as names } from "./list-words";
import { computerOf } from "./mirror";
import { agentOf, checkpointsOf, duration, markOf, plural, sumLines } from "./model";
import { PrCard } from "./PrCard";
import { PrOverview, type OverFact } from "./PrOver";
import { branchFact, branchFactOfPr, checksFact, checksOfCard, checksOfPr, firstParagraph, reviewerFact, type OverCheck, type Tone } from "./pr-over.ts";
import "./pr-over.css";
import { SurfaceNote } from "./Surfaces";
import { Lines, MenuFind, MenuNone, MenuScroll, PanelHead, Pop, Row, Sep } from "./ui";
import { PANE_PICK, PaneBody, PaneButton, PaneCheck, PaneFoot, PaneHead, PaneRow, PaneSection, PaneTool, PaneWords } from "./Pane";
import { onPicker, pickerLists, prActions, prWord, takePicker } from "./pr-pick";
import { gitAgo } from "./when.ts";
import * as os from "./os";

/** "failed": the question itself failed, which says nothing about the project. */
type Gh = "ready" | "missing" | "signed-out" | "no-remote" | "failed";

/**
  Why there are no pull requests to show, in the one empty state, with at most one thing to press. With nothing to show
  the surface has no bar (board 4 topic 4), so Look again (`onRetry`) is the note's own button, in the panel as in the chat.
*/
function GhNote({ gh, detail, onRetry, there }: { gh: Gh; detail?: string; onRetry?: () => void; /** The computer that asked, where it isn't this one: its GitHub CLI is set up there. */ there?: string }) {
  const again = (words = "Look again") => onRetry && <PaneButton onClick={onRetry}>{words}</PaneButton>;
  if (there && (gh === "missing" || gh === "signed-out"))
    return (
      <SurfaceNote icon={<I.pr size={20} />} title={gh === "missing" ? `${there} needs the GitHub CLI` : `Sign in to GitHub on ${there}`} action={again()}>
        {gh === "missing" ? <>Install <span className="lc-code">gh</span> there, then run <span className="lc-code">gh auth login</span>.</> : <>Run <span className="lc-code">gh auth login</span> there.</>}
      </SurfaceNote>
    );
  if (gh === "missing")
    return (
      <SurfaceNote
        icon={<I.pr size={20} />}
        title="Pull requests need the GitHub CLI"
        action={
          <span className="lc-noproj-acts">
            {again()}
            <PaneButton ink onClick={() => bridge.runInTerminal(ghInstall())}>
              Install it in Terminal
            </PaneButton>
          </span>
        }
      >
        Liner Code reads and opens pull requests through <span className="lc-code">gh</span>, signed in as you.
      </SurfaceNote>
    );
  if (gh === "signed-out")
    return (
      <SurfaceNote
        icon={<I.pr size={20} />}
        title="Sign in to GitHub first"
        action={
          <span className="lc-noproj-acts">
            {again("I've signed in")}
            <PaneButton ink onClick={() => bridge.runInTerminal("gh auth login")}>
              Sign in in Terminal
            </PaneButton>
          </span>
        }
      >
        {tr(detail) ?? "The GitHub CLI is installed but not signed in."}
      </SurfaceNote>
    );
  if (gh === "failed")
    return (
      <SurfaceNote icon={<I.pr size={20} />} title="GitHub didn't answer" action={again()}>
        {tr(detail)}
      </SurfaceNote>
    );
  return (
    <SurfaceNote icon={<I.pr size={20} />} title="This project has no GitHub remote" action={again()}>
      Push it to GitHub first, with <span className="lc-code">gh repo create</span> or a remote of your own. Then its pull requests show here.
    </SurfaceNote>
  );
}

const CHECK: Record<PrInfo["checks"][number]["state"], PrCheck["state"]> = { pass: "passed", fail: "failed", pending: "running", skipped: "passed" };
// Stopped already (Stop pressed while a step was being asked): its abort has been and gone, so it ends here.
const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException("Stopped", "AbortError"));
    const stop = () => (window.clearTimeout(t), reject(new DOMException("Stopped", "AbortError")));
    const t = window.setTimeout(() => (signal.removeEventListener("abort", stop), resolve()), ms);
    signal.addEventListener("abort", stop, { once: true });
  });
/** The session's reviews, for the Overview's Reviewer card: only they, so the surface doesn't redraw with every word of a reply. */
const isReview = (it: Item) => it.kind === "review";

type Emit = (e: PrEvent) => void;
type Tool = Extract<Item, { kind: "tool" }>;

/** Keeps the card's own check, the tests on this Mac, ahead of the ones GitHub reports. */
function localCheck() {
  let local: PrCheck | null = null;
  let rest: PrCheck[] = [];
  let raw: Emit | null = null;
  const show = () => raw?.({ type: "checks", checks: local ? [local, ...rest] : rest });
  return {
    wrap: (emit: Emit): Emit => {
      raw = emit;
      return (e) => (e.type === "checks" ? ((rest = e.checks), show()) : emit(e));
    },
    set: (c: PrCheck | null) => ((local = c), show()),
  };
}

const untilStopped = <T,>(p: Promise<T>, signal: AbortSignal) =>
  new Promise<T>((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException("Stopped", "AbortError"));
    const stop = () => reject(new DOMException("Stopped", "AbortError"));
    signal.addEventListener("abort", stop, { once: true });
    void p.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });

/**
  The project's tests on this Mac, before anything is pushed. The check follows what the engine
  puts in the card's turn (the request, then the run); false when they failed or were stopped,
  and the card says why. Leaving the card doesn't stop them: opening it again waits for that run.
*/
async function testFirst(o: { threadId: string; itemId: string; agentName: string }, emit: Emit, signal: AbortSignal, set: (c: PrCheck | null) => void) {
  const label = `On ${os.here}`;
  let said = "";
  const say = (text: string) => text !== said && (emit({ type: "status", text }), (said = text));
  say("Finding the project's tests");
  let state = "";
  const follow = () => {
    const items = getState().items[o.threadId] ?? [];
    const ask = items.find((x) => x.kind === "approval" && x.tool === PR_TEST_TOOL && x.state === "asking");
    const run = items.findLast((x) => x.kind === "tool" && x.tool === PR_TEST_TOOL && x.status === "running");
    const now = ask ? "ask" : run ? "run" : state;
    if (now === state) return;
    state = now;
    if (ask?.kind === "approval") {
      set({ id: "local", label, state: "queued", result: "Needs your OK" });
      say(`Waiting for you to allow ${ask.title.replace(/^Run /, "")}`);
    } else if (run?.kind === "tool") {
      set({ id: "local", label, state: "running" });
      say(`Running ${run.input ?? "the tests"} on ${os.here}`);
    }
  };
  const stop = subscribe(follow);
  try {
    follow();
    const r = await untilStopped(rpc("pr.test", { threadId: o.threadId, itemId: o.itemId }), signal);
    const detail = r.command ? `${r.command} · ${r.summary}${r.seconds ? ` · ${duration(r.seconds)}` : ""}` : undefined;
    if (r.state === "passed") {
      set({ id: "local", label, state: "passed", result: r.summary, detail });
      say(`${r.command} passed on ${os.here}`);
      return true;
    }
    if (r.state === "failed") {
      // The tile is narrow: what failed; the note says the rest.
      set({ id: "local", label, state: "failed", result: tr(r.summary, "PrTestResult.summary").split(",")[0], detail });
      emit({ type: "message", text: `\`${r.command}\` failed on ${os.here}: ${r.summary}. Nothing was pushed. ${o.agentName} can fix it; then open it again.` });
      emit({ type: "status", text: "" });
      emit({ type: "stage", stage: "idle" });
      return false;
    }
    set(null);
    if (r.summary === "Stopped") {
      emit({ type: "message", text: "The tests were stopped, so nothing was pushed." });
      emit({ type: "status", text: "" });
      emit({ type: "stage", stage: "idle" });
      return false;
    }
    say(r.summary === "You said no" ? `You said no to ${r.command}, so it goes up untested` : `No tests to run on ${os.here}`);
    return true;
  } finally {
    stop();
  }
}

/**
  The agent behind the card: it opens the pull request from this branch (writing its text when
  you haven't), watches the checks, shows what reached the base and where it clashes, sends
  the session's agent to bring the base in, and merges. Each step reports to the card.
*/
function sessionPrAgent(o: { thread: Thread; agentName: string; fields: () => { title: string; body: string; draft: boolean } | null; seen: () => boolean; onChange: () => void; itemId?: string }): PrAgent {
  const threadId = o.thread.id;
  const local = localCheck();
  let last: PrPicture | null = null;
  let number = 0;
  /** Looks in a row with no pull request, after one was seen. */
  let empty = 0;
  const look = async (emit: (e: PrEvent) => void) => {
    const [st, pic] = await Promise.all([rpc("pr.status", { threadId }), rpc("pr.picture", { threadId })]);
    last = pic;
    const mine: PrCommit[] = (st.pr?.commits.length ? st.pr.commits : pic.branchCommits).map((c) => ({ id: c.sha, title: c.title, lane: "branch", hash: c.sha.slice(0, 7) }));
    const theirs: PrCommit[] = pic.baseCommits.map((c) => ({ id: `base-${c.sha}`, title: c.title, lane: "base", hash: c.sha, who: c.who, when: gitAgo(c.when) }));
    emit({ type: "commits", commits: [...mine, ...theirs] });
    return { st, pic };
  };
  const moved = (pic: PrPicture) => (pic.baseCommits.length ? `\`${pic.base}\` moved on while ${o.agentName} worked: ${names([...new Set(pic.baseCommits.map((c) => c.who))].slice(0, 3))} landed ${plural(pic.baseCommits.length, "commit")}` : "");
  // Until it's your turn again: every check settled, a clash with the base, or merged.
  const watch = async (emit: (e: PrEvent) => void, signal: AbortSignal) => {
    let said = "";
    const say = (text: string) => text !== said && (emit({ type: "message", text }), (said = text));
    let seenOnce = false;
    for (;;) {
      // One failed look at GitHub (the network, a slow gh) doesn't end the watch; the first says why, by failing the step.
      let got: Awaited<ReturnType<typeof look>>;
      try {
        got = await look(emit);
      } catch (e) {
        if ((e as Error).name === "AbortError" || !seenOnce) throw e;
        await pause(o.seen() ? 8000 : 25000, signal);
        continue;
      }
      seenOnce = true;
      const { st, pic } = got;
      const pr = st.pr;
      if (!pr) {
        // gh answering nothing for a pull request already seen is gh, not the pull request.
        // A few in a row is the session on another branch now, and there's nothing left to watch.
        if (number && ++empty <= 5) {
          await pause(o.seen() ? 8000 : 25000, signal);
          continue;
        }
        emit({ type: "stage", stage: "idle" });
        return;
      }
      empty = 0;
      number = pr.number;
      emit({ type: "pr", number: pr.number, url: pr.url });
      // Two runs can share a name (one workflow on push and on pull_request): each keeps a row of its own.
      emit({ type: "checks", checks: pr.checks.map((c, i) => ({ id: `${i}:${c.name}`, label: c.name, state: CHECK[c.state], result: c.state === "skipped" ? "Skipped" : undefined })) });
      if (pr.state === "MERGED") {
        say(`Merged into \`${pr.base}\`.`);
        emit({ type: "status", text: `Merged into ${pr.base}` });
        emit({ type: "stage", stage: "merged" });
        o.onChange();
        return;
      }
      if (pr.state === "CLOSED") {
        say("It was closed on GitHub without merging.");
        emit({ type: "status", text: "" });
        emit({ type: "stage", stage: "idle" });
        return;
      }
      if (pic.conflicts.length || pr.mergeable === "CONFLICTING") {
        emit({ type: "conflicts", conflicts: pic.conflicts });
        say(`${moved(pic) || `\`${pic.base}\` changed`}, on the same lines as yours. ${o.agentName} can bring \`${pic.base}\` in and keep both sides.`);
        emit({ type: "status", text: `${plural(Math.max(pic.conflicts.length, 1), "conflict")} with ${pic.base}` });
        emit({ type: "stage", stage: "conflicts" });
        return;
      }
      const pending = pr.checks.filter((c) => c.state === "pending").length;
      const passed = pr.checks.filter((c) => c.state === "pass").length;
      if (!pending && pr.mergeable !== "UNKNOWN") {
        const failed = pr.checks.filter((c) => c.state === "fail").map((c) => c.name);
        say(failed.length ? `${names(failed)} failed. You can merge anyway, or ask ${o.agentName} to fix ${failed.length === 1 ? "it" : "them"}.` : `${moved(pic) ? `${moved(pic)}, with no overlap. ` : ""}${pr.checks.length ? "Every check passed." : "Nothing runs on this repository's pull requests."}`);
        emit({ type: "status", text: failed.length ? `${plural(failed.length, "check")} failed` : `Ready to merge into ${pr.base}` });
        emit({ type: "stage", stage: "ready" });
        return;
      }
      emit({ type: "stage", stage: "checking" });
      emit({ type: "status", text: pr.checks.length ? `Running the checks, ${passed} of ${pr.checks.length}` : "Waiting for GitHub to look at it" });
      await pause(o.seen() ? 8000 : 25000, signal);
    }
  };
  // A step that fails says why, in the card's note, and goes back to where you can press again.
  const guarded =
    (back: PrStage, step: (emit: (e: PrEvent) => void, signal: AbortSignal) => Promise<void>) =>
    async (raw: (e: PrEvent) => void, signal: AbortSignal) => {
      const emit = local.wrap(raw);
      try {
        await step(emit, signal);
      } catch (e) {
        if ((e as Error).name === "AbortError") throw e;
        emit({ type: "message", text: (e instanceof Error ? e.message : String(e)).split("\n")[0].slice(0, 300) || "That didn't work." });
        emit({ type: "status", text: "" });
        emit({ type: "stage", stage: back });
      }
    };
  return {
    create: guarded("idle", async (emit, signal) => {
      emit({ type: "status", text: "Looking at the branch" });
      const { st, pic } = await look(emit);
      // A pull request closed without merging is over: the branch can open another.
      if (!st.pr || st.pr.state === "CLOSED") {
        if (!pic.ahead) {
          emit({ type: "message", text: "Nothing is committed on this branch yet. Commit from the Changes tab first; the pull request carries what's committed." });
          emit({ type: "stage", stage: "idle" });
          return;
        }
        // From the chat, the tests run on this Mac first; another computer's session has none of them here.
        if (o.itemId && !o.thread.remote && !(await testFirst({ threadId, itemId: o.itemId, agentName: o.agentName }, emit, signal, local.set))) return;
        const f = o.fields();
        let title = f?.title.trim() ?? "";
        let body = f?.body.trim() ?? "";
        if (!title) {
          emit({ type: "status", text: "Writing the title and description from the branch" });
          // Stop while it's written stops the writing too; one a newer ask for it took over ends quietly, ready to press again.
          const halt = () => void rpc("writer.cancel", { threadId, kind: "draft" }).catch(() => {});
          signal.addEventListener("abort", halt, { once: true });
          let d: Awaited<ReturnType<typeof rpc<"pr.draft">>>;
          try {
            d = await untilStopped(rpc("pr.draft", { threadId }), signal);
          } catch (e) {
            if (saidBy(e) !== WRITER_CANCELLED) throw e;
            emit({ type: "status", text: "" });
            emit({ type: "stage", stage: "idle" });
            return;
          } finally {
            signal.removeEventListener("abort", halt);
          }
          title = d.title;
          body = body || d.body;
        }
        // Stop pressed while the text was written: nothing is pushed.
        if (signal.aborted) throw new DOMException("Stopped", "AbortError");
        emit({ type: "status", text: `Pushing ${pic.branch} and opening it` });
        await rpc("pr.create", { threadId, title, body, draft: f?.draft ?? false });
        o.onChange();
      }
      emit({ type: "stage", stage: "checking" });
      await watch(emit, signal);
    }),
    resolve: guarded("conflicts", async (emit, signal) => {
      const pic = last ?? (await rpc("pr.picture", { threadId }));
      if (signal.aborted) throw new DOMException("Stopped", "AbortError");
      emit({ type: "stage", stage: "resolving" });
      emit({ type: "status", text: `Asking ${o.agentName} to bring ${pic.base} in` });
      const files = [...new Set(pic.conflicts.map((k) => k.file))];
      await rpc("thread.send", { id: threadId, text: `\`${pic.branch}\` conflicts with \`${pic.base}\`${files.length ? ` in ${files.join(", ")}` : ""}. Bring ${pic.base} into it, resolve the conflicts keeping what both sides meant, run the tests and push.`, mode: o.thread.status === "running" ? "queue" : undefined });
      const was = pic.conflicts;
      for (;;) {
        await pause(o.seen() ? 8000 : 25000, signal);
        const { st, pic: now } = await look(emit);
        if (!now.conflicts.length && st.pr?.mergeable !== "CONFLICTING") {
          // Settled: each pair folds into the line your branch has now.
          emit({ type: "conflicts", conflicts: was.map((k) => ({ ...k, resolved: k.yours })) });
          emit({ type: "message", text: `${o.agentName} brought \`${now.base}\` in and pushed. The checks run again.` });
          emit({ type: "stage", stage: "testing" });
          break;
        }
        emit({ type: "status", text: `${o.agentName} is on it: ${plural(now.conflicts.length || was.length, "conflict")} left` });
      }
      await watch(emit, signal);
    }),
    merge: guarded("ready", async (emit) => {
      emit({ type: "stage", stage: "merging" });
      emit({ type: "status", text: "Squashing and merging" });
      await rpc("pr.merge", { projectId: o.thread.projectId, number });
      emit({ type: "message", text: `Merged into \`${last?.base ?? "main"}\`.` });
      emit({ type: "status", text: `Merged into ${last?.base ?? "main"}` });
      emit({ type: "stage", stage: "merged" });
      o.onChange();
    }),
  };
}

export function PrSurface({ thread, agentName, visible, onOpenSession }: { thread: Thread; agentName: string; visible: boolean; onOpenSession?: (id: string) => void }) {
  const [st, setSt] = useState<{ pr: PrInfo | null; branch?: string; ahead?: number; gh: Gh; detail?: string } | null>(null);
  const [n, setN] = useState(0);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [draft, setDraft] = useState(false);
  const [editing, setEditing] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [diff, setDiff] = useState<{ add: number; del: number } | undefined>();
  const [base, setBase] = useState<string | undefined>();
  const seen = useRef(visible);
  seen.current = visible;
  const fields = useRef({ title, body, draft });
  fields.current = { title, body, draft };
  // Read when the PR opens, not when the card was made: draft on with the text left to the agent still counts.
  const yours = useRef(editing);
  yours.current = editing;

  // The PR and the branch's picture, asked for as the session or the card changes, and again as the
  // tab comes up; not as it goes behind another tab, for a surface nobody sees.
  const look = useRef<(picture: boolean) => void>(() => {});
  useEffect(() => {
    let live = true;
    const get = () =>
      rpc("pr.status", { threadId: thread.id })
        .then((s) => live && setSt(s))
        // A look that fails while the card is up leaves it up: taking it down would stop the steps it's running.
        .catch((e) => live && setSt((s) => s ?? { pr: null, gh: "failed", detail: e instanceof Error ? e.message : String(e) }));
    look.current = (picture) => {
      void get();
      if (picture)
        void rpc("pr.picture", { threadId: thread.id })
          .then((p) => {
            if (!live) return;
            setDiff(p.diff);
            setBase(p.base);
          })
          .catch(() => {});
    };
    look.current(true);
    return () => {
      live = false;
      look.current = () => {};
    };
  }, [thread.id, n]);
  const wasVisible = useRef(visible);
  useEffect(() => {
    const came = visible && !wasVisible.current;
    wasVisible.current = visible;
    if (!visible) return;
    if (came) look.current(true);
    // The card watches its own checks; this keeps the reviews under it current.
    const t = window.setInterval(() => document.visibilityState === "visible" && look.current(false), 30000);
    return () => window.clearInterval(t);
  }, [visible]);

  // Made once per session's card, so the steps it's running survive a re-render.
  const agent = useMemo(() => sessionPrAgent({ thread, agentName, fields: () => (yours.current || fields.current.title || fields.current.body || fields.current.draft ? fields.current : null), seen: () => seen.current, onChange: () => setN((x) => x + 1) }), [thread.id]);

  // The text being written, by number: only the newest is heard, and the session it's for is told to stop it if the card goes first.
  const asking = useRef(0);
  const out = useRef<string | null>(null);
  const draftIt = async () => {
    const n = ++asking.current;
    out.current = thread.id;
    setDrafting(true);
    try {
      const r = await rpc("pr.draft", { threadId: thread.id });
      if (n !== asking.current) return;
      setTitle(r.title);
      setBody(r.body);
    } catch (e) {
      // Stopped (the card closed, or a newer ask took its place): nothing went wrong.
      if (n === asking.current && saidBy(e) !== WRITER_CANCELLED) toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      if (n === asking.current) {
        out.current = null;
        setDrafting(false);
      }
    }
  };
  useEffect(
    () => () => {
      if (out.current) void rpc("writer.cancel", { threadId: out.current, kind: "draft" }).catch(() => {});
    },
    [],
  );

  // One on another computer: its own pull request is asked of that computer, and the project's others, its words and its merge are GitHub's page.
  const away = thread.remote ? computerOf(thread)?.name : undefined;
  // The project's pull requests, for the head's picker: asked for when the picker opens, when another is picked, and on Look again.
  const [list, setList] = useState<{ prs: PrInfo[]; gh: Gh; detail?: string } | null>(null);
  const [picking, setPicking] = useState(false);
  const [find, setFind] = useState("");
  // Another pull request of the project, picked to look at (its number); none is this session's own.
  const [other, setOther] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const wantList = !thread.remote && (picking || other !== null);
  useEffect(() => {
    if (!wantList) return;
    let live = true;
    void rpc("pr.list", { projectId: thread.projectId })
      .then((s) => live && setList(s))
      .catch((e) => live && setList({ prs: [], gh: "failed", detail: e instanceof Error ? e.message : String(e) }));
    return () => {
      live = false;
    };
  }, [thread.projectId, wantList, n]);
  // The Linked key, ⌘K's row for it, or a layout kept from before it went: the picker opens (pr-pick.ts).
  useEffect(() => onPicker(thread.id, () => setPicking(true)), [thread.id]);
  useEffect(() => {
    if (visible && takePicker(thread.id)) setPicking(true);
  }, [visible, thread.id]);
  // The Overview's words: the pull request's own description, which pr.status doesn't carry, read through the Pull requests
  // page's read of one (worklists.pr, gh) while the surface shows: once per number and Look again, and again after a read
  // that failed. The words already there stay up while it is read again; without any the Overview has no summary.
  const reviews = useItemsWhere(thread.id, isReview) as Extract<Item, { kind: "review" }>[];
  const [words, setWords] = useState<Record<number, string>>({});
  const wordsRead = useRef(new Set<string>());
  const wordsOf = other ?? (st?.pr?.state === "CLOSED" ? undefined : st?.pr?.number);
  useEffect(() => {
    const key = `${wordsOf}:${n}`;
    if (!visible || thread.remote || wordsOf === undefined || wordsRead.current.has(key)) return;
    let live = true;
    void rpc("worklists.pr", { projectId: thread.projectId, number: wordsOf })
      .then((d) => {
        if (!live) return;
        wordsRead.current.add(key);
        setWords((w) => ({ ...w, [wordsOf]: firstParagraph(d.body) }));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [visible, wordsOf, thread.projectId, n]);
  const project = useEngine((s) => s.projects.find((p) => p.id === thread.projectId)?.name);
  const again = () => setN((x) => x + 1);
  const lookAgain = <PaneTool label="Look again" icon={<I.refresh size={16} />} onClick={again} />;

  // Nothing to show yet, or no way to: no bar (nothing on it to use), and the note's own button looks again.
  if (!st || st.gh !== "ready") return !st ? <SurfaceNote icon={<I.pr size={20} />} title="Asking GitHub" /> : <GhNote gh={st.gh} detail={st.detail} onRetry={again} there={away} />;
  // One closed without merging is over: the branch reads as having none, so another can open.
  const pr = st.pr?.state === "CLOSED" ? null : st.pr;
  const approved = pr?.reviews.filter((r) => r.state === "APPROVED").length ?? 0;
  const lists = pickerLists(list?.prs ?? [], thread, find);
  const shown = other !== null ? list?.prs.find((p) => p.number === other) : undefined;

  /** The head's "#N ⌄": this session's pull request and the project's others (pr-pick.ts). */
  const picker = (number?: number) => thread.remote ? <PaneWords>{number ? `#${number}` : "This branch"}</PaneWords> : (
    <Pop label="Pull requests in this project" menu triggerClass={PANE_PICK} open={picking} onOpenChange={(o) => (setPicking(o), o || setFind(""))} trigger={<>{other !== null ? `#${other}` : number ? `#${number}` : "This branch"}<I.chevD size={12} /></>}>
      {(close) => (
        <>
          <MenuFind label="Find a pull request" value={find} onChange={setFind} />
          {(!find || lists.mine || (number && String(number).startsWith(find.replace(/^#/, "")))) && (
            <Row title={number ? <PrRowTitle number={number} title={pr?.title ?? thread.title} /> : "This branch, not opened yet"} on={other === null} onPick={() => (setOther(null), close())} />
          )}
          <Sep />
          <PanelHead end={list?.gh === "ready" && lists.open ? `${lists.open} open` : undefined} tip={`Pull requests in ${project ?? "this project"}`}>
            Others
          </PanelHead>
          {!list ? (
            <MenuNone busy>Asking GitHub</MenuNone>
          ) : list.gh !== "ready" ? (
            <MenuNone>{tr(list.detail) ?? "GitHub didn't answer"}</MenuNone>
          ) : lists.others.length === 0 ? (
            <MenuNone>{find ? "None of them match" : "No other pull request in this project"}</MenuNone>
          ) : (
            <MenuScroll label="Other pull requests">
            {lists.others.map((p) => {
              const w = prWord(p);
              return <Row key={p.number} title={<PrRowTitle number={p.number} title={p.title} />} end={<span className="lc-pr-word" data-tone={w.tone}>{w.word}</span>} on={other === p.number || undefined} onPick={() => (setOther(p.number), close())} />;
            })}
            </MenuScroll>
          )}
        </>
      )}
    </Pop>
  );

  if (shown) {
    const w = prWord(shown);
    const picked = checksOfPr(shown.checks);
    const acts = prActions(shown, thread);
    const merge = async () => {
      setBusy(true);
      try {
        await rpc("pr.merge", { projectId: thread.projectId, number: shown.number });
        toast.success(`Merged #${shown.number}`);
        again();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    };
    const resolve = async () => {
      const target = shown.threadId ?? thread.id;
      setBusy(true);
      try {
        await rpc("thread.send", { id: target, text: `#${shown.number} (${shown.head}) conflicts with ${shown.base}. Bring ${shown.base} into it, resolve the conflicts, run the tests and push.`, mode: "queue" });
        toast(shown.threadId ? "Asked its session to resolve them" : `Asked ${agentName} to resolve them`);
        if (shown.threadId && shown.threadId !== thread.id) onOpenSession?.(shown.threadId);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    };
    return (
      <>
        <PaneHead shows={<>{picker()}<span className="lc-pr-word" data-tone={w.tone}>{w.word}</span></>} tools={<>{lookAgain}<PaneTool label={`Open #${shown.number} on GitHub`} icon={<I.external size={16} />} onClick={() => bridge.openExternal(shown.url)} /></>} />
        <PaneBody>
          {/* The Overview (board Main, lit sheets): from what GitHub says of it; no Reviewer, which reads this session's changes only. */}
          <PrOverview title={shown.title} number={shown.number} tone={w.tone} base={shown.base} branch={shown.head} by={shown.author} facts={overFacts({ status: w, checks: picked, branch: branchFactOfPr(shown), diff: { add: shown.additions, del: shown.deletions } })} summary={words[shown.number]} checks={picked} />
          {shown.commits.length > 0 && (
            <PaneSection label="Commits" note={shown.commits.length}>
              {shown.commits.map((c) => (
                <PaneRow key={c.sha} icon={<I.commit size={14} />} value={c.sha.slice(0, 7)} quiet>
                  {c.title}
                </PaneRow>
              ))}
            </PaneSection>
          )}
          <Reviews pr={shown} />
        </PaneBody>
        <PaneFoot say={shown.state === "OPEN" ? (shown.threadId === undefined ? "Not from a session here" : "From another session") : w.word}>
          {acts.includes("session") && <PaneButton onClick={() => onOpenSession?.(shown.threadId!)}>Open its session</PaneButton>}
          {acts.includes("resolve") && (
            <PaneButton ink={!acts.includes("merge")} disabled={busy} onClick={() => void resolve()}>
              Resolve conflicts
            </PaneButton>
          )}
          {acts.includes("merge") && (
            <PaneButton ink disabled={busy} onClick={() => void merge()}>
              {busy ? "Merging" : "Merge"}
            </PaneButton>
          )}
        </PaneFoot>
      </>
    );
  }

  return (
    <div className="lc-pr-view">
      <PrCard
        key={thread.id}
        variant="panel"
        title={pr?.title ?? (title.trim() || thread.title)}
        branch={st.branch ?? "this branch"}
        base={pr?.base ?? base ?? "main"}
        agent={agent}
        diff={pr ? { add: pr.additions, del: pr.deletions } : (diff ?? { add: 0, del: 0 })}
        start={Boolean(pr)}
        merges={!thread.remote}
        by={pr?.author}
        head={(h) => {
          const url = h.url ?? pr?.url;
          const number = h.number ?? pr?.number;
          return <PaneHead shows={<>{picker(number)}<span className="lc-pr-word" data-tone={h.tone}>{h.word}</span></>} tools={<>{lookAgain}{url && <PaneTool label={`Open #${number} on GitHub`} icon={<I.external size={16} />} onClick={() => bridge.openExternal(url)} />}</>} />;
        }}
        over={(o) => {
          const number = o.number ?? pr?.number;
          const changes = pr ? { add: pr.additions, del: pr.deletions } : diff;
          const review = reviews[reviews.length - 1];
          const branchAt = branchFact({ looked: o.looked, conflicts: o.conflicts, landed: o.landed, base: pr?.base ?? base ?? "main" });
          const checks = checksOfCard(o.checks);
          return <PrOverview threadId={thread.id} title={pr?.title ?? (title.trim() || thread.title)} number={number} tone={o.tone} base={pr?.base ?? base ?? "main"} branch={st.branch ?? "this branch"} by={pr?.author} facts={overFacts({ status: o, checks, review, branch: branchAt, diff: changes })} summary={number ? words[number] : undefined} note={o.note} review={review} checks={checks} />;
        }}
        what={
          !pr && (
            <PaneSection label="What it does" note={editing || title || body ? "Yours" : "Written from the branch when it opens"}>
              <PaneRow icon={<I.mark size={14} />} value={drafting ? "Writing it" : undefined} quiet onClick={drafting || !st.ahead ? undefined : () => (setEditing(true), void draftIt())} title="From the branch's changes, its commits and what the session checked">
                Write it for me
              </PaneRow>
              <div className="lc-pr-fields">
                <input className="lc-input" value={title} onChange={(e) => (setEditing(true), setTitle(e.target.value))} placeholder={thread.title} aria-label="Title" />
                <textarea className="lc-input lc-pr-body" value={body} onChange={(e) => (setEditing(true), setBody(e.target.value))} placeholder={`A few lines for the reviewer. ${agentName} can write it: ask in the session.`} aria-label="What it does" />
              </div>
              <PaneRow icon={<I.edit size={14} />} value={<PaneCheck checked={draft} label="Open it as a draft" onChange={(v) => (setEditing(true), setDraft(v))} />}>
                Open it as a draft
              </PaneRow>
            </PaneSection>
          )
        }
        more={
          pr && (
            <>
              {canFollow(thread) && thread.pr?.number === pr.number && (
                <PaneSection label="While you're away" note={thread.follow ? "On" : undefined}>
                  <PaneRow
                    icon={<I.pr size={14} />}
                    title="It uses your plan each time. It never merges, and it ends when you stop such a turn, settle the session or the pull request closes."
                    value={<PaneCheck checked={Boolean(thread.follow)} label={`Let ${agentName} follow this pull request`} onChange={(follow) => void rpc("thread.update", { id: thread.id, follow }).catch((e: Error) => toast.error(e.message))} />}
                  >
                    {agentName} fixes failed checks and answers teammates
                  </PaneRow>
                </PaneSection>
              )}
              <Reviews pr={pr} approved={approved} />
            </>
          )
        }
      />
    </div>
  );
}

/** "#127  The chart's axis says…": a pull request's number, grey, before its title, in the picker. */
const PrRowTitle = ({ number, title }: { number: number; title: string }) => (
  <>
    <span className="lc-pr-num">#{number}</span> {title}
  </>
);

/**
  The Overview's facts, in the board's order, each only when the surface knows it: how it stands, its checks, the
  Reviewer's verdict on this session's changes, how the branch stands against its base, and the lines it changes.
*/
function overFacts(o: { status: { word: string; tone?: Tone }; checks: OverCheck[]; review?: Extract<Item, { kind: "review" }>; branch?: { word: string; tone?: Tone }; diff?: { add: number; del: number } }): OverFact[] {
  const out: OverFact[] = [{ name: "Status", mark: <I.pr size={12} />, word: o.status.word, tone: o.status.tone }];
  const checks = checksFact(o.checks);
  if (checks) out.push({ name: "Checks", mark: <StepMark state={checks.state === "passed" ? "done" : checks.state === "failed" ? "failed" : checks.state === "skipped" ? "skipped" : "working"} tone={checks.tone === "ok" ? "ok" : undefined} size={12} />, word: checks.word, tone: checks.tone });
  if (o.review) {
    const r = reviewerFact(o.review);
    out.push({ name: "Reviewer", mark: <ModelMark kind={markOf(o.review.reviewer)} size={12} />, word: r.word, tone: r.tone });
  }
  if (o.branch) out.push({ name: "Branch", mark: o.branch.tone === "warn" ? <I.alert size={12} /> : o.branch.tone === "ok" ? <StepMark state="done" tone="ok" size={12} /> : <I.branch size={12} />, word: o.branch.word, tone: o.branch.tone });
  if (o.diff && o.diff.add + o.diff.del > 0) out.push({ name: "Changes", word: <Lines added={o.diff.add} removed={o.diff.del} /> });
  return out;
}

/** Who approved, who asked for changes and who is still asked: one row each, the state at the end. */
function Reviews({ pr, approved = pr.reviews.filter((r) => r.state === "APPROVED").length }: { pr: PrInfo; approved?: number }) {
  if (!pr.reviews.length && !pr.requested.length) return null;
  const av = (who: string) => <span className="lc-pr-av">{who.slice(0, 1).toUpperCase()}</span>;
  return (
    <PaneSection label="Reviews" note={`${approved} of ${Math.max(pr.reviews.length + pr.requested.length, 1)} approved`}>
      {pr.reviews.map((r, i) => (
        <PaneRow key={`${r.author}-${i}`} icon={av(r.author)} value={<span className="lc-pr-word" data-tone={r.state === "APPROVED" ? "ok" : r.state === "CHANGES_REQUESTED" ? "danger" : undefined}>{r.state === "APPROVED" ? "Approved" : r.state === "CHANGES_REQUESTED" ? "Asked for changes" : "Commented"}</span>}>
          {r.author}
        </PaneRow>
      ))}
      {pr.requested.map((p) => (
        <PaneRow key={p} icon={av(p)} value="Waiting" quiet>
          {p}
        </PaneRow>
      ))}
    </PaneSection>
  );
}

/**
  The Demo's pull request, played on its sample project: the tide fix goes up, `main` has moved
  on under it (the harbour feed now gives heights), the two clash on two lines, and each fix
  keeps both sides. Nothing reaches GitHub.
*/
function demoPrAgent(threadId: string, itemId: string, branch: string, base: string, agentName: string): PrAgent {
  const local = localCheck();
  let commits: PrCommit[] = [];
  let conflicts: PrConflict[] = [];
  const mine: PrCommit[] = [
    { id: "d1", title: "Wrap round to tomorrow's first high tide", lane: "branch", hash: "4c1e9a0", who: "You", when: "12m ago" },
    { id: "d2", title: "Say tomorrow in the label", lane: "branch", hash: "b72d5f3", who: "You", when: "3m ago" },
  ];
  const landed: PrCommit = { id: "e1", title: "Read heights from the harbour feed", lane: "base", hash: "e9a4c27", who: "Mara", when: "20m ago" };
  const clashes: PrConflict[] = [
    { id: "k1", file: "src/tides.js", line: 1, base: "// Returns the next high tide after `from`, with its height.", yours: "// Returns the next high tide after `from`, or tomorrow's first.", commit: "e1" },
    { id: "k2", file: "src/tides.js", line: 12, base: "return `High tide at ${t.at}, ${t.height} m`;", yours: 'return `High tide at ${t.at}${t.tomorrow ? " tomorrow" : ""}`;', commit: "e1" },
  ];
  const fixes: Record<string, string> = {
    k1: "// Returns the next high tide after `from` with its height, or tomorrow's first.",
    k2: 'return `High tide at ${t.at}${t.tomorrow ? " tomorrow" : ""}, ${t.height} m`;',
  };
  // When each check finishes, in ticks of the run below.
  const plan = [
    { id: "tests", label: "Tests", ends: 16, result: "3 passed", detail: "node --test · 3 passed, 0 failed · 0.4s", of: 3 },
    { id: "lint", label: "Lint", ends: 9, result: "Clean", detail: "eslint · no warnings · 2s" },
  ];
  const setCommits = (emit: (e: PrEvent) => void, next: PrCommit[]) => {
    commits = next;
    emit({ type: "commits", commits });
  };
  const patch = (emit: (e: PrEvent) => void, id: string, p: Partial<PrConflict>) => {
    conflicts = conflicts.map((k) => (k.id === id ? { ...k, ...p } : k));
    emit({ type: "conflicts", conflicts });
  };
  return {
    async create(raw, signal) {
      const emit = local.wrap(raw);
      emit({ type: "status", text: "Looking at the branch" });
      await pause(700, signal);
      // The story is played, but the tests are the sample project's own, run for real.
      if (!(await testFirst({ threadId, itemId, agentName }, emit, signal, local.set))) return;
      emit({ type: "status", text: `Pushing ${plural(mine.length, "commit")}` });
      setCommits(emit, mine);
      await pause(1100, signal);
      emit({ type: "status", text: "Opening the pull request" });
      await pause(700, signal);
      emit({ type: "pr", number: 7 });
      emit({ type: "message", text: `Opened #7 with your two commits. Checking it against \`${base}\` before anyone reviews it.` });
      emit({ type: "stage", stage: "checking" });
      emit({ type: "status", text: `Fetching ${base}` });
      await pause(1000, signal);
      setCommits(emit, [...commits, landed]);
      emit({ type: "status", text: "Checking it merges cleanly" });
      await pause(1100, signal);
      conflicts = clashes;
      emit({ type: "conflicts", conflicts });
      emit({ type: "stage", stage: "conflicts" });
      emit({ type: "status", text: `${plural(conflicts.length, "conflict")} with ${base}` });
      emit({ type: "message", text: `\`${base}\` moved on while ${agentName} worked: Mara made the label show each tide's height, on the same lines as yours. ${agentName} can bring \`${base}\` in and keep both sides.` });
    },
    async resolve(raw, signal) {
      const emit = local.wrap(raw);
      emit({ type: "stage", stage: "resolving" });
      emit({ type: "status", text: `Bringing ${base} into ${branch}` });
      await pause(500, signal);
      setCommits(emit, [...commits, { id: "dm", title: `Merge ${base} into ${branch}`, lane: "branch", merge: true, hash: "a51f0d8", who: agentName, when: "just now" }]);
      await pause(900, signal);
      for (let i = 0; i < conflicts.length; i++) {
        const id = conflicts[i].id;
        emit({ type: "status", text: `Resolving ${i + 1} of ${conflicts.length}` });
        patch(emit, id, { active: true });
        await pause(1100, signal);
        patch(emit, id, { active: false, resolved: fixes[id] });
        await pause(380, signal);
      }
      emit({ type: "status", text: "Pushing the merge" });
      await pause(800, signal);
      emit({ type: "stage", stage: "testing" });
      emit({ type: "message", text: "Kept both sides each time: the label says tomorrow, and still shows the height. Running the checks." });
      const last = Math.max(...plan.map((p) => p.ends));
      for (let t = 0; t <= last; t++) {
        const checks = plan.map(({ id, label, ends, result, detail, of }): PrCheck => {
          if (t === 0) return { id, label, state: "queued" };
          if (t >= ends) return { id, label, state: "passed", result, detail };
          return of ? { id, label, state: "running", progress: t / ends, result: `${Math.floor((of * t) / ends)} of ${of}` } : { id, label, state: "running" };
        });
        emit({ type: "checks", checks });
        emit({ type: "status", text: t === 0 ? "Starting the checks" : t < last ? `Running the checks, ${checks.filter((k) => k.state === "passed").length} of ${checks.length}` : "Every check passed" });
        await pause(t === 0 ? 500 : 140, signal);
      }
      emit({ type: "stage", stage: "ready" });
      emit({ type: "status", text: `Ready to merge into ${base}` });
      emit({ type: "message", text: `Both checks passed. It's ready to go into \`${base}\` whenever you are.` });
    },
    async merge(raw, signal) {
      const emit = local.wrap(raw);
      emit({ type: "stage", stage: "merging" });
      emit({ type: "status", text: "Squashing and merging" });
      await pause(1200, signal);
      emit({ type: "stage", stage: "merged" });
      emit({ type: "status", text: `Merged into ${base}` });
      emit({ type: "message", text: `Merged into \`${base}\`. After the last high tide, the card shows tomorrow's first one, with its height.` });
    },
  };
}

/**
  "Create PR" in the chat: the PR card in the conversation. A session's card opens the pull
  request from its branch, like the surface's; the Demo's plays the story above. A card from an
  earlier visit picks up a pull request that's open, and otherwise waits for a press rather than
  opening another one by itself.
*/
export function PrChatCard({ threadId, it, fresh, run, ask }: { threadId: string; it: Extract<Item, { kind: "pr" }>; fresh: boolean; run?: Tool; ask?: (who: string) => ReactNode }) {
  const thread = useEngine((s) => s.threads.find((t) => t.id === threadId));
  // Only its checkpoints, so the card doesn't redraw with every word of a reply streaming beside it.
  const items = useItemsWhere(threadId, isCheckpoint);
  const agents = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  const agentName = agentOf(thread?.agent, agents, providers).name;
  const [st, setSt] = useState<{ pr: PrInfo | null; branch?: string; gh: Gh; detail?: string; diff?: { add: number; del: number }; base?: string } | null>(null);
  const [n, setN] = useState(0);
  // Asked just now: a new session's first message counts as already there, so its age decides too.
  const [live] = useState(() => fresh || Date.now() - it.at < 30000);

  useEffect(() => {
    if (it.demo) return;
    let live = true;
    void Promise.all([rpc("pr.status", { threadId }), rpc("pr.picture", { threadId }).catch(() => null)])
      .then(([s, p]) => live && setSt({ ...s, diff: p?.diff, base: p?.base }))
      .catch((e) => live && setSt({ pr: null, gh: "failed", detail: e instanceof Error ? e.message : String(e) }));
    return () => {
      live = false;
    };
  }, [threadId, it.demo, n]);

  const branch = it.demo ? (thread?.worktree?.branch ?? "fix/tide-after-midnight") : (st?.branch ?? "this branch");
  // Made once per card, so the steps it's running survive a re-render.
  const agent = useMemo(
    () => (it.demo ? demoPrAgent(threadId, it.id, branch, "main", agentName) : thread ? sessionPrAgent({ thread, agentName, fields: () => null, seen: () => !document.hidden, onChange: () => setN((x) => x + 1), itemId: it.id }) : null),
    [it.id, Boolean(thread)],
  );
  if (!thread || !agent) return null;

  // Under the card: the request to run the tests while it waits, then their console.
  const under = (
    <>
      {ask?.(agentName)}
      {run && <PrConsole key={run.id} threadId={threadId} run={run} agentName={agentName} />}
    </>
  );
  if (it.demo) {
    const lines = sumLines(checkpointsOf(items ?? []).filter((c) => !c.reverted).flatMap((c) => c.files));
    return (
      <div className="lc-prchat">
        <PrCard key={it.id} title="Wrap round to tomorrow's first high tide" branch={branch} base="main" agent={agent} diff={lines.added || lines.removed ? { add: lines.added, del: lines.removed } : { add: 4, del: 1 }} start={live} />
        {under}
      </div>
    );
  }
  if (!st) return <p className="lc-notice">Asking GitHub</p>;
  if (st.gh !== "ready") return <GhNote gh={st.gh} detail={st.detail} onRetry={() => setN((x) => x + 1)} there={thread.remote ? computerOf(thread)?.name : undefined} />;
  const pr = st.pr?.state === "CLOSED" ? null : st.pr;
  return (
    <div className="lc-prchat">
      <PrCard key={it.id} title={pr?.title ?? thread.title} branch={branch} base={pr?.base ?? st.base ?? "main"} agent={agent} diff={pr ? { add: pr.additions, del: pr.deletions } : (st.diff ?? { add: 0, del: 0 })} start={live || Boolean(pr)} merges={!thread.remote} />
      {under}
    </div>
  );
}

/**
  The card's console: the tests it ran on this Mac, how they went, and their output as it comes.
  Open while they run and when they fail, folded once they pass. A failure can go straight to
  the session's agent, with the end of the output.
*/
function PrConsole({ threadId, run, agentName }: { threadId: string; run: Tool; agentName: string }) {
  const [open, setOpen] = useState<boolean | null>(null);
  const [asked, setAsked] = useState(false);
  const busy = useEngine((s) => s.threads.find((t) => t.id === threadId)?.status === "running");
  const out = useRef<HTMLPreElement>(null);
  const running = run.status === "running";
  const isOpen = open ?? run.status !== "done";
  // The end stays in view: the newest lines while it runs, then where the runner says how it went.
  useEffect(() => {
    if (out.current) out.current.scrollTop = out.current.scrollHeight;
  }, [run.output, isOpen]);
  const fix = async () => {
    const end = (run.output ?? "").trim().split("\n").slice(-30).join("\n");
    // Said at the press, so a second one can't ask twice; given back if it didn't go.
    setAsked(true);
    try {
      await rpc("thread.send", { id: threadId, text: `\`${run.input}\` fails on this branch, so the pull request didn't go up. Fix what it reports, run it again, and commit the fix.${end ? `\n\nThe end of its output:\n\`\`\`\n${end}\n\`\`\`` : ""}`, mode: busy ? "queue" : undefined });
    } catch (e) {
      setAsked(false);
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="lc-prcon lc-frame" data-state={run.status} data-open={isOpen || undefined}>
      <div className="lc-fcard">
        <button type="button" className="lc-prcon-h l-focus" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
          <I.terminal size={14} />
          <code>{run.input}</code>
          <span className="lc-quiet">on {os.here}</span>
          <span className="lc-grow" />
          {/* A run that passed is a check's green tick; while it runs it is the moving Working box. */}
          <span className="lc-prcon-st">
            <StepMark state={running ? "working" : run.status === "done" ? "done" : "failed"} tone={run.status === "done" ? "ok" : undefined} live size={12} />
            {running ? "Running" : run.status === "done" ? "Passed" : "Failed"}
          </span>
          {!running && <span className="lc-quiet l-num">{duration(run.seconds)}</span>}
          <I.chevR size={12} />
        </button>
        <div className="lc-fold">
          <div>
            <pre ref={out} className="lc-prcon-out">
              {run.output || "Starting…"}
            </pre>
          </div>
        </div>
        {run.status === "failed" && (
          <div className="lc-prcon-f">
            <span className="lc-quiet">Nothing was pushed.</span>
            <span className="lc-grow" />
            <button type="button" className="lc-btn" data-kind="plain" data-size="sm" disabled={asked} onClick={() => void fix()}>
              {asked ? `Asked ${agentName}` : `Ask ${agentName} to fix it`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

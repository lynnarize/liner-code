/*
  What changes while nobody is looking: a session's pull request merges, its checks finish,
  someone replies, or nothing has happened for days. Every minute the engine looks, then
  settles sessions into Done or wakes snoozed ones, as Settings says. A pull request whose
  saved checks read running is looked at too, so its row doesn't say "Checks running" forever.
  A session told to follow its pull request (Thread.follow) hears of it here: what is news is
  pr-follow.ts's to say, and the runtime starts the turn.
*/
import type { Thread } from "../../contracts/src/index.ts";
import { canFollow, keptSince, prChecksOf, prTitle, stillGoes } from "../../contracts/src/index.ts";
import { run } from "./exec.ts";
import { filtersOut, unsureOf } from "./own-git.ts";
import { FIX_TURNS, lookAt, newsFrom, newsLine, newsPrompt, readFollowed, TALK_TURNS, type GhFollowed, type PrSender } from "./pr-follow.ts";
import { ghCheck } from "./surfaces.ts";
import { backgroundPaused } from "./maintenance.ts";
import type { Store } from "./store.ts";

const EVERY = 60_000;
/** How long checks first read running are followed for their own sake: a run that never ends isn't read from gh forever. */
export const CHECKS_FOR = 2 * 3600_000;
/** How long the account gh is signed in to is remembered: it is asked for only to tell your own comments from others'. */
const ME_FOR = 3600_000;

type TellPr = (threadId: string, from: PrSender, text: string, line: string) => boolean;

export class Watch {
  private timer: NodeJS.Timeout | null = null;
  /** A tick still waiting on gh when the next minute comes, so two never follow the same pull request at once. */
  private ticking = false;
  private store: Store;
  private env: NodeJS.ProcessEnv;
  /** Whether something works in a checkout now (a session's turn, a routine run), so it isn't pulled under it. */
  private busy: (path: string) => boolean;
  /** Starts a turn in a session with news of its pull request (runtime.ts tellPr); false, and nothing done, while it can't. */
  private tell: TellPr;
  constructor(store: Store, env: NodeJS.ProcessEnv, busy: (path: string) => boolean = () => false, tell: TellPr = () => false) {
    this.store = store;
    this.env = env;
    this.busy = busy;
    this.tell = tell;
  }
  start() {
    this.timer = setInterval(() => void this.tick(), EVERY);
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
  }

  private cwd(t: Thread) {
    return t.worktree?.path ?? this.store.project(t.projectId).path;
  }

  private settle(t: Thread, reason: string) {
    this.store.patchThread(t.id, { done: true, unread: false });
    this.store.emit({ type: "settled", threadId: t.id, reason });
  }

  /**
    Fast-forwards each project's default branch when its checkout sits on it, clean, and nothing
    works in it: pulled under a turn, what came in would read as that turn's change.
  */
  private pulled = new Map<string, number>();
  private async pull() {
    if (!this.store.settings.autoPull) return;
    // A bot's home is no repository of yours: it is never pulled.
    for (const p of this.store.projects) {
      if (!p.git || p.kind === "bot" || this.busy(p.path) || Date.now() - (this.pulled.get(p.id) ?? 0) < 15 * 60_000) continue;
      this.pulled.set(p.id, Date.now());
      const opts = { cwd: p.path, env: this.env, timeout: 60000 };
      const [status, branch, head] = await Promise.all([run("git", ["status", "--porcelain"], opts), run("git", ["rev-parse", "--abbrev-ref", "HEAD"], opts), run("git", ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], opts)]);
      const main = head.stdout.trim().replace(/^origin\//, "") || "main";
      if (status.code !== 0 || status.stdout.trim() || branch.stdout.trim() !== main || this.busy(p.path)) continue;
      // Nobody pressed for this one, so it runs no hook and no filter (own-git.ts): files that go through one are left for a pull of yours.
      if (filtersOut(p.path).length || unsureOf(p.path)) continue;
      await run("git", ["pull", "--ff-only", "--quiet"], opts);
    }
  }

  async tick() {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const s = this.store.settings;
      const now = Date.now();
      // Pulls and pull request looks wait while background checks do (Settings › Maintenance); settling by days doesn't ask anyone.
      const paused = backgroundPaused(s);
      if (!paused) void this.pull().catch(() => {});
      for (const t of this.store.threads) {
        if (t.archived) continue;
        try {
          // Nothing has happened for days and nothing waits on you: it settles into Done.
          // One that follows its pull request waits for a review, however long that takes.
          if (s.settleDays > 0 && !t.follow && !t.done && !t.pinned && !t.imported && t.status === "done" && !t.toReview && !t.unread && !stillGoes(t) && !t.teamAsks && now - t.updatedAt > s.settleDays * 86400000) this.settle(t, `Nothing happened for ${s.settleDays} days`);
          // Settled by you, or the turn it was given was stopped: you have had enough of it.
          // Merged or closed, however that was learned (opening the session reads it too): nothing looks at it again, and a follow left there would keep the session from settling.
          if (t.follow && (t.done || (t.stopped && t.follow.turn === t.turns) || t.pr?.state === "MERGED" || t.pr?.state === "CLOSED")) this.store.patchThread(t.id, { follow: undefined });
          // Checks still running are followed on their own too, but only their facts change for that: nothing settles or wakes.
          const running = t.pr?.checks?.state === "running" && now - (t.pr.checks.since ?? now) < CHECKS_FOR;
          if (!paused && t.pr && t.pr.state === "OPEN" && (s.settleOnMerge || t.wake || running || this.follows(t))) await this.followPr(this.store.thread(t.id));
        } catch {
          // gh is offline or the project moved; try again next minute
        }
      }
    } finally {
      this.ticking = false;
    }
  }

  /** Whether its agent is to hear of its pull request now, as the session stands. */
  private follows(t: Thread) {
    const now = this.store.threads.find((x) => x.id === t.id);
    return Boolean(now?.follow) && canFollow(now!);
  }

  private me?: { login: string; at: number };
  /** The account gh is signed in to. Without it nobody's comments can be told from your own, so then nothing is looked at. */
  private async login(cwd: string) {
    if (this.me && Date.now() - this.me.at < ME_FOR) return this.me.login;
    const r = await run("gh", ["api", "user", "--jq", ".login"], { cwd, env: this.env, timeout: 20000 });
    const login = r.code === 0 ? r.stdout.trim() : "";
    if (!login) throw new Error("gh didn't say who is signed in.");
    this.me = { login, at: Date.now() };
    return login;
  }

  /** What the agent that follows this pull request is told of it now, and what the person is. */
  private async hear(id: string, v: GhFollowed) {
    const me = await this.login(this.cwd(this.store.thread(id)));
    // Read again: the session may have moved on while gh was asked.
    const t = this.store.thread(id);
    if (!t.follow || !t.pr || !this.follows(t)) return;
    // Another pull request than the one it began on (the agent opened a new one): that one is followed from now on, from how it stands.
    const kept = t.follow.pr === t.pr.number ? t.follow : { pr: t.pr.number, seen: Date.now() };
    // The person has had a turn since: they know what goes on there, so the turns that only answer comments count from now.
    const f = kept.talks && kept.turn !== undefined && t.turns > kept.turn ? { ...kept, talks: undefined } : kept;
    const read = readFollowed(v, me);
    const { next, news, passed, stop } = lookAt(f, read, Date.now());
    const say = (kind: "done" | "error", title: string, body: string) => {
      this.store.patchThread(id, { unread: true });
      this.store.emit({ type: "notify", threadId: id, kind, title, body });
    };
    if (stop) {
      this.store.patchThread(id, { follow: undefined });
      return say("error", `Stopped following #${t.pr.number}`, stop === "fix" ? `The agent tried ${FIX_TURNS} times in a row and it still isn't ready. Have a look at ${t.title}.` : `The agent only answered comments for ${TALK_TURNS} turns in a row. Have a look at ${t.title}.`);
    }
    if (news) {
      // Another session works in the same folder: its branch and its changes aren't pulled away under it. The next minute looks again.
      if (!t.worktree && this.busy(this.cwd(t))) return;
      // While it can't start (a turn runs, a question waits on you, a limit), nothing is kept as told: the next minute looks again, at what is news then.
      if (!this.tell(id, newsFrom(t.pr.number, news), newsPrompt(t.pr, read, news), newsLine(t.pr.number, news))) return;
      this.store.patchThread(id, { follow: { ...next, turn: t.turns + 1 } });
      return;
    }
    // Kept only when something changed, so a quiet minute doesn't move the session in the list.
    if (JSON.stringify(next) !== JSON.stringify(t.follow)) this.store.keepFollow(id, next);
    if (passed) say("done", `Checks passed on #${t.pr.number}`, t.title);
  }

  private async followPr(t: Thread) {
    const heard = this.follows(t);
    const r = await run("gh", ["pr", "view", String(t.pr!.number), "--json", `state,title,statusCheckRollup,comments,reviews${heard ? ",headRefOid,baseRefName,mergeable" : ""}`], { cwd: this.cwd(t), env: this.env, timeout: 30000 });
    if (r.code !== 0) return;
    const v = JSON.parse(r.stdout) as GhFollowed & { state: string; title?: string; statusCheckRollup?: { status?: string; state?: string; conclusion?: string }[]; comments?: unknown[]; reviews?: unknown[] };
    // How its checks stand comes with the read it makes anyway, so the session's row says it as of this minute (prChecksOf).
    // Running, when they were first read so is kept with the session (keptSince): the two hours above outlast a restart.
    const checks = keptSince(t.pr!.checks, prChecksOf((v.statusCheckRollup ?? []).map(ghCheck)));
    // Its title comes with the same read; an answer without one keeps the title it had.
    const title = prTitle(v.title) ?? t.pr!.title;
    this.store.readPr(t.id, { number: t.pr!.number, url: t.pr!.url, state: v.state, ...(checks ? { checks } : {}), ...(title ? { title } : {}) });
    const wake = (why: string) => {
      this.store.patchThread(t.id, { snoozedUntil: undefined, wake: undefined, unread: true });
      this.store.emit({ type: "notify", threadId: t.id, kind: "done", title: why, body: t.title });
    };
    // Once it's closed nothing follows it any more, so what waited on it would sleep out its thirty days.
    const over = v.state === "MERGED" || v.state === "CLOSED";
    if (over && t.follow) this.store.patchThread(t.id, { follow: undefined });
    else if (heard && v.state === "OPEN") await this.hear(t.id, v).catch(() => {});
    // What it was told may have ended a snooze, so that is read as it stands now.
    t = this.store.thread(t.id);
    if (over && t.wake) wake(`#${t.pr!.number} ${v.state === "MERGED" ? "merged" : "was closed"}`);
    if (v.state === "MERGED" && this.store.settings.settleOnMerge && !t.done && !stillGoes(t) && !t.teamAsks) return this.settle(t, `#${t.pr!.number} merged`);
    if (!t.wake || over) return;
    if (t.wake.kind === "checks") {
      const checks = v.statusCheckRollup ?? [];
      const pending = checks.some((c) => /PENDING|QUEUED|IN_PROGRESS|EXPECTED/.test((c.status || c.state || "").toUpperCase()) && !c.conclusion);
      if (checks.length && !pending) wake(`Checks finished on #${t.pr!.number}`);
    } else {
      const count = (v.comments?.length ?? 0) + (v.reviews?.length ?? 0);
      // Kept with the session: counted afresh after a restart, a reply that came while Liner Code was shut would be taken as the start.
      if (t.wake.seen === undefined) this.store.patchThread(t.id, { wake: { ...t.wake, seen: count } });
      else if (count > t.wake.seen) wake(`Someone replied on #${t.pr!.number}`);
    }
  }
}

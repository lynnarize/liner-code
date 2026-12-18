/*
  A bot's work is an ordinary session (Session.tsx); only these differ. A chip in its top row back to the bot's chat (or, for a
  bot you deleted, its name with nothing to press), and, when its copy has something to land and nothing runs, a row docked at
  the box: "Put this change in your folder?" with Land and Not now. Landing is yours alone: no agent can call bots.land.
  Work a group chat asked for (Thread.work.groupId), the lead's or its helper's: the chip is "Back to the group" instead, and a
  quiet line over the chat says "Asked in <group>".
  On a server (Snapshot.server) the server's folder isn't the person's: the row offers Push, which sends the work's own branch to
  the project's remote, and a pushed piece then reads "Pushed liner/… to origin" with Land here, which brings that branch into
  this Mac's own folder of the same repository (servers.landHere, always the Mac's own engine).
*/
import { useEffect, useState } from "react";
import type { BotTask, RpcResult, Thread } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, rpcMac, useEngine } from "../engine";
import { I } from "../icons";
import { BotFace } from "./Face";
import { botById } from "./words";
import { groupById } from "./groups";
import { landHereAsk, landHereWords, pushedWords, serverName } from "./server-words";
import { Dialog } from "../system";

/** "← Talk to Keel" in a work session's top row; "By Keel" once the bot is deleted; "← Back to the group" for a group's work. */
export function TalkChip({ thread }: { thread: Thread }) {
  const bot = useEngine((s) => botById(s.bots, thread.work?.botId));
  const group = useEngine((s) => groupById(s.botGroups, thread.work?.groupId));
  if (thread.work?.groupId) {
    // An ended group has no chat to go back to (Undo on its toast brings it back); "Asked in" still says where it came from.
    if (!group || group.ended) return null;
    return (
      <button type="button" className="lc-pick lc-verdict lc-bw-chip l-focus" onClick={() => window.dispatchEvent(new CustomEvent("lc:open-session", { detail: { id: group.threadId } }))}>
        <I.back size={14} />
        Back to the group
      </button>
    );
  }
  if (!bot) return null;
  if (bot.retired)
    return (
      <span className="lc-pick lc-verdict lc-bw-chip" data-still title={`${bot.name} was deleted. Its work stays here.`}>
        <BotFace face={bot.face} size={14} />
        By {bot.name}
      </span>
    );
  return (
    <button type="button" className="lc-pick lc-verdict lc-bw-chip l-focus" onClick={() => window.dispatchEvent(new CustomEvent("lc:open-session", { detail: { id: bot.threadId } }))}>
      <I.back size={14} />
      Talk to {bot.name}
    </button>
  );
}

/** "Asked in Release 0.5": a quiet line over the chat of work a group chat asked for. */
export function AskedIn({ thread }: { thread: Thread }) {
  const group = useEngine((s) => groupById(s.botGroups, thread.work?.groupId));
  if (!group) return null;
  return <p className="lc-bw-asked">Asked in {group.name}</p>;
}

/** What a work session that only reads says on its locked permissions. */
export const readsLock = (botName: string) => `${botName} only reads. Change it on its page.`;

type Landing = RpcResult<"bots.landing">;
/** Not now, for this copy, while the app runs: the row comes back after the next turn of the session. */
const notNow = new Map<string, number>();

/**
  The row at the box of a work session whose copy has something for your folder: how many files and onto which branch, Land
  and Not now. It asks again as the session opens and after each turn; why it can't land now is said in words, and once landed
  it says so.
*/
export function LandRow({ thread }: { thread: Thread }) {
  const taskId = thread.work?.taskId;
  const task = useEngine((s) => s.botTasks.find((t) => t.id === taskId));
  // On a server, Land pushes the work's branch to the project's remote (bots.land does so there).
  const onServer = useEngine((s) => serverName(s));
  const [landing, setLanding] = useState<Landing | null>(null);
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(() => notNow.get(thread.id) === thread.turns);
  const running = thread.status === "running";
  // Another session in the same project that ends can change the answer (it committed, or freed the folder): ask again then.
  const othersRunning = useEngine((s) => s.threads.reduce((n, t) => n + (t.projectId === thread.projectId && t.id !== thread.id && t.status === "running" ? 1 : 0), 0));
  useEffect(() => {
    if (!taskId || running || !thread.worktree) return;
    let live = true;
    void rpc("bots.landing", { taskId }).then(
      (l) => live && setLanding(l),
      () => live && setLanding(null),
    );
    return () => void (live = false);
  }, [taskId, thread.turns, running, task?.landed?.at, task?.pushed?.at, othersRunning]);
  useEffect(() => setHidden(notNow.get(thread.id) === thread.turns), [thread.turns]);
  if (!taskId || !thread.worktree || running || hidden) return null;
  // Just landed, and nothing new since: it says so once.
  if (task?.landed && (!landing || landing.files === 0))
    return (
      <section className="lc-dask lc-bw-land" data-done="" aria-label="Landed">
        <div className="lc-dask-top">
          <span className="lc-dask-h">Landed</span>
        </div>
        <div className="lc-dask-body">
          <p className="lc-dask-who">
            {task.landed.files} {task.landed.files === 1 ? "file" : "files"}
            {task.landed.onto ? `, onto ${task.landed.onto}` : ""}. Your folder has the change.
          </p>
        </div>
      </section>
    );
  // Pushed, and nothing new since: the branch is on the remote, and Land here brings it to this Mac.
  if (task?.pushed && (!landing || landing.files === 0))
    return (
      <section className="lc-dask lc-bw-land" data-done="" aria-label={pushedWords(task.pushed)}>
        <div className="lc-dask-top">
          <span className="lc-dask-h">{pushedWords(task.pushed)}</span>
        </div>
        <PushedLine task={task} bare />
      </section>
    );
  if (!landing || landing.files === 0) return null;
  const land = () => {
    setBusy(true);
    void rpc("bots.land", { taskId })
      // The row turns into Landed by itself (the task's event): said once, there, with no toast as well.
      .catch((e: Error) => toast.error(e.message))
      .finally(() => setBusy(false));
  };
  return (
    <section className="lc-dask lc-bw-land" aria-label={onServer ? "Push this change to origin?" : "Put this change in your folder?"}>
      <div className="lc-dask-top">
        <h3 className="lc-dask-h">{onServer ? "Push this change to origin?" : "Put this change in your folder?"}</h3>
      </div>
      <div className="lc-dask-body">
        <p className="lc-dask-who">
          {landing.files} {landing.files === 1 ? "file" : "files"}
          {landing.onto ? `, ${onServer ? "on" : "onto"} ${landing.onto}` : ""}. {!landing.can ? landing.why : onServer ? `${onServer}'s folder isn't yours, so its own branch goes to the project's remote. Then Land here brings it to this Mac.` : "You can look first."}
        </p>
      </div>
      <div className="lc-dask-acts">
        <span className="lc-grow" />
        <button type="button" className="lc-btn l-focus" data-kind="plain" onClick={() => (notNow.set(thread.id, thread.turns), setHidden(true))}>
          Not now
        </button>
        <button type="button" className="lc-btn l-focus" data-kind="accent" disabled={!landing.can || busy} onClick={land}>
          {onServer ? "Push" : "Land"}
        </button>
      </div>
    </section>
  );
}

/**
  A pushed piece of work (BotTask.pushed): the branch it went to and Land here, which brings that branch into this Mac's own
  folder of the same repository with Land's guards. What it did, or why it wouldn't, is said in words beside it. `bare`: drawn
  inside the land row, under its head, rather than as a work row's foot.
*/
export function PushedLine({ task, bare }: { task: BotTask; bare?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [said, setSaid] = useState<{ text: string; tone?: "warn" } | null>(null);
  const project = useEngine((s) => s.projects.find((p) => p.id === task.projectId)?.name);
  // The commit it pushed: Land here is refused if origin's branch moved since, rather than landing someone else's.
  const pushed = task.pushed;
  if (!pushed) return null;
  const landHere = () => {
    setAsking(false);
    setBusy(true);
    setSaid(null);
    void rpcMac("servers.landHere", { origin: pushed.origin, branch: pushed.branch, sha: pushed.sha ?? "" })
      .then(
        (r) => setSaid({ text: landHereWords(r) }),
        (e: Error) => setSaid({ text: e.message, tone: "warn" }),
      )
      .finally(() => setBusy(false));
  };
  const words = said?.text ?? (bare ? `${pushed.files} ${pushed.files === 1 ? "file" : "files"} on ${pushed.branch}. Land here brings them into your own folder on this Mac.` : pushedWords(pushed));
  return (
    <div className={bare ? "lc-dask-acts lc-bw-pushed" : "lc-bc-wfoot lc-bw-pushed"}>
      <span className="lc-bc-wnote" data-tone={said?.tone} role={said ? "status" : undefined}>
        {words}
      </span>
      <span className="lc-grow" />
      <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} onClick={() => setAsking(true)}>
        Land here
      </button>
      {/* It changes your own folder, so it asks once first. */}
      {asking && <Dialog title={landHereAsk(pushed, project)} description="It comes in with Land's guards: nothing lands over a file of yours git doesn't track, and nothing is left half done if it can't." cancel="Not now" primary={{ label: "Land here", onClick: landHere }} onClose={() => setAsking(false)} />}
    </div>
  );
}

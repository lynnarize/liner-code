/*
  A bot's work is an ordinary session (Session.tsx); only these differ. A chip in its top row back to the bot's chat (or, for a
  bot you deleted, its name with nothing to press), and, when its copy has something to land and nothing runs, a row docked at
  the box: "Put this change in your folder?" with Land and Not now. Landing is yours alone: no agent can call bots.land.
  Work a group chat asked for (Thread.work.groupId), the lead's or its helper's: the chip is "Back to the group" instead, and a
  quiet line over the chat says "Asked in <group>".
*/
import { useEffect, useState } from "react";
import type { RpcResult, Thread } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../engine";
import { I } from "../icons";
import { BotFace } from "./Face";
import { botById } from "./words";
import { groupById } from "./groups";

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
  }, [taskId, thread.turns, running, task?.landed?.at, othersRunning]);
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
  if (!landing || landing.files === 0) return null;
  const land = () => {
    setBusy(true);
    void rpc("bots.land", { taskId })
      // The row turns into Landed by itself (the task's event): said once, there, with no toast as well.
      .catch((e: Error) => toast.error(e.message))
      .finally(() => setBusy(false));
  };
  return (
    <section className="lc-dask lc-bw-land" aria-label="Put this change in your folder?">
      <div className="lc-dask-top">
        <h3 className="lc-dask-h">Put this change in your folder?</h3>
      </div>
      <div className="lc-dask-body">
        <p className="lc-dask-who">
          {landing.files} {landing.files === 1 ? "file" : "files"}
          {landing.onto ? `, onto ${landing.onto}` : ""}. {landing.can ? "You can look first." : landing.why}
        </p>
      </div>
      <div className="lc-dask-acts">
        <span className="lc-grow" />
        <button type="button" className="lc-btn l-focus" data-kind="plain" onClick={() => (notNow.set(thread.id, thread.turns), setHidden(true))}>
          Not now
        </button>
        <button type="button" className="lc-btn l-focus" data-kind="accent" disabled={!landing.can || busy} onClick={land}>
          Land
        </button>
      </div>
    </section>
  );
}

/*
  Ready to land, over the message box of a bot's work (the redesign, 2026-12-22): how many files, onto which branch, and three
  answers: Land, look at the changes, keep working. Landing is yours alone: no agent can call bots.land. It says only what Liner
  knows (what it changed, where it goes, why it can't go now), never that the work is good. On a server Land pushes the work's
  branch, as its words say, and Land here brings it to this Mac (bots/BotWork.tsx PushedLine).
*/
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RpcResult, Thread } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "./engine";
import { StateMark } from "./icons";
import { plural } from "./model";
import { Lines } from "./ui";
import { landWords } from "./land-words";
import { partCard } from "./arrive";
import { PushedLine } from "./bots/BotWork";
import { pushedWords, serverName } from "./bots/server-words";

type Landing = RpcResult<"bots.landing">;
/** Keep working, for this copy, while the app runs: the card comes back after the session's next turn. */
const later = new Map<string, number>();
/** Drawn in the card: it goes by the card's own word (Keep working, a turn that starts), with its place over the box staying, so it leaves its picture itself. */
function Leaves() {
  const here = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const card = here.current?.closest<HTMLElement>(".lc-dock");
    return () => partCard(card);
  }, []);
  return <span ref={here} hidden />;
}

export function LandCard({ thread, onLook, onKeep }: { thread: Thread; /** Opens Changes. */ onLook: () => void; /** The card has gone: the keyboard goes to the message box. */ onKeep: () => void }) {
  const taskId = thread.work?.taskId;
  const task = useEngine((s) => s.botTasks.find((t) => t.id === taskId));
  const server = useEngine((s) => serverName(s));
  const [landing, setLanding] = useState<Landing | null>(null);
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(() => later.get(thread.id) === thread.turns);
  const running = thread.status === "running";
  // Another session in the same project that ends can change the answer (it committed, or freed the folder): asked again then.
  const others = useEngine((s) => s.threads.reduce((n, t) => n + (t.projectId === thread.projectId && t.id !== thread.id && t.status === "running" ? 1 : 0), 0));
  useEffect(() => {
    if (!taskId || running || !thread.worktree) return;
    let live = true;
    void rpc("bots.landing", { taskId }).then(
      (l) => live && setLanding(l),
      () => live && setLanding(null),
    );
    return () => void (live = false);
  }, [taskId, thread.turns, running, task?.landed?.at, task?.pushed?.at, others]);
  useEffect(() => setHidden(later.get(thread.id) === thread.turns), [thread.turns]);
  if (!taskId || !thread.worktree || running || hidden) return null;
  const none = !landing || landing.files === 0;
  // Landed or pushed, and nothing new since: it says so once, with nothing left to press but Land here.
  if (none && (task?.landed || task?.pushed)) {
    const title = task.landed ? "Landed" : pushedWords(task.pushed!);
    return (
      <section className="lc-dask lc-landc" data-calm="" aria-label={title}>
        <div className="lc-dask-top">
          <StateMark state="done" size={12} />
          <span className="lc-dask-h" role="status">{title}</span>
        </div>
        {task.landed ? (
          <div className="lc-dask-body">
            <p className="lc-stopc-line">
              {plural(task.landed.files, "file")}
              {task.landed.onto ? ` on ${task.landed.onto}` : ""}. Your folder has the change.
            </p>
          </div>
        ) : (
          <PushedLine task={task} bare />
        )}
        <Leaves />
      </section>
    );
  }
  if (none) return null;
  const w = landWords(landing, server);
  const land = () => {
    setBusy(true);
    // It turns into Landed by itself (the task's event): said once, there, with no toast as well.
    void rpc("bots.land", { taskId }).catch((e: Error) => toast.error(e.message)).finally(() => setBusy(false));
  };
  return (
    <section className="lc-dask lc-landc" data-ready={landing.can || undefined} aria-label={w.title}>
      <div className="lc-dask-top">
        <StateMark state={landing.can ? "ready" : "stopped"} size={12} />
        <h3 className="lc-dask-h">{w.title}</h3>
        <span className="lc-grow" />
        <span className="lc-dask-by">
          {plural(landing.files, "file")} · <Lines added={landing.added} removed={landing.removed} />
        </span>
      </div>
      <div className="lc-dask-body">
        <p className="lc-stopc-line">{w.line}</p>
      </div>
      <div className="lc-dask-acts">
        <button type="button" className="lc-btn l-focus" data-kind="accent" disabled={!landing.can || busy} onClick={land}>
          {w.yes}
        </button>
        <button type="button" className="lc-btn l-focus" data-kind="plain" onClick={onLook}>
          Look at the changes
        </button>
        <button type="button" className="lc-btn l-focus" data-kind="plain" onClick={() => (later.set(thread.id, thread.turns), setHidden(true), onKeep())}>
          Keep working
        </button>
      </div>
      <Leaves />
    </section>
  );
}

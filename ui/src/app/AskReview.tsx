/*
  At the foot of Changes: have one of your bots read what this session changed (review-ask.ts says which, and in what words). The
  press is an ordinary piece of that bot's work which only reads (engine/src/bot-review.ts); what it finds comes back in its chat,
  and here its button opens the session it reads in. With no bot to ask, or with bots hidden in Settings, there is nothing here.
*/
import { useMemo, useState } from "react";
import type { Bot, Thread } from "@contracts";
import { botsShown } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "./engine";
import { I } from "./icons";
import { PaneButton } from "./Pane";
import { Pop, Row } from "./ui";
import { BotFace } from "./bots/Face";
import { jobLine } from "./bots/words";
import { reviewFoot } from "./review-ask";
import { reviewHeld } from "./session-state";

const open = (id: string) => window.dispatchEvent(new CustomEvent("lc:open-session", { detail: { id } }));

export function AskReview({ thread }: { thread: Thread }) {
  const shown = useEngine((s) => botsShown(s.settings));
  const bots = useEngine((s) => s.bots);
  const tasks = useEngine((s) => s.botTasks);
  const threads = useEngine((s) => s.threads);
  const held = useEngine((s) => Boolean(s.botsPause));
  const [busy, setBusy] = useState(false);
  const foot = useMemo(() => reviewFoot(thread, bots, tasks, threads), [thread, bots, tasks, threads]);
  if (!foot || !shown) return null;
  const ask = (b: Bot) => {
    setBusy(true);
    void rpc("bots.review", { botId: b.id, threadId: thread.id })
      .then(() => toast(`Asked ${b.name} to review it`, { description: "It only reads. What it finds comes back in its chat.", action: { label: "Open", onClick: () => open(b.threadId) } }))
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false));
  };
  // As Commit does, it waits for the turn: half a change would read as a whole one. One the Reviewer holds has ended.
  const turning = thread.status === "running" || (thread.status === "waiting" && !reviewHeld(thread));
  const off = busy || held || turning;
  const why = held ? "All bots are paused" : turning ? "Wait for the turn to finish" : undefined;
  if (foot.kind === "pick")
    return (
      <Pop label={foot.label} menu side="top" align="end" width={280} className="lc-rv-askb" triggerClass="lc-pane-btn" triggerAttrs={{ title: why ?? "It only reads: what it finds comes back in its chat" }} disabled={off} trigger={<><I.agents size={14} /><span className="lc-rv-askt">{foot.label}</span></>}>
        {(close) => foot.bots.map((b) => <Row key={b.id} title={b.name} note={jobLine(b.job) || undefined} icon={<BotFace face={b.face} who={b.id} size={18} />} onPick={() => (close(), ask(b))} />)}
      </Pop>
    );
  if (foot.kind === "one")
    return (
      <PaneButton className="lc-rv-askb" icon={<BotFace face={foot.bot.face} who={foot.bot.id} size={16} />} disabled={off} title={why ?? `${foot.bot.name} only reads: what it finds comes back in its chat`} aria-label={foot.label} onClick={() => ask(foot.bot)}>
        <span className="lc-rv-askt">{foot.label}</span>
      </PaneButton>
    );
  return (
    <PaneButton className="lc-rv-askb" data-asks={foot.asks} icon={<BotFace face={foot.bot.face} who={foot.bot.id} state={foot.asks ? "needs" : foot.kind === "going" ? "working" : "glad"} size={16} />} title={foot.kind === "read" ? "Open what it found" : "Open it"} aria-label={`${foot.label}. Open it`} onClick={() => open(foot.open)}>
      <span className="lc-rv-askt">{foot.label}</span>
    </PaneButton>
  );
}

/*
  One routine of a bot's, opened from its row: whether it is on, when it runs and when next, and what it does, its first six
  lines and the rest under Show more. It is changed in the bot's chat: Edit puts its name in the box, and the bot asks what should differ and shows the change
  as a card (ChatItems.tsx RoutineOffer). A check says the exact command it runs, as its offer did.
*/
import { useRef, useState } from "react";
import type { Bot, BotRoutine } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../engine";
import { I } from "../icons";
import { tr } from "../lang.ts";
import { Dialog, TwoPress } from "../system";
import { NamedSwitch } from "../ui";
import { askBot, changeAsk } from "./ask-bot.ts";
import { Cut } from "./Cut";
import { useSheetGrow } from "./leaving";
import { serverName } from "./server-words";
import { commandLine, nextWords, pausedItself, whenWords } from "./wake-words";

export function RoutineCard({ r, bot, onClose }: { r: BotRoutine; bot: Bot; onClose: () => void }) {
  const runs = useEngine((s) => s.wakeRuns);
  const held = useEngine((s) => Boolean(s.botsPause));
  const runsOn = useEngine((s) => serverName(s));
  const project = useEngine((s) => (r.projectId ? s.projects.find((p) => p.id === r.projectId)?.name : undefined));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useSheetGrow(box, `${all} ${error !== null}`);
  const paused = r.stopped && pausedItself(r.stopped.by) ? r.stopped : undefined;
  const next = nextWords(r, runs, held);
  const go = <T,>(call: Promise<T>, then?: (x: T) => void) => {
    setBusy(true);
    setError(null);
    void call.then(then, (e: Error) => setError(e.message)).finally(() => setBusy(false));
  };
  return (
    <Dialog
      onClose={onClose}
      title={r.title}
      width={440}
      aside={
        <TwoPress size="lg" sure="Delete it?" icon={<I.trash size={14} />} className="lc-rcd-del" disabled={busy} onConfirm={() => go(rpc("bots.removeRoutine", { id: r.id }))}>
          Delete
        </TwoPress>
      }
      actions={(done) => (
        <>
          <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="lg" disabled={busy} onClick={() => go(rpc("bots.runRoutine", { id: r.id }), (run) => {
            // One that a cap or its plan holds back says so here, rather than that it runs.
            if (run.state === "skipped" || run.state === "waiting") return setError(tr(run.note, "WakeRun.note") ?? "It can't run now.");
            done();
            toast(`${r.title} runs once ${bot.name} is free`, { duration: 3000 });
          })}>
            Run now
          </button>
          <button type="button" className="lc-btn l-focus" data-kind="secondary" data-size="lg" onClick={() => done(() => askBot(bot.id, changeAsk(r.title)))}>
            <I.comment size={14} />
            Edit
          </button>
        </>
      )}
    >
      <div ref={box} className="lc-nb lc-rcd">
        <div className="lc-nb-box">
          <div className="lc-nb-row">
            <span className="lc-nb-rk">Active</span>
            <span className="lc-grow" />
            <NamedSwitch name="Active" checked={r.on && !paused} disabled={busy} onCheckedChange={(on) => go(rpc("bots.updateRoutine", { id: r.id, on }))} />
          </div>
          <div className="lc-nb-row">
            <span className="lc-nb-rk">Runs</span>
            <span className="lc-grow" />
            <span className="lc-rcd-v">{whenWords(r.when)}</span>
          </div>
          {next && (
            <div className="lc-nb-row">
              <span className="lc-nb-rk">{next.label}</span>
              <span className="lc-grow" />
              <span className="lc-rcd-v" data-tone={next.tone}>
                {next.text}
              </span>
            </div>
          )}
        </div>
        {paused && paused.by !== "unread" && <p className="lc-nb-hint">{paused.why}</p>}
        <h3 className="lc-nb-l">Instructions</h3>
        <div className="lc-nb-box lc-rcd-what">
          <Cut text={r.what} lines={6} all={all} onAll={setAll} />
        </div>
        {r.when.kind === "check" && (
          <p className="lc-bc-ocmd">
            <span>
              {runsOn ? `Runs on ${runsOn}` : "It runs"}
              {project ? ` in ${project}` : ""}, without a model:
            </span>
            <code className="lc-mono">{commandLine(r.when.command)}</code>
          </p>
        )}
        {error && (
          <p className="lc-nb-hint" data-k="warn" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}

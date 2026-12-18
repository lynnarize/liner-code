/*
  A bot's routines and waits on its page (About), and what its wakes used under Limits. Routines: a row each, its icon (a
  clock for a time, an eye for a check), its title, when it runs and how its last run went, and its switch; a row opens the
  New routine pop-up on it, with Run now and Remove. Waits: what it waits for and until when, Copy command and Drop. Limits:
  its wakes this week against its cap (a picker), its tool's plan windows, and a line on whose count is whose.
  On a server a check's row says it runs there, and a wait's says its command runs there, with End it now in place of a
  command you could run yourself.
*/
import { useState } from "react";
import type { Bot, BotRoutine, BotWait } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../engine";
import { I } from "../icons";
import { LimitRow, NamedSwitch } from "../ui";
import { NewRoutine } from "./NewRoutine";
import { serverName } from "./server-words";
import { BOT_CAPS, botWeek, botWindows, lastWords, routineIcon, tokenWords, waitWords, whenWords } from "./wake-words";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const NO_ROUTINES: BotRoutine[] = [];
const NO_WAITS: BotWait[] = [];

export function RoutinesCard({ bot }: { bot: Bot }) {
  const all = useEngine((s) => s.botRoutines);
  const allWaits = useEngine((s) => s.botWaits);
  const runs = useEngine((s) => s.wakeRuns);
  const routines = all.some((r) => r.botId === bot.id) ? all.filter((r) => r.botId === bot.id).sort((a, b) => a.createdAt - b.createdAt) : NO_ROUTINES;
  const waits = allWaits.some((w) => w.botId === bot.id && w.state === "waiting") ? allWaits.filter((w) => w.botId === bot.id && w.state === "waiting").sort((a, b) => a.createdAt - b.createdAt) : NO_WAITS;
  // The pop-up: a new routine (null) or the one to change; closed, undefined.
  const [editing, setEditing] = useState<BotRoutine | null | undefined>(undefined);
  const runsOn = useEngine((s) => serverName(s));
  const now = Date.now();
  return (
    <>
      <section className="lc-bp-card" aria-labelledby="lc-bp-rt">
        <div className="lc-bp-ch">
          <h3 id="lc-bp-rt">Routines</h3>
          <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" aria-label="Add a routine" onClick={() => setEditing(null)}>
            Add
          </button>
        </div>
        {routines.length === 0 ? (
          <p className="lc-bp-text lc-bp-none">No routines yet. Ask {bot.name} in the chat, or press Add.</p>
        ) : (
          <ul className="lc-bp-rows">
            {routines.map((r) => {
              const last = lastWords(r, runs, now);
              const Icon = routineIcon(r.when) === "eye" ? I.eye : I.clock;
              const where = runsOn && r.when.kind === "check" ? ` Runs on ${runsOn}.` : "";
              return (
                <li key={r.id} className="lc-wr-row" data-off={!r.on || undefined}>
                  <button type="button" className="lc-bp-task l-focus" aria-label={`${r.title}: ${whenWords(r.when, now)}. ${last.text}. Change it`} onClick={() => setEditing(r)}>
                    <Icon size={16} className="lc-wr-ic" />
                    <span className="lc-bp-tw">
                      <span className="lc-bp-tn">{r.title}</span>
                      <span className="lc-bp-ts">
                        {whenWords(r.when, now)}.{where} <span data-tone={last.tone}>{last.text}</span>
                      </span>
                    </span>
                  </button>
                  <NamedSwitch name={`Routine: ${r.title}`} checked={r.on} onCheckedChange={(on) => void rpc("bots.updateRoutine", { id: r.id, on }).catch(fail)} />
                </li>
              );
            })}
          </ul>
        )}
        {waits.length > 0 && (
          <>
            <div className="lc-bp-ch lc-wr-wh">
              <h3 id="lc-bp-wt">Waits</h3>
            </div>
            <ul className="lc-bp-rows" aria-labelledby="lc-bp-wt">
              {waits.map((w) => (
                <WaitLine key={w.id} wait={w} now={now} runsOn={runsOn} />
              ))}
            </ul>
          </>
        )}
      </section>
      {editing !== undefined && <NewRoutine bot={bot} routine={editing ?? undefined} onClose={() => setEditing(undefined)} />}
    </>
  );
}

/** One wait on the page: what it waits for and until when, Copy command and Drop. */
function WaitLine({ wait, now, runsOn }: { wait: BotWait; now: number; /** The server whose engine the window sees, where its command runs. */ runsOn?: string }) {
  const words = waitWords(wait, now);
  const [busy, setBusy] = useState(false);
  return (
    <li className="lc-bp-mem">
      <span className="lc-bp-tw">
        <span className="lc-bp-mt">{words.title}</span>
        {(words.until || runsOn) && <span className="lc-bp-ts">{[words.until, runsOn ? `Its command runs on ${runsOn}` : ""].filter(Boolean).join(". ")}</span>}
      </span>
      {runsOn && (
        <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" disabled={busy} aria-label={`End it now: ${words.title}`} onClick={() => (setBusy(true), void rpc("bots.endWait", { id: wait.id }).catch(fail).finally(() => setBusy(false)))}>
          End it now
        </button>
      )}
      <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" aria-label={`Copy the command that ends it: ${words.title}`} onClick={() => void navigator.clipboard.writeText(wait.command).then(() => toast("Copied", { description: `Put it after your command, on ${runsOn ?? "this Mac"}.`, duration: 3000 }), fail)}>
        Copy command
      </button>
      <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" disabled={busy} aria-label={`Drop: ${words.title}`} onClick={() => (setBusy(true), void rpc("bots.dropWait", { id: wait.id }).catch(fail).finally(() => setBusy(false)))}>
        Drop
      </button>
    </li>
  );
}

/** Under Limits: what its wakes used this week against its cap, its tool's plan windows, and whose count is whose. */
export function WakeLimits({ bot }: { bot: Bot }) {
  const limits = useEngine((s) => s.limits);
  const now = Date.now();
  const week = botWeek(bot, now);
  const windows = botWindows(limits, bot.agent);
  const pick = (v: string) => {
    const cap = Number(v);
    if (cap !== week.cap) void rpc("bots.update", { id: bot.id, wakeCap: cap }).catch(fail);
  };
  return (
    <section className="lc-bp-card" aria-labelledby="lc-bp-wk">
      <div className="lc-bp-ch">
        <h3 id="lc-bp-wk">Waking up</h3>
      </div>
      <div className="lc-wr-week">
        <span className="lc-bp-rk">{week.words}</span>
        <span className="lc-wr-bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(week.pct)} aria-label={week.words} data-high={week.pct >= 100 || undefined}>
          <i style={{ width: `${week.pct}%` }} />
        </span>
        <div className="lc-wr-cap">
          <span className="lc-bp-rn">At most a week</span>
          <span className="lc-grow" />
          <Segmented<string> size="sm" aria-label="Most its wakes may use in a week" value={String(week.cap)} onValueChange={pick} options={BOT_CAPS.map((c) => ({ value: String(c), label: tokenWords(c) }))} />
        </div>
      </div>
      {windows.length > 0 && (
        <div className="lc-limits lc-wr-plan">
          {windows.map((w) => (
            <LimitRow key={w.label} w={w} label="Its tool's plan" now={now} />
          ))}
        </div>
      )}
      <p className="lc-bp-foot lc-bp-hold">
        Routines leave the last tenth of each window for you. What each bot used is Liner's count; the plan only says how full it is.
      </p>
    </section>
  );
}

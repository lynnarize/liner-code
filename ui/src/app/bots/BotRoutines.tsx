/*
  A bot's routines and waits, in its profile and in its settings, and there its limits (WakeLimits). Routines: a row each, its icon (a
  clock for a time, an eye for a check), its title, when it runs and how its last run went, and its switch; a row opens its
  card (RoutineCard.tsx). Add asks the bot for a new one in the chat (ask-bot.ts). One that paused itself says why, with Turn on again; under them, in its settings alone, the two
  ways a routine pauses itself. Waits: what it waits for and until when, Copy command and Drop. Limits: how far it may go by itself, its
  wakes against their cap (a picker), and its tool's plan this week with each bot's part of it.
  On a server a check's row says it runs there, and a wait's says its command runs there, with End it now in place of a
  command you could run yourself.
*/
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { Bot, BotLimit, BotRoutine, BotWait, PlanShares } from "@contracts";
import { answersCustomers, BOT_LIMITS, UNREAD_POSTS_MAX, WAKE_FAILS_MAX } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../engine";
import { I } from "../icons";
import { copyText, NamedSwitch, saidCopied, Unfold } from "../ui";
import { FoldsAway } from "./leaving";
import { BotFace } from "./Face";
import { markColour } from "./faces";
import { botById } from "./words";
import { capLine, sharesHead } from "./safety-words";
import { askBot, routineAsk } from "./ask-bot.ts";
import { RoutineCard } from "./RoutineCard";
import { serverName } from "./server-words";
import { BOT_CAPS, botWeek, dayOf, lastWords, pausedItself, routineIcon, tokenWords, waitWords, whenWords } from "./wake-words";
import "./safety.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const NO_ROUTINES: BotRoutine[] = [];
const NO_WAITS: BotWait[] = [];

export function RoutinesCard({ bot, short }: { bot: Bot; /** In the profile: without the two ways they pause themselves, which are set in its settings. */ short?: boolean }) {
  const all = useEngine((s) => s.botRoutines);
  const allWaits = useEngine((s) => s.botWaits);
  const runs = useEngine((s) => s.wakeRuns);
  const routines = all.some((r) => r.botId === bot.id) ? all.filter((r) => r.botId === bot.id).sort((a, b) => a.createdAt - b.createdAt) : NO_ROUTINES;
  const waits = allWaits.some((w) => w.botId === bot.id && w.state === "waiting") ? allWaits.filter((w) => w.botId === bot.id && w.state === "waiting").sort((a, b) => a.createdAt - b.createdAt) : NO_WAITS;
  // The one whose card is open, read from the list each time: its card says how it is now, and goes with it.
  const [open, setOpen] = useState<string>();
  const shown = routines.find((r) => r.id === open);
  const runsOn = useEngine((s) => serverName(s));
  const now = Date.now();
  const held = useEngine((s) => Boolean(s.botsPause));
  return (
    <>
      <section className="lc-sf-sec" aria-labelledby="lc-bp-rt">
        <div className="lc-sf-sh">
          <h3 id="lc-bp-rt">Routines</h3>
          {/* On another computer it gets its routines there, from its own page of that one. */}
          {!bot.lives && (
            <button type="button" className="lc-sf-new l-focus" aria-label="Add a routine" onClick={() => askBot(bot.id, routineAsk())}>
              <I.plus size={12} />
              Add
            </button>
          )}
        </div>
        <div className="lc-sf-box" data-rows>
          {routines.length === 0 ? (
            <p className="lc-bp-text lc-bp-none lc-sf-none">No routines yet.</p>
          ) : (
            <ul className="lc-sf-rows">
              {routines.map((r) => (
                <RoutineRow key={r.id} r={r} last={lastWords(r, runs, now)} now={now} held={held} runsOn={runsOn} onOpen={() => setOpen(r.id)} />
              ))}
            </ul>
          )}
        </div>
        {routines.length > 0 && !short && (
          <div className="lc-sf-box" data-rows>
            <ul className="lc-sf-rows">
              <SelfPause bot={bot} what="unread" icon={<I.pause size={16} />} title="Pause unread routines" note={`After ${UNREAD_POSTS_MAX} posts you didn't open`} />
              <SelfPause bot={bot} what="failures" icon={<I.alert size={16} />} title="Pause on repeated failures" note={`After ${WAKE_FAILS_MAX} the same way`} />
            </ul>
          </div>
        )}
      </section>
      {waits.length > 0 && (
        <section className="lc-sf-sec" aria-labelledby="lc-bp-wt">
          <h3 id="lc-bp-wt">Waits</h3>
          <div className="lc-sf-box" data-rows>
            <ul className="lc-bp-rows" aria-labelledby="lc-bp-wt">
              {waits.map((w) => (
                <WaitLine key={w.id} wait={w} now={now} runsOn={runsOn} />
              ))}
            </ul>
          </div>
        </section>
      )}
      {shown && <RoutineCard key={shown.id} r={shown} bot={bot} onClose={() => setOpen(undefined)} />}
    </>
  );
}

const ICONS = { clock: I.clock, eye: I.eye, reset: I.refresh };

/**
  One routine: its icon, title, when it runs and how it went, and its switch. One that paused itself has a button in the switch's
  place: Turn on again, or See why, which opens Liner's reason under the row with Turn on again.
*/
function RoutineRow({ r, last, now, held, runsOn, onOpen }: { r: BotRoutine; last: { text: string; tone?: "warn" }; now: number; /** All bots are paused: its times wait for Resume. */ held: boolean; runsOn?: string; onOpen: () => void }) {
  const [why, setWhy] = useState(false);
  const Icon = ICONS[routineIcon(r.when)];
  const where = runsOn && r.when.kind === "check" ? ` Runs on ${runsOn}.` : "";
  const paused = r.stopped && pausedItself(r.stopped.by) ? r.stopped : undefined;
  const turnOn = () => void rpc("bots.updateRoutine", { id: r.id, on: true }).then(() => setWhy(false), fail);
  const again = (
    <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" aria-label={`Turn on again: ${r.title}`} onClick={turnOn}>
      Turn on again
    </button>
  );
  return (
    <li className="lc-sf-rt" data-off={(!r.on && !paused) || undefined}>
      <div className="lc-wr-row">
        <button type="button" className="lc-bp-task l-focus" aria-label={`${r.title}: ${whenWords(r.when, now)}. ${last.text}. Open it`} onClick={onOpen}>
          <Icon size={16} className="lc-wr-ic" />
          <span className="lc-bp-tw">
            <span className="lc-bp-tn">{r.title}</span>
            <span className="lc-bp-ts">
              {paused ? (
                <span data-tone="warn">{last.text}</span>
              ) : (
                <>
                  {whenWords(r.when, now)}.{where} <span data-tone={last.tone}>{held && r.on ? "Waits for Resume" : last.text}</span>
                </>
              )}
            </span>
          </span>
        </button>
        {!paused ? (
          <NamedSwitch name={`Routine: ${r.title}`} checked={r.on} onCheckedChange={(on) => void rpc("bots.updateRoutine", { id: r.id, on }).catch(fail)} />
        ) : paused.by === "unread" ? (
          again
        ) : (
          <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" aria-expanded={why} aria-label={`See why it paused: ${r.title}`} onClick={() => setWhy(!why)}>
            {why ? "Hide" : "See why"}
          </button>
        )}
      </div>
      <Unfold open={Boolean(why && paused)}>
        {paused && (
          <div className="lc-sf-why">
            <p>{paused.by === "failures" ? `Its last ${WAKE_FAILS_MAX} runs failed the same way: ${paused.why}` : paused.why}</p>
            {again}
          </div>
        )}
      </Unfold>
      <FoldsAway />
    </li>
  );
}

/** One of the two ways a routine pauses itself, on or off for all of this bot's. */
function SelfPause({ bot, what, icon, title, note }: { bot: Bot; what: "unread" | "failures"; icon: ReactNode; title: string; note: string }) {
  const on = !(what === "unread" ? bot.keepUnread : bot.keepFailing);
  return (
    <li className="lc-wr-row">
      <span className="lc-bp-task">
        <span className="lc-wr-ic lc-sf-ic">{icon}</span>
        <span className="lc-bp-tw">
          <span className="lc-bp-tn">{title}</span>
          <span className="lc-bp-ts">{note}</span>
        </span>
      </span>
      <NamedSwitch name={title} checked={on} onCheckedChange={(v) => void rpc("bots.selfPause", { id: bot.id, [what]: v }).catch(fail)} />
    </li>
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
      <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" aria-label={`Copy the command that ends it: ${words.title}`} onClick={() => void copyText(wait.command).then((ok) => ok && saidCopied("Copied", { description: `Put it after your command, on ${runsOn ?? "this Mac"}.`, duration: 3000 }))}>
        Copy command
      </button>
      <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" disabled={busy} aria-label={`Drop: ${words.title}`} onClick={() => (setBusy(true), void rpc("bots.dropWait", { id: wait.id }).catch(fail).finally(() => setBusy(false)))}>
        Drop
      </button>
      <FoldsAway />
    </li>
  );
}

/**
  Under Limits: how far it may go by itself, and the most its wakes may use in a week with whether that is reached; then its tool's plan
  this week and whose part is whose (Liner's estimate, by the tokens it counted).
*/
export function WakeLimits({ bot }: { bot: Bot }) {
  const limits = useEngine((s) => s.limits);
  const bots = useEngine((s) => s.bots);
  const going = useEngine((s) => s.botTasks.some((t) => t.botId === bot.id && t.state === "working"));
  const now = Date.now();
  const week = botWeek(bot, now);
  const line = capLine(bot, now);
  // Read again as the tool's own reading changes, which each turn on it brings.
  const at = limits.find((l) => l.provider === (bot.onBackup?.model ?? bot.agent).replace(/^@/, "").split(":")[0])?.at;
  const [shares, setShares] = useState<PlanShares | null>(null);
  useEffect(() => {
    let live = true;
    void rpc("bots.planShares", { id: bot.id }).then(
      (s) => live && setShares(s),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [bot.id, at, bot.onBackup?.model]);
  const pick = (v: string) => {
    const cap = Number(v);
    if (cap !== week.cap) void rpc("bots.update", { id: bot.id, wakeCap: cap }).catch(fail);
  };
  const limit = (l: BotLimit) => l !== bot.limit && void rpc("bots.update", { id: bot.id, limit: l }).then(() => l === "reads" && going && toast("Its work going now only reads from here on", { duration: 4000 }), fail);
  return (
    <>
      <div className="lc-bs-card">
        <div className="lc-bs-row lc-bsp-pick">
          <span className="lc-bs-ic">
            <I.shield size={16} />
          </span>
          <span className="lc-bs-tx">
            <span className="lc-bs-nm">What it may do</span>
            <span className="lc-bs-ln">{BOT_LIMITS[bot.limit].note}</span>
          </span>
          <Segmented<BotLimit> size="sm" aria-label="What it may do" value={bot.limit} onValueChange={limit} options={(Object.keys(BOT_LIMITS) as BotLimit[]).map((k) => ({ value: k, label: BOT_LIMITS[k].name }))} />
        </div>
        <div className="lc-bs-row lc-bsp-pick">
          <span className="lc-bs-ic">
            <I.effort size={16} />
          </span>
          <span className="lc-bs-tx">
            <span className="lc-bs-nm">{answersCustomers(bot) ? "Wakes and replies to customers use at most" : "Wakes use at most"}</span>
            <span className="lc-bs-ln">
              {tokenWords(week.cap)} tokens a week. <span data-tone={line.tone}>{line.text}</span>
            </span>
          </span>
          <Segmented<string> size="sm" aria-label="Most its wakes may use in a week" value={String(week.cap)} onValueChange={pick} options={BOT_CAPS.map((c) => ({ value: String(c), label: tokenWords(c) }))} />
        </div>
        <span className="lc-wr-bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(week.pct)} aria-label={week.words} data-high={week.pct >= 100 || undefined}>
          <i style={{ "--lc-bot-tint": markColour(bot.face.tint), width: `${week.pct}%` } as CSSProperties} />
        </span>
      </div>
      {shares && (
        <div className="lc-sf-box lc-sf-plan" role="group" aria-label={sharesHead(shares)}>
          <span className="lc-sf-pu">
            <span>{sharesHead(shares)}</span>
            {shares.resetsAt && <span>Resets {/^\d/.test(dayOf(shares.resetsAt, now)) ? "on " : ""}{dayOf(shares.resetsAt, now)}</span>}
            <span>{shares.percent}% used</span>
          </span>
          <span className="lc-sf-shares" role="img" aria-label={[...shares.bots.map((x) => `${botById(bots, x.botId)?.name ?? "A bot"} ${x.percent}%`), `You ${shares.you}%`, "bots pause at 90%"].join(", ")}>
            {shares.bots.map((x) => (
              <i key={x.botId} style={{ width: `${x.percent}%`, background: markColour(botById(bots, x.botId)?.face.tint) }} />
            ))}
            <i data-you style={{ width: `${shares.you}%` }} />
            <b aria-hidden title="Bots pause here" />
          </span>
          <ul className="lc-sf-who" aria-hidden>
            {shares.bots.map((x) => (
              <li key={x.botId}>
                <BotFace face={botById(bots, x.botId)?.face} size={14} />
                <span>{botById(bots, x.botId)?.name ?? "A bot"}</span>
                <span>{x.percent}%</span>
              </li>
            ))}
            <li>
              <span className="lc-sf-you" />
              <span>You</span>
              <span>{shares.you}%</span>
            </li>
          </ul>
          <p>At 90% bots pause, or go on with their backup: the last tenth is yours. What each bot used is Liner's estimate.</p>
        </div>
      )}
    </>
  );
}

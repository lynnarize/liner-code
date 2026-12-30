/*
  A bot's move as it goes (contracts MoveState): its steps with how each stands, and what settles one that stuck. The Move pop-up shows
  them for a move that is under way already. In the bot's chat a move that goes is one quiet line over the message box (Moving.tsx), and
  only one that stopped is a card (MoveCard), the last thing there: with its steps while it waits for the person, else how it ended. A step whose answer never came offers Try again and Keep it here; a move back from a server that can't be
  reached, or one to a server stuck once the server may hold the bot, also offers Take it back anyway, behind a confirm whose words
  say what becomes of the server's copy (server-words.ts takeBackWords). Every call goes to the Mac's own engine, also from a
  server's page, which reads the moves again while one runs: the Mac's events don't reach it.
*/
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Bot, MoveState } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { readServers, rpcMac, useEngine } from "../engine";
import { useEvery } from "../mirror";
import { RunSteps } from "../settings/RunSteps";
import { ConfirmDialog } from "../system";
import { toldMove } from "./always-words";
import { BotFace } from "./Face";
import { FoldsAway } from "./leaving";
import { askMove } from "./MoveBot";
import { moveEnded, moveGoes, moveShown, moveStepAt, moveSteps, moveStepWords, moveTitle, moveWaits, moveWaitsWords, stuckWords, takeBackWords } from "./server-words";
import "../settings/environments.css";
import "./bots.css";
import "./server-page.css";

const fail = (e: unknown) => void toast.error(e instanceof Error ? e.message : String(e));
/** How often a server's page reads the moves again while one runs. */
const READ_MS = 1500;

/** The name of the server a move is with, as this Mac has it. */
const useServerName = (id: string) => useEngine((s) => s.servers.find((x) => x.id === id)?.name ?? "your server");

/** What a move says and offers now: its steps, a line on how it stands, the presses that settle one that stuck, and Take it back anyway. */
export function useMove(m: MoveState, bot: Pick<Bot, "name">): { title: string; there: string; at: string; steps: ReactNode; line: ReactNode; acts: ReactNode; back: ReactNode; going: boolean; /** What is so while it goes: the bot is held, or still works here while the move waits. */ meanwhile: string } {
  const place = useEngine((s) => s.place);
  const server = useServerName(m.serverId);
  const link = useEngine((s) => s.serverLinks[m.serverId]?.state);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const going = moveGoes(m);
  useEffect(() => {
    if (!place || !going) return;
    const t = window.setInterval(() => readServers(true), READ_MS);
    return () => clearInterval(t);
  }, [place, going]);
  const act = (method: "servers.retryMove" | "servers.keepHere" | "servers.takeBack") => {
    setBusy(true);
    void rpcMac(method, { id: m.id })
      .then(() => readServers(), fail)
      .finally(() => setBusy(false));
  };
  const there = m.dir === "to" ? server : "this Mac";
  const here = m.dir === "to" ? "this Mac" : server;
  const steps = moveSteps(m);
  // What the server says of its models comes with its facts, which this Mac asks for again and again while a move waits on them.
  const bots = useEngine((s) => s.bots);
  const models = useEngine((s) => s.servers.find((x) => x.id === m.serverId)?.facts?.models);
  const waits = moveWaits(m, bots, models);
  const stuck = m.step === "stuck";
  // At the last step on its way there, that computer may have it awake already, so the engine never keeps it here (engine/src/servers.ts).
  const keepable = !(m.at === "live" && m.dir === "to");
  const ended = moveEnded(m, bot.name, server, there);
  const take = takeBackWords(m, link === "connected", bot.name, server);
  return {
    title: moveTitle(m, bot.name, server),
    there,
    at: moveStepAt(steps),
    going,
    meanwhile: waits ? `${bot.name} works here until then.` : `${bot.name} can’t work while it moves.`,
    steps: <RunSteps label={`Moving ${bot.name} to ${there}`} steps={steps.map((s) => ({ key: s.key, state: s.state, ...moveStepWords(s.key, m.dir, bot.name, server, s.state), ...(waits && s.state === "working" ? { note: moveWaitsWords(waits) } : {}) }))} />,
    line: stuck ? (
      <div className="lc-env-panel" role="alert">
        <b>{stuckWords(m, server)}</b>
        <p>{m.error ?? `${bot.name} is held on ${here} until this is settled.`} {keepable ? <>Try again repeats the same step. Keep it here asks {there} first, and brings it back only once {there} says it doesn't have it.</> : "Try again repeats the same step."}</p>
      </div>
    ) : ended ? (
      <p className="lc-mv-l" role="status" data-k={m.step === "done" ? undefined : "warn"}>
        {ended}
      </p>
    ) : null,
    acts: stuck ? (
      <>
        {keepable && (
          <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="lg" disabled={busy} onClick={() => act("servers.keepHere")}>
            Keep it here
          </button>
        )}
        <button type="button" className="lc-btn l-focus" data-kind="ink" data-size="lg" disabled={busy} onClick={() => act("servers.retryMove")}>
          Try again
        </button>
      </>
    ) : waits ? (
      // Nothing is held yet, so it simply ends: there is no step to try again.
      <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="lg" disabled={busy} onClick={() => act("servers.keepHere")}>
        Keep it here
      </button>
    ) : null,
    back: take ? (
      <>
        <button type="button" className="lc-linkbtn l-focus" disabled={busy} onClick={() => setAsking(true)}>
          Stuck? Take it back anyway
        </button>
        {asking && <ConfirmDialog title={take.title} description={take.description} confirm="Take it back" keep="Wait for it" onConfirm={() => (setAsking(false), act("servers.takeBack"))} onClose={() => setAsking(false)} />}
      </>
    ) : null,
  };
}

/** In the bot's chat: a move that waits for the person, or one that stopped a moment ago and isn't tried again by itself. */
export function MoveCard({ bot }: { bot: Bot }) {
  const moves = useEngine((s) => s.moves);
  const now = useEvery(30_000);
  const [shut, setShut] = useState<string | null>(null);
  const always = useEngine((s) => s.alwaysOn);
  const m = moveShown(moves, bot.id, now);
  return m && (m.step === "stuck" || (!moveGoes(m) && shut !== m.id && toldMove(m, always, bot.id))) ? <Card key={m.id} m={m} bot={bot} onShut={() => setShut(m.id)} /> : null;
}
function Card({ m, bot, onShut }: { m: MoveState; bot: Bot; onShut: () => void }) {
  const v = useMove(m, bot);
  const card = useRef<HTMLElement>(null);
  return (
    <section ref={card} className="lc-mvc" aria-label={`${bot.name}'s move to ${v.there}`}>
      <header>
        <BotFace face={bot.face} who={bot.id} state="asleep" size={20} />
        <b>{v.title}</b>
        {m.step === "stuck" && <span className="lc-mvc-at">{v.at}</span>}
      </header>
      {m.step === "stuck" && v.steps}
      {v.line}
      <footer>
        <span>{v.back}</span>
        {v.acts}
        {/* It is awake here again, with why it didn't go above: asked for anew, as what goes along may be another thing by now. */}
        {m.step === "failed" && m.dir === "to" && !m.kept && (
          <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="lg" onClick={() => askMove({ bot, serverId: m.serverId, dir: "to" })}>
            Try again
          </button>
        )}
        {!v.going && (
          <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="lg" onClick={onShut}>
            Got it
          </button>
        )}
      </footer>
      <FoldsAway of={card} />
    </section>
  );
}

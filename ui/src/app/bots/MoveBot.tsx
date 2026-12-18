/*
  The Move pop-up, from a bot's home line (Places.tsx HomeLine): what moving it to a server (or back to this Mac) takes, from
  servers.planMove: who goes (a group lives on one computer, so its other bots go too), the projects the other side works from
  and each one's remote, the waits that end, the routines that go and the work sessions that stay, and why it can't go now.
  Move starts it (servers.move); the pop-up then shows its four steps as the Mac saves them (`server.move` events, or read
  again while the window looks at a server). A step whose answer never came offers Try again and Keep it here; a move back from
  a server that can't be reached, or one to a server stuck once the server may hold the bot, also offers Take it back anyway,
  behind a confirm whose words say what becomes of the server's copy (server-words.ts takeBackWords). Every call goes to the
  Mac's own engine.
*/
import { useEffect, useState } from "react";
import type { Bot, MovePlan, MoveState } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { goPlace, readServers, rpcMac, useEngine } from "../engine";
import { StepMark } from "../icons";
import { ConfirmDialog, Dialog } from "../system";
import { BotFace } from "./Face";
import { moveLines, moveStepWords, moveSteps, takeBackWords } from "./server-words";
import "../settings/environments.css";
import "./bots.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
/** A move the pop-up shows as going: anything but how it ended. */
const going = (m: MoveState) => m.step !== "done" && m.step !== "failed" && m.step !== "forced";
/** How often a server's window reads the moves again while one runs: the Mac's events don't reach it. */
const READ_MS = 1500;

export function MoveBot({ bot, serverId, server, dir, onClose }: { bot: Bot; serverId: string; /** The server's name, "harbor". */ server: string; dir: "to" | "from"; onClose: () => void }) {
  const place = useEngine((s) => s.place);
  // A move of this bot already under way (pressed in another window, or before a reload) is shown rather than planned again.
  const [moveId, setMoveId] = useState<string | null>(null);
  const under = useEngine((s) => s.moves.find((m) => m.botIds.includes(bot.id) && going(m))?.id);
  useEffect(() => {
    if (!moveId && under) setMoveId(under);
  }, [under]);
  const listed = useEngine((s) => (moveId ? s.moves.find((m) => m.id === moveId) : undefined));
  // The answer of servers.move, until the Mac's list has the move.
  const [started, setStarted] = useState<MoveState | null>(null);
  const move = listed ?? (started?.id === moveId ? started : undefined);
  const link = useEngine((s) => s.serverLinks[serverId]?.state);
  const [plan, setPlan] = useState<MovePlan | null>(null);
  const [planFailed, setPlanFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [takingBack, setTakingBack] = useState(false);
  useEffect(() => {
    if (moveId) return;
    let live = true;
    void rpcMac("servers.planMove", { botId: bot.id, serverId, dir }).then(
      (p) => live && setPlan(p),
      (e: Error) => live && setPlanFailed(e.message),
    );
    return () => void (live = false);
  }, [bot.id, serverId, dir, moveId]);
  // A server's window hears nothing of the Mac's moves by itself: read them often while one runs here.
  useEffect(() => {
    if (!place || !moveId || (move && !going(move))) return;
    const t = window.setInterval(() => readServers(true), READ_MS);
    return () => clearInterval(t);
  }, [place, moveId, move?.step]);

  const start = () => {
    setBusy(true);
    void rpcMac("servers.move", { botId: bot.id, serverId, dir })
      .then((m) => (setStarted(m), setMoveId(m.id)), fail)
      .finally(() => setBusy(false));
  };
  const act = (method: "servers.retryMove" | "servers.keepHere" | "servers.takeBack") => {
    if (!move) return;
    setBusy(true);
    void rpcMac(method, { id: move.id })
      .then((m) => setStarted(m), fail)
      .finally(() => setBusy(false));
  };

  const there = dir === "to" ? server : "this Mac";
  const here = dir === "to" ? "this Mac" : server;
  if (move) {
    const d = move.dir;
    const steps = moveSteps(move);
    // A take-back's own words say whether it may run on both (the engine knows how far the server got); without them, the careful line.
    const ended = move.step === "done" ? `${bot.name} lives on ${there} now.` : move.step === "forced" ? (move.error ?? `${bot.name} is back on this Mac. It may run on both until ${server} answers, and ${server} is told to hold it then.`) : move.step === "failed" ? (move.error ?? "The move stopped before anything was held. Nothing changed.") : undefined;
    const stuck = move.step === "stuck";
    const takeBack = takeBackWords(move, link === "connected", bot.name, server);
    const open = () => goPlace(d === "to" ? serverId : "", { kind: "bot", id: bot.id });
    return (
      <>
        <Dialog
          onClose={onClose}
          title={`Moving ${bot.name} to ${there}`}
          width={460}
          className="lc-movebot"
          aside={
            takeBack ? (
              <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" disabled={busy} onClick={() => setTakingBack(true)}>
                Take it back anyway
              </button>
            ) : (
              <span className="lc-dlg-sum">{going(move) && !stuck ? `${bot.name} can't work while it moves.` : ""}</span>
            )
          }
          actions={
            stuck ? (
              <>
                <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" disabled={busy} onClick={() => act("servers.keepHere")}>
                  Keep it here
                </button>
                <button type="button" className="lc-btn" data-kind="accent" data-size="lg" disabled={busy} onClick={() => act("servers.retryMove")}>
                  Try again
                </button>
              </>
            ) : move.step === "done" ? (
              <>
                <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" onClick={onClose}>
                  Close
                </button>
                {/* The window already looks at where it went (a move back seen from this Mac's window, or the other way): nothing to open. */}
                {(d === "to" ? place !== serverId : place !== "") && (
                  <button type="button" className="lc-btn" data-kind="accent" data-size="lg" onClick={open}>
                    {d === "to" ? `Open on ${server}` : "Open on this Mac"}
                  </button>
                )}
              </>
            ) : (
              <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" onClick={onClose}>
                Close
              </button>
            )
          }
        >
          <div className="lc-mv">
            <div className="lc-env-steps" role="list" aria-label={`Moving ${bot.name}`}>
              {steps.map((s) => (
                <div key={s.key} role="listitem" className="lc-env-step" data-state={s.state}>
                  <StepMark state={s.state} size={16} live={s.state === "working"} />
                  <span className="lc-env-step-t">{moveStepWords(s.key, d, bot.name, server)}</span>
                </div>
              ))}
            </div>
            {stuck && (
              <div className="lc-env-panel" role="alert">
                <b>No answer from {move.dir === "to" ? server : "the other side"}</b>
                <p>{move.error ?? `${bot.name} is held on ${here} until this is settled.`} Try again repeats the same step. Keep it here asks {there} first, and brings it back only once {there} says it doesn't have it.</p>
              </div>
            )}
            {ended && (
              <p className="lc-mv-l" role="status" data-k={move.step === "failed" || move.step === "forced" ? "warn" : undefined}>
                {ended}
              </p>
            )}
          </div>
        </Dialog>
        {takingBack && takeBack && (
          <ConfirmDialog
            title={takeBack.title}
            description={takeBack.description}
            confirm="Take it back"
            keep="Wait for it"
            onConfirm={() => (setTakingBack(false), act("servers.takeBack"))}
            onClose={() => setTakingBack(false)}
          />
        )}
      </>
    );
  }

  const lines = plan ? moveLines(plan, bot.id, server, dir) : null;
  return (
    <Dialog onClose={onClose} title={lines?.title ?? `Move ${bot.name} to ${there}`} width={460} className="lc-movebot" primary={{ label: "Move", onClick: start, disabled: busy || !plan?.can }}>
      <div className="lc-mv">
        {planFailed ? (
          <p className="lc-mv-l" data-k="warn" role="alert">
            {planFailed}
          </p>
        ) : !plan || !lines ? (
          <p className="lc-mv-l" role="status">
            Looking at what goes with it…
          </p>
        ) : (
          <>
            <div className="lc-mv-who">
              <span className="lc-mv-faces" aria-hidden>
                {plan.bots.map((b) => (
                  <BotFace key={b.id} face={b.face} size={22} />
                ))}
              </span>
              <p>{lines.who}</p>
            </div>
            {lines.groups && <p className="lc-mv-l">{lines.groups}</p>}
            {lines.projectsHead && (
              <div className="lc-mv-projects">
                <p className="lc-mv-l">{lines.projectsHead}</p>
                <ul>
                  {lines.projects.map((p) => (
                    <li key={p.name}>
                      <b>{p.name}</b>
                      <span className="lc-mv-o" data-k={p.problem ? "warn" : undefined}>
                        {p.problem ?? p.line}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {lines.routines && <p className="lc-mv-l">{lines.routines}</p>}
            {lines.waits && <p className="lc-mv-l">{lines.waits}</p>}
            {lines.sessions && <p className="lc-mv-l">{lines.sessions}</p>}
            {lines.why && (
              <p className="lc-mv-l" data-k="warn" role="alert">
                {lines.why}
              </p>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}

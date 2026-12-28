/*
  The Move pop-up, from a bot's Computer card (Places.tsx ComputerCard): what moving it to a server (or back to this Mac) takes, from
  servers.planMove: who goes (a group lives on one computer, so its other bots go too), the projects the other side works from
  and each one's remote, the waits that end, the routines that go, the work sessions, apps and Telegram connection that stay, and why it
  can't go now.
  Move starts it (servers.move) and the pop-up gives way to the bot's chat, where a card shows its steps (MoveCard.tsx). For a move
  under way already it shows those steps itself. Every call goes to the Mac's own engine.

  The window draws it over everything (MoveHost), not the card that asks for it: a bot that moved is another page, and a pop-up of
  the old one would go with it. A server's page asks the window for it, too (server-page.ts).
*/
import { useEffect, useState } from "react";
import type { Bot, MovePlan } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { readServers, rpcMac, useEngine } from "../engine";
import { Boundary } from "../Boundary";
import { Dialog } from "../system";
import { SecretsStay } from "./SecretsStay";
import { BotFace } from "./Face";
import { useMove } from "./MoveCard";
import { BotsEnd, BotsFree, useBox, useWarnBots, wakeServer } from "../settings/InstaboxParts";
import { sleeps } from "../settings/instabox-words.ts";
import { computerOfServer, mayUse } from "../settings/environments.ts";
import { openBotPlaces } from "./places-nav";
import { moveGoes, moveLines } from "./server-words";
import "../settings/environments.css";
import "./bots.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

/** What is asked of the window: which bot, to or from which server. */
export type MoveAsk = { bot: Pick<Bot, "id" | "name" | "face">; serverId: string; dir: "to" | "from" };
const MOVE_EVENT = "lc:move-bot";
export const askMove = (a: MoveAsk) => void window.dispatchEvent(new CustomEvent(MOVE_EVENT, { detail: a }));

/** The window's one Move pop-up, for whichever card or page asks (App.tsx, BotWindow.tsx). */
export function MoveHost() {
  const [ask, setAsk] = useState<MoveAsk | null>(null);
  useEffect(() => {
    const on = (e: Event) => setAsk((e as CustomEvent<MoveAsk>).detail);
    window.addEventListener(MOVE_EVENT, on);
    return () => window.removeEventListener(MOVE_EVENT, on);
  }, []);
  // Behind a boundary of its own: a pop-up that breaks says so and can be shut, and the window it stands over goes on.
  return (
    ask && (
      <Boundary label="The move" quiet place="float" onClose={() => setAsk(null)}>
        <MoveBot key={`${ask.bot.id}:${ask.serverId}:${ask.dir}`} {...ask} onClose={() => setAsk(null)} />
      </Boundary>
    )
  );
}

function MoveBot({ bot, serverId, dir, onClose }: MoveAsk & { onClose: () => void }) {
  const server = useEngine((s) => s.servers.find((x) => x.id === serverId)?.name ?? "your server");
  // A move of this bot already under way (pressed in another window, or before a reload) is shown rather than planned again.
  const under = useEngine((s) => s.moves.find((m) => m.botIds.includes(bot.id) && moveGoes(m)));
  const [plan, setPlan] = useState<MovePlan | null>(null);
  const [planFailed, setPlanFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // On its way back: the record this Mac kept of it still has the Telegram connection it left with.
  const kept = useEngine((s) => s.bots.some((b) => b.id === bot.id && b.telegram && b.lives));
  // One that was shown is followed to its end, so the pop-up says how it went and doesn't turn back into a plan to move.
  const [followed, follow] = useState<string>();
  if (under && !busy && under.id !== followed) follow(under.id);
  const over = useEngine((s) => (under ? undefined : s.moves.find((m) => m.id === followed)));
  const going = Boolean(under ?? over);
  // Whether the server keeps the keys it is given, for what the plan says of one that goes with the bot.
  const keeps = useEngine((s) => {
    const at = s.servers.find((x) => x.id === serverId);
    return Boolean(at && mayUse(computerOfServer(at, s.computers, s.instabox?.boxes), at).keepKeys);
  });
  // An Instabox computer that sleeps is woken by this pop-up: what the move takes is asked of it, and the person pressed for that.
  const box = useBox(serverId);
  const [waking] = useState(() => sleeps(box));
  const warn = useWarnBots(dir === "to" ? serverId : undefined);
  // Nobody reads Telegram on a computer that sleeps.
  const answers = useEngine((s) => Boolean(plan?.bots.some((b) => s.bots.find((x) => x.id === b.id)?.telegram)));
  const customersWait = dir === "to" && box && !box.staysOn && answers ? (warn ? "free" : "paid") : undefined;
  useEffect(() => {
    if (going) return;
    let live = true;
    void wakeServer(serverId).then(() => rpcMac("servers.planMove", { botId: bot.id, serverId, dir })).then(
      (p) => live && setPlan(p),
      (e: Error) => live && setPlanFailed(e.message),
    );
    return () => void (live = false);
  }, [bot.id, serverId, dir, going]);
  const start = () => {
    setBusy(true);
    void rpcMac("servers.move", { botId: bot.id, serverId, dir }).then(() => (readServers(), onClose()), (e) => (setBusy(false), fail(e)));
  };
  // Its own press started it: the pop-up is on its way out, and the chat has the steps.
  if ((under && !busy) || over) return <Going move={(under ?? over)!} bot={bot} onClose={onClose} />;
  const there = dir === "to" ? server : "this Mac";
  const lines = plan ? moveLines(plan, bot.id, server, dir, kept, keeps, customersWait) : null;
  return (
    <Dialog onClose={onClose} title={lines?.title ?? `Move ${bot.name} to ${there}`} width={460} className="lc-movebot" primary={{ label: warn ? "Try it anyway" : "Move", onClick: start, disabled: busy || !plan?.can }}>
      <div className="lc-mv">
        {planFailed ? (
          <p className="lc-mv-l" data-k="warn" role="alert">
            {planFailed}
          </p>
        ) : !plan || !lines ? (
          <p className="lc-mv-l" role="status">
            {waking ? `Waking ${server}, then looking at what goes with it…` : "Looking at what goes with it…"}
          </p>
        ) : (
          <>
            <div className="lc-mv-who">
              <span className="lc-mv-faces" aria-hidden>
                {plan.bots.map((b) => (
                  <BotFace key={b.id} face={b.face} who={b.id} size={22} />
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
            {lines.kit && <p className="lc-mv-l">{lines.kit}</p>}
            {lines.stays.map((l) => (
              <p key={l} className="lc-mv-l">
                {l}
              </p>
            ))}
            {lines.customers && (
              <p className="lc-mv-l" data-k="warn">
                {lines.customers}
              </p>
            )}
            {lines.gives && <p className="lc-mv-l">{lines.gives}</p>}
            {lines.signIn && <p className="lc-mv-l">{lines.signIn}</p>}
            {lines.sessions && <p className="lc-mv-l">{lines.sessions}</p>}
            {dir === "to" && <SecretsStay bots={plan.bots} server={server} />}
            {warn && <BotsFree onOwn={() => openBotPlaces({ add: true })} />}
            {dir === "to" && <BotsEnd serverId={serverId} />}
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

/** A move under way: its steps as they go, what settles one that stuck, and how it ended. */
function Going({ move, bot, onClose }: { move: Parameters<typeof useMove>[0]; bot: MoveAsk["bot"]; onClose: () => void }) {
  const v = useMove(move, bot);
  return (
    <Dialog
      onClose={onClose}
      title={v.title}
      width={460}
      className="lc-movebot"
      aside={<span className="lc-dlg-sum">{v.back ?? (v.going && move.step !== "stuck" ? v.meanwhile : "")}</span>}
      actions={
        v.acts ?? (
          <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" onClick={onClose}>
            Close
          </button>
        )
      }
    >
      <div className="lc-mv">
        {v.steps}
        {v.line}
      </div>
    </Dialog>
  );
}
